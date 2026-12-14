#include "pageButton.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../theme.hpp"
#include "headerButton.hpp"
#include "labelFit.hpp"

namespace
{
    constexpr int32_t PadTile = 12;
    constexpr int32_t PadMain = 8;
    constexpr int32_t Border = 1;
    constexpr int32_t LineGap = 1;

    lv_obj_t *createLabel(lv_obj_t *parent)
    {
        lv_obj_t *label = lv_label_create(parent);
        FirmwareI18n::setLabel(label, FirmwareI18n::Text::literal("") /* i18n-data: Empty control caption; no prose. */);
        return label;
    }
}

void PageButton::create(lv_obj_t *parent, bool isMain)
{
    main = isMain;
    button = lv_button_create(parent);
    DisplayTheme::secondaryButton(button);
    ReaderHeader::keepButtonInBounds(button);
    lv_obj_remove_flag(button, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_pad_all(button, 0, LV_PART_MAIN);
    title = createLabel(button);
    if (!isMain) return;
    // It stays in place where a thumb starts to scroll: a finger that leaves it pressed nothing, here or elsewhere.
    lv_obj_remove_flag(button, LV_OBJ_FLAG_PRESS_LOCK);
    lv_obj_add_event_cb(button, [](lv_event_t *event) {
        if (lv_indev_t *input = lv_event_get_indev(event)) lv_indev_wait_release(input);
    }, LV_EVENT_PRESS_LOST, nullptr);
}

void PageButton::dress(Look look)
{
    switch (look)
    {
    case Look::Primary: DisplayTheme::button(button); break;
    case Look::Amber: DisplayTheme::button(button, DisplayTheme::warning()); break;
    case Look::Red: DisplayTheme::button(button, DisplayTheme::danger()); break;
    case Look::SoftRed: DisplayTheme::button(button, DisplayTheme::dangerSoft(), DisplayTheme::danger()); break;
    case Look::Tinted:
    case Look::Selected:
        DisplayTheme::button(button, DisplayTheme::primarySoft(), DisplayTheme::onPrimarySoft());
        lv_obj_set_style_border_width(button, look == Look::Selected ? 2 : Border, LV_PART_MAIN);
        lv_obj_set_style_border_color(button, DisplayTheme::primary(), LV_PART_MAIN);
        break;
    default:
        DisplayTheme::secondaryButton(button);
        if (look == Look::Attention) lv_obj_set_style_border_color(button, DisplayTheme::warning(), LV_PART_MAIN);
        if (look == Look::Destructive) lv_obj_set_style_text_color(button, DisplayTheme::danger(), LV_PART_MAIN);
        break;
    }
    if (second)
        lv_obj_set_style_text_color(second, look == Look::Attention ? DisplayTheme::warning() : DisplayTheme::muted(), LV_PART_MAIN);
}

void PageButton::show(const Face &face, int32_t width)
{
    const std::string locale = State::getActiveLanguage();
    const std::string next = locale + '\x1f' + face.title.render(locale) + '\x1f' + face.second.render(locale) + '\x1f' +
                             std::to_string(static_cast<int>(face.look)) + (face.disabled ? "-" : "+") + std::to_string(width) + (face.glyph ? face.glyph : "");
    if (next == shown) return;
    shown = next;

    const bool hasSecond = !face.second.empty();
    if (hasSecond && !second) second = createLabel(button);
    if (!hasSecond && second)
    {
        lv_obj_delete(second);
        second = nullptr;
    }
    dress(face.look);
    lv_obj_set_state(button, LV_STATE_DISABLED, face.disabled);
    lv_obj_set_style_opa(button, face.disabled ? LV_OPA_50 : LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_size(button, width, Height);

    if (face.glyph)
    {
        lv_obj_set_style_text_font(title, &lv_font_montserrat_20, LV_PART_MAIN);
        lv_obj_set_size(title, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
        FirmwareI18n::setDynamicLabel(title, face.glyph) /* i18n-data: Language-neutral LVGL icon glyph. */;
        lv_obj_center(title);
        return;
    }
    const int32_t textWidth = width - 2 * ((main ? PadMain : PadTile) + Border);
    if (main)
    {
        // Three buttons side by side have one size of text, whichever of them would hold a larger one.
        if (width < TileWidth)
            LabelFit::set(title, face.title, {&attractap_font_montserrat_latin1_18, &attractap_font_montserrat_latin1_16}, textWidth, 2);
        else
            LabelFit::set(title, face.title, {&attractap_font_montserrat_latin1_20, &attractap_font_montserrat_latin1_18, &attractap_font_montserrat_latin1_16},
                          textWidth, 2);
        lv_obj_set_style_text_align(title, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
        lv_obj_center(title);
        return;
    }
    LabelFit::set(title, face.title, {&attractap_font_montserrat_latin1_18, &attractap_font_montserrat_latin1_16}, textWidth, hasSecond ? 1 : 2);
    if (!hasSecond)
    {
        lv_obj_align(title, LV_ALIGN_LEFT_MID, PadTile, 0);
        return;
    }
    LabelFit::set(second, face.second, {&attractap_font_montserrat_latin1_14}, textWidth);
    const int32_t titleHeight = lv_font_get_line_height(lv_obj_get_style_text_font(title, LV_PART_MAIN));
    const int32_t secondHeight = lv_font_get_line_height(&attractap_font_montserrat_latin1_14);
    const int32_t top = (Height - 2 * Border - titleHeight - LineGap - secondHeight) / 2;
    lv_obj_align(title, LV_ALIGN_TOP_LEFT, PadTile, top);
    lv_obj_align(second, LV_ALIGN_TOP_LEFT, PadTile, top + titleHeight + LineGap);
}
