#pragma once

// Parser pieces ui_record.cpp (slots) shares with ui_screen_record.cpp (plugin screens). Not for other code.

#include "ui_record.hpp"

namespace ui::parse
{
    struct TextRule
    {
        int maxChars;
        bool allowEmpty = false;
        // Slots sit on the host's own page, so they may not show a core status string. A plugin screen is a page of
        // its own with the plugin's title, where "Maintenance" is a legend entry.
        bool rejectCoreStrings = true;
    };

    // Copies sanitized text into the record's pool.
    bool takeString(SlotRecord &rec, JsonVariantConst v, const TextRule &rule, uint16_t &offset, uint16_t &len, Verdict &err);
    // Absent is Tone::None.
    bool toneOf(JsonVariantConst v, Tone &out, Verdict &err);
    bool idValid(const char *s, size_t maxLen);
    // Absent is false; anything but a boolean is an invalid shape.
    bool takeBool(JsonVariantConst v, bool &out, Verdict &err);

    // One node of the slot schema. `allowButtons` is true for the actions slot and for screens.
    Verdict fillSlotNode(SlotRecord &rec, bool allowButtons, JsonObjectConst o, Node &node);
    // A button with every attribute of the screen contract.
    Verdict fillButton(SlotRecord &rec, JsonObjectConst o, Node &node, bool rejectCoreStrings);

    // Fills one node of a screen; `context` is the parser's own state.
    using NodeFiller = Verdict (*)(void *context, SlotRecord &rec, JsonObjectConst o, Node &node);
    // Appends the tree under `root` to `rec`, pre-order.
    Verdict flattenWith(SlotRecord &rec, JsonObjectConst root, NodeFiller fill, void *context);
}
