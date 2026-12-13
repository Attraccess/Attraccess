#pragma once

#include <string>

#include <lvgl.h>

#include "../i18n.hpp"

// The card of the resource page (ATT-1581): the one thing that matters in this state, in two lines, each with room for
// a second fact at its right. It can open the page with the rest.
class PageCard
{
public:
    static constexpr int32_t Width = 440;
    static constexpr int32_t Height = 84;
    // For texts in it, beside the arrow of a card that opens something.
    static constexpr int32_t ArrowWidth = 20;
    static constexpr int32_t TextWidth = Width - 2 * 13;

    enum class Tone : uint8_t { Neutral, Attention, Danger };

    struct Face
    {
        Tone tone = Tone::Neutral;
        FirmwareI18n::Text first, firstRight;
        FirmwareI18n::Text second, secondRight;
        lv_color_t firstRightColor{};
        bool hasFirstRightColor = false;
        bool secondRightFirst = false; // when the second line is too long, its right text stays whole
        bool opens = false;
        bool empty() const { return first.empty() && second.empty(); }
    };

    static const lv_font_t *firstFont();

    void create(lv_obj_t *parent, lv_event_cb_t onClick, void *userData);
    void detach() { root = first = firstRight = second = secondRight = arrow = nullptr; }
    // An empty face hides the card. Draws only what changed.
    void show(const Face &face);
    lv_obj_t *object() const { return root; }

private:
    lv_obj_t *root = nullptr, *first = nullptr, *firstRight = nullptr, *second = nullptr, *secondRight = nullptr, *arrow = nullptr;
    // What is drawn: the frame, and each line, so a running countdown draws only its own line again.
    std::string shown, shownTexts[2];
    int32_t heights[2] = {}, rightOffsets[2] = {};
};
