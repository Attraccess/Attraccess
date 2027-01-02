#pragma once

// Calendar and timeline of a plugin screen (ATT-1572). Each is one LVGL object that draws itself and finds the
// touched day or minute with ui_screen_geometry.hpp: an object per day would cost about 30 KB of the LVGL pool.

#include <lvgl.h>

#include <functional>

#include "ui_screen_record.hpp"

namespace ui
{
    struct ScreenView;

    // A drawn part of a page: its canvas, its tabs or the button in its header.
    struct CanvasView
    {
        ScreenView *view = nullptr;
        const Shape *shapes = nullptr;
        int count = 0;
        int pressed = -1; // under the finger
        int busy = -1;    // tapped, until the answer arrives
    };

    // One plugin screen on display. Outlives the widgets, which point to it.
    struct ScreenView
    {
        const ScreenRecord *record = nullptr;
        // A tap on a button, a day (`value` = day of the month) or the timeline (`value` = minute). Returns false when
        // the tap does not count (one is under way already).
        std::function<bool(const char *id, bool hasValue, int32_t value)> onTap;
        // What was tapped last, highlighted until the answer arrives; -1 = none.
        int busyDay = -1;
        int busyMinute = -1;
        // A finger on a timeline with `drag`: where it went down, whether it slides, and the minute under it while it
        // does (-1 = no slide). Only one message goes out, when it lets go. `slid` keeps the click after it from
        // counting as a tap.
        int pressX = 0, pressY = 0;
        bool pressed = false;
        bool sliding = false;
        bool slid = false;
        int dragMinute = -1;
        lv_obj_t *calendar = nullptr;
        lv_obj_t *timeline = nullptr;
        CanvasView canvas, tabs, headerButton;
        lv_obj_t *canvasObj = nullptr;
    };

    // `width` is the width the widget gets; the calendar takes the free height of its column.
    lv_obj_t *createCalendar(lv_obj_t *parent, ScreenView *view);
    lv_obj_t *createTimeline(lv_obj_t *parent, ScreenView *view, int32_t width);
    // Draws `shapes` of the record on display. Fits their texts, so they are written to.
    lv_obj_t *createCanvas(lv_obj_t *parent, ScreenView *view, CanvasView *canvas, Shape *shapes, int count, int32_t width,
                           int32_t height);

    namespace draw
    {
        void rect(lv_layer_t *layer, int32_t x, int32_t y, int32_t w, int32_t h, lv_color_t color, int32_t radius = 0);
        void border(lv_layer_t *layer, int32_t x, int32_t y, int32_t w, int32_t h, lv_color_t color, int32_t width,
                    int32_t radius);
        // One line; `text` must outlive the frame. `y` is the top of the line.
        void text(lv_layer_t *layer, int32_t x, int32_t y, int32_t w, const char *text, const lv_font_t *font,
                  lv_color_t color, lv_text_align_t align);
        // Part of a ring, clockwise from the right in degrees.
        void sector(lv_layer_t *layer, int32_t x, int32_t y, int32_t inner, int32_t outer, int32_t from, int32_t to,
                    lv_color_t color);
        // In a square of `size`; a spool has its own size and stands in the middle of it. `level`: how full a spool is.
        void symbol(lv_layer_t *layer, int32_t x, int32_t y, int32_t size, Symbol symbol, lv_color_t color, int level);
        void path(lv_layer_t *layer, const int16_t *points, int count, int32_t x, int32_t y, int32_t width, lv_color_t color);
        int32_t textWidth(const char *text, const lv_font_t *font);
    }
}
