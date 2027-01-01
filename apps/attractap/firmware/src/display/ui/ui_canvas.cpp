// Draws the shapes of a plugin page in one LVGL object and finds the touched one (screen contract v2, ATT-2008).

#include "ui_screen_widgets.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../theme.hpp"
#include "ui_canvas_geometry.hpp"
#include "ui_screen_geometry.hpp"

#include <string.h>

namespace ui
{
    namespace
    {
        constexpr int PADDING = 8;        // around the text of a filled box
        constexpr int ICON = 24;          // of a symbol in a filled box or beside a text
        constexpr int ICON_GAP = 8;
        constexpr lv_opa_t DISABLED_MIX = 90;
        constexpr lv_opa_t BUSY_MIX = 150;

        const lv_font_t *const FONTS[] = {
            &attractap_font_montserrat_latin1_36, &attractap_font_montserrat_latin1_24, &attractap_font_montserrat_latin1_20,
            &attractap_font_montserrat_latin1_18, &attractap_font_montserrat_latin1_16, &attractap_font_montserrat_latin1_14};
        constexpr int FONT_COUNT = sizeof FONTS / sizeof FONTS[0];

        int largestFont(TextStyle style)
        {
            switch (style)
            {
            case TextStyle::Display: return 0;
            case TextStyle::Large: return 1;
            case TextStyle::Title: return 2;
            case TextStyle::Small: return 5;
            default: return 3;
            }
        }

        lv_color_t themeColor(CanvasColor name)
        {
            switch (name)
            {
            case CanvasColor::Background: return DisplayTheme::background();
            case CanvasColor::Surface: return DisplayTheme::surface();
            case CanvasColor::SurfaceSecondary: return DisplayTheme::surfaceSecondary();
            case CanvasColor::Border: return DisplayTheme::border();
            case CanvasColor::Muted: return DisplayTheme::muted();
            case CanvasColor::Primary: return DisplayTheme::primary();
            case CanvasColor::PrimarySoft: return DisplayTheme::primarySoft();
            case CanvasColor::OnPrimary: return DisplayTheme::onPrimary();
            case CanvasColor::OnPrimarySoft: return DisplayTheme::onPrimarySoft();
            case CanvasColor::Success: return DisplayTheme::success();
            case CanvasColor::SuccessSoft: return DisplayTheme::successSoft();
            case CanvasColor::Warning: return DisplayTheme::warning();
            case CanvasColor::WarningSoft: return DisplayTheme::warningSoft();
            case CanvasColor::Danger: return DisplayTheme::danger();
            case CanvasColor::DangerSoft: return DisplayTheme::dangerSoft();
            default: return DisplayTheme::text();
            }
        }

        struct Look
        {
            bool disabled, pressed, busy;

            lv_color_t of(const ShapeColor &color, bool ground = false) const
            {
                lv_color_t c = color.custom ? lv_color_hex(color.rgb) : themeColor(color.set ? color.name : CanvasColor::Text);
                if (pressed && ground) c = lv_color_mix(DisplayTheme::primary(), c, 60);
                if (disabled) c = lv_color_mix(c, DisplayTheme::background(), DISABLED_MIX);
                else if (busy) c = lv_color_mix(c, DisplayTheme::background(), BUSY_MIX);
                return c;
            }
        };

        bool ownSize(const Shape &shape)
        {
            return shape.symbol != Symbol::None && !shape.textLen && !shape.fill.set;
        }

        // Where the text of a box goes, relative to it.
        Box textArea(const Shape &shape)
        {
            const int pad = shape.fill.set || shape.edge.set ? PADDING : 0;
            const int beside = shape.symbol == Symbol::None ? 0 : ICON + ICON_GAP;
            return {pad + beside, 0, shape.at[2] - 2 * pad - beside, shape.at[3]};
        }

        lv_text_align_t alignOf(ShapeAlign align)
        {
            return align == ShapeAlign::Left ? LV_TEXT_ALIGN_LEFT : align == ShapeAlign::Right ? LV_TEXT_ALIGN_RIGHT : LV_TEXT_ALIGN_CENTER;
        }

        int32_t wrappedHeight(const char *text, const lv_font_t *font, int32_t width)
        {
            lv_point_t size;
            lv_text_get_size(&size, text, font, 0, 0, width, LV_TEXT_FLAG_NONE);
            return size.y;
        }

        void drawText(lv_layer_t *layer, const Shape &shape, const char *text, int32_t x, int32_t y, lv_color_t color)
        {
            const Box area = textArea(shape);
            const lv_font_t *font = FONTS[shape.font];
            if (!shape.wrap)
            {
                draw::text(layer, x + area.x, y + (area.h - lv_font_get_line_height(font)) / 2, area.w, text, font, color,
                           alignOf(shape.align));
                return;
            }
            const int32_t height = LV_MIN(wrappedHeight(text, font, area.w), area.h);
            const int32_t top = y + (area.h - height) / 2;
            const lv_area_t at = {x + area.x, top, x + area.x + area.w - 1, top + height - 1};
            lv_draw_label_dsc_t dsc;
            lv_draw_label_dsc_init(&dsc);
            dsc.text = text;
            dsc.font = font;
            dsc.color = color;
            dsc.align = alignOf(shape.align);
            lv_draw_label(layer, &dsc, &at);
        }

