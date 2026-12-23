#include "ui_screen_widgets.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../theme.hpp"
#include "ui_screen_geometry.hpp"

namespace ui
{
    namespace
    {
        constexpr int SWATCH = 12;
        constexpr int SWATCH_GAP = 6;
        constexpr int ENTRY_GAP = 14;
        const lv_font_t *const SMALL_FONT = &attractap_font_montserrat_latin1_14;

        lv_color_t freeColor() { return DisplayTheme::successSoft(); }
        lv_color_t reservedColor() { return lv_color_hex(0x8A6A3A); }
        lv_color_t maintenanceColor() { return lv_color_hex(0x70454B); }
        // The reader's own other bookings: between "reserved" and the chosen time.
        lv_color_t ownColor() { return lv_color_hex(0x41707A); }
        // The background at 72 % over the free colour.
        lv_color_t unavailableColor() { return lv_color_hex(0x172826); }

        lv_color_t cellColor(char cell)
        {
            switch (cell)
            {
            case 'r': return reservedColor();
            case 'm': return maintenanceColor();
            case 'x': return unavailableColor();
            case 'o': return ownColor();
            default: return freeColor();
            }
        }

        // A part of the bar; the ends of the bar are round.
        void drawPart(lv_layer_t *layer, const lv_area_t &at, int top, int from, int to, int width, lv_color_t color)
        {
            constexpr int H = TimelineGeometry::BAR_HEIGHT;
            constexpr int R = DisplayTheme::Radius;
            const bool first = from <= 0, last = to >= width;
            const int w = to - from;
            if ((!first && !last) || w < 2 * R)
            {
                draw::rect(layer, at.x1 + from, top, w, H, color);
                return;
            }
            draw::rect(layer, at.x1 + from, top, w, H, color, R);
            if (!first) draw::rect(layer, at.x1 + from, top, R, H, color);
            if (!last) draw::rect(layer, at.x1 + to - R, top, R, H, color);
        }

        void dashedLine(lv_layer_t *layer, int x1, int y1, int x2, int y2)
        {
            lv_draw_line_dsc_t dsc;
            lv_draw_line_dsc_init(&dsc);
            dsc.color = DisplayTheme::onPrimarySoft();
            dsc.width = 2;
            dsc.dash_width = 5;
            dsc.dash_gap = 4;
            dsc.p1.x = x1;
            dsc.p1.y = y1;
            dsc.p2.x = x2;
            dsc.p2.y = y2;
            lv_draw_line(layer, &dsc);
        }

        void dashedBox(lv_layer_t *layer, int x, int y, int w, int h)
        {
            dashedLine(layer, x, y + 1, x + w, y + 1);
            dashedLine(layer, x, y + h - 1, x + w, y + h - 1);
            dashedLine(layer, x + 1, y, x + 1, y + h);
            dashedLine(layer, x + w - 1, y, x + w - 1, y + h);
        }

        struct Legend
        {
            int x[MAX_TIMELINE_LEGEND];
            int line[MAX_TIMELINE_LEGEND];
            int lines;
        };

        Legend legendOf(const ScreenRecord &rec, int width)
        {
            const TimelineSpec &t = rec.timeline;
            Legend legend{};
            int widths[MAX_TIMELINE_LEGEND];
            for (int i = 0; i < t.legendCount; i++)
                widths[i] = SWATCH + SWATCH_GAP + draw::textWidth(rec.str(t.legend[i].label), SMALL_FONT);
            legend.lines = layoutLegend(widths, t.legendCount, ENTRY_GAP, width, false, legend.x, legend.line);
            return legend;
        }

        void drawSwatch(lv_layer_t *layer, int x, int y, TimelineLegend kind)
        {
            switch (kind)
            {
            // Brighter than in the bar: 12 px of the bar colour would not show on the background.
            case TimelineLegend::Free: draw::rect(layer, x, y, SWATCH, SWATCH, lv_color_hex(0x2C6A4A), 2); break;
            case TimelineLegend::Reserved: draw::rect(layer, x, y, SWATCH, SWATCH, reservedColor(), 2); break;
            case TimelineLegend::Maintenance: draw::rect(layer, x, y, SWATCH, SWATCH, maintenanceColor(), 2); break;
            case TimelineLegend::Own: draw::rect(layer, x, y, SWATCH, SWATCH, ownColor(), 2); break;
            case TimelineLegend::Selected: draw::rect(layer, x, y, SWATCH, SWATCH, DisplayTheme::primary(), 2); break;
            case TimelineLegend::Previous: dashedBox(layer, x, y, SWATCH, SWATCH); break;
            }
        }

