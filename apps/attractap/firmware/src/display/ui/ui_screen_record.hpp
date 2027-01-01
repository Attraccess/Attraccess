#pragma once

// Fixed-capacity record of one plugin screen (UI_SCREEN_OPEN, ATT-1572) and its parser. Parsed on the task that
// dispatches inbound messages; nothing refers back to the JSON document. ui_screen_builder.cpp draws it.
// Hardware-free: tests/ui-schema parses the shared fixtures in tests/ui-fixtures/screens with it.

#include <ArduinoJson.h>

#include <stddef.h>
#include <stdint.h>

#include "ui_canvas_record.hpp"
#include "ui_record.hpp"
#include "ui_screen_schema.hpp"

namespace ui
{
    constexpr size_t SCREEN_ID_CHARS = 22;
    constexpr int DAYS_PER_WEEK = 7;

    enum class TimelineLegend : uint8_t { Free, Reserved, Maintenance, Own, Selected, Previous };
    // What a finger sliding along the timeline does: nothing (taps only), move the chosen time, or move its end.
    enum class TimelineDrag : uint8_t { None, Move, End };

    // Offsets point into the pool of the record.
    struct CalendarSpec
    {
        uint8_t node; // index in `tree.nodes`
        uint8_t lead; // empty cells before day 1
        uint8_t dayCount;
        uint8_t today;    // day of the month, 0 = not in this month
        uint8_t selected; // same
        uint16_t marks;   // one character per day: '-' cannot be chosen, 'm' mostly free, 's' some times left
        uint16_t weekdays[DAYS_PER_WEEK];
        uint16_t legendMostly;
        uint16_t legendSome;
        uint16_t legendToday;
        uint16_t legendUnavailable;
    };

    struct TimelineRange
    {
        bool set;
        uint16_t from; // minutes from the start of the bar
        uint16_t to;
    };

    struct TimelineSpec
    {
        uint8_t node;
        uint8_t tickCount;
        uint8_t legendCount;
        uint16_t spanMinutes;
        uint16_t cellCount;
        uint16_t cells; // f free, r reserved, m maintenance, x unavailable, o own
        TimelineRange selected;
        TimelineRange previous;
        TimelineDrag drag;
        struct Tick
        {
            uint16_t at;
            uint16_t label;
        } ticks[MAX_TIMELINE_TICKS];
        struct Legend
        {
            TimelineLegend kind;
            uint16_t label;
        } legend[MAX_TIMELINE_LEGEND];
    };

    struct ScreenRecord
    {
        char screenId[SCREEN_ID_CHARS + 1];
        char owner[MAX_OWNER_CHARS + 1];
        uint32_t resourceId;
        uint32_t revision;
        bool backIsAction;
        // False when the tree cannot be drawn; screenId and revision are valid even then, so the server can be told.
        bool renderable;
        uint8_t actionCount;
        bool hasCalendar;
        bool hasTimeline;
        Node actions[MAX_SCREEN_ACTIONS];
        CalendarSpec calendar; // at most one of each per screen
        TimelineSpec timeline;
        CanvasSpec canvas;
        TabsSpec tabs;
        uint16_t titleOffset;
        SlotRecord tree; // body nodes and the pool of every string

        const char *title() const { return tree.pool + titleOffset; }
        const char *str(uint16_t offset) const { return tree.pool + offset; }
        int nodeCount() const { return tree.nodeCount + actionCount; }
    };

    // Parses a UI_SCREEN_OPEN payload. `out.screenId` is empty when the payload does not even name a screen.
    Verdict parseScreenOpen(JsonObjectConst payload, size_t payloadBytes, ScreenRecord &out);

    ScreenRecord *allocScreenRecord();
    void freeScreenRecord(ScreenRecord *rec);
}
