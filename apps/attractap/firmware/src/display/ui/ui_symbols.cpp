// The symbols of a canvas: strokes on a grid of 24, in the manner of the web's icons, and the spool.

#include "ui_screen_widgets.hpp"

#include "../theme.hpp"

#include <array>

namespace ui::draw
{
    namespace
    {
        enum class Stroke : uint8_t { Line, Box, Arc };

        // In half units of the grid. Line: x1, y1, x2, y2. Box: x, y, w, h and the radius. Arc: centre, radius and the
        // angles in steps of 5 degrees, clockwise from the right.
        struct Part
        {
            Stroke stroke;
            int8_t a, b, c, d, e;
        };

        constexpr Part PRINT[] = {{Stroke::Box, 6, 17, 36, 18, 4}, {Stroke::Line, 13, 17, 13, 6, 0}, {Stroke::Line, 13, 6, 35, 6, 0},
                                  {Stroke::Line, 35, 6, 35, 17, 0}, {Stroke::Box, 13, 28, 22, 14, 2}};
        constexpr Part FILAMENT[] = {{Stroke::Box, 7, 7, 11, 34, 6}, {Stroke::Box, 30, 7, 11, 34, 6},
                                     {Stroke::Line, 18, 13, 30, 13, 0}, {Stroke::Line, 18, 35, 30, 35, 0}};
        constexpr Part HEAT[] = {{Stroke::Line, 19, 29, 19, 9, 0}, {Stroke::Line, 29, 29, 29, 9, 0}, {Stroke::Arc, 24, 9, 5, 36, 72},
                                 {Stroke::Arc, 24, 36, 9, 61, 119}};
        constexpr Part MOVE[] = {{Stroke::Line, 24, 5, 24, 43, 0}, {Stroke::Line, 5, 24, 43, 24, 0}, {Stroke::Line, 18, 11, 24, 5, 0},
                                 {Stroke::Line, 30, 11, 24, 5, 0}, {Stroke::Line, 18, 37, 24, 43, 0}, {Stroke::Line, 30, 37, 24, 43, 0},
                                 {Stroke::Line, 11, 18, 5, 24, 0}, {Stroke::Line, 11, 30, 5, 24, 0}, {Stroke::Line, 37, 18, 43, 24, 0},
                                 {Stroke::Line, 37, 30, 43, 24, 0}};
        constexpr Part LIGHT[] = {{Stroke::Arc, 24, 17, 13, 25, 83}, {Stroke::Line, 16, 27, 19, 34, 0}, {Stroke::Line, 32, 27, 29, 34, 0},
                                  {Stroke::Line, 19, 35, 29, 35, 0}, {Stroke::Line, 20, 42, 28, 42, 0}};
        constexpr Part HOME[] = {{Stroke::Line, 6, 22, 24, 7, 0}, {Stroke::Line, 24, 7, 42, 22, 0}, {Stroke::Line, 11, 19, 11, 41, 0},
                                 {Stroke::Line, 11, 41, 37, 41, 0}, {Stroke::Line, 37, 41, 37, 19, 0}};
        constexpr Part PENCIL[] = {{Stroke::Line, 8, 40, 11, 29, 0}, {Stroke::Line, 11, 29, 32, 8, 0}, {Stroke::Line, 32, 8, 40, 16, 0},
                                   {Stroke::Line, 40, 16, 19, 37, 0}, {Stroke::Line, 19, 37, 8, 40, 0}};
        constexpr Part DROP[] = {{Stroke::Line, 24, 5, 13, 21, 0}, {Stroke::Line, 24, 5, 35, 21, 0}, {Stroke::Arc, 24, 29, 13, 66, 114}};
        constexpr Part NOZZLE[] = {{Stroke::Line, 12, 6, 36, 6, 0}, {Stroke::Line, 36, 6, 36, 21, 0}, {Stroke::Line, 36, 21, 28, 31, 0},
                                   {Stroke::Line, 28, 31, 28, 38, 0}, {Stroke::Line, 28, 38, 20, 38, 0}, {Stroke::Line, 20, 38, 20, 31, 0},
                                   {Stroke::Line, 20, 31, 12, 21, 0}, {Stroke::Line, 12, 21, 12, 6, 0}};
        constexpr Part BED[] = {{Stroke::Line, 6, 40, 42, 40, 0}, {Stroke::Line, 12, 30, 15, 20, 0}, {Stroke::Line, 15, 20, 12, 10, 0},
                                {Stroke::Line, 23, 30, 26, 20, 0}, {Stroke::Line, 26, 20, 23, 10, 0}, {Stroke::Line, 34, 30, 37, 20, 0},
                                {Stroke::Line, 37, 20, 34, 10, 0}};
        constexpr Part UP[] = {{Stroke::Line, 24, 40, 24, 8, 0}, {Stroke::Line, 12, 20, 24, 8, 0}, {Stroke::Line, 36, 20, 24, 8, 0}};
        constexpr Part DOWN[] = {{Stroke::Line, 24, 8, 24, 40, 0}, {Stroke::Line, 12, 28, 24, 40, 0}, {Stroke::Line, 36, 28, 24, 40, 0}};
        constexpr Part PLUS[] = {{Stroke::Line, 24, 10, 24, 38, 0}, {Stroke::Line, 10, 24, 38, 24, 0}};
        constexpr Part MINUS[] = {{Stroke::Line, 10, 24, 38, 24, 0}};
        constexpr Part REFRESH[] = {{Stroke::Arc, 24, 24, 17, 5, 60}, {Stroke::Line, 41, 7, 41, 17, 0}, {Stroke::Line, 41, 17, 31, 17, 0}};
        constexpr Part BACK[] = {{Stroke::Line, 29, 12, 17, 24, 0}, {Stroke::Line, 17, 24, 29, 36, 0}};
        constexpr Part CHECK[] = {{Stroke::Line, 9, 25, 19, 35, 0}, {Stroke::Line, 19, 35, 39, 13, 0}};
        constexpr Part WARNING[] = {{Stroke::Line, 24, 7, 43, 40, 0}, {Stroke::Line, 43, 40, 5, 40, 0}, {Stroke::Line, 5, 40, 24, 7, 0},
                                    {Stroke::Line, 24, 19, 24, 27, 0}, {Stroke::Line, 24, 33, 24, 34, 0}};

