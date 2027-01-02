#pragma once

// What differs between the boards around the same ST7701 panel and GT911: pins, how the init SPI is reached,
// resets and which way up the panel is mounted. Values without a variant define are the ESP32-S3 Touch board's.

#include <cstring>

#include "driver/gpio.h"
#include "esp_lcd_panel_io_additions.h"
#include "esp_lcd_st7701.h"

#include "../../../platform.hpp"
#include "st7701_flip180_commands.hpp"
#ifdef ATTRACTAP_BOARD_TOUCH_P4
#include "../../../board/touch_p4/expander.hpp"
#endif

// One setting turns the picture and the touch coordinates together.
#ifndef PANEL_ROTATE_180
#define PANEL_ROTATE_180 1
#endif

namespace PanelBoard
{
#ifdef ATTRACTAP_BOARD_TOUCH_P4
    constexpr int HSYNC = PIN_LCD_HSYNC, VSYNC = PIN_LCD_VSYNC, DE = PIN_LCD_DE, PCLK = PIN_LCD_PCLK;
    constexpr int DATA[16] = {PIN_LCD_B0, PIN_LCD_B1, PIN_LCD_B2, PIN_LCD_B3, PIN_LCD_B4,
                              PIN_LCD_G0, PIN_LCD_G1, PIN_LCD_G2, PIN_LCD_G3, PIN_LCD_G4, PIN_LCD_G5,
                              PIN_LCD_R0, PIN_LCD_R1, PIN_LCD_R2, PIN_LCD_R3, PIN_LCD_R4};

    // The panel's init SPI is on the expander (P0 to P2).
    inline void initLines(spi_line_config_t &lines)
    {
        lines.cs_io_type = IO_TYPE_EXPANDER;
        lines.cs_expander_pin = IO_EXPANDER_PIN_NUM_0;
        lines.scl_io_type = IO_TYPE_EXPANDER;
        lines.scl_expander_pin = IO_EXPANDER_PIN_NUM_1;
        lines.sda_io_type = IO_TYPE_EXPANDER;
        lines.sda_expander_pin = IO_EXPANDER_PIN_NUM_2;
        lines.io_expander = board::expander::handle();
    }

    inline void resetPanel()
    {
        board::expander::set(board::EXP_LCD_RST, false);
        delay(20);
        board::expander::set(board::EXP_LCD_RST, true);
        delay(120);
    }

    // INT low while RST rises selects address 0x5D (GT911 datasheet).
    inline void resetTouch()
    {
        const auto rst = static_cast<gpio_num_t>(PIN_TOUCH_RST);
        const auto irq = static_cast<gpio_num_t>(PIN_TOUCH_INT);
        gpio_set_direction(irq, GPIO_MODE_OUTPUT);
        gpio_set_level(irq, 0);
        gpio_set_direction(rst, GPIO_MODE_OUTPUT);
        gpio_set_level(rst, 0);
        delay(10);
        gpio_set_level(rst, 1);
        delay(10);
        gpio_set_direction(irq, GPIO_MODE_INPUT);
        delay(50);
    }
#else
    constexpr int HSYNC = 38, VSYNC = 39, DE = 40, PCLK = 41;
    constexpr int DATA[16] = {5, 45, 48, 47, 21,      // B0..B4
                              14, 13, 12, 11, 10, 9,  // G0..G5
                              46, 3, 8, 18, 17};      // R0..R4

    // Bit-banged on dedicated GPIOs.
    inline void initLines(spi_line_config_t &lines)
    {
        lines.cs_io_type = IO_TYPE_GPIO;
        lines.cs_gpio_num = 42;
        lines.scl_io_type = IO_TYPE_GPIO;
        lines.scl_gpio_num = 2;
        lines.sda_io_type = IO_TYPE_GPIO;
        lines.sda_gpio_num = 1;
        lines.io_expander = nullptr;
    }
#endif

    constexpr size_t INIT_COMMAND_COUNT = sizeof(st7701_type1_flip180_init_cmds) / sizeof(st7701_lcd_init_cmd_t);

    inline const st7701_lcd_init_cmd_t *initCommands()
    {
#if PANEL_ROTATE_180
        return st7701_type1_flip180_init_cmds;
#else
        // The same table with the two mirror registers (0xC7, 0x36) cleared.
        static st7701_lcd_init_cmd_t commands[INIT_COMMAND_COUNT];
        static const uint8_t unmirrored = 0x00;
        std::memcpy(commands, st7701_type1_flip180_init_cmds, sizeof(commands));
        for (auto &command : commands)
        {
            if (command.cmd == 0xC7 || command.cmd == 0x36) command.data = &unmirrored;
        }
        return commands;
#endif
    }
}
