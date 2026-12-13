#include "ui_screen_widgets.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../theme.hpp"
#include "ui_screen_geometry.hpp"

namespace ui
{
    namespace
    {
        constexpr int LEGEND_ENTRIES = 4;
        constexpr int SWATCH = 12;
        constexpr int SWATCH_GAP = 6;
        constexpr int ENTRY_GAP = 14;

        const lv_font_t *const DAY_FONT = &attractap_font_montserrat_latin1_18;
        const lv_font_t *const SMALL_FONT = &attractap_font_montserrat_latin1_14;

        // Drawn text must outlive the frame, so the day numbers are constants.
        const char DAY_TEXT[31][3] = {"1",  "2",  "3",  "4",  "5",  "6",  "7",  "8",  "9",  "10", "11",
                                      "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22",
                                      "23", "24", "25", "26", "27", "28", "29", "30", "31"};

        struct Legend
        {
            const char *text[LEGEND_ENTRIES];
            int x[LEGEND_ENTRIES];
            int line[LEGEND_ENTRIES];
            int lines;
        };

        // The last entry ("Grey: unavailable") explains itself and has no swatch.
        int swatchWidth(int entry) { return entry == LEGEND_ENTRIES - 1 ? 0 : SWATCH + SWATCH_GAP; }

        Legend legendOf(const ScreenRecord &rec, int width)
        {
            const CalendarSpec &c = rec.calendar;
            Legend legend{{rec.str(c.legendMostly), rec.str(c.legendSome), rec.str(c.legendToday),
                           rec.str(c.legendUnavailable)},
                          {}, {}, 0};
            int widths[LEGEND_ENTRIES];
            for (int i = 0; i < LEGEND_ENTRIES; i++)
                widths[i] = swatchWidth(i) + draw::textWidth(legend.text[i], SMALL_FONT);
            legend.lines = layoutLegend(widths, LEGEND_ENTRIES, ENTRY_GAP, width, true, legend.x, legend.line);
            return legend;
        }

        CalendarGeometry geometryOf(lv_obj_t *obj, const ScreenRecord &rec, int legendLines)
        {
            return CalendarGeometry(lv_obj_get_width(obj), lv_obj_get_height(obj), rec.calendar.lead,
                                    rec.calendar.dayCount, legendLines);
        }

        void drawDay(lv_layer_t *layer, const Box &cell, int day, char mark, bool selected, bool today, bool busy)
        {
            const bool available = mark != '-';
            const int ring = 3;
            if (selected) draw::rect(layer, cell.x, cell.y, cell.w, cell.h, DisplayTheme::primary(), DisplayTheme::Radius);
            else if (busy) draw::rect(layer, cell.x, cell.y, cell.w, cell.h, DisplayTheme::primarySoft(), DisplayTheme::Radius);
            else if (available)
            {
                draw::rect(layer, cell.x, cell.y, cell.w, cell.h, DisplayTheme::surface(), DisplayTheme::Radius);
                draw::border(layer, cell.x, cell.y, cell.w, cell.h, DisplayTheme::border(), 1, DisplayTheme::Radius);
            }
            // On a filled cell the ring takes the text colour, or it would not show.
            if (today || busy)
                draw::border(layer, cell.x, cell.y, cell.w, cell.h, selected ? DisplayTheme::text() : DisplayTheme::primary(),
                             ring, DisplayTheme::Radius);
            const lv_color_t color = selected            ? DisplayTheme::onPrimary()
                                     : today && available ? DisplayTheme::primary()
                                     : available          ? DisplayTheme::text()
                                                          : lv_color_hex(0x6B7B7E);
            const int lineHeight = lv_font_get_line_height(DAY_FONT);
            draw::text(layer, cell.x, cell.y + (cell.h - lineHeight) / 2 - (available ? 1 : 0), cell.w, DAY_TEXT[day - 1],
                       DAY_FONT, color, LV_TEXT_ALIGN_CENTER);
            if (!available) return;
            const lv_color_t bar = selected ? DisplayTheme::onPrimary() : mark == 'm' ? DisplayTheme::success() : DisplayTheme::warning();
            draw::rect(layer, cell.x + (cell.w - 26) / 2, cell.y + cell.h - 9, 26, 4, bar, 2);
        }

        void drawLegend(lv_layer_t *layer, const Legend &legend, int x, int y)
        {
            const lv_color_t colors[] = {DisplayTheme::success(), DisplayTheme::warning()};
            for (int i = 0; i < LEGEND_ENTRIES; i++)
            {
                const int left = x + legend.x[i];
                const int top = y + legend.line[i] * CalendarGeometry::LEGEND_LINE;
                if (i < 2) draw::rect(layer, left, top + 6, SWATCH, 4, colors[i], 2);
                else if (i == 2) draw::border(layer, left, top + 2, SWATCH, SWATCH, DisplayTheme::primary(), 2, 3);
                const int textLeft = left + swatchWidth(i);
                draw::text(layer, textLeft, top, draw::textWidth(legend.text[i], SMALL_FONT) + 2, legend.text[i], SMALL_FONT,
                           DisplayTheme::muted(), LV_TEXT_ALIGN_LEFT);
            }
        }

        void onDraw(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            const auto *view = static_cast<const ScreenView *>(lv_event_get_user_data(e));
            if (!view->record) return;
            const ScreenRecord &rec = *view->record;
            const CalendarSpec &c = rec.calendar;
            lv_layer_t *layer = lv_event_get_layer(e);
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            const Legend legend = legendOf(rec, lv_obj_get_width(obj));
            const CalendarGeometry geometry = geometryOf(obj, rec, legend.lines);

            for (int i = 0; i < DAYS_PER_WEEK; i++)
                draw::text(layer, at.x1 + geometry.columnX(i), at.y1, CalendarGeometry::CELL_WIDTH, rec.str(c.weekdays[i]),
                           SMALL_FONT, DisplayTheme::muted(), LV_TEXT_ALIGN_CENTER);
            const char *marks = rec.str(c.marks);
            for (int day = 1; day <= c.dayCount; day++)
            {
                Box cell = geometry.day(day);
                cell.x += at.x1;
                cell.y += at.y1;
                drawDay(layer, cell, day, marks[day - 1], day == c.selected, day == c.today, day == view->busyDay);
            }
            drawLegend(layer, legend, at.x1, at.y1 + geometry.daysBottom() + CalendarGeometry::LEGEND_GAP);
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
            const CalendarGeometry geometry = geometryOf(obj, rec, legendOf(rec, lv_obj_get_width(obj)).lines);
            const int day = calendarHit(geometry, rec.str(rec.calendar.marks), point.x - at.x1, point.y - at.y1);
            if (!day || !view->onTap(rec.tree.buttonId(rec.tree.nodes[rec.calendar.node]), true, day)) return;
            view->busyDay = day;
            lv_obj_invalidate(obj);
        }
    }

    lv_obj_t *createCalendar(lv_obj_t *parent, ScreenView *view)
    {
        lv_obj_t *obj = lv_obj_create(parent);
        if (!obj) return nullptr;
        lv_obj_remove_style_all(obj);
        lv_obj_remove_flag(obj, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_width(obj, lv_pct(100));
        lv_obj_set_flex_grow(obj, 1);
        lv_obj_add_event_cb(obj, onDraw, LV_EVENT_DRAW_MAIN, view);
        lv_obj_add_event_cb(obj, onClick, LV_EVENT_CLICKED, view);
        view->calendar = obj;
        return obj;
    }
}
