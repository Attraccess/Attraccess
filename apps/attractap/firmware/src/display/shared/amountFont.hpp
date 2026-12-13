#pragma once

#include "../fonts/attractap_fonts.hpp"
#include <initializer_list>
#include <string>

// The largest font in which an amount fits on one line of `width` px: 48, 36, 28 or 24 px. Montserrat 48 has no euro
// sign and umlauts of its own; they come from the 36 px font.
inline const lv_font_t *amountFont(const std::string &amount, int32_t width)
{
    static lv_font_t large;
    if (!large.get_glyph_dsc)
    {
        large = lv_font_montserrat_48;
        large.fallback = &attractap_font_montserrat_latin1_36;
    }
    for (const lv_font_t *font : {static_cast<const lv_font_t *>(&large), &attractap_font_montserrat_latin1_36, &attractap_font_montserrat_latin1_28})
        if (lv_text_get_width(amount.c_str(), amount.size(), font, 0) <= width) return font;
    return &attractap_font_montserrat_latin1_24;
}
