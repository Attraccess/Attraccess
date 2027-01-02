#include "display.hpp"
#include "shared/powerOff/powerOffButton.hpp"
#include "theme.hpp"
#include "i18n.hpp"
#include <vector>
#include <string>
#include <functional>

#include "../utils.hpp"
#include "../platform.hpp"
#ifdef ATTRACTAP_BOARD_TOUCH_P4
#include "../board/touch_p4/board.hpp"
#endif
#ifndef ATTRACTAP_HOST
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

#ifdef HAS_IO_EXPANDER
#include "../ioexpander/ioexpander.hpp"
#endif

#if defined(DISPLAY_DRIVER_GT911)
#include "driver/gt911/rgb_gt911_driver.hpp"
#endif

// display.cpp is the composition root: it owns the shared static state, brings
// up the driver + LVGL, and drives the main loop. The behaviour-bearing
// collaborators live in sibling translation units:
//   display_router.cpp  - screen routing (transitionToScreen)
//   display_input.cpp   - flush + touch input dispatch
//   display_transient.cpp - status/confirm screens shown over another screen
//   display_overlay.cpp - persistent device-info overlay

static std::string s_renderedLanguage;

void Display::refreshVisibleTextForLanguageChange()
{
    const std::string language = State::getActiveLanguage();
    if (language == s_renderedLanguage) return;
    s_renderedLanguage = language;
    if (Display::activeScreen) FirmwareI18n::refreshTree(Display::activeScreen->getScreen(), language);
    // The drawer, device footer and network badge live on LVGL's top layer,
    // outside the active screen tree.
    Display::refreshChromeLanguage(language);
}

// Static member definitions
Logger Display::logger("Display");
uint32_t Display::screenWidth = 0;
uint32_t Display::screenHeight = 0;
IDisplayDriver *Display::driver = nullptr;
lv_display_t *Display::disp = NULL;
lv_indev_t *Display::indev = NULL;
FirmwareI18n::Text Display::deviceNameInitValue = FirmwareI18n::Text::literal("Attractap") /* i18n-data: Product name before reader authentication. */;

lv_obj_t *Display::deviceNameLabel = NULL;
lv_obj_t *Display::footerClockLabel = NULL;
int64_t Display::footerClockMinute = -2;
lv_obj_t *Display::networkQualityContainer = NULL;
lv_obj_t *Display::networkQualityLabel = NULL;
State::NetworkQuality Display::networkQualityOverlayValue = State::NETWORK_QUALITY_GOOD;
bool Display::networkQualityOverlayInitialized = false;
BootScreen Display::bootScreen;
SetPinScreen Display::setPinScreen;
ConnectionConfigurationScreen Display::connectionConfigurationScreen;
InitScreen Display::initScreen;
PendingApprovalScreen Display::pendingApprovalScreen;
Lockscreen Display::lockscreen;
NoResourcesScreen Display::noResourcesScreen;
SessionSummaryScreen Display::sessionSummaryScreen;
ResourceListScreen Display::resourceListScreen;
ResourceDetailsScreen Display::resourceDetailsScreen;
ui::StepModal Display::stepModal;
EnrollmentScreen Display::enrollmentScreen;
ResetScreen Display::resetScreen;
SupervisionScreen Display::supervisionScreen;
MassIntroductionScreen Display::massIntroductionScreen;
FirmwareUpdateScreen Display::firmwareUpdateScreen;
SecureConversionScreen Display::secureConversionScreen;
StatusScreen Display::statusScreen;
ConfirmScreen Display::confirmScreen;
MaintenanceCheckScreen Display::maintenanceCheckScreen;
MaintenanceReasonScreen Display::maintenanceReasonScreen;
IntroductionRequestScreen Display::introductionRequestScreen;
IntroductionTapScreen Display::introductionTapScreen;
IntroductionTargetScreen Display::introductionTargetScreen;
DocumentationScreen Display::documentationScreen;
NetworkStatusScreen Display::networkStatusScreen;
TopUpScreen Display::topUpScreen;
TopUpAmountsScreen Display::topUpAmountsScreen;
PaymentWaitScreen Display::paymentWaitScreen;
BalanceScreen Display::balanceScreen;
BillingTableScreen Display::billingTableScreen;
FormsScreen Display::formsScreen;
ProjectSelectScreen Display::projectSelectScreen;
ProjectChangeModeScreen Display::projectChangeModeScreen;
ManageScreen Display::manageScreen;
ManageListScreen Display::manageListScreen;
ManageTextScreen Display::manageTextScreen;
FactsScreen Display::factsScreen;
ManageQuestionScreen Display::manageQuestionScreen;
MaintenanceStartScreen Display::maintenanceStartScreen;
DurationInputScreen Display::durationInputScreen;
ExtendSessionScreen Display::extendSessionScreen;
PluginScreen Display::pluginScreen;
SessionsElsewhereScreen Display::sessionsElsewhereScreen;
OtherSessionsScreen Display::otherSessionsScreen;
StopWarningScreen Display::stopWarningScreen;
SessionEndFailureScreen Display::sessionEndFailureScreen;
#ifdef DEMO_MODE
DemoSettingsScreen Display::demoSettingsScreen;
#endif

