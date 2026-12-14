#pragma once

#include <algorithm>
#include <initializer_list>
#include <string>

#include <lvgl.h>

#include "textFit.hpp"

// Texts in places of a fixed size: the largest font that shows the whole text, and dots as the last resort.
namespace LabelFit
{
    inline int32_t widthOf(const std::string &text, const lv_font_t *font)
    {
        return lv_text_get_width(text.c_str(), text.size(), font, 0);
    }

    inline int32_t heightOf(const std::string &text, const lv_font_t *font, int32_t width)
    {
        lv_point_t size;
        lv_text_get_size(&size, text.c_str(), font, 0, 0, width, LV_TEXT_FLAG_NONE);
        return size.y;
    }

    // Gives `label` the text, a font of `fonts` (largest first) and a fixed size of `width` by at most `maxLines`
    // lines. A smaller font comes before a second line only while the text still fits on one.
    inline void set(lv_obj_t *label, const FirmwareI18n::Text &text, std::initializer_list<const lv_font_t *> fonts,
                    int32_t width, int32_t maxLines = 1)
    {
        std::string shown = text.render(State::getActiveLanguage());
        const lv_font_t *font = nullptr;
        int32_t lines = 1;
        for (int32_t allowed = 1; allowed <= maxLines && !font; ++allowed)
            for (const lv_font_t *candidate : fonts)
            {
                if (allowed == 1 ? widthOf(shown, candidate) > width
                                 : heightOf(shown, candidate, width) > allowed * lv_font_get_line_height(candidate))
                    continue;
                font = candidate;
                lines = allowed;
                break;
            }
        FirmwareI18n::Text fitting = text;
        if (!font)
        {
            font = *(fonts.end() - 1);
            lines = maxLines;
            // More than any of these lines holds; the rest of a long text need not be measured.
            size_t end = std::min<size_t>(shown.size(), 100 * maxLines);
            while (end < shown.size() && (static_cast<unsigned char>(shown[end]) & 0xC0) == 0x80) --end;
            shown.resize(end);
            fitting = fittingText(shown, font, width, lines, [](const FirmwareI18n::Text &part) { return part; });
        }
        lv_obj_set_style_text_font(label, font, LV_PART_MAIN);
        lv_obj_set_size(label, width, lines * lv_font_get_line_height(font));
        // Not the dots of LVGL: they need a layout pass, and get lost at the end of a second line.
        lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
        FirmwareI18n::setLabel(label, fitting);
    }
}
