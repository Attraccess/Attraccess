#pragma once

// Sizes of a page with tabs and hit testing of its shapes. Hardware-free (tests/ui-schema).

#include <math.h>

#include "ui_canvas_record.hpp"

namespace ui
{
    constexpr int MAX_CANVAS_NUMBER = 480;

    // A page with tabs: header, canvas or body, tabs. The same places on every page, so nothing moves between them.
    struct TabBar
    {
        static constexpr int WIDTH = 480;
        static constexpr int HEIGHT = 70;
        static constexpr int TOP = 480 - HEIGHT;
        static constexpr int LINE = 3;
        static constexpr int SYMBOL = 26;
        static constexpr int SYMBOL_TOP = 12;
        static constexpr int TEXT_TOP = 42;
        static constexpr int TEXT_HEIGHT = 20;
        static constexpr int DOT = 10;
        static constexpr int HEADER_TOP = 8;
        static constexpr int HEADER_BUTTON = 46;
        static constexpr int BODY_TOP = 60;
        static constexpr int BODY_LEFT = (WIDTH - CANVAS_WIDTH) / 2;
    };
    static_assert(TabBar::BODY_TOP + CANVAS_HEIGHT <= TabBar::TOP, "the canvas ends above the tabs");

    inline bool shapeContains(const Shape &shape, int x, int y)
    {
        const int16_t *at = shape.at;
        if (shape.kind == ShapeKind::Box) return x >= at[0] && x < at[0] + at[2] && y >= at[1] && y < at[1] + at[3];
        if (shape.kind != ShapeKind::Sector) return false;
        const float dx = static_cast<float>(x - at[0]), dy = static_cast<float>(y - at[1]);
        const float distance = sqrtf(dx * dx + dy * dy);
        if (distance < static_cast<float>(at[2]) || distance > static_cast<float>(at[3])) return false;
        float angle = atan2f(dy, dx) * 57.29578f; // clockwise from the right, as y grows downwards
        while (angle < static_cast<float>(at[4])) angle += 360.0f;
        const int end = at[5] > at[4] ? at[5] : at[5] + 360;
        return angle <= static_cast<float>(end);
    }

    // Index of the shape a tap at a point is for, -1 for none: the topmost that can be tapped. One that is switched off
    // takes the tap away from what lies under it.
    inline int shapeHit(const Shape *shapes, int count, int x, int y)
    {
        for (int i = count - 1; i >= 0; i--)
            if (shapes[i].tappable && shapeContains(shapes[i], x, y)) return shapes[i].disabled ? -1 : i;
        return -1;
    }
}
