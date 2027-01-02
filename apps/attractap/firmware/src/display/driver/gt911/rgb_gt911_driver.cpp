#include "rgb_gt911_driver.hpp"
#include "../../../platform.hpp"
#include "../../../utils.hpp"

#include "sdkconfig.h"
#include "esp_lcd_panel_rgb.h"
#include "esp_lcd_panel_vendor.h"
#include "esp_lcd_panel_io_additions.h"
#include "esp_lcd_st7701.h"

#include "panel_board.hpp"

#ifdef HAS_IO_EXPANDER
#include "../../../ioexpander/ioexpander.hpp"
#endif

#ifdef HAS_IO_EXPANDER
RgbGt911Driver::RgbGt911Driver(Logger &logger, IOExpander *ioExpander)
    : logger(logger), ioExpander(ioExpander) {}
#else
RgbGt911Driver::RgbGt911Driver(Logger &logger) : logger(logger) {}
#endif

void RgbGt911Driver::flush(const lv_area_t *area, uint8_t *px_map)
{
    if (!initialized || !panel)
    {
        return;
    }

    esp_lcd_panel_draw_bitmap(panel, area->x1, area->y1, area->x2 + 1, area->y2 + 1, px_map);
}

const uint8_t *RgbGt911Driver::frameBuffer()
{
    if (!initialized || !panel)
    {
        return nullptr;
    }
    // Flushes copy LVGL's draw buffer into this single PSRAM framebuffer.
    void *fb = nullptr;
    if (esp_lcd_rgb_panel_get_frame_buffer(panel, 1, &fb) != ESP_OK)
    {
        return nullptr;
    }
    return static_cast<const uint8_t *>(fb);
}

bool RgbGt911Driver::readTouch(TouchPoint &point)
{
    point.pressed = false;

    if (!initialized || !touchInitialized)
    {
        return false;
    }

    int16_t rawX = 0;
    int16_t rawY = 0;
    int touched = 0;
    bool stale = false;
    {
        // One GT911 point read = one atomic conversation on the shared bus, so
        // it can never interleave with a PN532 exchange on the main loop
        // (ATT-554 crash: interleaved transactions wedged the I2C driver).
        // NOTE: we already hold lv_lock here (LVGL indev read) — I2CBusGuard is
        // a leaf lock, NFC code never takes lv_lock while holding it.
        I2CBusGuard busGuard;
        touched = touch.getPoint(rawX, rawY, stale);
    }

    if (touched <= 0)
    {
        // The GT911 scans every 5-15 ms while LVGL polls touch every 10 ms
        // (indev read timer, Display::setup()); a poll can land before the controller has a
        // fresh sample. Treating that as "finger lifted" splits one press into
        // several press/release pairs — each pair is a CLICKED event, so
        // switches toggled right back and taps got swallowed (ATT-541). Hold
        // the last known press through stale polls; a real release is a fresh
        // empty sample and is still reported immediately. The hold window is
        // capped so a wedged controller/bus cannot leave a press stuck.
        if (stale && lastTouchPressed && (millis() - lastFreshSampleMs) <= TOUCH_STALE_HOLD_MS)
        {
            point = lastTouchPoint;
            point.pressed = true;
            return true;
        }
        if (!stale)
        {
            lastFreshSampleMs = millis();
        }
        lastTouchPressed = false;
        return false;
    }

    lastFreshSampleMs = millis();

    logger.debugf("Touch detected: touched=%d, x=%d, y=%d", touched, rawX, rawY);

    // The 180° flip lives in the panel init sequence (no software rotation), so
    // the GT911 still reports coordinates in the unflipped orientation: mirror
    // both axes to match what is on screen.
#if PANEL_ROTATE_180
    point.x = (int16_t)(screenWidth - 1) - rawX;
    point.y = (int16_t)(screenHeight - 1) - rawY;
#else
    point.x = rawX;
    point.y = rawY;
#endif
    point.pressed = true;

    lastTouchPoint = point;
    lastTouchPressed = true;
    return true;
}

#ifdef HAS_IO_EXPANDER
#include "../../../ioexpander/ioexpander.hpp"
#endif