        void drawBar(lv_layer_t *layer, const lv_area_t &at, const ScreenView &view, const TimelineGeometry &geometry)
        {
            const ScreenRecord &rec = *view.record;
            const TimelineSpec &t = rec.timeline;
            const int top = at.y1 + TimelineGeometry::BAR_TOP;
            constexpr int H = TimelineGeometry::BAR_HEIGHT;
            const char *cells = rec.str(t.cells);
            // Equal neighbours are one part: a day of 288 cells has a handful of them.
            for (int from = 0; from < t.cellCount;)
            {
                int to = from + 1;
                while (to < t.cellCount && cells[to] == cells[from]) to++;
                drawPart(layer, at, top, geometry.cellX(from, t.cellCount), geometry.cellX(to, t.cellCount), geometry.width,
                         cellColor(cells[from]));
                from = to;
            }
            // While a finger slides, the chosen time follows it; without one only the line under the finger does.
            TimelineRange selected = t.selected;
            bool fingerLine = false;
            if (view.dragMinute >= 0)
            {
                const SlideBlock block = slidePreview(t.drag, t.selected, t.spanMinutes, view.dragMinute);
                if (block.shown) selected = {true, static_cast<uint16_t>(block.from), static_cast<uint16_t>(block.to)};
                fingerLine = !block.shown;
            }
            if (selected.set)
            {
                const int from = geometry.xAt(selected.from), to = geometry.xAt(selected.to);
                drawPart(layer, at, top, from, to, geometry.width, DisplayTheme::primary());
                draw::rect(layer, at.x1 + from, top, 2, H, DisplayTheme::text());
                draw::rect(layer, at.x1 + to - 2, top, 2, H, DisplayTheme::text());
            }
            if (t.previous.set)
            {
                const int from = geometry.xAt(t.previous.from), to = geometry.xAt(t.previous.to);
                dashedBox(layer, at.x1 + from, top, to - from, H);
            }
            const int line = fingerLine ? view.dragMinute : view.busyMinute;
            if (line >= 0)
                draw::rect(layer, at.x1 + geometry.xAt(line) - 1, at.y1, 3, TimelineGeometry::TOUCH_HEIGHT,
                           DisplayTheme::primary());
        }

        void onDraw(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            const auto *view = static_cast<const ScreenView *>(lv_event_get_user_data(e));
            if (!view->record) return;
            const ScreenRecord &rec = *view->record;
            const TimelineSpec &t = rec.timeline;
            lv_layer_t *layer = lv_event_get_layer(e);
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            const TimelineGeometry geometry{static_cast<int>(lv_obj_get_width(obj)), t.spanMinutes};
            drawBar(layer, at, *view, geometry);

            for (int i = 0; i < t.tickCount; i++)
            {
                // Centred under its minute, but never past the ends of the bar.
                const char *label = rec.str(t.ticks[i].label);
                const int width = draw::textWidth(label, SMALL_FONT);
                int x = geometry.xAt(t.ticks[i].at) - width / 2;
                if (x + width > geometry.width) x = geometry.width - width;
                if (x < 0) x = 0;
                draw::text(layer, at.x1 + x, at.y1 + TimelineGeometry::TICKS_TOP, width + 2, label, SMALL_FONT,
                           DisplayTheme::muted(), LV_TEXT_ALIGN_LEFT);
            }
            const Legend legend = legendOf(rec, geometry.width);
            for (int i = 0; i < t.legendCount; i++)
            {
                const char *label = rec.str(t.legend[i].label);
                const int x = at.x1 + legend.x[i];
                const int y = at.y1 + TimelineGeometry::LEGEND_TOP + legend.line[i] * TimelineGeometry::LEGEND_LINE;
                drawSwatch(layer, x, y + 2, t.legend[i].kind);
                draw::text(layer, x + SWATCH + SWATCH_GAP, y, draw::textWidth(label, SMALL_FONT) + 2, label, SMALL_FONT,
                           DisplayTheme::muted(), LV_TEXT_ALIGN_LEFT);
            }
        }

        // The finger, relative to the bar. False without one.
        bool fingerOn(lv_obj_t *obj, int &x, int &y)
        {
            lv_indev_t *indev = lv_indev_active();
            if (!indev) return false;
            lv_point_t point;
            lv_indev_get_point(indev, &point);
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            x = point.x - at.x1;
            y = point.y - at.y1;
            return true;
        }

        // Only the bar changes while a finger slides: the ticks and the legend below it are not drawn again.
        void invalidateBar(lv_obj_t *obj)
        {
            lv_area_t bar;
            lv_obj_get_coords(obj, &bar);
            bar.y2 = bar.y1 + TimelineGeometry::TOUCH_HEIGHT - 1;
            lv_obj_invalidate_area(obj, &bar);
        }

        // Ends a slide without sending anything; the bar shows the chosen time again.
        void dropSlide(lv_obj_t *obj, ScreenView *view)
        {
            view->pressed = false;
            if (!view->sliding) return;
            view->sliding = false;
            view->dragMinute = -1;
            lv_obj_add_flag(obj, LV_OBJ_FLAG_SCROLL_CHAIN_VER);
            invalidateBar(obj);
        }

