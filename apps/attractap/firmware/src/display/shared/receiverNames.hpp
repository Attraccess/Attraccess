#pragma once

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <string>
#include <utility>
#include <vector>

#include <lvgl.h>

// "Jana Beck, Sam Okoye +4": the first `shown` names and how many of `count` people are not named.
inline std::string receiverNames(const std::vector<std::string> &names, uint16_t count, size_t shown)
{
    shown = std::min(shown, names.size());
    std::string text;
    for (size_t i = 0; i < shown; ++i) text += (i ? ", " : "") + names[i];
    if (count > shown) text += " +" + std::to_string(count - shown);
    return text;
}

constexpr int32_t ReceiverLines = 2;

// As many names as fit in `maxLines` lines, then "+N" for everybody else. `line` makes the shown line from the names.
template <typename Line>
std::string fittingReceiverNames(const std::vector<std::string> &names, uint16_t count, const lv_font_t *font, int32_t width, Line line,
                                 int32_t maxLines = ReceiverLines)
{
    for (size_t shown = names.size(); shown > 0; --shown)
    {
        std::string text = receiverNames(names, count, shown);
        lv_point_t size;
        lv_text_get_size(&size, line(text).c_str(), font, 0, 0, width, LV_TEXT_FLAG_NONE);
        if (size.y <= maxLines * lv_font_get_line_height(font) || shown == 1) return text;
    }
    return std::string();
}
