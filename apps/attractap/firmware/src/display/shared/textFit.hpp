#pragma once

#include <string>

#include <lvgl.h>

#include "../i18n.hpp"

// A line that names somebody or something: a long name is shortened until the line fits in `maxLines`, so what the
// line says about it stays readable. `line` makes the line from the (shortened) name.
template <typename Line>
FirmwareI18n::Text fittingText(const std::string &name, const lv_font_t *font, int32_t width, int32_t maxLines, Line line)
{
    const auto height = [&](const std::string &text) {
        lv_point_t size;
        lv_text_get_size(&size, text.c_str(), font, 0, 0, width, LV_TEXT_FLAG_NONE);
        return size.y;
    };
    std::string shown = name;
    while (true)
    {
        const bool whole = shown.size() == name.size();
        const FirmwareI18n::Text text = line(FirmwareI18n::Text::literal(whole ? name : shown + "...") /* i18n-data: Supplied name, shortened when it is too long. */);
        const std::string rendered = text.render(State::getActiveLanguage());
        bool fits = height(rendered) <= maxLines * lv_font_get_line_height(font);
        if (fits && !whole)
        {
            // A line may break after a dot: the three stay together.
            const size_t dots = rendered.find(shown + "...") + shown.size();
            fits = height(rendered.substr(0, dots + 1)) == height(rendered.substr(0, dots + 3));
        }
        if (fits || shown.empty()) return text;
        // One whole UTF-8 character off the end, and no space before the dots.
        do
        {
            const bool continuation = (static_cast<unsigned char>(shown.back()) & 0xC0) == 0x80;
            shown.pop_back();
            if (continuation) continue;
            if (shown.empty() || shown.back() != ' ') break;
        } while (!shown.empty());
    }
}