        struct Icon
        {
            const Part *parts;
            uint8_t count;
        };
        template <size_t N> constexpr Icon icon(const Part (&parts)[N]) { return {parts, static_cast<uint8_t>(N)}; }

        // In the order of ui::Symbol, from Print to Warning.
        constexpr Icon ICONS[] = {icon(PRINT), icon(FILAMENT), icon(HEAT), icon(MOVE),   icon(LIGHT),   icon(HOME),
                                  icon(PENCIL), icon(DROP),    icon(NOZZLE), icon(BED),  icon(UP),      icon(DOWN),
                                  icon(PLUS),   icon(MINUS),   icon(REFRESH), icon(BACK), icon(CHECK), icon(WARNING)};
        static_assert(sizeof ICONS / sizeof ICONS[0] == static_cast<size_t>(Symbol::Warning), "one icon per symbol");

        // As in ui_screen_draw.cpp: what lies outside the part being refreshed is not queued.
        bool visible(const lv_layer_t *layer, int32_t x1, int32_t y1, int32_t x2, int32_t y2)
        {
            const lv_area_t &clip = layer->_clip_area;
            return x1 <= clip.x2 && x2 >= clip.x1 && y1 <= clip.y2 && y2 >= clip.y1;
        }

        void strokeLine(lv_layer_t *layer, int32_t x1, int32_t y1, int32_t x2, int32_t y2, int32_t width, lv_color_t color)
        {
            if (!visible(layer, LV_MIN(x1, x2) - width, LV_MIN(y1, y2) - width, LV_MAX(x1, x2) + width, LV_MAX(y1, y2) + width)) return;
            lv_draw_line_dsc_t dsc;
            lv_draw_line_dsc_init(&dsc);
            dsc.color = color;
            dsc.width = width;
            dsc.round_start = dsc.round_end = 1;
            dsc.p1.x = x1;
            dsc.p1.y = y1;
            dsc.p2.x = x2;
            dsc.p2.y = y2;
            lv_draw_line(layer, &dsc);
        }

