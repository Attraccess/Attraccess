#pragma once

// The Touch P4's radio: the ESP32-C5 over esp-hosted (SDIO). Wi-Fi and Bluetooth may be used only once it is Ready.

#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include <cstdint>
#include <functional>

#include "esp_err.h"

namespace board::radio
{
    enum class State : uint8_t
    {
        Starting,
        // The link to the C5 is up (with the embedded image, or the old one after three failed updates).
        Ready,
        // The C5 did not answer: no Wi-Fi and no Bluetooth until the next restart.
        Failed,
    };

    // Brings the link up in a task of its own, updating the C5 first when it runs another build than the embedded
    // one. `updating(true)` is called before an update (it may end in a restart), false when one failed.
    void start(std::function<void(bool)> updating);
    State state();

    // "" while the C5 has not answered.
    const char *c5Version();
    const char *embeddedVersion();

    // The EU rules (country, channels), after esp_wifi_init() and before esp_wifi_start(). false: do not start.
    bool applyWifiPolicy();
    // Transmit power cap and protocols, after esp_wifi_start(). false: stop Wi-Fi again.
    bool applyWifiLimits();

    // NimBLE's controller on the C5: before nimble_port_init() and after nimble_port_deinit().
    esp_err_t bluetoothUp();
    void bluetoothDown();
}

#endif
