#include "stopWarningScreen.hpp"

#include <algorithm>

#include "../../../platform.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/sessionText.hpp"

namespace
{
    constexpr int32_t Border = 6;
    // The room of a machine's name: the whole line, or what the countdown leaves in a row of several.
    constexpr int32_t SingleTitleWidth = ScreenChrome::ContentWidth;
    constexpr int32_t RowTitleWidth = 280;

    void onTap(lv_obj_t *object, std::function<void()> *callback)
    {
        lv_obj_add_event_cb(object, [](lv_event_t *event) {
            const auto &hide = *static_cast<std::function<void()> *>(lv_event_get_user_data(event));
            if (hide) hide();
        }, LV_EVENT_CLICKED, callback);
    }
}

FirmwareI18n::Text StopWarningScreen::title(const Machine &machine)
{
    return machine.shared ? FirmwareI18n::Text::format(FirmwareI18n::Message::MachineOf,
                                                       {SessionText::name(machine.name), SessionText::name(machine.user)})
                          : SessionText::name(machine.name);
}

FirmwareI18n::Text StopWarningScreen::when(const Machine &machine)
{
    if (machine.deadline.epoch == 0) return machine.shared ? FirmwareI18n::Text() : SessionText::name(machine.user);
    return machine.shared ? FirmwareI18n::Text::format(FirmwareI18n::Message::AtClock, {SessionText::clock(machine.deadline)})
                          : FirmwareI18n::Text::format(FirmwareI18n::Message::AtClockBy,
                                                       {SessionText::clock(machine.deadline), SessionText::name(machine.user)});
}

void StopWarningScreen::configure(std::vector<Machine> value)
{
    // "Machine: person" that is too long would lose the person, so they move to the line below.
    const bool single = value.size() == 1;
    for (auto &machine : value)
        machine.shared = machine.shared &&
                         SessionOccupancy::detail::fitsWidth(title(machine),
                                                             single ? &attractap_font_montserrat_latin1_28 : &attractap_font_montserrat_latin1_24,
                                                             single ? SingleTitleWidth : RowTitleWidth, 0);
    // A fresh list about the same stops only corrects the countdowns: the scroll position and a tap that has begun stay.
    const uint32_t now = millis();
    const bool same = std::equal(machines.begin(), machines.end(), value.begin(), value.end(), [now](const Machine &a, const Machine &b) {
        return a.name == b.name && a.user == b.user && a.shared == b.shared && a.deadline.clock() == b.deadline.clock() &&
               a.deadline.maximumReached(now) == b.deadline.maximumReached(now);
    });
    machines = std::move(value);
    if (!screen) return;
    if (same) refresh();
    else build();
}

void StopWarningScreen::init()
{
    if (screen) return;
    screen = ScreenChrome::createScreen();
    lv_obj_set_style_bg_color(screen, DisplayTheme::warningSoft(), 0);
    lv_obj_set_style_border_color(screen, DisplayTheme::warning(), 0);
    lv_obj_set_style_border_width(screen, Border, 0);
    lv_obj_set_style_pad_top(screen, ScreenChrome::Top - Border, 0);
    lv_obj_set_style_pad_bottom(screen, ScreenChrome::Bottom - Border, 0);
    lv_obj_set_style_pad_hor(screen, ScreenChrome::Side - Border, 0);
    lv_obj_add_flag(screen, LV_OBJ_FLAG_CLICKABLE);
    onTap(screen, &onHide);
    build();
}

void StopWarningScreen::build()
{
    lv_obj_clean(screen);
    countdowns.clear();
    lv_obj_t *column = ResultLayout::createColumn(screen);
    lv_obj_set_style_pad_row(column, 8, 0);
    SessionText::createIcon(column, LV_SYMBOL_WARNING, &lv_font_montserrat_48, DisplayTheme::warning());
    if (machines.size() == 1) buildSingle(column);
    else buildSeveral(column);
    lv_obj_t *hide = ResultLayout::createButton(column, FirmwareI18n::Message::HideWarning, DisplayTheme::primary(), true,
                                                [](lv_event_t *event) {
                                                    auto *self = static_cast<StopWarningScreen *>(lv_event_get_user_data(event));
                                                    if (self->onHide) self->onHide();
                                                },
                                                this);
    lv_obj_set_height(hide, 46);
    refresh();
    lv_obj_update_layout(screen);
}

