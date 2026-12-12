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
            if (t.selected.set)
            {
                const int from = geometry.xAt(t.selected.from), to = geometry.xAt(t.selected.to);
                drawPart(layer, at, top, from, to, geometry.width, DisplayTheme::primary());
                draw::rect(layer, at.x1 + from, top, 2, H, DisplayTheme::text());
                draw::rect(layer, at.x1 + to - 2, top, 2, H, DisplayTheme::text());
            }
            if (t.previous.set)
            {
                const int from = geometry.xAt(t.previous.from), to = geometry.xAt(t.previous.to);
                dashedBox(layer, at.x1 + from, top, to - from, H);
            }
            if (view.busyMinute >= 0)
                draw::rect(layer, at.x1 + geometry.xAt(view.busyMinute) - 1, at.y1, 3, TimelineGeometry::TOUCH_HEIGHT,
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

        void onClick(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            auto *view = static_cast<ScreenView *>(lv_event_get_user_data(e));
            lv_indev_t *indev = lv_indev_active();
            if (!view->record || !view->onTap || !indev) return;
            lv_point_t point;
            lv_indev_get_point(indev, &point);
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            const ScreenRecord &rec = *view->record;
            const TimelineGeometry geometry{static_cast<int>(lv_obj_get_width(obj)), rec.timeline.spanMinutes};
            const int minute = geometry.hit(point.x - at.x1, point.y - at.y1);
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
        view->timeline = obj;
        return obj;
    }
}