std::function<void(int16_t, int16_t)> Display::touchCallback = nullptr;

lv_obj_t *Display::drawerBackdrop = nullptr;
lv_obj_t *Display::drawerGrabber = nullptr;
lv_obj_t *Display::drawerPanel = nullptr;
lv_obj_t *Display::drawerNetworkButton = nullptr;
bool Display::drawerOpen = false;
bool Display::rebootConfirmShown = false;
std::function<void()> Display::onOpenSettingsCallback = nullptr;
std::function<bool()> Display::drawerAvailableCallback = nullptr;
bool Display::gestureCandidate = false;
bool Display::gesturePrevPressed = false;
int16_t Display::gestureStartY = 0;

// Set during setup() if touch hardware was not found: how long the warning still has to be
// seen, and since when it is on screen (0: not shown right now).
uint32_t Display::touchWarningRemainingMs = 0;
uint32_t Display::touchWarningShownAt = 0;

#if LV_USE_LOG != 0
/* Serial debugging */
void Display::logFromLvgl(lv_log_level_t level, const char *buf)
{
    switch (level)
    {
    case LV_LOG_LEVEL_ERROR:
        Display::logger.error(buf);
        break;
    case LV_LOG_LEVEL_WARN:
        Display::logger.info(buf); // map warn to info
        break;
    case LV_LOG_LEVEL_INFO:
        Display::logger.info(buf);
        break;
#ifdef ATTRACTAP_LV_PERF_MONITOR
    case LV_LOG_LEVEL_USER:
        /* LVGL sysmon perf logs arrive as USER level; surface them as info so
         * FPS / render / flush timing is visible on serial (docs/en/developer/attractap-firmware-performance.md A-4). */
        Display::logger.info(buf);
        break;
#endif
    case LV_LOG_LEVEL_TRACE:
    default:
        Display::logger.debug(buf);
        break;
    }
}
#endif

uint8_t Display::reboot_count = 0;
void Display::increase_reboot(void *arg)
{
#ifndef ATTRACTAP_HOST
    Display::reboot_count++;
    if (Display::reboot_count == 30)
    {
        esp_restart();
    }
#else
    (void)arg;
#endif
}

uint32_t Display::tick_cb()
{
    return millis();
}

#ifndef ATTRACTAP_HOST
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

#ifdef HAS_IO_EXPANDER
#include "../ioexpander/ioexpander.hpp"
#endif

#if defined(DISPLAY_DRIVER_GT911)
#include "driver/gt911/rgb_gt911_driver.hpp"
#endif

void Display::renderTask(void *parameter)
{
#ifndef ATTRACTAP_HOST
    (void)parameter;
    while (true)
    {
        // lv_timer_handler self-locks via lv_lock() (LV_USE_OS LV_OS_FREERTOS)
        // and returns the time until the next ready timer.
        uint32_t delayMs = lv_timer_handler();
        if (delayMs == LV_NO_TIMER_READY)
        {
            delayMs = LV_DEF_REFR_PERIOD;
        }
        if (delayMs < 1)
        {
            delayMs = 1;
        }
        else if (delayMs > LV_DEF_REFR_PERIOD)
        {
            delayMs = LV_DEF_REFR_PERIOD;
        }
        vTaskDelay(pdMS_TO_TICKS(delayMs));
    }
#else
    (void)parameter;
#endif
}

