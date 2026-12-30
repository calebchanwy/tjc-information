#include "camera.h"
#include <fcntl.h>
#include <filesystem>
#include <fstream>
#include <linux/usb/video.h>
#include <linux/uvcvideo.h>
#include <linux/videodev2.h>
#include <sys/ioctl.h>
#include <unistd.h>

namespace fs = std::filesystem;

static const std::map<std::string, uint32_t> ids = {
  {"pan", V4L2_CID_PAN_ABSOLUTE}, {"tilt", V4L2_CID_TILT_ABSOLUTE}, {"zoom", V4L2_CID_ZOOM_ABSOLUTE},
  {"focus", V4L2_CID_FOCUS_ABSOLUTE}, {"autoFocus", V4L2_CID_FOCUS_AUTO}, {"brightness", V4L2_CID_BRIGHTNESS}
};

static std::string text(const fs::path& file) {
  std::ifstream input(file);
  std::string value;
  std::getline(input, value);
  return value;
}

class LinuxCamera : public Camera {
  fs::path node, usb;
  std::string deviceNumber;
  int fd = -1;

public:
  LinuxCamera(const fs::path& node, const fs::path& usb, unsigned vendor, unsigned product, const std::string& name)
    : Camera(vendor, product, name, usb.filename()), node(node), usb(usb), deviceNumber(text(usb / "devnum")) {}

  ~LinuxCamera() override {
    if (fd >= 0) close(fd);
  }

  void open() override {
    fd = ::open(("/dev" / node.filename()).c_str(), O_RDWR | O_CLOEXEC);
    if (fd < 0) throw std::runtime_error("Cannot open OBSBOT. Check permission to access the video device.");
    std::error_code error;
    const auto device = fs::canonical(node / "device", error);
    if (error || device.parent_path() != usb || deviceNumber.empty() || deviceNumber != text(usb / "devnum"))
      throw std::runtime_error("USB camera changed. Find cameras again.");
  }

  // uvcvideo returns the cached setpoint, which would be stale after a speed move.
  bool livePosition() const override { return false; }

  Controls controls() override {
    Controls result;
    for (const auto& [name, id] : ids) {
      v4l2_queryctrl query{};
      query.id = id;
      if (ioctl(fd, VIDIOC_QUERYCTRL, &query) < 0 ||
          (query.flags & (V4L2_CTRL_FLAG_DISABLED | V4L2_CTRL_FLAG_READ_ONLY | V4L2_CTRL_FLAG_INACTIVE))) continue;
      v4l2_control value{id, 0};
      if (ioctl(fd, VIDIOC_G_CTRL, &value) == 0)
        result[name] = {query.minimum, query.maximum, query.step, value.value};
    }
    return result;
  }

  bool set(const std::string& control, int value) override {
    v4l2_control setting{ids.at(control), value};
    return ioctl(fd, VIDIOC_S_CTRL, &setting) == 0;
  }

  bool aim(int pan, int tilt) override {
    v4l2_ext_control angles[2]{};
    angles[0].id = V4L2_CID_PAN_ABSOLUTE;
    angles[0].value = pan;
    angles[1].id = V4L2_CID_TILT_ABSOLUTE;
    angles[1].value = tilt;
    v4l2_ext_controls request{};
    request.ctrl_class = V4L2_CTRL_CLASS_CAMERA;
    request.count = 2;
    request.controls = angles;
    return ioctl(fd, VIDIOC_S_EXT_CTRLS, &request) == 0;
  }

  bool extension(uint8_t selector, bool write, Packet& data) override {
    uvc_xu_control_query request{};
    request.unit = extensionUnit;
    request.selector = selector;
    request.query = write ? UVC_SET_CUR : UVC_GET_CUR;
    request.size = data.size();
    request.data = data.data();
    return ioctl(fd, UVCIOC_CTRL_QUERY, &request) == 0;
  }
};

Cameras discover() {
  Cameras cameras;
  const fs::path root = "/sys/class/video4linux";
  if (!fs::exists(root)) return cameras;
  for (const auto& entry : fs::directory_iterator(root)) {
    const auto& node = entry.path();
    if (node.filename().string().find("video") != 0 || text(node / "index") != "0") continue;
    std::error_code error;
    const auto device = fs::canonical(node / "device", error);
    if (error == std::errc::no_such_file_or_directory) continue;
    if (error) throw std::runtime_error("Cannot read the USB video device list.");
    const auto usb = device.parent_path();
    unsigned vendor, product;
    if (!(std::ifstream(usb / "idVendor") >> std::hex >> vendor) ||
        !(std::ifstream(usb / "idProduct") >> std::hex >> product)) continue;
    const auto name = text(usb / "product");
    if (isObsbot(vendor, product, name))
      cameras.push_back(std::make_unique<LinuxCamera>(node, usb, vendor, product, name));
  }
  return cameras;
}
