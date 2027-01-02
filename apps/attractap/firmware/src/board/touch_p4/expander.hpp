#pragma once

// The Touch P4's TCA9554 IO expander: the panel's 3-wire init SPI and reset, the Ethernet PHY's reset and the three
// inputs DC present, on the dock and PoE present. Nothing on it drives the backlight or the buzzer.

#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include <cstdint>

#include "esp_io_expander.h"

namespace board
{
    constexpr uint8_t EXPANDER_ADDRESS = 0x20;
    constexpr uint8_t EXP_LCD_CS = 0;
    constexpr uint8_t EXP_LCD_SCK = 1;
    constexpr uint8_t EXP_LCD_SDA = 2;
    constexpr uint8_t EXP_LCD_RST = 3;
    constexpr uint8_t EXP_ETH_RST_N = 4;
    constexpr uint8_t EXP_DC_PRESENT = 5;
    constexpr uint8_t EXP_DOCK_N = 6;
    constexpr uint8_t EXP_POE_PRESENT = 7;

    namespace expander
    {
        // Sets the outputs (panel and PHY held in reset), then switches the pins to output. false: no expander.
        bool begin();
        bool set(uint8_t pin, bool high);
        bool readInputs(uint8_t &value);
        // The same chip as an esp_io_expander, for esp_lcd_panel_io_additions.
        esp_io_expander_handle_t handle();
    }
}

#endif