        // LVGL draws circles, not ellipses, so a side of the spool is a mask, worked out by the compiler.
        constexpr int SIDE_WIDTH = 17;
        constexpr int SIDE_HEIGHT = 47;
        constexpr std::array<uint8_t, SIDE_WIDTH * SIDE_HEIGHT> sideMask()
        {
            constexpr int SAMPLES = 4;
            std::array<uint8_t, SIDE_WIDTH * SIDE_HEIGHT> mask{};
            constexpr int64_t rx = SIDE_WIDTH * SAMPLES, ry = SIDE_HEIGHT * SAMPLES;
            for (int y = 0; y < SIDE_HEIGHT; y++)
                for (int x = 0; x < SIDE_WIDTH; x++)
                {
                    int inside = 0;
                    for (int s = 0; s < SAMPLES * SAMPLES; s++)
                    {
                        // Twice the distance from the centre, in samples.
                        const int64_t dx = 2 * (x * SAMPLES + s % SAMPLES) + 1 - rx, dy = 2 * (y * SAMPLES + s / SAMPLES) + 1 - ry;
                        if (dx * dx * ry * ry + dy * dy * rx * rx <= rx * rx * ry * ry) inside++;
                    }
                    mask[static_cast<size_t>(y * SIDE_WIDTH + x)] = static_cast<uint8_t>(inside * 255 / (SAMPLES * SAMPLES));
                }
            return mask;
        }
        constexpr std::array<uint8_t, SIDE_WIDTH * SIDE_HEIGHT> SIDE_MASK = sideMask();

        void side(lv_layer_t *layer, int32_t x, int32_t y, lv_color_t color)
        {
            static const lv_image_dsc_t image = [] {
                lv_image_dsc_t dsc{};
                dsc.header.magic = LV_IMAGE_HEADER_MAGIC;
                dsc.header.cf = LV_COLOR_FORMAT_A8;
                dsc.header.w = SIDE_WIDTH;
                dsc.header.h = SIDE_HEIGHT;
                dsc.header.stride = SIDE_WIDTH;
                dsc.data_size = SIDE_MASK.size();
                dsc.data = SIDE_MASK.data();
                return dsc;
            }();
            const lv_area_t area = {x, y, x + SIDE_WIDTH - 1, y + SIDE_HEIGHT - 1};
            if (!visible(layer, area.x1, area.y1, area.x2, area.y2)) return;
            lv_draw_image_dsc_t dsc;
            lv_draw_image_dsc_init(&dsc);
            dsc.src = &image;
            dsc.recolor = color;
            dsc.recolor_opa = LV_OPA_COVER;
            lv_draw_image(layer, &dsc, &area);
        }

