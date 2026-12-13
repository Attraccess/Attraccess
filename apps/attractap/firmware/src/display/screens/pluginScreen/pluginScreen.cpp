#include "pluginScreen.hpp"

#include "../../../platform.hpp"
#include "../../theme.hpp"
#include "../../ui/ui_builder.hpp"
#include "../../ui/ui_screen_builder.hpp"

namespace
{
    constexpr int32_t SIDE = 20;
    constexpr int32_t WIDTH = 480 - 2 * SIDE;
    constexpr int32_t BODY_TOP = 74;
    // The buttons end 12 px above the footer band (y 455), the body above them or at the same distance to it.
    constexpr int32_t ACTIONS_TOP = 386;
    constexpr int32_t ACTIONS_HEIGHT = 52;
    constexpr int32_t GAP = 8;
    constexpr int32_t BODY_BOTTOM = 448;

    lv_obj_t *createArea(lv_obj_t *parent, int32_t top, int32_t height)
    {
        lv_obj_t *area = lv_obj_create(parent);
        lv_obj_remove_style_all(area);
        lv_obj_remove_flag(area, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
        lv_obj_set_pos(area, SIDE, top);
        lv_obj_set_size(area, WIDTH, height);
        return area;
    }
}

void PluginScreen::init()
{
    if (this->screen) return;
    this->screen = lv_obj_create(nullptr);
    DisplayTheme::applyScreen(this->screen);
    lv_obj_remove_flag(this->screen, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_pad_all(this->screen, 0, LV_PART_MAIN);
    lv_obj_t *root = this->header.create(this->screen, {}, [this] {
        if (this->onBack) this->onBack();
    });
    lv_obj_set_pos(root, SIDE, SIDE);
    lv_obj_set_width(root, WIDTH);
    this->header.setDeadline(this->deadline);

    this->body = createArea(this->screen, BODY_TOP, BODY_BOTTOM - BODY_TOP);
    // A page that is too long for the display scrolls instead of losing its end.
    lv_obj_add_flag(this->body, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_scroll_dir(this->body, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(this->body, LV_SCROLLBAR_MODE_AUTO);
    this->actions = createArea(this->screen, ACTIONS_TOP, ACTIONS_HEIGHT);
    lv_obj_set_flex_flow(this->actions, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_column(this->actions, GAP, LV_PART_MAIN);
}

void PluginScreen::setOnTap(std::function<bool(const char *id, bool hasValue, int32_t value)> callback)
{
    this->view.onTap = [this, callback = std::move(callback)](const char *id, bool hasValue, int32_t value) {
        if (!callback(id, hasValue, value)) return false;
        this->block();
        return true;
    };
}

void PluginScreen::waitForAnswer()
{
    this->block();
    if (!this->blocker) return;
    // No control was tapped here, so the whole page looks busy.
    lv_obj_set_style_bg_color(this->blocker, DisplayTheme::background(), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(this->blocker, LV_OPA_60, LV_PART_MAIN);
}

void PluginScreen::block()
{
    if (this->blocker || !this->screen) return;
    this->blocker = createArea(this->screen, BODY_TOP, 480 - BODY_TOP);
    if (this->blocker) lv_obj_add_flag(this->blocker, LV_OBJ_FLAG_CLICKABLE);
}

void PluginScreen::loop()
{
    this->header.update();
}

bool PluginScreen::show(ui::ScreenRecord *record)
{
    // The old content goes first: two pages never share the pool.
    this->clear();
    this->view.record = record;
    if (!this->screen) return false;
    this->header.setTitle(record->title());
    if (!ui::poolHasRoomForScreen(*record)) return false;
    lv_obj_set_height(this->body, (record->actionCount ? ACTIONS_TOP - GAP : BODY_BOTTOM) - BODY_TOP);
    lv_obj_scroll_to_y(this->body, 0, LV_ANIM_OFF);
    if (!ui::buildScreen(this->body, this->actions, &this->view, millis()))
    {
        lv_obj_clean(this->body);
        lv_obj_clean(this->actions);
        return false;
    }
    ui::startCountdownTimer();
    return true;
}

void PluginScreen::clear()
{
    if (this->body) lv_obj_clean(this->body);
    if (this->actions) lv_obj_clean(this->actions);
    if (this->blocker)
    {
        lv_obj_delete(this->blocker);
        this->blocker = nullptr;
    }
    this->view.calendar = this->view.timeline = nullptr;
    // Last: the objects drew from it.
    ui::freeScreenRecord(const_cast<ui::ScreenRecord *>(this->view.record));
    this->view.record = nullptr;
}

void PluginScreen::setSessionTimeoutTime(uint32_t value)
{
    this->deadline = value;
    this->header.setDeadline(value);
}

void PluginScreen::destroy()
{
    this->clear();
    if (this->screen) lv_obj_delete(this->screen);
    this->screen = this->body = this->actions = nullptr;
    this->header.detach();
}