        void onPressed(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            auto *view = static_cast<ScreenView *>(lv_event_get_user_data(e));
            dropSlide(obj, view);
            view->slid = false;
            int x = 0, y = 0;
            // Only from the bar itself. While an answer is awaited the page's blocker takes every press; the busy check
            // only guards a bar without one.
            if (!view->record || view->record->timeline.drag == TimelineDrag::None || view->busyMinute >= 0 ||
                !fingerOn(obj, x, y) || y < 0 || y >= TimelineGeometry::TOUCH_HEIGHT)
                return;
            view->pressX = x;
            view->pressY = y;
            view->pressed = true;
        }

        void onPressing(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            auto *view = static_cast<ScreenView *>(lv_event_get_user_data(e));
            int x = 0, y = 0;
            if (!view->pressed || !view->record || !fingerOn(obj, x, y)) return;
            // The page took the finger for scrolling up or down.
            if (lv_indev_get_scroll_obj(lv_indev_active())) return dropSlide(obj, view);
            if (!view->sliding)
            {
                if (!TimelineGeometry::startsSlide(x - view->pressX, y - view->pressY)) return;
                view->sliding = true;
                // From here on the page does not scroll under the finger either.
                lv_obj_remove_flag(obj, LV_OBJ_FLAG_SCROLL_CHAIN_VER);
            }
            const TimelineGeometry geometry{static_cast<int>(lv_obj_get_width(obj)), view->record->timeline.spanMinutes};
            const int minute = geometry.slideMinute(x);
            // The minute always follows the finger (it is what letting go sends); the bar is drawn again only when
            // the block moves by a pixel.
            const bool moved = view->dragMinute < 0 || geometry.xAt(minute) != geometry.xAt(view->dragMinute);
            view->dragMinute = minute;
            if (moved) invalidateBar(obj);
        }

        // The one message of a slide: the minute under the finger when it lets go, also beside the bar.
        void onReleased(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            auto *view = static_cast<ScreenView *>(lv_event_get_user_data(e));
            if (!view->sliding) return dropSlide(obj, view);
            const int minute = view->dragMinute;
            dropSlide(obj, view);
            view->slid = true;
            if (!view->record || !view->onTap || minute < 0) return;
            const ScreenRecord &rec = *view->record;
            if (!view->onTap(rec.tree.buttonId(rec.tree.nodes[rec.timeline.node]), true, minute)) return;
            // The slid time stays where the finger let go until the answer replaces the page.
            view->busyMinute = view->dragMinute = minute;
            invalidateBar(obj);
        }

        void onPressLost(lv_event_t *e)
        {
            dropSlide(static_cast<lv_obj_t *>(lv_event_get_target(e)), static_cast<ScreenView *>(lv_event_get_user_data(e)));
        }

        void onClick(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            auto *view = static_cast<ScreenView *>(lv_event_get_user_data(e));
            // A slide sent its minute when the finger let go.
            if (view->slid)
            {
                view->slid = false;
                return;
            }
            int x = 0, y = 0;
            if (!view->record || !view->onTap || !fingerOn(obj, x, y)) return;
            const ScreenRecord &rec = *view->record;
            const TimelineGeometry geometry{static_cast<int>(lv_obj_get_width(obj)), rec.timeline.spanMinutes};
            const int minute = geometry.hit(x, y);
            if (minute < 0 || !view->onTap(rec.tree.buttonId(rec.tree.nodes[rec.timeline.node]), true, minute)) return;
            view->busyMinute = minute;
            lv_obj_invalidate(obj);
        }
    }

    lv_obj_t *createTimeline(lv_obj_t *parent, ScreenView *view, int32_t width)
    {
        lv_obj_t *obj = lv_obj_create(parent);
        if (!obj) return nullptr;
        const TimelineSpec &t = view->record->timeline;
        lv_obj_remove_style_all(obj);
        lv_obj_remove_flag(obj, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_size(obj, lv_pct(100), TimelineGeometry::height(t.tickCount > 0, legendOf(*view->record, width).lines));
        lv_obj_add_event_cb(obj, onDraw, LV_EVENT_DRAW_MAIN, view);
        lv_obj_add_event_cb(obj, onClick, LV_EVENT_CLICKED, view);
        if (t.drag != TimelineDrag::None)
        {
            // A slide sideways is the bar's own: it neither scrolls the page nor counts as a gesture.
            lv_obj_remove_flag(obj, LV_OBJ_FLAG_SCROLL_CHAIN_HOR);
            lv_obj_remove_flag(obj, LV_OBJ_FLAG_GESTURE_BUBBLE);
            lv_obj_add_event_cb(obj, onPressed, LV_EVENT_PRESSED, view);
            lv_obj_add_event_cb(obj, onPressing, LV_EVENT_PRESSING, view);
            lv_obj_add_event_cb(obj, onReleased, LV_EVENT_RELEASED, view);
            lv_obj_add_event_cb(obj, onPressLost, LV_EVENT_PRESS_LOST, view);
        }
        view->timeline = obj;
        return obj;
    }
}
