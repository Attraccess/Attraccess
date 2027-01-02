#pragma once

// Shapes of a drawn plugin page and the frame of a page with tabs (screen contract v2, ATT-2008). The server measures
// the page; the reader draws the shapes in their order and finds the one under a finger. Hardware-free.

#include <stddef.h>
#include <stdint.h>

#include "ui_record.hpp"
#include "ui_screen_schema.hpp"

namespace ui
{
    enum class ShapeKind : uint8_t { Box, Line, Sector };
    enum class ShapeAlign : uint8_t { Center, Left, Right };

    // A palette entry or a colour of its own.
    struct ShapeColor
    {
        bool set;
        bool custom;
        CanvasColor name;
        uint32_t rgb;
    };

    struct Shape
    {
        ShapeKind kind;
        // Box: x, y, width, height. Line: x and y of each point. Sector: centre x, y, inner and outer radius, start and
        // end in degrees clockwise from the right.
        int16_t at[MAX_LINE_POINTS * 2];
        uint8_t points; // of a line
        ShapeColor fill;
        ShapeColor edge;
        ShapeColor color; // text, symbol and line
        uint8_t edgeWidth; // or the width of a line
        uint8_t radius;
        TextStyle style;
        ShapeAlign align;
        Symbol symbol;
        uint8_t level; // how full a spool is, percent
        bool wrap;
        bool disabled;
        bool hasValue;
        uint16_t textOffset;
        uint16_t textLen; // 0 = no text
        uint16_t idOffset;
        bool tappable;
        int32_t value;
        uint8_t font; // set when the page is built, see ui_canvas.cpp
    };

    struct CanvasSpec
    {
        uint8_t count;
        Shape shapes[MAX_CANVAS_SHAPES];
    };

    // The frame of a page with tabs: chip and button in the header, tabs at the bottom as shapes of their own canvas.
    struct TabsSpec
    {
        static constexpr int SHAPES_PER_TAB = 5;

        uint8_t count;
        uint8_t shapeCount;
        Shape shapes[MAX_SCREEN_TABS * SHAPES_PER_TAB];
        bool hasStatus;
        uint16_t statusOffset;
        Tone statusTone;
        bool hasHeaderButton;
        Shape headerButton;
    };
}
