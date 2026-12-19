#include "i18n.hpp"
#include "fonts/attractap_fonts.hpp"
#include "display.hpp"
#include "theme.hpp"
#include <functional>

// Hidden maintenance drawer rendered on the LVGL top layer. It is revealed by a
// pull-down gesture that starts at the very top edge of the screen and drags
// downward (see handleGestureSample). The drawer exposes three admin actions:
//   - "Settings": delegated to the application via onOpenSettingsCallback
//                 (same path as the init screen's settings entry, incl. PIN lock)
//   - "Network":  live connection health on NetworkStatusScreen, behind the
//                 device PIN; the reader stays connected while it is open
//   - "Reboot":   closes the drawer and asks for confirmation on a full-screen
//                 ConfirmScreen, then esp_restart()
//
// Gesture detection is passive: it observes touch samples forwarded from
// touchpad_read and never consumes them, so the active screen still receives
// every touch normally. Only a deliberate top-edge downward drag opens the
// drawer, which keeps it out of the way of regular screen interactions.

namespace
{
    // Pull-down gesture tuning.
    constexpr int16_t DRAWER_EDGE_BAND_PX = 45;       // press must start within this top band
    constexpr int16_t DRAWER_OPEN_THRESHOLD_PX = 90;  // and drag down at least this far
    constexpr int32_t DRAWER_HEIGHT = 230;            // panel height / off-screen offset

