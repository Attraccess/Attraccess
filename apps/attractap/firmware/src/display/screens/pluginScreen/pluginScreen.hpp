#pragma once

#include <cstdint>
#include <functional>
#include <string>

#include "../IScreen.hpp"
#include "../../shared/sessionHeader.hpp"
#include "../../ui/ui_screen_record.hpp"
#include "../../ui/ui_screen_widgets.hpp"

// A screen a plugin describes and the server sends (UI_SCREEN_OPEN, ATT-1572). The host draws the header with Back,
// the title and the remaining sign-in time; the plugin fills the body and one row of buttons. It does not park its
// origin, so the resource page is freed while it shows.
class PluginScreen : public IScreen
{
public:
    void init() override;
    void onScreenLeave() override {}
    void loop() override;
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "PluginScreen"; }
    void destroy() override;

    // Takes `record` (from allocScreenRecord) and draws it, replacing what showed. Returns false when the LVGL pool
    // has no room for it or an object could not be created; the body is empty then. Call after the screen was loaded.
    bool show(ui::ScreenRecord *record);
    // Drops the content and its record; the header stays until the screen is replaced.
    void clear();

    void setOnBack(std::function<void()> callback) { onBack = std::move(callback); }
    // A tap on a button, a day or the timeline. Returns whether it was sent; the control then looks busy and the body
    // takes no more touches until the next show().
    void setOnTap(std::function<bool(const char *id, bool hasValue, int32_t value)> callback);
    // Back asked the server for the previous page: the whole body waits.
    void waitForAnswer();
    void setSessionTimeoutTime(uint32_t deadline);

    const ui::ScreenRecord *record() const { return view.record; }
    bool isWaiting() const { return blocker != nullptr; } // for the answer to a tap
    // The calendar and timeline objects on display, or nullptr (host tests and the self-test tap them).
    lv_obj_t *calendar() const { return view.calendar; }
    lv_obj_t *timeline() const { return view.timeline; }

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *body = nullptr;
    lv_obj_t *actions = nullptr;
    lv_obj_t *blocker = nullptr; // takes the touches while an answer is awaited
    void block();
    SessionHeader header;
    ui::ScreenView view;
    uint32_t deadline = 0;
    std::function<void()> onBack;
};