void Display::asyncCall(lv_async_cb_t cb, void *user_data)
{
#ifdef ATTRACTAP_HOST
    lv_async_call(cb, user_data);
#else
    lv_lock();
    lv_async_call(cb, user_data);
    lv_unlock();
#endif
}

// Without touch nobody can dismiss anything: the warning shows over the first real screen
// for its whole 6 s. Routing during start-up (init, then the list) can replace it early;
// it then comes back over the next screen for the rest of its time.
void Display::updateTouchWarning()
{
    if (Display::touchWarningRemainingMs == 0)
        return;
    if (Display::isActive(&Display::statusScreen) && Display::statusScreen.purpose() == StatusScreen::Purpose::TouchUnavailable)
        return;
    if (Display::touchWarningShownAt)
    {
        const uint32_t seen = millis() - Display::touchWarningShownAt;
        Display::touchWarningShownAt = 0;
        Display::touchWarningRemainingMs = seen >= Display::touchWarningRemainingMs ? 0 : Display::touchWarningRemainingMs - seen;
        if (Display::touchWarningRemainingMs == 0)
            return;
    }
    if (!Display::activeScreen || Display::activeScreen == &Display::bootScreen || Display::transientActive())
        return;
    StatusScreen::Config config = StatusScreen::warning(FirmwareI18n::Message::TouchUnavailable,
                                                        FirmwareI18n::Message::TouchPanelNotDetectedCheckHardwareAndReboot, false);
    config.purpose = StatusScreen::Purpose::TouchUnavailable;
    config.autoReturnMs = Display::touchWarningRemainingMs;
    config.onDismiss = []
    {
        Display::touchWarningRemainingMs = 0;
        Display::touchWarningShownAt = 0;
        Display::returnFromTransient();
    };
    Display::showStatus(std::move(config));
    Display::touchWarningShownAt = millis();
    if (!Display::touchWarningShownAt)
        Display::touchWarningShownAt = 1;
}

bool Display::hasTouchInput()
{
    return Display::driver && Display::driver->touchAvailable();
}

void Display::loop()
{
#ifdef ATTRACTAP_HOST
    Display::updateTouchWarning();
    Display::updateDrawerAvailability();
    Display::updateNetworkQualityOverlay();
    Display::updateFooter();
    refreshVisibleTextForLanguageChange();
    Display::advanceScreenRouter();
    return;
#endif
    // Runs on the main application loop; rendering itself lives on LvglTask
    // (renderTask). Everything below mutates LVGL objects, so hold lv_lock for
    // the duration (recursive FreeRTOS mutex, also taken by lv_timer_handler).
    lv_lock();

    Display::updateTouchWarning();
    Display::updateDrawerAvailability();
    Display::updateNetworkQualityOverlay();
    Display::updateFooter();
    refreshVisibleTextForLanguageChange();
    Display::advanceScreenRouter();


    lv_unlock();
}

#ifndef ATTRACTAP_HOST
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

#ifdef HAS_IO_EXPANDER
#include "../ioexpander/ioexpander.hpp"
#endif

#if defined(DISPLAY_DRIVER_GT911)
#include "driver/gt911/rgb_gt911_driver.hpp"
#endif

