#pragma once

#include <string>

#include "../../api/session_deadline.hpp"
#include "../fonts/attractap_fonts.hpp"
#include "../i18n.hpp"
#include "../screens/IScreen.hpp"
#include "../theme.hpp"
#include "durationText.hpp"
#include "maintenanceText.hpp"
#include "sessionOccupancy.hpp"

// Texts about running sessions with a supplied name in them: lists, notices and warnings share the fitting rule.
namespace SessionText
{
    inline FirmwareI18n::Text name(const std::string &value)
    {
        return FirmwareI18n::Text::literal(value) /* i18n-data: Server-supplied resource or user name; preserve exact contents. */;
    }

    inline FirmwareI18n::Text clock(const SessionDeadline &deadline)
    {
        return FirmwareI18n::Text::literal(deadline.clock()) /* i18n-data: Supplied clock time; the enclosing UI message owns its caption. */;
    }

    // The day of a stop ("14.12."), and the day with the time: what a clock time alone would hide.
    inline FirmwareI18n::Text day(const SessionDeadline &deadline)
    {
        return MaintenanceText::date({deadline.epoch, deadline.utcOffsetMinutes}, FirmwareI18n::Message::NarrowDate);
    }
    inline FirmwareI18n::Text dayAndClock(const SessionDeadline &deadline)
    {
        return FirmwareI18n::Text::format(FirmwareI18n::Message::DayAndTime, {day(deadline), clock(deadline)});
    }

    // `make(name)` as one line. A name that is too long is cut (whole characters, then "...") so the rest of the
    // sentence stays readable, in either language. `fits` tells whether a text fits the line.
    template <typename Make, typename Fits> FirmwareI18n::Text fitted(const std::string &value, Make make, Fits fits)
    {
        const std::string full = SessionOccupancy::detail::oneLine(value.c_str());
        FirmwareI18n::Text text = make(name(full));
        std::string cut = full;
        while (!fits(text))
        {
            while (!cut.empty() && (static_cast<unsigned char>(cut.back()) & 0xC0) == 0x80) cut.pop_back();
            if (!cut.empty()) cut.pop_back();
            while (!cut.empty() && cut.back() == ' ') cut.pop_back();
            if (cut.empty()) break;
            text = make(name(cut + "..."));
        }
        return text;
    }

    // The same on `label`, which needs its final width.
    template <typename Make> void setFitted(lv_obj_t *label, const std::string &value, Make make)
    {
        lv_obj_update_layout(label);
        setLabelTextIfChanged(label, fitted(value, make, [label](const FirmwareI18n::Text &text) {
            return SessionOccupancy::detail::fitsLine(text, label);
        }));
    }

    // "5:00", "14:59", "1:02:03": a countdown without a leading zero.
    inline std::string countdown(uint32_t seconds)
    {
        const std::string text = DurationText::countdown(seconds);
        return text.size() > 1 && text[0] == '0' ? text.substr(1) : text;
    }

    inline void setCountdown(lv_obj_t *label, uint32_t seconds)
    {
        setDynamicLabelTextIfChanged(label, countdown(seconds).c_str()) /* i18n-data: Numeric countdown; the enclosing UI message owns its caption. */;
    }

    // An LVGL icon glyph in `color`.
    inline lv_obj_t *createIcon(lv_obj_t *parent, const char *symbol, const lv_font_t *font, lv_color_t color)
    {
        lv_obj_t *icon = lv_label_create(parent);
        FirmwareI18n::setDynamicLabel(icon, symbol) /* i18n-data: Language-neutral LVGL icon glyph. */;
        lv_obj_set_style_text_font(icon, font, 0);
        lv_obj_set_style_text_color(icon, color, 0);
        return icon;
    }

    // "[›] Tap your NFC card ..." in a surface box: how a signed-out reader asks for a card.
    inline lv_obj_t *createCardPrompt(lv_obj_t *parent, const FirmwareI18n::Text &text)
    {
        lv_obj_t *box = lv_obj_create(parent);
        lv_obj_remove_style_all(box);
        lv_obj_set_size(box, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(box, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(box, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(box, 10, 0);
        lv_obj_set_style_pad_ver(box, 12, 0);
        lv_obj_set_style_pad_hor(box, 18, 0);
        lv_obj_set_style_radius(box, DisplayTheme::Radius, 0);
        lv_obj_set_style_bg_color(box, DisplayTheme::surface(), 0);
        lv_obj_set_style_bg_opa(box, LV_OPA_90, 0);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_SCROLLABLE);
        createIcon(box, LV_SYMBOL_RIGHT, &lv_font_montserrat_20, DisplayTheme::primary());
        lv_obj_t *label = lv_label_create(box);
        FirmwareI18n::setLabel(label, text);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_20, 0);
        lv_obj_set_style_text_color(label, DisplayTheme::text(), 0);
        return box;
    }
}