void StopWarningScreen::buildSingle(lv_obj_t *column)
{
    const auto &machine = machines.front();
    ResultLayout::createText(column, title(machine), &attractap_font_montserrat_latin1_28, DisplayTheme::text(), 1);
    ResultLayout::createText(column, FirmwareI18n::Message::StopsAutomaticallyInFull, &attractap_font_montserrat_latin1_20,
                             DisplayTheme::warning(), 1);
    lv_obj_t *countdown = lv_label_create(column);
    lv_obj_set_style_text_font(countdown, &attractap_font_montserrat_digits_88, 0);
    lv_obj_set_style_text_color(countdown, DisplayTheme::text(), 0);
    countdowns.push_back(countdown);
    ResultLayout::createText(column, when(machine), &attractap_font_montserrat_latin1_20, DisplayTheme::warning(), 1);
    buildPrompt(column);
}

// The invitation to extend, unless every machine on the screen is at its maximum.
void StopWarningScreen::buildPrompt(lv_obj_t *column)
{
    const uint32_t now = millis();
    if (std::all_of(machines.begin(), machines.end(), [now](const Machine &machine) { return machine.deadline.maximumReached(now); }))
        ResultLayout::createText(column, FirmwareI18n::Message::CannotExtendMaximum, &attractap_font_montserrat_latin1_16,
                                 DisplayTheme::text(), 2);
    else SessionText::createCardPrompt(column, FirmwareI18n::Message::TapCardToExtend);
}

void StopWarningScreen::buildSeveral(lv_obj_t *column)
{
    ResultLayout::createText(column, FirmwareI18n::Message::SeveralStopAutomatically, &attractap_font_montserrat_latin1_28,
                             DisplayTheme::text(), 1);
    // More machines than fit scroll; the title, prompt and button stay.
    lv_obj_t *list = lv_obj_create(column);
    lv_obj_remove_style_all(list);
    lv_obj_set_size(list, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_set_style_max_height(list, 188, 0); // Two rows and the top of the third.
    lv_obj_set_flex_flow(list, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(list, 8, 0);
    lv_obj_set_scroll_dir(list, LV_DIR_VER);
    onTap(list, &onHide);
    for (const auto &machine : machines)
    {
        lv_obj_t *row = lv_obj_create(list);
        lv_obj_remove_style_all(row);
        lv_obj_set_size(row, lv_pct(100), 76);
        lv_obj_set_style_radius(row, DisplayTheme::Radius, 0);
        lv_obj_set_style_bg_color(row, DisplayTheme::background(), 0);
        lv_obj_set_style_bg_opa(row, LV_OPA_40, 0);
        lv_obj_set_style_pad_hor(row, 14, 0);
        lv_obj_set_style_pad_column(row, 10, 0);
        lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(row, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_t *texts = lv_obj_create(row);
        lv_obj_remove_style_all(texts);
        lv_obj_set_size(texts, 0, LV_SIZE_CONTENT);
        lv_obj_set_flex_grow(texts, 1);
        lv_obj_set_flex_flow(texts, LV_FLEX_FLOW_COLUMN);
        lv_obj_remove_flag(texts, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(texts, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_t *countdown = lv_label_create(row);
        lv_obj_set_style_text_font(countdown, &attractap_font_montserrat_digits_56, 0);
        lv_obj_set_style_text_color(countdown, DisplayTheme::text(), 0);
        countdowns.push_back(countdown);
        const auto line = [texts](const FirmwareI18n::Text &text, const lv_font_t *font, lv_color_t color) {
            lv_obj_t *label = lv_label_create(texts);
            lv_obj_set_style_text_font(label, font, 0);
            lv_obj_set_style_text_color(label, color, 0);
            lv_obj_set_size(label, lv_pct(100), lv_font_get_line_height(font));
            lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
            FirmwareI18n::setLabel(label, text);
        };
        line(title(machine), &attractap_font_montserrat_latin1_24, DisplayTheme::text());
        line(when(machine), &attractap_font_montserrat_latin1_16, DisplayTheme::warning());
    }
    buildPrompt(column);
}

void StopWarningScreen::refresh()
{
    if (!screen) return;
    const uint32_t now = millis();
    for (size_t i = 0; i < countdowns.size() && i < machines.size(); ++i)
        SessionText::setCountdown(countdowns[i], machines[i].deadline.remaining(now));
}

void StopWarningScreen::destroy()
{
    if (screen) lv_obj_delete(screen);
    screen = nullptr;
    countdowns.clear();
}
