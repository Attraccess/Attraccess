#pragma once

// Geometry and hit testing of the calendar and the timeline of a plugin screen. Both are one LVGL object that draws
// itself, so the same numbers place the pixels and find what a finger touched. Hardware-free (tests/ui-schema).

#include <stdint.h>

#include "ui_screen_record.hpp"

namespace ui
{
    struct Box
    {
        int x, y, w, h;
    };

    // One month in `width` x `height`: weekday line, 4 to 6 rows of days, legend line.
    struct CalendarGeometry
    {
        static constexpr int CELL_WIDTH = 59;
        static constexpr int GAP = 4;
        static constexpr int HEADER_HEIGHT = 22;
        static constexpr int LEGEND_LINE = 18;
        static constexpr int LEGEND_GAP = 6;
        static constexpr int MAX_ROW_HEIGHT = 51;

        int width;
        int lead;
        int dayCount;
        int rows;
        int rowHeight;

        CalendarGeometry(int width_, int height, int lead_, int dayCount_, int legendLines = 1)
            : width(width_), lead(lead_), dayCount(dayCount_), rows((lead_ + dayCount_ + DAYS_PER_WEEK - 1) / DAYS_PER_WEEK)
        {
            const int legend = legendLines * LEGEND_LINE + LEGEND_GAP;
            const int available = height - HEADER_HEIGHT - legend - (rows - 1) * GAP;
            rowHeight = available / rows;
            if (rowHeight > MAX_ROW_HEIGHT) rowHeight = MAX_ROW_HEIGHT;
            if (rowHeight < 1) rowHeight = 1;
        }

        int columnX(int column) const { return column * (width - CELL_WIDTH) / (DAYS_PER_WEEK - 1); }
        int daysBottom() const { return HEADER_HEIGHT + rows * rowHeight + (rows - 1) * GAP; }

        Box day(int day) const
        {
            const int cell = lead + day - 1;
            return {columnX(cell % DAYS_PER_WEEK), HEADER_HEIGHT + (cell / DAYS_PER_WEEK) * (rowHeight + GAP), CELL_WIDTH,
                    rowHeight};
        }

        // Day under a point, 0 for none. The gaps belong to the nearest cell: a finger is wider than they are.
        int hit(int x, int y) const
        {
            if (x < 0 || x >= width || y < HEADER_HEIGHT || y >= daysBottom() + GAP) return 0;
            const int row = (y - HEADER_HEIGHT) / (rowHeight + GAP);
            const int day = row * DAYS_PER_WEEK + x * DAYS_PER_WEEK / width - lead + 1;
            return day >= 1 && day <= dayCount ? day : 0;
        }
    };

    // The tapped day, or 0 when it is outside the month or cannot be chosen.
    inline int calendarHit(const CalendarGeometry &geometry, const char *marks, int x, int y)
    {
        const int day = geometry.hit(x, y);
        return day && marks[day - 1] != '-' ? day : 0;
    }

    // One day as a bar in `width`: touch area, tick labels, legend lines.
    struct TimelineGeometry
    {
        static constexpr int BAR_TOP = 6;
        static constexpr int BAR_HEIGHT = 34;
        static constexpr int TOUCH_HEIGHT = BAR_TOP + BAR_HEIGHT + 6; // 46: the size of a header button
        static constexpr int TICKS_TOP = TOUCH_HEIGHT;
        static constexpr int LEGEND_TOP = TICKS_TOP + 18 + 8;
        static constexpr int LEGEND_LINE = 20;

        int width;
        int spanMinutes;

        static int height(bool ticks, int legendLines)
        {
            if (legendLines) return LEGEND_TOP + legendLines * LEGEND_LINE;
            return ticks ? TICKS_TOP + 18 : TOUCH_HEIGHT;
        }
        int xAt(int minute) const { return static_cast<int>(static_cast<int32_t>(minute) * width / spanMinutes); }
        int cellX(int cell, int cellCount) const { return cell * width / cellCount; }

        // Minute under a point, -1 outside the bar. The last pixel is the last minute, never the end of the bar.
        int hit(int x, int y) const
        {
            if (y < 0 || y >= TOUCH_HEIGHT || x < -8 || x >= width + 8) return -1;
            const int clamped = x < 0 ? 0 : x >= width ? width - 1 : x;
            return static_cast<int>(static_cast<int32_t>(clamped) * spanMinutes / width);
        }

        // A press becomes a slide once the finger moved this far, more sideways than up or down. Less than the
        // distance at which LVGL starts to scroll the page (10 px).
        static constexpr int SLIDE_SLOP = 6;
        static bool startsSlide(int dx, int dy)
        {
            const int sideways = dx < 0 ? -dx : dx, upDown = dy < 0 ? -dy : dy;
            return sideways >= SLIDE_SLOP && sideways > upDown;
        }

        // Minute under a sliding finger: left or right of the bar counts as its ends, so 0 to `spanMinutes`.
        int slideMinute(int x) const
        {
            const int clamped = x < 0 ? 0 : x > width ? width : x;
            return static_cast<int>(static_cast<int32_t>(clamped) * spanMinutes / width);
        }
    };

    // The chosen time while a finger slides at `minute`. `Move` keeps its length with the middle under the finger,
    // within the bar; `End` keeps the start and puts the end under the finger, never before the start. Without a
    // chosen time there is no block, only the line under the finger (`shown` false).
    struct SlideBlock
    {
        bool shown;
        int from, to;
    };

    inline SlideBlock slidePreview(TimelineDrag drag, const TimelineRange &selected, int spanMinutes, int minute)
    {
        if (drag == TimelineDrag::None || !selected.set) return {false, 0, 0};
        if (minute < 0) minute = 0;
        if (minute > spanMinutes) minute = spanMinutes;
        if (drag == TimelineDrag::End) return {true, selected.from, minute < selected.from ? selected.from : minute};
        const int length = selected.to - selected.from;
        int from = minute - length / 2;
        if (from > spanMinutes - length) from = spanMinutes - length;
        if (from < 0) from = 0;
        return {true, from, from + length};
    }

    // Places legend entries of the given widths in centred or left-aligned lines. Returns the number of lines.
    inline int layoutLegend(const int *widths, int count, int gap, int width, bool centred, int *x, int *line)
    {
        int lines = 0;
        int first = 0;
        while (first < count)
        {
            int used = widths[first];
            int end = first + 1;
            while (end < count && used + gap + widths[end] <= width) used += gap + widths[end++];
            int at = centred && used < width ? (width - used) / 2 : 0;
            for (int i = first; i < end; i++)
            {
                x[i] = at;
                line[i] = lines;
                at += widths[i] + gap;
            }
            lines++;
            first = end;
        }
        return lines;
    }
}
