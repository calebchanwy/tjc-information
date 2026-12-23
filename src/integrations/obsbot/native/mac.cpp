#include "camera.h"
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOCFPlugIn.h>
#include <IOKit/usb/IOUSBLib.h>

static unsigned property(io_service_t service, CFStringRef key) {
  auto value = IORegistryEntryCreateCFProperty(service, key, nullptr, 0);
  int64_t result = 0;
  if (value) {
    if (CFGetTypeID(value) == CFNumberGetTypeID())
      CFNumberGetValue(static_cast<CFNumberRef>(value), kCFNumberSInt64Type, &result);
    CFRelease(value);
  }
  return static_cast<unsigned>(result);
}

static std::string label(io_service_t service) {
  auto value = IORegistryEntryCreateCFProperty(service, CFSTR("USB Product Name"), nullptr, 0);
  char name[512]{};
  if (value) {
    if (CFGetTypeID(value) == CFStringGetTypeID())
      CFStringGetCString(static_cast<CFStringRef>(value), name, sizeof(name), kCFStringEncodingUTF8);
    CFRelease(value);
  }
  return name;
}

class MacCamera : public Camera {
  io_service_t service;
  IOUSBDeviceInterface245** device = nullptr;
  bool opened = false;
  uint8_t interface = 0, terminal = 0, processor = 0;

  void findUnits() {
    IOUSBConfigurationDescriptorPtr config = nullptr;
    if ((*device)->GetConfigurationDescriptorPtr(device, 0, &config) != kIOReturnSuccess || !config)
      throw std::runtime_error("Cannot read USB camera configuration.");
    const auto* data = reinterpret_cast<const uint8_t*>(config);
    bool videoControl = false;
    for (int offset = 0; offset + 2 <= config->wTotalLength;) {
      const auto* d = data + offset;
      const int size = d[0];
      if (size < 2 || offset + size > config->wTotalLength) throw std::runtime_error("Invalid USB descriptor.");
      if (d[1] == 4 && size >= 9) {
        if (terminal) break;
        videoControl = d[5] == 14 && d[6] == 1;
        if (videoControl) interface = d[2];
      } else if (videoControl && d[1] == 0x24 && size >= 6) {
        if (d[2] == 2 && d[4] == 1 && d[5] == 2) terminal = d[3];
        if (d[2] == 5) processor = d[3];
      }
      offset += size;
    }
    if (!terminal) throw std::runtime_error("No USB video camera terminal found.");
  }

  // Use the default control pipe only. Never seize the video or audio interface.
  bool transfer(uint8_t unit, uint8_t selector, uint8_t request, void* bytes, uint16_t size) {
    if (!unit) return false;
    IOUSBDevRequestTO message{};
    message.bmRequestType = request == 1 ? 0x21 : 0xa1;
    message.bRequest = request;
    message.wValue = selector << 8;
    message.wIndex = (unit << 8) | interface;
    message.wLength = size;
    message.pData = bytes;
    message.noDataTimeout = message.completionTimeout = 500;
    auto result = (*device)->DeviceRequestTO(device, &message);
    // UVC class requests normally work without exclusive device access.
    if (result == kIOReturnNotOpen && !opened) {
      if ((*device)->USBDeviceOpen(device) != kIOReturnSuccess)
        throw std::runtime_error("Cannot open the USB camera. Check access or close other camera controls.");
      opened = true;
      result = (*device)->DeviceRequestTO(device, &message);
    }
    return result == kIOReturnSuccess && message.wLenDone == size;
  }

  template<typename T, size_t N = 1>
  void ranges(Controls& controls, uint8_t unit, uint8_t selector, const std::array<const char*, N>& names) {
    T current[N], low[N], high[N], step[N];
    if (!transfer(unit, selector, 0x81, current, sizeof(current)) ||
        !transfer(unit, selector, 0x82, low, sizeof(low)) ||
        !transfer(unit, selector, 0x83, high, sizeof(high)) ||
        !transfer(unit, selector, 0x84, step, sizeof(step))) return;
    for (size_t i = 0; i < N; ++i) controls[names[i]] = {low[i], high[i], step[i], current[i]};
  }

public:
  MacCamera(io_service_t service, unsigned vendor, unsigned product, const std::string& name)
    : Camera(vendor, product, name, std::to_string(property(service, CFSTR("locationID")))), service(service) {}

  ~MacCamera() override {
    if (opened) (*device)->USBDeviceClose(device);
    if (device) (*device)->Release(device);
    IOObjectRelease(service);
  }

  void open() override {
    IOCFPlugInInterface** plugin = nullptr;
    SInt32 score = 0;
    if (IOCreatePlugInInterfaceForService(service, kIOUSBDeviceUserClientTypeID, kIOCFPlugInInterfaceID,
                                         &plugin, &score) != kIOReturnSuccess || !plugin)
      throw std::runtime_error("Cannot access the OBSBOT USB device.");
    const auto result = (*plugin)->QueryInterface(plugin, CFUUIDGetUUIDBytes(kIOUSBDeviceInterfaceID245),
                                                  reinterpret_cast<LPVOID*>(&device));
    (*plugin)->Release(plugin);
    if (result != S_OK || !device) throw std::runtime_error("Cannot access the OBSBOT USB control interface.");
    findUnits();
  }

  Controls controls() override {
    Controls result;
    ranges<int32_t, 2>(result, terminal, 0x0d, {"pan", "tilt"});
    ranges<uint16_t>(result, terminal, 0x0b, {"zoom"});
    ranges<uint16_t>(result, terminal, 0x06, {"focus"});
    ranges<int16_t>(result, processor, 0x02, {"brightness"});
    uint8_t automatic;
    if (transfer(terminal, 0x08, 0x81, &automatic, 1)) result["autoFocus"] = {0, 1, 1, automatic};
    return result;
  }

  bool aim(int pan, int tilt) override {
    int32_t angles[] = {pan, tilt};
    return transfer(terminal, 0x0d, 1, angles, sizeof(angles));
  }

  bool set(const std::string& control, int value) override {
    if (control == "autoFocus") return transfer(terminal, 0x08, 1, &value, 1);
    if (control == "focus") return transfer(terminal, 0x06, 1, &value, 2);
    if (control == "zoom") return transfer(terminal, 0x0b, 1, &value, 2);
    return control == "brightness" && transfer(processor, 0x02, 1, &value, 2);
  }

  bool extension(uint8_t selector, bool write, Packet& data) override {
    return transfer(extensionUnit, selector, write ? 1 : 0x81, data.data(), data.size());
  }
};

Cameras discover() {
  io_iterator_t iterator;
  if (IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOUSBHostDevice"), &iterator) != kIOReturnSuccess)
    throw std::runtime_error("Could not enumerate USB devices.");
  Cameras cameras;
  while (auto device = IOIteratorNext(iterator)) {
    const auto vendor = property(device, CFSTR("idVendor"));
    const auto product = property(device, CFSTR("idProduct"));
    const auto name = label(device);
    if (isObsbot(vendor, product, name)) cameras.push_back(std::make_unique<MacCamera>(device, vendor, product, name));
    else IOObjectRelease(device);
  }
  IOObjectRelease(iterator);
  return cameras;
}
