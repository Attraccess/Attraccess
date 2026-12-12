#include "ui_screen_widgets.hpp"

namespace ui::draw
{
    namespace
    {
        // Every primitive costs a draw task in the LVGL pool until it is rendered, so nothing outside the area being
        // refreshed is queued.
        bool visible(lv_layer_t *layer, const lv_area_t &area)
        {
            const lv_area_t &clip = layer->_clip_area;
            return area.x1 <= clip.x2 && area.x2 >= clip.x1 && area.y1 <= clip.y2 && area.y2 >= clip.y1;
        }
    }

    void rect(lv_layer_t *layer, int32_t x, int32_t y, int32_t w, int32_t h, lv_color_t color, int32_t radius)
    {
        const lv_area_t area = {x, y, x + w - 1, y + h - 1};
        if (w <= 0 || h <= 0 || !visible(layer, area)) return;
        lv_draw_fill_dsc_t dsc;
        lv_draw_fill_dsc_init(&dsc);
        dsc.color = color;
        dsc.radius = radius;
        lv_draw_fill(layer, &dsc, &area);
    }

    void border(lv_layer_t *layer, int32_t x, int32_t y, int32_t w, int32_t h, lv_color_t color, int32_t width,
                int32_t radius)
    {
        const lv_area_t area = {x, y, x + w - 1, y + h - 1};
        if (!visible(layer, area)) return;
        lv_draw_border_dsc_t dsc;
        lv_draw_border_dsc_init(&dsc);
        dsc.color = color;
        dsc.width = width;
        dsc.radius = radius;
        dsc.side = LV_BORDER_SIDE_FULL;
        lv_draw_border(layer, &dsc, &area);
    }

    void text(lv_layer_t *layer, int32_t x, int32_t y, int32_t w, const char *text, const lv_font_t *font,
              lv_color_t color, lv_text_align_t align)
    {
        const lv_area_t area = {x, y, x + w - 1, y + lv_font_get_line_height(font) - 1};
        if (!*text || !visible(layer, area)) return;
        lv_draw_label_dsc_t dsc;
        lv_draw_label_dsc_init(&dsc);
        dsc.text = text;
        dsc.font = font;
        dsc.color = color;
        dsc.align = align;
        dsc.flag = LV_TEXT_FLAG_EXPAND;
        lv_draw_label(layer, &dsc, &area);
    }

    int32_t textWidth(const char *text, const lv_font_t *font)
    {
        lv_point_t size;
        lv_text_get_size(&size, text, font, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_EXPAND);
        return size.x;
    }
}
