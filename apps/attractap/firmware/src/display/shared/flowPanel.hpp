#pragma once

#include <lvgl.h>

#include "resultLayout.hpp"
#include "screenChrome.hpp"

// Building blocks of the full-screen flows with a "‹ Back" header (ReaderHeader::createFlowHeader): a column with
// 10 px gaps, title and subtitle, captions, panels and full-width buttons.
namespace FlowPanel
{
    constexpr int32_t Gap = 10;
    constexpr int32_t ButtonHeight = 48;

    inline lv_obj_t *createScreen()
    {
        lv_obj_t *screen = ScreenChrome::createScreen();
        lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_style_pad_row(screen, Gap, LV_PART_MAIN);
        return screen;
    }

    // A transparent container that only arranges its children.
    inline lv_obj_t *createBox(lv_obj_t *parent, lv_flex_flow_t flow, int32_t gap)
    {
        lv_obj_t *box = lv_obj_create(parent);
        lv_obj_remove_style_all(box);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_size(box, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(box, flow);
        lv_obj_set_style_pad_row(box, gap, 0);
        lv_obj_set_style_pad_column(box, gap, 0);
        return box;
    }

    // The thin bar at the right of a container that scrolls. It covers what stands there: the container keeps room for it.
    inline void styleScrollbar(lv_obj_t *scroller)
    {
        lv_obj_set_scrollbar_mode(scroller, LV_SCROLLBAR_MODE_AUTO);
        lv_obj_set_style_width(scroller, 4, LV_PART_SCROLLBAR);
        lv_obj_set_style_radius(scroller, 2, LV_PART_SCROLLBAR);
        lv_obj_set_style_bg_color(scroller, DisplayTheme::muted(), LV_PART_SCROLLBAR);
        lv_obj_set_style_bg_opa(scroller, LV_OPA_70, LV_PART_SCROLLBAR);
    }

    inline lv_obj_t *createLine(lv_obj_t *parent, const FirmwareI18n::Text &text, const lv_font_t *font, lv_color_t color)
    {
        lv_obj_t *label = ScreenChrome::createOneLineLabel(parent, ScreenChrome::ContentWidth, font);
        lv_obj_set_style_text_color(label, color, 0);
        FirmwareI18n::setLabel(label, text);
        return label;
    }

    // The title and the muted line under it, one line each.
    inline lv_obj_t *createTitle(lv_obj_t *parent, const FirmwareI18n::Text &title, const FirmwareI18n::Text &subtitle)
    {
        lv_obj_t *box = createBox(parent, LV_FLEX_FLOW_COLUMN, 0);
        createLine(box, title, &attractap_font_montserrat_latin1_24, DisplayTheme::text());
        if (!subtitle.empty()) createLine(box, subtitle, &attractap_font_montserrat_latin1_16, DisplayTheme::muted());
        return box;
    }

    // A muted line right above the thing it names.
    inline lv_obj_t *createCaption(lv_obj_t *parent, const FirmwareI18n::Text &text)
    {
        lv_obj_t *label = createLine(parent, text, &attractap_font_montserrat_latin1_16, DisplayTheme::muted());
        lv_obj_set_style_margin_bottom(label, -4, 0);
        return label;
    }

    inline lv_obj_t *createPanel(lv_obj_t *parent, int32_t padding = 12)
    {
        lv_obj_t *panel = lv_obj_create(parent);
        DisplayTheme::applySurface(panel);
        lv_obj_remove_flag(panel, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(panel, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_size(panel, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(panel, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_style_pad_all(panel, padding, 0);
        lv_obj_set_style_pad_row(panel, 4, 0);
        return panel;
    }

    // The amber look of notices.
    inline void makeNotice(lv_obj_t *panel)
    {
        lv_obj_set_style_bg_color(panel, DisplayTheme::warningSoft(), 0);
        lv_obj_set_style_border_color(panel, DisplayTheme::warning(), 0);
        lv_obj_set_style_text_color(panel, DisplayTheme::warning(), 0);
    }

    inline lv_obj_t *createWrapped(lv_obj_t *parent, const FirmwareI18n::Text &text, const lv_font_t *font, lv_color_t color)
    {
        lv_obj_t *label = lv_label_create(parent);
        lv_obj_set_style_text_font(label, font, 0);
        lv_obj_set_style_text_color(label, color, 0);
        lv_obj_set_width(label, lv_pct(100));
        lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
        FirmwareI18n::setLabel(label, text);
        return label;
    }

    inline lv_obj_t *createWideButton(lv_obj_t *parent, const FirmwareI18n::Text &text, bool secondary, lv_event_cb_t callback,
                                      void *userData)
    {
        lv_obj_t *button = lv_button_create(parent);
        if (secondary) DisplayTheme::secondaryButton(button);
        else DisplayTheme::button(button);
        lv_obj_set_size(button, lv_pct(100), ButtonHeight);
        lv_obj_set_style_pad_hor(button, 10, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(button, 0, LV_PART_MAIN);
        lv_obj_t *label = lv_label_create(button);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, 0);
        lv_obj_set_style_max_width(label, lv_pct(100), 0);
        FirmwareI18n::setLabel(label, text);
        lv_obj_center(label);
        lv_obj_add_event_cb(button, callback, LV_EVENT_CLICKED, userData);
        return button;
    }
}
