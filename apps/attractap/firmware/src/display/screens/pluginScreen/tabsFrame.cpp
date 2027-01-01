#include "tabsFrame.hpp"

#include "../../../platform.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../i18n.hpp"
#include "../../shared/headerButton.hpp"
#include "../../theme.hpp"
#include "../../ui/ui_builder.hpp"

#include <algorithm>
#include <string>

namespace
{
    constexpr int32_t SIDE = 12;
    constexpr int32_t GAP = 10;
    // The network warning of the reader covers this corner: only the time is under it.
    constexpr int32_t TIME_WIDTH = 60;
    constexpr int WARN_SECONDS = 5;
    constexpr int SESSION_SECONDS = 30;

    lv_obj_t *createLabel(lv_obj_t *parent, const lv_font_t *font, lv_color_t color)
    {
        lv_obj_t *label = lv_label_create(parent);
        lv_obj_set_style_text_font(label, font, LV_PART_MAIN);
        lv_obj_set_style_text_color(label, color, LV_PART_MAIN);
        return label;
    }

    // The title takes what the state leaves; a long one gets a smaller font, then dots.
    void createTitle(lv_obj_t *header, const char *text, lv_obj_t *status)
    {
        lv_obj_update_layout(header);
        const int32_t taken = status ? lv_obj_get_width(status) + GAP : 0;
        const lv_font_t *font = &attractap_font_montserrat_latin1_20;
        lv_obj_t *title = createLabel(header, font, DisplayTheme::text());
        FirmwareI18n::setDynamicLabel(title, text) /* i18n-data: Plugin page title, localized by the plugin and sanitized to Latin-1 by the host. */;
        const int32_t left = SIDE + ui::TabBar::HEADER_BUTTON + GAP;
        const int32_t right = ui::TabBar::WIDTH - SIDE - TIME_WIDTH - GAP - ui::TabBar::HEADER_BUTTON - GAP;
        const int32_t room = right - left - taken;
        if (ui::draw::textWidth(text, font) > room) font = &attractap_font_montserrat_latin1_16;
        const int32_t width = std::min(ui::draw::textWidth(text, font) + 1, room);
        lv_obj_set_style_text_font(title, font, LV_PART_MAIN);
        lv_obj_set_size(title, width, lv_font_get_line_height(font));
        lv_label_set_long_mode(title, LV_LABEL_LONG_DOT);
        lv_obj_align(title, LV_ALIGN_LEFT_MID, left, 0);
        if (status) lv_obj_align(status, LV_ALIGN_LEFT_MID, left + width + GAP, 0);
    }

