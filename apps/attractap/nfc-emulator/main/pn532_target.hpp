#pragma once

#include "nfc_emulator/model.hpp"

#include "driver/gpio.h"
#include "driver/i2c_master.h"

namespace nfc_emulator {

class Pn532Target {
 public:
  enum class Activation { Activated, Pending, Failed };
  enum class Receive { Command, Pending, Ended };

  bool begin(gpio_num_t sda = GPIO_NUM_8, gpio_num_t scl = GPIO_NUM_9,
             gpio_num_t reset = GPIO_NUM_7);
  bool arm(const std::array<uint8_t, 4> &uid);
  // Pending: still waiting for a reader; TgInitAsTarget stays armed.
  Activation poll_activation(uint32_t timeout_ms);
  // Pending: no command within timeout_ms; TgGetData stays issued for the next poll.
  Receive poll_command(Bytes &apdu, uint32_t timeout_ms);
  bool respond(const Bytes &response);
  void deactivate();
  bool active() const { return active_; }

 private:
  bool command(uint8_t command, const Bytes &payload, Bytes &response,
               uint32_t timeout_ms = 1000);
  bool begin_command(uint8_t command, const Bytes &payload);
  bool configure();
  bool open_bus();
  void recover_bus();
  bool write_frame(uint8_t command, const Bytes &payload);
  bool read_frame(Bytes &response, uint32_t timeout_ms);
  bool ready(uint32_t timeout_ms);
  Bytes first_command_;
  bool active_ = false;
  bool armed_ = false;
  bool receiving_ = false;
  gpio_num_t reset_pin_ = GPIO_NUM_NC;
  gpio_num_t sda_ = GPIO_NUM_NC;
  gpio_num_t scl_ = GPIO_NUM_NC;
  i2c_master_bus_handle_t bus_ = nullptr;
  i2c_master_dev_handle_t device_ = nullptr;
};

}  // namespace nfc_emulator
