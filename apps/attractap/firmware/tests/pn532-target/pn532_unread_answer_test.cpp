// Regression: writing to a PN532 that holds an unread ACK or answer makes it pull SCL low until the
// reader loses power. Every command must therefore read what is left first. Runs the real driver.cpp
// and discovery.cpp against a PN532 on a fake bus that jams the way the chip does.
#include "pn532/internal.hpp"
#include <algorithm>
#include <cstdio>
#include <deque>
#include <vector>
namespace FakePn532 {
using Frame = std::vector<uint8_t>;
static const Frame ACK = {0, 0, 0xFF, 0, 0xFF, 0};
static std::deque<Frame> pending; static bool jammed = false; static bool answers = true; static int commands = 0;
bool write(const uint8_t *data, size_t) {
  if (jammed || !pending.empty()) { jammed = true; return false; }
  ++commands;
  pending.push_back(ACK);
  // The answer's code is the command's plus one; card polling without a card in the field never answers.
  if (answers && data[6] != PN532_COMMAND_INLISTPASSIVETARGET)
    pending.push_back({0, 0, 0xFF, 2, 0xFE, 0xD5, static_cast<uint8_t>(data[6] + 1), 0, 0});
  return true;
}
bool read(uint8_t *data, size_t length) {
  if (jammed) return false;
  std::fill(data, data + length, 0);
  if (pending.empty()) return true; // status byte 0: not ready
  data[0] = PN532_I2C_READY;
  if (length == 1) return true;     // a status read leaves the frame in place
  std::copy_n(pending.front().begin(), std::min(length - 1, pending.front().size()), data + 1);
  pending.pop_front();
  return true;
}
}
static int failed(const char *what) { std::puts(what); return 1; }

int main() {
  Adafruit_PN532 pn(0x24);
  uint8_t uid[7]; uint8_t len = 0;
  // Reset between a poll command and its ACK: the next boot finds that ACK.
  FakePn532::pending = {FakePn532::ACK};
  if (!pn.begin() || FakePn532::jammed) return failed("an ACK left by a reset jammed the bus");
  if (!pn.SAMConfig()) return failed("SAMConfig failed after an unread ACK");
  // Reset after the ACK and before the answer was read, or with both unread.
  FakePn532::pending = {{0, 0, 0xFF, 2, 0xFE, 0xD5, 0x4B, 0, 0}};
  if (!pn.SAMConfig() || FakePn532::jammed) return failed("an answer left by a reset jammed the bus");
  FakePn532::pending = {FakePn532::ACK, {0, 0, 0xFF, 2, 0xFE, 0xD5, 0x4B, 0, 0}};
  if (!pn.SAMConfig() || FakePn532::jammed) return failed("an unread ACK and answer jammed the bus");
  // Without a reset: a command whose answer the driver does not read, and an answer that came after the timeout.
  if (!pn.setPassiveActivationRetries(0xFF) || !pn.SAMConfig()) return failed("an answer the driver skips jammed the bus");
  pn.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &len, 30);
  FakePn532::pending.push_back({0, 0, 0xFF, 2, 0xFE, 0xD5, 0x4B, 0, 0});
  if (!pn.SAMConfig() || FakePn532::jammed) return failed("an answer after the timeout jammed the bus");
  return 0;
}
