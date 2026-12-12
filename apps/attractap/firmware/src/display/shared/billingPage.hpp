#pragma once

#include "../fonts/attractap_fonts.hpp"
#include "../i18n.hpp"
#include "../theme.hpp"
#include "screenChrome.hpp"

// What the balance, price and cost pages share: the screen of the signed-in pages (header at 20/20, 440 px wide) and
// its texts.
namespace BillingPage
{
    constexpr int32_t Margin = 20;
    constexpr int32_t Width = 480 - 2 * Margin;

    inline lv_obj_t *createScreen()
    {
        lv_obj_t *screen = lv_obj_create(nullptr);
        lv_obj_remove_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
        DisplayTheme::applyScreen(screen);
        lv_obj_set_style_pad_all(screen, Margin, LV_PART_MAIN);
        lv_obj_set_style_pad_bottom(screen, ScreenChrome::Bottom, LV_PART_MAIN);
        return screen;
    }

    // `y` counts from the top of the display.
    inline lv_obj_t *createLine(lv_obj_t *screen, int32_t y, const lv_font_t *font, lv_color_t color)
    {
        lv_obj_t *label = ScreenChrome::createOneLineLabel(screen, Width, font);
        lv_obj_set_style_text_color(label, color, 0);
        lv_obj_align(label, LV_ALIGN_TOP_LEFT, 0, y - Margin);
        return label;
    }

    // A wrapping note of any length.
    inline lv_obj_t *createNote(lv_obj_t *parent, const FirmwareI18n::Text &text, lv_color_t color)
    {
        lv_obj_t *label = lv_label_create(parent);
        lv_obj_set_width(label, lv_pct(100));
        lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_16, 0);
        lv_obj_set_style_text_line_space(label, 4, 0);
        lv_obj_set_style_text_color(label, color, 0);
        FirmwareI18n::setLabel(label, text);
        return label;
    }

    inline lv_obj_t *createButton(lv_obj_t *parent, const FirmwareI18n::Text &text, bool secondary, lv_event_cb_t onClick, void *userData)
    {
        lv_obj_t *button = lv_button_create(parent);
        if (secondary) DisplayTheme::secondaryButton(button);
        else DisplayTheme::button(button);
        lv_obj_set_size(button, lv_pct(100), 50);
        lv_obj_t *label = lv_label_create(button);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, 0);
        FirmwareI18n::setLabel(label, text);
        lv_obj_center(label);
        lv_obj_add_event_cb(button, onClick, LV_EVENT_CLICKED, userData);
        return button;
    }
}