        void drawBox(lv_layer_t *layer, const ScreenRecord &rec, const Shape &shape, int32_t x, int32_t y, const Look &look)
        {
            const int32_t w = shape.at[2], h = shape.at[3];
            x += shape.at[0];
            y += shape.at[1];
            const int32_t radius = shape.radius;
            if (shape.fill.set) draw::rect(layer, x, y, w, h, look.of(shape.fill, true), radius);
            if (shape.edge.set) draw::border(layer, x, y, w, h, look.of(shape.edge), shape.edgeWidth, radius);
            const lv_color_t ink = look.of(shape.color);
            if (shape.symbol != Symbol::None)
            {
                const int32_t size = ownSize(shape) ? LV_MIN(w, h) : LV_MIN(ICON, LV_MIN(w, h) - 12);
                const int32_t left = shape.textLen ? x + textArea(shape).x - ICON_GAP - (ICON + size) / 2 : x + (w - size) / 2;
                draw::symbol(layer, left, y + (h - size) / 2, size, shape.symbol, ink, shape.level);
            }
            if (shape.textLen) drawText(layer, shape, rec.str(shape.textOffset), x, y, ink);
        }

        void onDraw(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            const auto *canvas = static_cast<const CanvasView *>(lv_event_get_user_data(e));
            if (!canvas->view->record) return;
            const ScreenRecord &rec = *canvas->view->record;
            lv_layer_t *layer = lv_event_get_layer(e);
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            for (int i = 0; i < canvas->count; i++)
            {
                const Shape &shape = canvas->shapes[i];
                const Look look{shape.disabled, i == canvas->pressed, i == canvas->busy};
                if (shape.kind == ShapeKind::Box) drawBox(layer, rec, shape, at.x1, at.y1, look);
                else if (shape.kind == ShapeKind::Line)
                    draw::path(layer, shape.at, shape.points, at.x1, at.y1, shape.edgeWidth, look.of(shape.color));
                else
                    draw::sector(layer, at.x1 + shape.at[0], at.y1 + shape.at[1], shape.at[2], shape.at[3], shape.at[4], shape.at[5],
                                 look.of(shape.fill, true));
            }
        }

        int touched(lv_event_t *e, const CanvasView &canvas)
        {
            lv_indev_t *indev = lv_indev_active();
            if (!indev || !canvas.view->record) return -1;
            lv_point_t point;
            lv_indev_get_point(indev, &point);
            lv_area_t at;
            lv_obj_get_coords(static_cast<lv_obj_t *>(lv_event_get_target(e)), &at);
            return shapeHit(canvas.shapes, canvas.count, point.x - at.x1, point.y - at.y1);
        }

        void onTouch(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            auto *canvas = static_cast<CanvasView *>(lv_event_get_user_data(e));
            const lv_event_code_t code = lv_event_get_code(e);
            if (code == LV_EVENT_PRESSED) canvas->pressed = touched(e, *canvas);
            else if (code == LV_EVENT_PRESSING)
            {
                // A finger that slid off the shape does not mean it any more.
                if (canvas->pressed < 0 || touched(e, *canvas) == canvas->pressed) return;
                canvas->pressed = -1;
            }
            else if (code == LV_EVENT_CLICKED)
            {
                const int hit = canvas->pressed;
                canvas->pressed = -1;
                if (hit >= 0 && canvas->view->onTap)
                {
                    const Shape &shape = canvas->shapes[hit];
                    if (canvas->view->onTap(canvas->view->record->str(shape.idOffset), shape.hasValue, shape.value)) canvas->busy = hit;
                }
            }
            else if (code == LV_EVENT_PRESS_LOST) canvas->pressed = -1;
            else return;
            lv_obj_invalidate(obj);
        }

        // Cuts `text` so that it fits with three dots after it.
        void shorten(char *text, const lv_font_t *font, int32_t width)
        {
            const size_t room = strlen(text);
            size_t length = room;
            while (length > 1)
            {
                do length--;
                while (length && (static_cast<uint8_t>(text[length]) & 0xC0) == 0x80); // never inside a character
                if (length + 3 > room) continue;                                       // the dots need the room of what goes
                memcpy(text + length, "...", 4);
                if (draw::textWidth(text, font) <= width) return;
            }
        }

        // The largest font a text fits in, from its style down.
        void fit(ScreenRecord &rec, Shape &shape)
        {
            shape.font = static_cast<uint8_t>(largestFont(shape.style));
            if (!shape.textLen || shape.kind != ShapeKind::Box) return;
            char *text = rec.tree.pool + shape.textOffset;
            const Box area = textArea(shape);
            for (;; shape.font++)
            {
                const lv_font_t *font = FONTS[shape.font];
                if (shape.wrap ? wrappedHeight(text, font, area.w) <= area.h : draw::textWidth(text, font) <= area.w) return;
                if (shape.font == FONT_COUNT - 1) break;
            }
            if (!shape.wrap) shorten(text, FONTS[shape.font], area.w);
        }
    }

    lv_obj_t *createCanvas(lv_obj_t *parent, ScreenView *view, CanvasView *canvas, Shape *shapes, int count, int32_t width, int32_t height)
    {
        lv_obj_t *obj = lv_obj_create(parent);
        if (!obj) return nullptr;
        // The record was made for this page: fitting its texts changes what is drawn, not what it says.
        auto &rec = const_cast<ScreenRecord &>(*view->record);
        for (int i = 0; i < count; i++) fit(rec, shapes[i]);
        *canvas = {view, shapes, count, -1, -1};
        lv_obj_remove_style_all(obj);
        lv_obj_remove_flag(obj, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_size(obj, width, height);
        lv_obj_add_event_cb(obj, onDraw, LV_EVENT_DRAW_MAIN, canvas);
        for (const lv_event_code_t code : {LV_EVENT_PRESSED, LV_EVENT_PRESSING, LV_EVENT_CLICKED, LV_EVENT_PRESS_LOST})
            lv_obj_add_event_cb(obj, onTouch, code, canvas);
        return obj;
    }
}