    lv_obj_t *makeDrawerButton(lv_obj_t *parent, const char *symbol, const FirmwareI18n::Text &text,
                               lv_color_t color, lv_event_cb_t cb)
    {
        lv_obj_t *btn = lv_button_create(parent);
        lv_obj_set_size(btn, lv_pct(30), 110);
        DisplayTheme::button(btn, color);
        lv_obj_set_flex_flow(btn, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_flex_align(btn, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_row(btn, 8, LV_PART_MAIN | LV_STATE_DEFAULT);

        lv_obj_t *icon = lv_label_create(btn);
        FirmwareI18n::setDynamicLabel(icon, symbol) /* i18n-data: Language-neutral LVGL icon glyph. */;
        lv_obj_set_style_text_font(icon, &lv_font_montserrat_18, LV_PART_MAIN | LV_STATE_DEFAULT);

        lv_obj_t *lbl = lv_label_create(btn);
        FirmwareI18n::setLabel(lbl, text);
        lv_obj_set_style_text_font(lbl, &lv_font_montserrat_14, LV_PART_MAIN | LV_STATE_DEFAULT);

        lv_obj_add_event_cb(btn, cb, LV_EVENT_CLICKED, NULL);
        return btn;
    }
}

void Display::setOnOpenSettingsCallback(std::function<void()> callback)
{
    Display::onOpenSettingsCallback = callback;
}

void Display::setDrawerAvailableCallback(std::function<bool()> callback)
{
    Display::drawerAvailableCallback = std::move(callback);
}

bool Display::isDrawerAvailable()
{
    return !Display::drawerAvailableCallback || Display::drawerAvailableCallback();
}

void Display::updateDrawerAvailability()
{
    if (!Display::isActive(&Display::confirmScreen))
        Display::rebootConfirmShown = false;
    // A full-screen flow that opened under an open drawer (a late top-up refusal, say) closes
    // it: a reboot question asked from there would park the flow the application waits on.
    if (Display::transientActive() && !Display::rebootConfirmShown)
        Display::closeDrawer();
    if (Display::isDrawerAvailable())
        return;
    Display::closeDrawer();
    // The reboot question belongs to the drawer: when the application takes the drawer
    // away (a card is being signed in, an action started), the question goes with it.
    if (Display::rebootConfirmShown)
    {
        Display::rebootConfirmShown = false;
        Display::logger.info("Drawer became unavailable: dismissing the reboot confirmation");
        Display::returnFromTransient();
    }
    // The network status belongs to the drawer too.
    else if (Display::isActive(&Display::networkStatusScreen))
    {
        Display::logger.info("Drawer became unavailable: closing the network status");
        Display::returnFromTransient();
    }
}

void Display::initDrawer()
{
    lv_obj_t *top = lv_layer_top();

    // Dimming backdrop (created first so the panel renders above it). Hidden
    // until the drawer opens; tapping it closes the drawer.
    Display::drawerBackdrop = lv_obj_create(top);
    lv_obj_remove_style_all(Display::drawerBackdrop);
    lv_obj_set_size(Display::drawerBackdrop, lv_pct(100), lv_pct(100));
    lv_obj_set_align(Display::drawerBackdrop, LV_ALIGN_CENTER);
    lv_obj_set_style_bg_color(Display::drawerBackdrop, lv_color_black(), LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_bg_opa(Display::drawerBackdrop, 140, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_remove_flag(Display::drawerBackdrop, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_flag(Display::drawerBackdrop, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(Display::drawerBackdrop, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_event_cb(Display::drawerBackdrop, [](lv_event_t *e)
                        {
        if (lv_event_get_code(e) == LV_EVENT_CLICKED)
        {
            Display::closeDrawer();
        } }, LV_EVENT_CLICKED, NULL);

    // Sliding panel, parked off-screen above the top edge.
    Display::drawerPanel = lv_obj_create(top);
    lv_obj_remove_style_all(Display::drawerPanel);
    lv_obj_set_width(Display::drawerPanel, lv_pct(100));
    lv_obj_set_height(Display::drawerPanel, DRAWER_HEIGHT);
    lv_obj_set_align(Display::drawerPanel, LV_ALIGN_TOP_MID);
    lv_obj_set_y(Display::drawerPanel, -DRAWER_HEIGHT);
    DisplayTheme::applySurface(Display::drawerPanel);
    lv_obj_set_style_border_width(Display::drawerPanel, 0, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_pad_all(Display::drawerPanel, 16, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_pad_row(Display::drawerPanel, 14, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_flex_flow(Display::drawerPanel, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(Display::drawerPanel, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_remove_flag(Display::drawerPanel, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_flag(Display::drawerPanel, LV_OBJ_FLAG_HIDDEN);

    lv_obj_t *titleLbl = lv_label_create(Display::drawerPanel);
    FirmwareI18n::setLabel(titleLbl, FirmwareI18n::Message::Maintenance);
    lv_obj_set_style_text_color(titleLbl, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_text_font(titleLbl, &lv_font_montserrat_18, LV_PART_MAIN | LV_STATE_DEFAULT);


    lv_obj_t *row = lv_obj_create(Display::drawerPanel);
    lv_obj_remove_style_all(row);
    lv_obj_set_width(row, lv_pct(100));
    lv_obj_set_height(row, LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(row, LV_FLEX_ALIGN_SPACE_EVENLY, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);

    makeDrawerButton(row, LV_SYMBOL_SETTINGS, FirmwareI18n::Message::Settings, DisplayTheme::primary(),
                     [](lv_event_t *e)
                     {
                         if (lv_event_get_code(e) != LV_EVENT_CLICKED || !Display::isDrawerAvailable())
                             return;
                         Display::logger.info("Drawer: open settings requested");
                         Display::closeDrawer();
                         if (Display::onOpenSettingsCallback)
                             Display::onOpenSettingsCallback();
                     });

    Display::drawerNetworkButton = makeDrawerButton(row, LV_SYMBOL_WIFI, FirmwareI18n::Message::NetworkStatusShort, DisplayTheme::primary(),
                     [](lv_event_t *e)
                     {
                         if (lv_event_get_code(e) != LV_EVENT_CLICKED || !Display::isDrawerAvailable())
                             return;
                         Display::logger.info("Drawer: network status requested");
                         Display::closeDrawer();
                         Display::showNetworkStatus();
                     });

    makeDrawerButton(row, LV_SYMBOL_POWER, FirmwareI18n::Message::Reboot, DisplayTheme::danger(),
                     [](lv_event_t *e)
                     {
                         if (lv_event_get_code(e) != LV_EVENT_CLICKED || !Display::isDrawerAvailable())
                             return;
                         Display::closeDrawer();
                         Display::requestReboot();
                     });

    // Subtle top-edge grabber as an affordance for the otherwise hidden gesture.
    Display::drawerGrabber = lv_obj_create(top);
    lv_obj_t *grabber = Display::drawerGrabber;
    lv_obj_remove_style_all(grabber);
    lv_obj_set_size(grabber, 46, 5);
    lv_obj_set_align(grabber, LV_ALIGN_TOP_MID);
    lv_obj_set_y(grabber, 4);
    lv_obj_set_style_radius(grabber, 6, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_bg_color(grabber, DisplayTheme::muted(), LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_bg_opa(grabber, 60, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_remove_flag(grabber, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(grabber, LV_OBJ_FLAG_SCROLLABLE);
    // At the bottom of the top layer, below the device footer: a plugin step covers it (see initDeviceOverlay). The
    // open drawer panel covers it anyway.
    lv_obj_move_to_index(grabber, 0);
}

void Display::openDrawer()
{
    if (Display::drawerOpen || !Display::drawerPanel || !Display::drawerBackdrop)
        return;
    // This passive gesture bypasses LVGL hit testing and screen overlays.
    if (!Display::isDrawerAvailable())
        return;

    Display::drawerOpen = true;
    Display::logger.info("Maintenance drawer opened (top-edge pull-down)");
    // The connection settings stop the connection, so the network status would only show frozen values.
    if (Display::isActive(&Display::connectionConfigurationScreen))
        lv_obj_add_flag(Display::drawerNetworkButton, LV_OBJ_FLAG_HIDDEN);
    else
        lv_obj_remove_flag(Display::drawerNetworkButton, LV_OBJ_FLAG_HIDDEN);
    lv_obj_remove_flag(Display::drawerBackdrop, LV_OBJ_FLAG_HIDDEN);
    lv_obj_remove_flag(Display::drawerPanel, LV_OBJ_FLAG_HIDDEN);

    // Instant open (no slide): each animation frame re-renders the moving
    // panel + the revealed screen area beneath on the software renderer,
    // which reads as rebuild flicker (docs/en/developer/attractap-firmware-performance.md A-3, measured
    // on hardware). A single direct placement renders one frame.
    lv_obj_set_y(Display::drawerPanel, 0);
}

void Display::closeDrawer()
{
    if (!Display::drawerOpen || !Display::drawerPanel || !Display::drawerBackdrop)
        return;

    Display::drawerOpen = false;
    lv_obj_add_flag(Display::drawerBackdrop, LV_OBJ_FLAG_HIDDEN);

    // Instant close (no slide) — see openDrawer: avoids per-frame re-render
    // flicker on the software renderer.
    lv_obj_set_y(Display::drawerPanel, -DRAWER_HEIGHT);
    lv_obj_add_flag(Display::drawerPanel, LV_OBJ_FLAG_HIDDEN);
}

void Display::requestReboot()
{
    if (!Display::isDrawerAvailable() || Display::transientActive())
        return;
    ConfirmScreen::Config config;
    config.title = FirmwareI18n::Message::RebootDevice;
    config.message = FirmwareI18n::Message::TheReaderWillRestartNow;
    config.confirmLabel = FirmwareI18n::Message::Reboot;
    config.onConfirm = []
    {
        if (!Display::isDrawerAvailable())
            return;
        Display::logger.info("Drawer: reboot confirmed, restarting");
#ifndef ATTRACTAP_HOST
        esp_restart();
#endif
    };
    Display::showConfirm(std::move(config));
    Display::rebootConfirmShown = true;
}

void Display::showNetworkStatus()
{
    if (!Display::isDrawerAvailable() || Display::transientActive() ||
        Display::isActive(&Display::connectionConfigurationScreen))
        return;
    Display::networkStatusScreen.setOnCloseCallback([] { Display::returnFromTransient(); });
    Display::networkStatusScreen.lock();
    Display::transitionToScreen(&Display::networkStatusScreen);
}

void Display::handleGestureSample(int16_t x, int16_t y, bool pressed)
{
    (void)x;

    // No drawer over a full-screen flow (status, confirmation, top-up, forms, project picker, network status):
    // its reboot question would park that flow's origin while the application still waits on it.
    if (Display::transientActive())
    {
        Display::gesturePrevPressed = pressed;
        Display::gestureCandidate = false;
        return;
    }

    if (!pressed)
    {
        Display::gesturePrevPressed = false;
        Display::gestureCandidate = false;
        return;
    }

    if (!Display::gesturePrevPressed)
    {
        // Rising edge: a new touch just started. It only counts as a drawer
        // gesture if it began inside the top edge band and the drawer is closed.
        Display::gesturePrevPressed = true;
        Display::gestureStartY = y;
        Display::gestureCandidate = !Display::drawerOpen && (y <= DRAWER_EDGE_BAND_PX);
        return;
    }

    if (Display::gestureCandidate && !Display::drawerOpen &&
        ((int)y - (int)Display::gestureStartY) >= DRAWER_OPEN_THRESHOLD_PX)
    {
        Display::gestureCandidate = false;
        Display::openDrawer();
    }
}
