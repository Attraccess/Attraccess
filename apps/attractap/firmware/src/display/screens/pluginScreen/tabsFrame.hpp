#pragma once

#include <lvgl.h>

#include <cstdint>
#include <functional>

#include "../../ui/ui_canvas_geometry.hpp"
#include "../../ui/ui_screen_widgets.hpp"

// The frame of a plugin page with tabs (screen contract v2, ATT-2008): Back, title, state, one button and the remaining
// sign-in time at the top, the tabs at the bottom edge. Built anew with every page; it stands in the same place on each.
class TabsFrame
{
public:
    bool create(lv_obj_t *screen, ui::ScreenView *view, const ui::TabsSpec &spec, const char *title, uint32_t deadline,
                std::function<void()> onBack);
    void remove();
    bool isShown() const { return header != nullptr; }
    // Whether a finger is on Back; the tabs and the button beside the title are shapes of their own.
    bool isBackPressed() const { return backButton && lv_obj_has_state(backButton, LV_STATE_PRESSED); }
    void setDeadline(uint32_t value);
    void update();

private:
    void createTime();
    lv_obj_t *header = nullptr;
    lv_obj_t *tabs = nullptr;
    lv_obj_t *backButton = nullptr;
    lv_obj_t *timeLabel = nullptr;
    lv_obj_t *timeBar = nullptr;
    uint32_t deadline = 0;
    int lastSeconds = -1;
    std::function<void()> back;
};