bool RgbGt911Driver::begin()
{
    logger.infof("RgbGt911Driver::begin() starting at t=%lu ms", static_cast<unsigned long>(millis()));

    // === TOUCH INIT FIRST (before display, matching Waveshare V4 demo) ===
    // The GT911 is an I2C device independent of the display hardware.
    // Waveshare's official demo initializes touch BEFORE the panel.
    // Initializing after panel init causes GT911 to stop reporting touches,
    // likely because the ESP32 RGB LCD peripheral setup affects I2C bus state.
    delay(100); // Allow GT911 to settle after power-on (matches Waveshare)

#ifdef HAS_IO_EXPANDER
    if (ioExpander)
    {
        logger.info("Resetting touch panel via IO expander...");
        ioExpander->resetTouchPanel(); // Pulse TP_RST: LOW 20ms → HIGH 50ms
        logger.info("Touch panel reset complete");
    }
    else
    {
        logger.info("No IO expander — skipping touch panel reset");
    }
#endif

#ifdef ATTRACTAP_BOARD_TOUCH_P4
    PanelBoard::resetTouch();
#endif

    logger.infof("Probing GT911 at 0x%02X/0x%02X (SDA=%d, SCL=%d)...",
                 Gt911Touch::ADDR_PRIMARY, Gt911Touch::ADDR_SECONDARY,
                 PIN_TOUCH_I2C_SDA, PIN_TOUCH_I2C_SCL);
    bool touchFound = false;
    {
        // Keep the whole GT911 probe/init atomic on the shared bus (ATT-554).
        I2CBusGuard busGuard;
        touchFound = touch.begin();
    }

    if (touchFound)
    {
        logger.infof("GT911 touch init SUCCESS at t=%lu ms", static_cast<unsigned long>(millis()));
        touchInitialized = true;
    }
    else
    {
        logger.error("GT911 not found at either address — display will work without touch");
    }

    // === DISPLAY INIT SECOND ===
    logger.infof("Initializing ST7701 RGB display at t=%lu ms...", static_cast<unsigned long>(millis()));

    // Panel init commands go over bit-banged 3-wire SPI (the old Arduino_SWSPI bus).
#ifdef ATTRACTAP_BOARD_TOUCH_P4
    PanelBoard::resetPanel();
#endif
    spi_line_config_t lineConfig = {};
    PanelBoard::initLines(lineConfig);

    esp_lcd_panel_io_3wire_spi_config_t ioConfig = ST7701_PANEL_IO_3WIRE_SPI_CONFIG(lineConfig, 0);
    esp_err_t err = esp_lcd_new_panel_io_3wire_spi(&ioConfig, &panelIo);
    if (err != ESP_OK)
    {
        logger.errorf("3-wire SPI panel IO init failed: %s", esp_err_to_name(err));
#ifndef ATTRACTAP_BOARD_TOUCH_P4
        return false;
#endif
    }

    // RGB dot-clock config: 12 MHz pclk (octal PSRAM), single framebuffer in
    // PSRAM fed through bounce buffers, 16-bit bus, little-endian B/G/R lane order.
    esp_lcd_rgb_panel_config_t rgbConfig = {};
    rgbConfig.clk_src = LCD_CLK_SRC_DEFAULT;
    rgbConfig.timings.pclk_hz = 12 * 1000 * 1000;
    rgbConfig.timings.h_res = 480;
    rgbConfig.timings.v_res = 480;
    rgbConfig.timings.hsync_front_porch = 10;
    rgbConfig.timings.hsync_pulse_width = 8;
    rgbConfig.timings.hsync_back_porch = 50;
    rgbConfig.timings.vsync_front_porch = 10;
    rgbConfig.timings.vsync_pulse_width = 8;
    rgbConfig.timings.vsync_back_porch = 20;
    rgbConfig.timings.flags.hsync_idle_low = 0;  // polarity 1
    rgbConfig.timings.flags.vsync_idle_low = 0;  // polarity 1
    rgbConfig.timings.flags.de_idle_high = 0;
    rgbConfig.timings.flags.pclk_active_neg = 0;
    rgbConfig.timings.flags.pclk_idle_high = 0;
    rgbConfig.data_width = 16;
    rgbConfig.in_color_format = LCD_COLOR_FMT_RGB565;
    rgbConfig.out_color_format = LCD_COLOR_FMT_RGB565;
    rgbConfig.num_fbs = 1;
    // DMA reads of the framebuffer straight from PSRAM underrun the panel (the
    // picture shakes sideways): PSRAM shares the SPI bus with flash, so every
    // flash read, write or erase (NVS, OTA) stalls them, and with flash
    // encryption all of PSRAM is encrypted too (ATT-1166). Bounce buffers in
    // internal RAM, refilled by the CPU through the cache, keep it steady; with
    // CONFIG_SPIRAM_XIP_FROM_PSRAM the cache stays on during flash writes, so
    // the refills keep running. Continuous NVS writes on a Touch V2 garbled 6 of
    // 6 camera frames without either, 5 of 7 with XIP alone, 0 of 7 with both.
    // Each refill covers BOUNCE_ROWS rows. Photographing a Touch V2 after bursts of screen changes:
    // 10 rows left dash artifacts after about 40 % of the bursts, 12 rows after
    // all, 15, 16 and 20 rows after none (20 of 20 clean). IDF allocates two bounce buffers in internal DMA RAM, so
    // 16 rows cost 2 x 16 x 480 x 2 B = 30 KB (11.5 KB more than 10 rows) of
    // the internal heap that TLS also needs.
    constexpr int BOUNCE_ROWS = 16;
    // esp_lcd only accepts a framebuffer that is a whole number of bounce buffers.
    static_assert(480 % BOUNCE_ROWS == 0, "the 480-row framebuffer must be a multiple of the bounce buffer");
    rgbConfig.bounce_buffer_size_px = BOUNCE_ROWS * 480;
    rgbConfig.dma_burst_size = 64;
    rgbConfig.hsync_gpio_num = (gpio_num_t)PanelBoard::HSYNC;
    rgbConfig.vsync_gpio_num = (gpio_num_t)PanelBoard::VSYNC;
    rgbConfig.de_gpio_num = (gpio_num_t)PanelBoard::DE;
    rgbConfig.pclk_gpio_num = (gpio_num_t)PanelBoard::PCLK;
    rgbConfig.disp_gpio_num = (gpio_num_t)-1;
    // Little-endian lane order (data[0..4]=B0..B4, [5..10]=G0..G5, [11..15]=R0..R4)
    for (int i = 0; i < 16; i++)
    {
        rgbConfig.data_gpio_nums[i] = (gpio_num_t)PanelBoard::DATA[i];
    }
    rgbConfig.flags.disp_active_low = 1;
    rgbConfig.flags.fb_in_psram = 1;

    st7701_vendor_config_t vendorConfig = {};
    vendorConfig.init_cmds = PanelBoard::initCommands();
    vendorConfig.init_cmds_size = PanelBoard::INIT_COMMAND_COUNT;
    vendorConfig.rgb_config = &rgbConfig;
    vendorConfig.flags.use_mipi_interface = 0;
    vendorConfig.flags.mirror_by_cmd = 0;
    vendorConfig.flags.auto_del_panel_io = 0;

    esp_lcd_panel_dev_config_t panelConfig = {};
    panelConfig.reset_gpio_num = (gpio_num_t)-1;
    panelConfig.rgb_ele_order = LCD_RGB_ELEMENT_ORDER_RGB;
    panelConfig.bits_per_pixel = 16;
    panelConfig.vendor_config = &vendorConfig;

    err = panelIo ? esp_lcd_new_panel_st7701(panelIo, &panelConfig, &panel) : ESP_ERR_INVALID_STATE;
    if (err == ESP_OK)
    {
        err = esp_lcd_panel_reset(panel);
    }
    if (err == ESP_OK)
    {
        err = esp_lcd_panel_init(panel); // sends the init table, then starts RGB refresh
    }
    if (err != ESP_OK)
    {
        logger.errorf("ST7701 panel init failed: %s", esp_err_to_name(err));
#ifdef ATTRACTAP_BOARD_TOUCH_P4
        // The init SPI hangs on the expander. Without it the panel stays dark, but the reader goes on.
        if (panel) esp_lcd_panel_del(panel);
        panel = nullptr;
        if (esp_lcd_new_rgb_panel(&rgbConfig, &panel) != ESP_OK || esp_lcd_panel_init(panel) != ESP_OK)
            return false;
#else
        return false;
#endif
    }

    screenWidth = 480;
    screenHeight = 480;

    logger.infof("Display init DONE at t=%lu ms: %ux%u",
                 static_cast<unsigned long>(millis()), (unsigned)screenWidth, (unsigned)screenHeight);

    initialized = true;
    return true;
}
