#define NOMINMAX
#include "camera.h"
#include <windows.h>
#include <dshow.h>
#include <ks.h>
#include <ksmedia.h>
#include <ksproxy.h>
#include <vidcap.h>
#include <wrl/client.h>
#include <sstream>

using Microsoft::WRL::ComPtr;

static constexpr GUID tiny2Extension = {0x9a1e7291, 0x6843, 0x4683, {0x6d, 0x92, 0x39, 0xbc, 0x79, 0x06, 0xee, 0x49}};
static const std::map<std::string, long> ids = {
  {"pan", CameraControl_Pan}, {"tilt", CameraControl_Tilt},
  {"zoom", CameraControl_Zoom}, {"focus", CameraControl_Focus}
};

static std::string property(IPropertyBag* bag, const wchar_t* key) {
  VARIANT value;
  VariantInit(&value);
  std::string result;
  if (SUCCEEDED(bag->Read(key, &value, nullptr)) && value.vt == VT_BSTR && value.bstrVal) {
    int size = WideCharToMultiByte(CP_UTF8, 0, value.bstrVal, -1, nullptr, 0, nullptr, nullptr);
    if (size > 0) {
      result.resize(size);
      WideCharToMultiByte(CP_UTF8, 0, value.bstrVal, -1, result.data(), size, nullptr, nullptr);
      result.pop_back();
    }
  }
  VariantClear(&value);
  return result;
}

class WindowsCamera : public Camera {
  ComPtr<IMoniker> moniker;
  ComPtr<IBaseFilter> filter;
  ComPtr<IAMCameraControl> lens;
  ComPtr<IAMVideoProcAmp> picture;
  ComPtr<IKsControl> ks;
  std::vector<DWORD> nodes;

  template<class Interface>
  void range(Controls& result, Interface* control, const std::string& name, long id) {
    long low, high, step, initial, capabilities, value, mode;
    if (FAILED(control->GetRange(id, &low, &high, &step, &initial, &capabilities)) ||
        FAILED(control->Get(id, &value, &mode))) return;
    if (name == "focus" && (capabilities & CameraControl_Flags_Auto))
      result["autoFocus"] = {0, 1, 1, mode & CameraControl_Flags_Auto ? 1 : 0};
    result[name] = {int(low), int(high), int(step), int(value)};
  }

public:
  WindowsCamera(IMoniker* source, unsigned vendor, unsigned product, const std::string& name, const std::string& path)
    : Camera(vendor, product, name, path), moniker(source) {}

  void open() override {
    if (FAILED(moniker->BindToObject(nullptr, nullptr, IID_PPV_ARGS(&filter))))
      throw std::runtime_error("Cannot open OBSBOT. Check Windows camera access and other camera apps.");
    filter.As(&lens);
    filter.As(&picture);
    if (!tiny2) return;
    ComPtr<IKsTopologyInfo> topology;
    DWORD count;
    if (FAILED(filter.As(&topology)) || FAILED(topology->get_NumNodes(&count)) ||
        FAILED(filter->QueryInterface(IID_IKsControl, reinterpret_cast<void**>(ks.GetAddressOf())))) return;
    for (DWORD i = 0; i < count; ++i) {
      GUID type;
      if (SUCCEEDED(topology->get_NodeType(i, &type)) && (type == KSNODETYPE_DEV_SPECIFIC || type == tiny2Extension))
        nodes.push_back(i);
    }
  }

  Controls controls() override {
    Controls result;
    if (lens) {
      for (const auto& [name, id] : ids) range(result, lens.Get(), name, id);
    }
    if (picture) range(result, picture.Get(), "brightness", VideoProcAmp_Brightness);
    return result;
  }

  bool set(const std::string& control, int value) override {
    if (control == "brightness")
      return picture && SUCCEEDED(picture->Set(VideoProcAmp_Brightness, value, VideoProcAmp_Flags_Manual));
    if (!lens) return false;
    if (control == "autoFocus") {
      long current, flags;
      return SUCCEEDED(lens->Get(CameraControl_Focus, &current, &flags)) &&
             SUCCEEDED(lens->Set(CameraControl_Focus, current, value ? CameraControl_Flags_Auto : CameraControl_Flags_Manual));
    }
    return SUCCEEDED(lens->Set(ids.at(control), value, CameraControl_Flags_Manual));
  }

  bool extension(uint8_t selector, bool write, Packet& data) override {
    KSP_NODE request{};
    request.Property.Set = tiny2Extension;
    request.Property.Id = selector;
    request.Property.Flags = KSPROPERTY_TYPE_TOPOLOGY | (write ? KSPROPERTY_TYPE_SET : KSPROPERTY_TYPE_GET);
    for (DWORD node : nodes) {
      request.NodeId = node;
      ULONG bytes = 0;
      if (SUCCEEDED(ks->KsProperty(&request.Property, sizeof(request), data.data(), ULONG(data.size()), &bytes)))
        return write || bytes == data.size();
    }
    return false;
  }
};

Cameras discover() {
  struct Com {
    Com() {
      if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) throw std::runtime_error("Cannot initialize COM.");
    }
    ~Com() { CoUninitialize(); }
  };
  static Com com;
  ComPtr<ICreateDevEnum> devices;
  ComPtr<IEnumMoniker> iterator;
  if (FAILED(CoCreateInstance(CLSID_SystemDeviceEnum, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&devices))) ||
      FAILED(devices->CreateClassEnumerator(CLSID_VideoInputDeviceCategory, &iterator, 0)))
    throw std::runtime_error("Cannot enumerate Windows cameras.");
  Cameras cameras;
  if (!iterator) return cameras;
  ComPtr<IMoniker> source;
  while (iterator->Next(1, source.ReleaseAndGetAddressOf(), nullptr) == S_OK) {
    ComPtr<IPropertyBag> bag;
    if (FAILED(source->BindToStorage(nullptr, nullptr, IID_PPV_ARGS(&bag)))) continue;
    auto path = property(bag.Get(), L"DevicePath");
    std::transform(path.begin(), path.end(), path.begin(), [](unsigned char c) { return std::tolower(c); });
    const auto vid = path.find("usb#vid_"), pid = path.find("&pid_");
    if (vid == std::string::npos || pid == std::string::npos) continue;
    unsigned vendor, product;
    if (!(std::istringstream(path.substr(vid + 8, 4)) >> std::hex >> vendor) ||
        !(std::istringstream(path.substr(pid + 5, 4)) >> std::hex >> product)) continue;
    const auto name = property(bag.Get(), L"FriendlyName");
    if (isObsbot(vendor, product, name))
      cameras.push_back(std::make_unique<WindowsCamera>(source.Get(), vendor, product, name, path));
  }
  return cameras;
}
