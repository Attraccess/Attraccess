#pragma once

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

// "Jana Beck, Sam Okoye +4": the first `shown` names and how many of `count` people are not named.
inline std::string receiverNames(const std::vector<std::string> &names, uint16_t count, size_t shown = SIZE_MAX)
{
    shown = std::min(shown, names.size());
    std::string text;
    for (size_t i = 0; i < shown; ++i) text += (i ? ", " : "") + names[i];
    if (count > shown) text += " +" + std::to_string(count - shown);
    return text;
}
