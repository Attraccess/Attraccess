#!/usr/bin/env python3
"""The Touch P4 firmware variant uses the pins of the board: P4_GPIO in apps/attractap/hardware/touch-p4 is the source
of truth, variants/attractap-touch-p4.cmake and sdkconfig.defaults.esp32p4 have to agree with it."""

import ast
import os
import re
import unittest

FIRMWARE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CIRCUIT = os.path.join(FIRMWARE_DIR, "..", "hardware", "touch-p4", "scripts", "bootstrap", "circuit_core.py")

# Variant define -> net on the board.
NETS = {
    "PIN_I2C0_SCL": "I2C0_SCL", "PIN_I2C0_SDA": "I2C0_SDA",
    "PIN_TOUCH_I2C_SCL": "I2C0_SCL", "PIN_TOUCH_I2C_SDA": "I2C0_SDA",
    "PIN_TOUCH_RST": "TP_RST", "PIN_TOUCH_INT": "TP_INT",
    "PIN_NFC_I2C_SDA": "NFC_SDA", "PIN_NFC_I2C_SCL": "NFC_SCL", "PIN_NFC_IRQ": "NFC_IRQ", "PIN_NFC_RST": "NFC_RST",
    "PIN_LCD_HSYNC": "LCD_HSYNC_M", "PIN_LCD_VSYNC": "LCD_VSYNC_M", "PIN_LCD_DE": "LCD_DE_M",
    "PIN_LCD_PCLK": "LCD_PCLK_M",
    # RGB565: the panel's lowest red and blue bits are not driven, so B0..B4 are its B1..B5 (R alike).
    **{f"PIN_LCD_B{i}": f"LCD_B{i + 1}_M" for i in range(5)},
    **{f"PIN_LCD_G{i}": f"LCD_G{i}_M" for i in range(6)},
    **{f"PIN_LCD_R{i}": f"LCD_R{i + 1}_M" for i in range(5)},
    "PIN_BACKLIGHT": "BL_PWM",
    "PIN_ETH_MDC": "ETH_MDC", "PIN_ETH_MDIO": "ETH_MDIO", "PIN_ETH_REF_CLK": "RMII_REF_CLK",
    "PIN_ETH_CRS_DV": "RMII_CRS_DV", "PIN_ETH_RXD0": "RMII_RXD0", "PIN_ETH_RXD1": "RMII_RXD1",
    "PIN_ETH_TX_EN": "RMII_TX_EN", "PIN_ETH_TXD0": "RMII_TXD0", "PIN_ETH_TXD1": "RMII_TXD1",
    **{f"PIN_C5_D{i}": f"SDIO_D{i}" for i in range(4)},
    "PIN_C5_CLK": "SDIO_CLK_M", "PIN_C5_CMD": "SDIO_CMD", "PIN_C5_EN": "C5_EN_M",
    "PIN_BUZZER": "BUZZER", "PIN_WS2812_DATA": "LED_DATA",
}
# Not a wire on this board (the other variants' SPI Ethernet).
UNUSED = {"PIN_ETH_SPI_CS", "PIN_W5500_INT", "PIN_W5500_RESET", "PIN_ETH_SPI_MOSI", "PIN_ETH_SPI_MISO",
          "PIN_ETH_SPI_SCK"}


def read(*path):
    with open(os.path.join(FIRMWARE_DIR, *path)) as f:
        return f.read()


def board_pins():
    with open(CIRCUIT) as f:
        tree = ast.parse(f.read())
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "P4_GPIO":
            return {net: pin for pin, net in ast.literal_eval(node.value).items()}
    raise AssertionError("P4_GPIO not found")


def variant_pins():
    code = re.sub(r"#[^\n]*", "", read("variants", "attractap-touch-p4.cmake"))
    return {name: int(value) for name, value in re.findall(r"^\s*(PIN_\w+)=(-?\d+)\s*$", code, re.MULTILINE)}


class TouchP4Pins(unittest.TestCase):
    def test_every_variant_pin_is_the_boards(self):
        board = board_pins()
        pins = variant_pins()
        self.assertEqual(set(pins) - UNUSED, set(NETS))
        for name, net in NETS.items():
            self.assertEqual(pins[name], board[net], f"{name} ({net})")
        for name in UNUSED:
            self.assertEqual(pins[name], -1, name)

    def test_radio_link_settings(self):
        config = read("sdkconfig.defaults.esp32p4")
        self.assertIn(f"CONFIG_ESP_HOSTED_HOST_RESET_GPIO={board_pins()['C5_EN_M']}\n", config)

    def test_unused_pins_never_include_the_radio_link(self):
        # Rule 27: GPIO39 to 45 go to the ESP32-C5 on every assembly and must never be treated as unused.
        source = read("src", "board", "touch_p4", "board.cpp")
        pulled = [int(n) for n in re.search(r"for \(int pin : \{([\d, ]+)\}\) inputPullDown", source)[1].split(",")]
        self.assertEqual(pulled, [27, 48, 53, 54])
        self.assertFalse(set(pulled) & set(board_pins().values()))
        # The only range pulled down later: the RMII lines of a missing PHY.
        self.assertIn("for (int pin = PIN_ETH_CRS_DV; pin <= PIN_ETH_TX_EN; pin++) inputPullDown(pin);", source)
        pins = variant_pins()
        self.assertEqual((pins["PIN_ETH_CRS_DV"], pins["PIN_ETH_TX_EN"]), (28, 33))
        self.assertEqual(source.count("inputPullDown("), 3)


if __name__ == "__main__":
    unittest.main()
