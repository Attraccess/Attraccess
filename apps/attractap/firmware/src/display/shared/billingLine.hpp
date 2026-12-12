#pragma once

#include "../fonts/attractap_fonts.hpp"
#include "../i18n.hpp"
#include "../theme.hpp"

// The tappable line of the resource details that leads to the price or the cost page:
// "Price            1,00 EUR + 0,25 EUR/min  >"
class BillingLine
{
public:
    static constexpr int32_t Height = 48;
    static constexpr int32_t Padding = 12;
    static constexpr int32_t Gap = 12;

    void create(lv_obj_t *parent, lv_event_cb_t onClick, void *userData)
    {
        root = lv_button_create(parent);
        DisplayTheme::secondaryButton(root);
        lv_obj_set_size(root, lv_pct(100), Height);
        lv_obj_add_flag(root, LV_OBJ_FLAG_SCROLL_ON_FOCUS);
        lv_obj_remove_flag(root, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_style_pad_hor(root, Padding, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(root, 0, LV_PART_MAIN);
        lv_obj_set_flex_flow(root, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(root, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(root, Gap, LV_PART_MAIN);
        label = lv_label_create(root);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_16, 0);
        lv_obj_set_style_text_color(label, DisplayTheme::muted(), 0);
        value = lv_label_create(root);
        lv_obj_set_flex_grow(value, 1);
        lv_obj_set_style_text_align(value, LV_TEXT_ALIGN_RIGHT, 0);
        auto *chevron = lv_label_create(root);
        lv_obj_set_style_text_font(chevron, &lv_font_montserrat_16, 0);
        lv_obj_set_style_text_color(chevron, DisplayTheme::muted(), 0);
        FirmwareI18n::setLabel(chevron, FirmwareI18n::Text::literal(LV_SYMBOL_RIGHT) /* i18n-data: Language-neutral LVGL icon glyph. */);
        lv_obj_add_event_cb(root, onClick, LV_EVENT_CLICKED, userData);
        hide();
    }
    void detach() { root = label = value = nullptr; }
    bool exists() const { return root != nullptr; }
    void hide() { if (root && !lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) lv_obj_add_flag(root, LV_OBJ_FLAG_HIDDEN); }
    void show(const FirmwareI18n::Text &name, const FirmwareI18n::Text &text, const lv_font_t *font, lv_color_t color)
    {
        if (!root) return;
        // Called on every loop: an unchanged line must not be drawn again.
        if (lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) lv_obj_remove_flag(root, LV_OBJ_FLAG_HIDDEN);
        FirmwareI18n::setLabel(label, name);
        if (lv_obj_get_style_text_font(value, LV_PART_MAIN) != font) lv_obj_set_style_text_font(value, font, 0);
        if (!lv_color_eq(lv_obj_get_style_text_color(value, LV_PART_MAIN), color)) lv_obj_set_style_text_color(value, color, 0);
        FirmwareI18n::setLabel(value, text);
    }
    // Room for the value next to `name` on a line `width` px wide.
    static int32_t valueWidth(const FirmwareI18n::Text &name, int32_t width)
    {
        const std::string shown = name.render(State::getActiveLanguage());
        return width - 2 * Padding - 2 - 2 * Gap - 16 - lv_text_get_width(shown.c_str(), shown.size(), &attractap_font_montserrat_latin1_16, 0);
    }

private:
    lv_obj_t *root = nullptr, *label = nullptr, *value = nullptr;
};
