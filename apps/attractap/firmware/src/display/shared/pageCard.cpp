#include "pageCard.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../theme.hpp"
#include "headerButton.hpp"
#include "labelFit.hpp"
#include "objectFlag.hpp"

namespace
{
    constexpr int32_t Pad = 12;
    constexpr int32_t ColumnGap = 12;
    constexpr int32_t LineGap = 5;

    using FirmwareI18n::Text;

    struct Line
    {
        int32_t height = 0;
        int32_t rightOffset = 0; // a smaller font at the right stands on the same baseline
    };

    int32_t ascent(const lv_font_t *font) { return lv_font_get_line_height(font) - font->base_line; }

    // A text at the left and one at the right in one line. When both do not fit in the large font, first the right one
    // gets the small one, then both; after that `rightFirst` says which of them stays whole.
    Line layLine(lv_obj_t *left, lv_obj_t *right, const Text &leftText, const Text &rightText, const lv_font_t *large,
                 const lv_font_t *small, int32_t width, bool rightFirst)
    {
        const std::string language = State::getActiveLanguage();
        const std::string leftShown = leftText.render(language), rightShown = rightText.render(language);
        const int32_t gap = leftShown.empty() || rightShown.empty() ? 0 : ColumnGap;
        const lv_font_t *leftFont = large, *rightFont = large;
        const auto total = [&] { return LabelFit::widthOf(leftShown, leftFont) + gap + LabelFit::widthOf(rightShown, rightFont) + 2; };
        if (total() > width) rightFont = small;
        if (total() > width) leftFont = small;
        int32_t leftWidth = LabelFit::widthOf(leftShown, leftFont) + 1, rightWidth = LabelFit::widthOf(rightShown, rightFont) + 1;
        const int32_t rightNeeds = rightWidth;
        if (leftWidth + gap + rightWidth > width)
        {
            int32_t &whole = rightFirst ? rightWidth : leftWidth, &cut = rightFirst ? leftWidth : rightWidth;
            whole = LV_MIN(whole, width);
            cut = LV_MAX(width - gap - whole, 0);
        }
        lv_obj_set_flag(left, LV_OBJ_FLAG_HIDDEN, leftShown.empty());
        lv_obj_set_flag(right, LV_OBJ_FLAG_HIDDEN, rightShown.empty() || (rightWidth < rightNeeds && rightWidth < 3 * ColumnGap));
        LabelFit::set(left, leftText, {leftFont}, leftWidth);
        LabelFit::set(right, rightText, {rightFont}, rightWidth);
        return {lv_font_get_line_height(leftFont), ascent(leftFont) - ascent(rightFont)};
    }

    void setColor(lv_obj_t *label, lv_color_t color) { lv_obj_set_style_text_color(label, color, LV_PART_MAIN); }
}

const lv_font_t *PageCard::firstFont() { return &attractap_font_montserrat_latin1_20; }

void PageCard::create(lv_obj_t *parent, lv_event_cb_t onClick, void *userData)
{
    root = lv_button_create(parent);
    DisplayTheme::secondaryButton(root);
    ReaderHeader::keepButtonInBounds(root);
    lv_obj_set_size(root, Width, Height);
    lv_obj_set_style_pad_all(root, 0, LV_PART_MAIN);
    lv_obj_remove_flag(root, LV_OBJ_FLAG_SCROLLABLE);
    for (lv_obj_t **label : {&first, &firstRight, &second, &secondRight, &arrow})
    {
        *label = lv_label_create(root);
        FirmwareI18n::setLabel(*label, Text::literal("") /* i18n-data: Empty control caption; no prose. */);
    }
    lv_obj_set_style_text_font(arrow, &lv_font_montserrat_16, LV_PART_MAIN);
    setColor(arrow, DisplayTheme::text());
    FirmwareI18n::setLabel(arrow, Text::literal(LV_SYMBOL_RIGHT) /* i18n-data: Language-neutral LVGL icon glyph. */);
    lv_obj_add_event_cb(root, onClick, LV_EVENT_CLICKED, userData);
    lv_obj_add_flag(root, LV_OBJ_FLAG_HIDDEN);
    shown.clear();
}