    lv_obj_t *createStatus(lv_obj_t *header, const char *text, ui::Tone tone)
    {
        lv_obj_t *chip = createLabel(header, &attractap_font_montserrat_latin1_14,
                                     tone == ui::Tone::None ? DisplayTheme::muted() : ui::toneColor(tone));
        FirmwareI18n::setDynamicLabel(chip, text) /* i18n-data: Plugin state text, localized by the plugin and sanitized to Latin-1 by the host. */;
        lv_obj_set_style_bg_color(chip, tone == ui::Tone::None ? DisplayTheme::surfaceSecondary() : ui::toneSoftColor(tone), LV_PART_MAIN);
        lv_obj_set_style_bg_opa(chip, LV_OPA_COVER, LV_PART_MAIN);
        lv_obj_set_style_radius(chip, DisplayTheme::Radius, LV_PART_MAIN);
        lv_obj_set_style_pad_hor(chip, 8, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(chip, 4, LV_PART_MAIN);
        return chip;
    }
}

bool TabsFrame::create(lv_obj_t *screen, ui::ScreenView *view, const ui::TabsSpec &spec, const char *title, uint32_t until,
                       std::function<void()> onBack)
{
    this->remove();
    this->back = std::move(onBack);
    this->deadline = until;
    this->header = lv_obj_create(screen);
    if (!this->header) return false;
    lv_obj_remove_style_all(this->header);
    lv_obj_remove_flag(this->header, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
    lv_obj_set_pos(this->header, 0, ui::TabBar::HEADER_TOP);
    lv_obj_set_size(this->header, ui::TabBar::WIDTH, ui::TabBar::HEADER_BUTTON);
    this->backButton = ReaderHeader::createBackButton(this->header, [](lv_event_t *e) {
        auto *self = static_cast<TabsFrame *>(lv_event_get_user_data(e));
        if (self->back) self->back();
    }, this);
    lv_obj_set_pos(this->backButton, SIDE, 0);
    lv_obj_t *status = spec.hasStatus ? createStatus(this->header, view->record->str(spec.statusOffset), spec.statusTone) : nullptr;
    createTitle(this->header, title, status);
    // What is drawn belongs to the record of the page.
    auto &shapes = const_cast<ui::TabsSpec &>(spec);
    if (spec.hasHeaderButton)
    {
        lv_obj_t *action = ui::createCanvas(this->header, view, &view->headerButton, &shapes.headerButton, 1,
                                            ui::TabBar::HEADER_BUTTON, ui::TabBar::HEADER_BUTTON);
        if (!action) return false;
        lv_obj_set_pos(action, ui::TabBar::WIDTH - SIDE - TIME_WIDTH - GAP - ui::TabBar::HEADER_BUTTON, 0);
    }
    this->createTime();
    this->tabs = ui::createCanvas(screen, view, &view->tabs, shapes.shapes, spec.shapeCount, ui::TabBar::WIDTH, ui::TabBar::HEIGHT);
    if (!this->tabs) return false;
    lv_obj_set_pos(this->tabs, 0, ui::TabBar::TOP);
    return true;
}

void TabsFrame::createTime()
{
    lv_obj_t *box = lv_obj_create(this->header);
    lv_obj_remove_style_all(box);
    lv_obj_remove_flag(box, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
    lv_obj_set_size(box, TIME_WIDTH, ui::TabBar::HEADER_BUTTON);
    lv_obj_set_pos(box, ui::TabBar::WIDTH - SIDE - TIME_WIDTH, 0);
    this->timeLabel = createLabel(box, &attractap_font_montserrat_latin1_14, DisplayTheme::muted());
    lv_obj_align(this->timeLabel, LV_ALIGN_TOP_RIGHT, 0, 4);
    this->timeBar = lv_bar_create(box);
    lv_obj_set_size(this->timeBar, lv_pct(100), 7);
    lv_obj_align(this->timeBar, LV_ALIGN_BOTTOM_MID, 0, -8);
    lv_bar_set_range(this->timeBar, 0, SESSION_SECONDS);
    lv_obj_set_style_bg_color(this->timeBar, DisplayTheme::primarySoft(), LV_PART_MAIN);
    this->lastSeconds = -1;
    this->update();
}

void TabsFrame::remove()
{
    if (this->header) lv_obj_delete(this->header);
    if (this->tabs) lv_obj_delete(this->tabs);
    this->header = this->tabs = this->backButton = this->timeLabel = this->timeBar = nullptr;
}

void TabsFrame::setDeadline(uint32_t value)
{
    this->deadline = value;
    this->update();
}

void TabsFrame::update()
{
    if (!this->timeLabel) return;
    const int32_t remaining = static_cast<int32_t>(this->deadline - millis());
    const int seconds = std::clamp<int32_t>((std::max<int32_t>(remaining, 0) + 999) / 1000, 0, SESSION_SECONDS);
    if (seconds == this->lastSeconds) return;
    this->lastSeconds = seconds;
    const std::string time = std::to_string(seconds) + " s";
    FirmwareI18n::setDynamicLabel(this->timeLabel, time.c_str()) /* i18n-data: Remaining seconds. */;
    lv_bar_set_value(this->timeBar, seconds, LV_ANIM_OFF);
    lv_obj_set_style_bg_color(this->timeBar, seconds <= WARN_SECONDS ? DisplayTheme::warning() : DisplayTheme::primary(), LV_PART_INDICATOR);
}
