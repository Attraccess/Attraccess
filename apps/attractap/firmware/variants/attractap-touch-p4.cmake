# Attractap Touch P4 (apps/attractap/hardware/touch-p4, revision A): ESP32-P4 with an ESP32-C5 radio chip (Wi-Fi and
# Bluetooth over SDIO, esp-hosted), ST7701 480x480 RGB panel, GT911 touch, TCA9554 expander, PN532 on a bus of its
# own, 16 SK6812 LEDs, buzzer, and Ethernet (IP101) on the `lan` assembly. One image for both assemblies.
#
# Built, not offered: build_firmwares.py lists it in UNRELEASED_VARIANTS. No board exists yet, so none of it has run on
# hardware. The pins are the board's (P4_GPIO in the hardware folder); tools/test_touch_p4_pins.py compares them.
set(ATTRACTAP_IDF_TARGET "esp32p4")
set(ATTRACTAP_FIRMWARE_NAME "attractap_touch_p4")
set(ATTRACTAP_FIRMWARE_FRIENDLY_NAME "Attractap Touch P4")
set(ATTRACTAP_FIRMWARE_VARIANT "wifi_lan")
set(ATTRACTAP_FIRMWARE_VARIANT_FRIENDLY_NAME "WiFi,Ethernet")
set(ATTRACTAP_BT_SETUP_NAME_PREFIX "Attractap Touch")
set(ATTRACTAP_SECURE_PROFILE_HARDWARE_TESTED "false")
set(ATTRACTAP_SECURE_PROFILE_BUILD "false")

set(ATTRACTAP_DEFINES
    FIRMWARE_NAME="${ATTRACTAP_FIRMWARE_NAME}"
    FIRMWARE_FRIENDLY_NAME="${ATTRACTAP_FIRMWARE_FRIENDLY_NAME}"
    FIRMWARE_VARIANT="${ATTRACTAP_FIRMWARE_VARIANT}"
    FIRMWARE_VARIANT_FRIENDLY_NAME="${ATTRACTAP_FIRMWARE_VARIANT_FRIENDLY_NAME}"

    LOGGER_LEVEL_NUM=3

    BT_SETUP_NAME_PREFIX="${ATTRACTAP_BT_SETUP_NAME_PREFIX}"

    ATTRACTAP_BOARD_TOUCH_P4=1

    # I2C0: touch, IO expander, sensors. I2C1: the PN532 alone.
    PIN_I2C0_SCL=1
    PIN_I2C0_SDA=2
    PIN_NFC_I2C_SDA=51
    PIN_NFC_I2C_SCL=52
    PIN_NFC_IRQ=49
    PIN_NFC_RST=50
    PIN_TOUCH_I2C_SDA=2
    PIN_TOUCH_I2C_SCL=1
    PIN_TOUCH_RST=0
    PIN_TOUCH_INT=3

    # Display: RGB bus, backlight PWM. The panel's init SPI and reset are on the IO expander.
    PIN_LCD_HSYNC=20
    PIN_LCD_VSYNC=21
    PIN_LCD_DE=22
    PIN_LCD_PCLK=23
    PIN_LCD_B0=19
    PIN_LCD_B1=18
    PIN_LCD_B2=17
    PIN_LCD_B3=16
    PIN_LCD_B4=15
    PIN_LCD_G0=14
    PIN_LCD_G1=13
    PIN_LCD_G2=12
    PIN_LCD_G3=11
    PIN_LCD_G4=10
    PIN_LCD_G5=9
    PIN_LCD_R0=8
    PIN_LCD_R1=7
    PIN_LCD_R2=6
    PIN_LCD_R3=5
    PIN_LCD_R4=4
    PIN_BACKLIGHT=26
    # Panel and touch turned by 180 degrees together (the ESP32-S3 readers are mounted that way). See bring-up.md.
    PANEL_ROTATE_180=0

    # Ethernet: internal EMAC, RMII, external 50 MHz clock from the PHY. The PHY's reset is on the IO expander.
    ETH_RMII_EMAC=1
    PIN_ETH_MDC=31
    PIN_ETH_MDIO=36
    PIN_ETH_REF_CLK=32
    PIN_ETH_CRS_DV=28
    PIN_ETH_RXD0=29
    PIN_ETH_RXD1=30
    PIN_ETH_TX_EN=33
    PIN_ETH_TXD0=34
    PIN_ETH_TXD1=35
    ETH_PHY_ADDR=1
    PIN_ETH_SPI_CS=-1
    PIN_W5500_INT=-1
    PIN_W5500_RESET=-1
    PIN_ETH_SPI_MOSI=-1
    PIN_ETH_SPI_MISO=-1
    PIN_ETH_SPI_SCK=-1

    # ESP32-C5: SDMMC slot 0 (fixed pins) and its enable line, set again in sdkconfig.defaults.esp32p4.
    PIN_C5_D0=39
    PIN_C5_D1=40
    PIN_C5_D2=41
    PIN_C5_D3=42
    PIN_C5_CLK=43
    PIN_C5_CMD=44
    PIN_C5_EN=45

    PIN_BUZZER=46
    BUZZER_PWM_HZ=2700
    PIN_WS2812_DATA=47
    WS2812_LED_COUNT=16

    # Wi-Fi transmit power cap in dBm (EU: 20 dBm EIRP at 2.4 GHz). The test lab's measurement sets the final value.
    ATTRACTAP_WIFI_MAX_TX_DBM=17
    # 1 = the station may use 802.11ax, 0 = b/g/n/ac only (some access points stall the link in ax mode).
    ATTRACTAP_WIFI_11AX=1

    HAS_LVGL_DISPLAY=1
    DISPLAY_DRIVER_GT911=1
    HAS_WS2812_LED=1
    USE_CIRCULAR_LED_RING=1
)