#ifdef ATTRACTAP_HOST
void Display::setup(IDisplayDriver &hostDriver)
#elif defined(HAS_IO_EXPANDER)
void Display::setup(IOExpander *ioExpander)
#else
void Display::setup()
#endif
{
    Display::logger.info("Initializing");
#ifdef HAS_POWER_BUTTON
    PowerOffButton::setConfirmPresenter([](ConfirmScreen::Config config) { Display::showConfirm(std::move(config)); },
                                        [] { Display::returnFromTransient(); });
#endif

#ifdef ATTRACTAP_HOST
    Display::driver = &hostDriver;
    if (!Display::driver->begin())
    {
        Display::logger.error("Host display driver init failed");
        return;
    }
    Display::screenWidth = Display::driver->width();
    Display::screenHeight = Display::driver->height();
    lv_init();
    lv_tick_set_cb(Display::tick_cb);
    static std::vector<uint16_t> buffer;
    buffer.resize(Display::screenWidth * 80);
    Display::disp = lv_display_create(static_cast<int32_t>(Display::screenWidth), static_cast<int32_t>(Display::screenHeight));
    lv_display_set_color_format(Display::disp, LV_COLOR_FORMAT_RGB565);
    lv_display_set_flush_cb(Display::disp, Display::flush);
    lv_display_set_buffers(Display::disp, buffer.data(), nullptr, buffer.size() * sizeof(buffer.front()), LV_DISPLAY_RENDER_MODE_PARTIAL);
    Display::indev = lv_indev_create();
    lv_indev_set_type(Display::indev, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(Display::indev, Display::touchpad_read);
    DisplayTheme::init(Display::disp);
    Display::initDeviceOverlay();
    Display::initDrawer();
    Display::transitionToScreen(&Display::bootScreen);
    if (!Display::driver->touchAvailable())
        Display::touchWarningRemainingMs = TouchWarningMs;
    Display::logger.info("Host display setup done");
#else

#if defined(DISPLAY_DRIVER_GT911)
#ifdef HAS_IO_EXPANDER
    Display::driver = new RgbGt911Driver(Display::logger, ioExpander);
#else
    Display::driver = new RgbGt911Driver(Display::logger);
#endif
#else
    Display::driver = nullptr;
#endif

    // Bounded retry: a transient I2C glitch at boot (the GT911/RGB panel shares the
    // I2C bus with the PN532/IO-expander) can make begin() fail. Recover the bus and
    // retry a few times; if it still fails, reboot rather than hang forever.
    const uint8_t MAX_DISPLAY_INIT_ATTEMPTS = 5;
    bool driverReady = false;
    for (uint8_t attempt = 1; attempt <= MAX_DISPLAY_INIT_ATTEMPTS; attempt++)
    {
        if (Display::driver && Display::driver->begin())
        {
            driverReady = true;
            break;
        }

        Display::logger.errorf("Display driver init failed (attempt %u/%u)", attempt, MAX_DISPLAY_INIT_ATTEMPTS);

        if (attempt < MAX_DISPLAY_INIT_ATTEMPTS)
        {
#if defined(DISPLAY_DRIVER_GT911) && defined(PIN_TOUCH_I2C_SDA) && defined(PIN_TOUCH_I2C_SCL)
            {
                // Resetting the bus must not race other bus users (ATT-554).
                I2CBusGuard busGuard;
                // Clear any I2C slave stuck mid-transaction before the next
                // attempt (the driver toggles SCL until SDA releases).
                i2c_master_bus_reset(getSharedI2CBus());
            }
#endif
            delay(200);
        }
    }

    if (!driverReady)
    {
        Display::logger.error("Display driver init exhausted retries; restarting");
        delay(100); // let the serial buffer flush before reset
        esp_restart();
    }

    Display::screenWidth = Display::driver->width();
    Display::screenHeight = Display::driver->height();

    lv_init();

#if LV_USE_LOG != 0
    /* Route LVGL logs to our logger */
    lv_log_register_print_cb(Display::logFromLvgl);
#endif

    /* Set LVGL tick source (v9) */
    lv_tick_set_cb(Display::tick_cb);

    Display::setupFramebuffer();
#ifdef ATTRACTAP_BOARD_TOUCH_P4
    board::setBacklight(true);
#endif
#endif
}

#ifndef ATTRACTAP_HOST
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

#ifdef HAS_IO_EXPANDER
#include "../ioexpander/ioexpander.hpp"
#endif

#if defined(DISPLAY_DRIVER_GT911)
#include "driver/gt911/rgb_gt911_driver.hpp"
#endif

void Display::setupFramebuffer()
{
#ifndef ATTRACTAP_HOST
    /* Allocate draw buffers in bytes for LVGL v9.
     * Was 480x20 (1/24 of the frame) in internal DRAM, forcing 24 serialized
     * partial render+flush passes per full screen (~150ms/frame, "Bildaufbau
     * sehr langsam"). Enlarged to 480x120 (1/4) then 480x240 (1/2) double-
     * buffered in PSRAM: a full-screen first paint drops from 24 to 2 passes,
     * and the panel flushes concurrently (docs/en/developer/attractap-firmware-performance.md A-4). The
     * RGB panel framebuffer is also in PSRAM, so flush is PSRAM->PSRAM. */
    uint32_t buf_pixels = Display::screenWidth * 240; /* half of screen */
    uint32_t buf_size_bytes = buf_pixels * (LV_COLOR_DEPTH / 8);
    uint8_t *buf1 = (uint8_t *)heap_caps_malloc(buf_size_bytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_DMA);
    uint8_t *buf2 = (uint8_t *)heap_caps_malloc(buf_size_bytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_DMA);
    if (buf1 == nullptr || buf2 == nullptr)
    {
        /* Fall back to the old small single buffer if PSRAM is tight; log a
         * warning so a degraded rendering config is diagnosable on devices
         * with constrained PSRAM (Sourcery PR #1694). */
        if (buf1) heap_caps_free(buf1);
        if (buf2) heap_caps_free(buf2);
        buf_pixels = Display::screenWidth * 20;
        buf_size_bytes = buf_pixels * (LV_COLOR_DEPTH / 8);
        buf1 = (uint8_t *)heap_caps_malloc(buf_size_bytes, MALLOC_CAP_DMA);
        buf2 = NULL;
        if (buf1 == nullptr)
        {
            Display::logger.error("Draw-buffer allocation failed even for fallback; restarting");
            delay(100); // let the serial buffer flush before reset
            esp_restart();
        }
        Display::logger.warn("PSRAM draw-buffer alloc failed — falling back to 480x20 single buffer (degraded rendering)");
    }

    /* Create display and set buffers/callbacks (v9) */
    Display::disp = lv_display_create((int32_t)Display::screenWidth, (int32_t)Display::screenHeight);
    lv_display_set_flush_cb(Display::disp, Display::flush);
    lv_display_set_buffers(Display::disp, buf1, buf2, buf_size_bytes, LV_DISPLAY_RENDER_MODE_PARTIAL);

#ifdef ATTRACTAP_LV_PERF_MONITOR
    /* Log FPS / render / flush timing to serial (LV_USE_PERF_MONITOR_LOG_MODE)
     * so Bildaufbau cost is measurable on hardware (docs/en/developer/attractap-firmware-performance.md A-4). */
    lv_sysmon_show_performance(Display::disp);
#endif

    /* Initialize input device (v9) */
    Display::indev = lv_indev_create();
    lv_indev_set_type(Display::indev, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(Display::indev, Display::touchpad_read);
    /* Touch sampling decoupled from refresh: LVGL defaults the indev read
     * timer to LV_DEF_REFR_PERIOD (24 ms), so a tap waits up to that before
     * the press is even seen — on top of the GT911 scan + render that feels
     * sluggish. Sample touch at 10 ms (100 Hz); refresh stays at 24 ms
     * (docs/en/developer/attractap-firmware-performance.md Q5; measured: system ~90% idle, latency-bound). */
    lv_timer_set_period(lv_indev_get_read_timer(Display::indev), 10);

    const esp_timer_create_args_t reboot_timer_args = {
        .callback = &Display::increase_reboot,
        .arg = nullptr,
        .dispatch_method = ESP_TIMER_TASK,
        .name = "reboot",
        .skip_unhandled_events = false};

    DisplayTheme::init(disp);

    Display::initDeviceOverlay();
    Display::initDrawer();

    Display::transitionToScreen(&Display::bootScreen);

    if (!Display::driver->touchAvailable())
    {
        Display::logger.warn("Touch panel not detected — warning will be shown after first render");
        Display::touchWarningRemainingMs = TouchWarningMs;
    }

    // Rendering + touch sampling on a dedicated task (ATT-554 item 7), pinned to
    // core 1 (away from the WiFi/LwIP core) at priority 4: above the main loop
    // (1, which also polls NFC) and websocket client (3), so input/refresh never wait behind
    // blocking application work.
    xTaskCreatePinnedToCore(Display::renderTask, "LvglTask", 12288, nullptr, 4, nullptr, 1);

    Display::logger.info("Setup done");
#endif
}
