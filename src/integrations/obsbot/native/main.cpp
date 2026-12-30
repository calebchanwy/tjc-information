#include "camera.h"
#include <charconv>
#include <cstring>
#include <iomanip>
#include <iostream>
#include <sstream>

static std::string quotedText(std::string value) {
  for (char& c : value) if (static_cast<unsigned char>(c) < 32) c = ' ';
  std::ostringstream result;
  result << std::quoted(value);
  return result.str();
}

static int number(const std::string& input, int min, int max) {
  int value;
  const char* end = input.data() + input.size();
  const auto parsed = std::from_chars(input.data(), end, value);
  if (parsed.ec != std::errc{} || parsed.ptr != end || value < min || value > max)
    throw std::runtime_error("Invalid camera value.");
  return value;
}

// Tiny 2 / Lite use two independently checksummed blocks in a 60-byte UVC extension report.
static void checksum(uint8_t* bytes, size_t size, size_t offset) {
  uint16_t crc = 0xffff;
  for (size_t i = 0; i < size; ++i) {
    crc ^= bytes[i];
    for (int bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ ((crc & 1) ? 0xa001 : 0);
  }
  crc ^= 0xffff;
  bytes[offset] = crc & 255;
  bytes[offset + 1] = crc >> 8;
}

// Tiny 2 extension unit selectors, and the commands sent through commandSelector.
constexpr uint8_t commandSelector = 2, statusSelector = 6, presetSelector = 12;
constexpr uint16_t recallPresetCommand = 0x39c4, sleepCommand = 0xa0c2, gimbalSpeedCommand = 0x6484;
constexpr int maxSpeed = 200;  // Tenths of a degree per second.

class Session {
  Camera& camera;
  Controls ranges;
  uint16_t sequence = 0;
  bool hasStatus = false, canSlew = false, slewing = false;
  std::array<bool, 3> occupied{};
  static constexpr uint8_t modes[][2] = {{0, 0}, {2, 0}, {2, 1}, {2, 2}, {1, 0}};

  bool send(uint16_t command, const std::vector<uint8_t>& payload) {
    Packet frame{0xaa, 0x25};
    ++sequence;
    frame[2] = sequence & 255;
    frame[3] = sequence >> 8;
    frame[4] = 12;
    frame[8] = 0x0a;
    frame[9] = command & 0x3f;
    frame[10] = command & 255;
    frame[11] = command >> 8;
    checksum(frame.data(), 12, 6);
    frame[12] = static_cast<uint8_t>(payload.size());
    std::copy(payload.begin(), payload.end(), frame.begin() + 16);
    checksum(frame.data() + 12, 4 + frame[12], 2);
    return camera.extension(commandSelector, true, frame);
  }

  // Continuous gimbal movement until the next speed command; zero stops it.
  bool slew(int yaw, int pitch) {
    const float speeds[] = {0.0f, pitch / 10.0f, yaw / 10.0f};  // Roll, pitch (positive is down), yaw.
    std::vector<uint8_t> payload(sizeof(speeds));
    std::memcpy(payload.data(), speeds, sizeof(speeds));
    if (!send(gimbalSpeedCommand, payload)) return false;
    slewing = yaw || pitch;
    return true;
  }

  int setting(const std::string& input, const std::string& name) const {
    auto it = ranges.find(name);
    if (it == ranges.end()) throw std::runtime_error("Unsupported USB camera control.");
    const auto& range = it->second;
    const int value = number(input, range.min, range.max);
    if ((int64_t(value) - range.min) % range.step) throw std::runtime_error("Invalid camera step.");
    return value;
  }

public:
  explicit Session(Camera& device) : camera(device) { camera.open(); }

  // Never leave the motor running when the app disconnects or exits.
  ~Session() {
    try {
      if (slewing) slew(0, 0);
    } catch (const std::exception&) {
    }
  }

  std::string read() {
    ranges.clear();
    for (const auto& [name, range] : camera.controls()) {
      // An inactive or fixed control must not hide the other usable controls.
      if (range.step > 0 && range.step <= int64_t(range.max) - range.min &&
          range.value >= range.min && range.value <= range.max) ranges.emplace(name, range);
    }
    if (!ranges.count("pan") || !ranges.count("tilt")) {
      ranges.erase("pan");
      ranges.erase("tilt");
    }
    std::ostringstream out;
    out << "{\"controls\":{";
    bool first = true;
    for (const auto& [name, range] : ranges) {
      if (!first) out << ',';
      first = false;
      out << quotedText(name) << ":{\"min\":" << range.min << ",\"max\":" << range.max
          << ",\"step\":" << range.step << ",\"value\":" << range.value << '}';
    }
    out << '}';
    Packet status{}, slots{};
    hasStatus = camera.tiny2 && camera.extension(statusSelector, false, status);
    if (hasStatus) {
      int tracking = -1;
      for (int i = 0; i < 5; ++i) {
        if (modes[i][0] == status[24] && modes[i][1] == status[28]) tracking = i;
      }
      out << ",\"tracking\":" << tracking << ",\"hdr\":" << (status[6] ? "true" : "false");
      if (status[2] <= 1) out << ",\"asleep\":" << (status[2] ? "true" : "false");
    }
    canSlew = hasStatus && ranges.count("pan") && camera.livePosition();
    if (canSlew) out << ",\"speed\":true";
    if (ranges.empty() && !hasStatus) throw std::runtime_error("No USB controls available. Check the camera and permissions.");
    occupied.fill(false);
    if (camera.tiny2 && camera.extension(presetSelector, false, slots)) {
      if (slots[0] > 3) throw std::runtime_error("Invalid camera preset count.");
      out << ",\"presets\":[";
      for (int i = 1; i <= slots[0]; ++i) {
        const int slot = slots[i];
        if (slot > 2 || occupied[slot]) throw std::runtime_error("Invalid camera preset.");
        occupied[slot] = true;
        if (i > 1) out << ',';
        out << slot + 1;
      }
      out << ']';
    }
    out << '}';
    return out.str();
  }

  bool write(const std::string& action, const std::string& input, const std::string& tilt) {
    if (action == "speed") {
      const int yaw = number(input, -maxSpeed, maxSpeed);
      const int pitch = number(tilt, -maxSpeed, maxSpeed);
      return canSlew && slew(yaw, pitch);
    }
    if (action == "aim") {
      const int pan = setting(input, "pan");
      return camera.aim(pan, setting(tilt, "tilt"));
    }
    if (action == "zoom" || action == "focus" || action == "autoFocus" || action == "brightness")
      return camera.set(action, setting(input, action));
    if (action == "preset" && camera.tiny2) {
      const int index = number(input, 1, 3) - 1;
      if (!occupied[index]) return false;
      // Recall takes the zero-based slot and four little-endian 1.0 floats.
      std::vector<uint8_t> payload(20);
      payload[0] = static_cast<uint8_t>(index);
      for (int i = 4; i < 20; i += 4) {
        payload[i + 2] = 0x80;
        payload[i + 3] = 0x3f;
      }
      return send(recallPresetCommand, payload);
    }
    if (!hasStatus) return false;
    if (action == "sleep") return send(sleepCommand, {static_cast<uint8_t>(number(input, 0, 1)), 0, 0, 0});
    Packet data{};
    if (action == "tracking") {
      const auto& mode = modes[number(input, 0, 4)];
      data = {0x16, 2, mode[0], mode[1]};
    } else if (action == "hdr") {
      data = {1, 1, static_cast<uint8_t>(number(input, 0, 1))};
    } else return false;
    return camera.extension(statusSelector, true, data);
  }
};

int main() {
  try {
    Cameras cameras;
    std::unique_ptr<Session> session;
    std::string line;
    while (std::getline(std::cin, line)) {
      std::istringstream input(line);
      std::string action, value, tilt, extra;
      input >> action;
      if (action != "list" && action != "read") input >> value;
      if (action == "aim" || action == "speed") input >> tilt;
      if (input >> extra) throw std::runtime_error("Unexpected camera argument.");
      if (action == "list" && !session) {
        cameras = discover();
        std::cout << '[';
        for (size_t i = 0; i < cameras.size(); ++i) {
          if (i) std::cout << ',';
          std::cout << "{\"name\":" << quotedText(cameras[i]->name) << ",\"key\":" << quotedText(cameras[i]->key) << '}';
        }
        std::cout << ']' << std::endl;
      } else if (action == "open" && !session) {
        int index = number(value, 0, static_cast<int>(cameras.size()) - 1);
        session = std::make_unique<Session>(*cameras[index]);
        std::cout << session->read() << std::endl;
      } else if (!session) {
        throw std::runtime_error("Select a connected OBSBOT camera.");
      } else if (action == "read") {
        std::cout << session->read() << std::endl;
      } else if (session->write(action, value, tilt)) {
        std::cout << "true" << std::endl;
      } else {
        throw std::runtime_error("Camera rejected the USB command. Check the connection.");
      }
    }
  } catch (const std::exception& error) {
    std::cout << "{\"error\":" << quotedText(error.what()) << '}' << std::endl;
    return 1;
  }
}
