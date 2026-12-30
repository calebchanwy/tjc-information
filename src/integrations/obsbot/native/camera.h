#pragma once

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdint>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

struct Range {
  int min, max, step, value;
};

using Controls = std::map<std::string, Range>;
using Packet = std::array<uint8_t, 60>;

// USB IDs and UVC extension unit of the OBSBOT Tiny 2 family.
constexpr unsigned obsbotVendor = 0x3564, tiny2Product = 0xfef8, tiny2LiteProduct = 0xfef9;
constexpr uint8_t extensionUnit = 2;

inline bool isTiny2(unsigned vendor, unsigned product) {
  return vendor == obsbotVendor && (product == tiny2Product || product == tiny2LiteProduct);
}

inline bool isObsbot(unsigned vendor, unsigned product, std::string name) {
  if (isTiny2(vendor, product)) return true;
  std::transform(name.begin(), name.end(), name.begin(), [](unsigned char c) { return std::tolower(c); });
  return name.find("obsbot") != std::string::npos && name.find("virtual") == std::string::npos;
}

struct Camera {
  const std::string name, key;
  const bool tiny2;

  Camera(unsigned vendor, unsigned product, const std::string& label, const std::string& location)
    : name(label.empty() ? (product == tiny2LiteProduct ? "OBSBOT Tiny 2 Lite" : "OBSBOT Tiny 2") : label),
      key(std::to_string(vendor) + ":" + std::to_string(product) + ":" + location),
      tiny2(isTiny2(vendor, product)) {}
  virtual ~Camera() = default;
  virtual void open() = 0;
  // Whether pan/tilt readback follows movement this app did not set as an absolute position.
  virtual bool livePosition() const { return true; }
  virtual Controls controls() = 0;
  virtual bool set(const std::string& control, int value) = 0;
  virtual bool aim(int pan, int tilt) {
    return set("pan", pan) && set("tilt", tilt);
  }
  virtual bool extension(uint8_t selector, bool write, Packet& data) = 0;
};

using Cameras = std::vector<std::unique_ptr<Camera>>;
Cameras discover();