void PageCard::show(const Face &face)
{
    if (!root) return;
    setFlagIfChanged(root, LV_OBJ_FLAG_HIDDEN, face.empty());
    if (face.empty()) return;
    const std::string locale = State::getActiveLanguage();
    const auto words = [&](const Text &left, const Text &right) { return left.render(locale) + '\x1f' + right.render(locale); };
    const std::string texts[2] = {words(face.first, face.firstRight), words(face.second, face.secondRight)};
    std::string next = locale + std::to_string(static_cast<int>(face.tone)) + (face.opens ? ">" : "") + (face.secondRightFirst ? "r" : "") +
                       (texts[1].size() > 1 ? "2" : "1");
    if (face.hasFirstRightColor) next += std::to_string(lv_color_to_u32(face.firstRightColor));
    const bool frameChanged = next != shown;
    if (!frameChanged && texts[0] == shownTexts[0] && texts[1] == shownTexts[1]) return;
    shown = next;

    const bool attention = face.tone == Tone::Attention, danger = face.tone == Tone::Danger;
    const lv_color_t accent = danger ? DisplayTheme::danger() : DisplayTheme::warning();
    if (frameChanged)
    {
        DisplayTheme::button(root, danger ? DisplayTheme::dangerSoft() : attention ? DisplayTheme::warningSoft() : DisplayTheme::surface(),
                             DisplayTheme::text());
        lv_obj_set_style_border_width(root, 1, LV_PART_MAIN);
        lv_obj_set_style_border_color(root, danger || attention ? accent : DisplayTheme::border(), LV_PART_MAIN);
        lv_obj_set_flag(root, LV_OBJ_FLAG_CLICKABLE, face.opens);
        lv_obj_set_flag(arrow, LV_OBJ_FLAG_HIDDEN, !face.opens);
        setColor(first, DisplayTheme::text());
        setColor(firstRight, face.hasFirstRightColor ? face.firstRightColor : DisplayTheme::text());
        setColor(second, danger || attention ? accent : DisplayTheme::muted());
        setColor(secondRight, DisplayTheme::muted());
    }

    const bool hasSecond = !face.second.empty() || !face.secondRight.empty();
    Line lines[2];
    const int32_t arrowWidth = face.opens ? ArrowWidth : 0;
    if (frameChanged || texts[0] != shownTexts[0])
        lines[0] = layLine(first, firstRight, face.first, face.firstRight, firstFont(), &attractap_font_montserrat_latin1_16,
                           TextWidth - arrowWidth, true);
    if (frameChanged || texts[1] != shownTexts[1])
        lines[1] = layLine(second, secondRight, face.second, face.secondRight, &attractap_font_montserrat_latin1_16,
                           &attractap_font_montserrat_latin1_14, TextWidth, face.secondRightFirst);
    for (int i : {0, 1})
    {
        shownTexts[i] = texts[i];
        heights[i] = lines[i].height ? lines[i].height : heights[i];
        rightOffsets[i] = lines[i].height ? lines[i].rightOffset : rightOffsets[i];
    }
    const int32_t firstHeight = heights[0], secondHeight = heights[1];
    const int32_t content = hasSecond ? firstHeight + LineGap + secondHeight : firstHeight;
    const int32_t top = (Height - 2 - content) / 2;
    lv_obj_align(first, LV_ALIGN_TOP_LEFT, Pad, top);
    lv_obj_align(firstRight, LV_ALIGN_TOP_RIGHT, -Pad - arrowWidth, top + rightOffsets[0]);
    lv_obj_align(arrow, LV_ALIGN_TOP_RIGHT, -Pad, top + (firstHeight - lv_font_get_line_height(&lv_font_montserrat_16)) / 2);
    lv_obj_align(second, LV_ALIGN_TOP_LEFT, Pad, top + firstHeight + LineGap);
    lv_obj_align(secondRight, LV_ALIGN_TOP_RIGHT, -Pad, top + firstHeight + LineGap + rightOffsets[1]);
}
