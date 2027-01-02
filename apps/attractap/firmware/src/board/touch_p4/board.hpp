#pragma once

// The Touch P4 board: pins at boot, power and heat limits, backlight and buzzer.

#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include <cstdint>
#include <functional>

#include "logic/power_limits.hpp"

namespace board
{
    using TouchP4::Limits;
    using TouchP4::PowerSource;

    // First thing in app_main: buzzer silent, LED data and backlight low, unused pins, the PN532 out of reset.
    void earlyInit();
    // After the I2C buses are up: the expander, then the task that polls the supply and the chip temperature.
    void start();

    PowerSource powerSource();
    Limits limits();
    // Last chip temperature in degrees Celsius; false while the sensor gave none.
    bool chipTemperature(float &celsius);

    void setBacklight(bool on);

    // PN532 reset pulse (RSTPD_N), then wait until it listens.
    void resetNfc();

    // The Ethernet PHY does not answer (the wifi assembly): Wi-Fi at once and its pins are unused.
    void markPhyMissing();
    bool phyMissing();
    void markPhyFound();
    bool phyFound();

    namespace buzzer
    {
        // The NFC front end: `fieldOff` returns false while a card exchange needs the field.
        void setFieldGate(std::function<bool()> fieldOff, std::function<void()> fieldBack);
        // Waits up to `waitMs` for the field to be off. false: no beep (card exchange, or no supply for it).
        bool acquire(uint32_t waitMs);
        void on();
        void off();
        void release();
    }
}

#endif