        // A spool of 54 x 54 from the side: the far flange, the filament as thick as there is left of it, the near one.
        void spool(lv_layer_t *layer, int32_t x, int32_t y, lv_color_t color, int level, bool empty)
        {
            constexpr int32_t NEAR = 5, FAR = 32, MIDDLE = 27, CORE = 15, THIN = 20, THICK = 42, CURVE = 10;
            const lv_color_t near = lv_color_mix(DisplayTheme::text(), DisplayTheme::background(), 200);
            const lv_color_t far = lv_color_mix(DisplayTheme::text(), DisplayTheme::background(), 115);
            const int32_t left = x + NEAR + SIDE_WIDTH / 2, right = x + FAR + SIDE_WIDTH / 2, top = y + MIDDLE - SIDE_HEIGHT / 2;
            side(layer, x + FAR, top, far);
            if (empty) rect(layer, left, y + MIDDLE - CORE / 2, right - left, CORE, near);
            else
            {
                const int32_t height = THIN + (THICK - THIN) * level / 100;
                const int32_t from = y + MIDDLE - height / 2;
                // An edge around it, or black filament would not show on the dark page.
                rect(layer, right - CURVE / 2 - 1, from - 1, CURVE + 2, height + 2, far, LV_RADIUS_CIRCLE);
                rect(layer, left, from - 1, right - left, height + 2, far);
                rect(layer, right - CURVE / 2, from, CURVE, height, color, LV_RADIUS_CIRCLE);
                rect(layer, left, from, right - left, height, color);
            }
            side(layer, x + NEAR, top, near);
            rect(layer, left - 2, y + MIDDLE - 7, 5, 14, DisplayTheme::background(), LV_RADIUS_CIRCLE);
        }
    }

    void sector(lv_layer_t *layer, int32_t x, int32_t y, int32_t inner, int32_t outer, int32_t from, int32_t to, lv_color_t color)
    {
        if (!visible(layer, x - outer, y - outer, x + outer, y + outer)) return;
        lv_draw_arc_dsc_t dsc;
        lv_draw_arc_dsc_init(&dsc);
        dsc.color = color;
        dsc.width = outer - inner;
        dsc.radius = static_cast<uint16_t>(outer);
        dsc.center.x = x;
        dsc.center.y = y;
        dsc.start_angle = from;
        dsc.end_angle = to;
        lv_draw_arc(layer, &dsc);
    }

    void symbol(lv_layer_t *layer, int32_t x, int32_t y, int32_t size, Symbol symbol, lv_color_t color, int level)
    {
        if (symbol == Symbol::None) return;
        if (symbol == Symbol::Spool || symbol == Symbol::SpoolEmpty)
        {
            spool(layer, x + (size - 54) / 2, y + (size - 54) / 2, color, level, symbol == Symbol::SpoolEmpty);
            return;
        }
        const Icon &drawn = ICONS[static_cast<size_t>(symbol) - 1];
        const int32_t width = LV_MAX(2, (size + 6) / 12);
        const auto at = [size](int half) { return (half * size + 24) / 48; };
        for (int i = 0; i < drawn.count; i++)
        {
            const Part &p = drawn.parts[i];
            if (p.stroke == Stroke::Line) strokeLine(layer, x + at(p.a), y + at(p.b), x + at(p.c), y + at(p.d), width, color);
            else if (p.stroke == Stroke::Box) border(layer, x + at(p.a), y + at(p.b), at(p.c), at(p.d), color, width, at(p.e));
            else
            {
                const int32_t outer = at(p.c) + width / 2;
                sector(layer, x + at(p.a), y + at(p.b), outer - width, outer, p.d * 5, p.e * 5, color);
            }
        }
    }

    void path(lv_layer_t *layer, const int16_t *points, int count, int32_t x, int32_t y, int32_t width, lv_color_t color)
    {
        for (int i = 0; i + 1 < count; i++)
        {
            const int32_t x1 = x + points[i * 2], y1 = y + points[i * 2 + 1], x2 = x + points[i * 2 + 2], y2 = y + points[i * 2 + 3];
            // Upright and level parts are boxes that reach around the corner; those have no gap in it.
            if (x1 == x2 || y1 == y2)
                rect(layer, LV_MIN(x1, x2) - width / 2, LV_MIN(y1, y2) - width / 2, LV_ABS(x2 - x1) + width, LV_ABS(y2 - y1) + width, color);
            else strokeLine(layer, x1, y1, x2, y2, width, color);
        }
    }
}
