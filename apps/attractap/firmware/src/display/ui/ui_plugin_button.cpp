#include "ui_screen_builder.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../i18n.hpp"
#include "../theme.hpp"

namespace ui
{
    namespace
    {
        constexpr lv_obj_flag_t AUTO_FLAG = LV_OBJ_FLAG_USER_1;
        constexpr lv_obj_flag_t BUSY_FLAG = LV_OBJ_FLAG_USER_2;
        // The label with the button's text; icons, captions and arrows are not resized.
        constexpr lv_obj_flag_t TEXT_FLAG = LV_OBJ_FLAG_USER_3;
        constexpr int32_t CARD_HEIGHT = 74;
        constexpr int32_t CALENDAR_ICON = 20;

        void dress(lv_obj_t *button, ButtonVariant variant)
        {
            switch (variant)
            {
            case ButtonVariant::Primary: DisplayTheme::button(button); break;
            case ButtonVariant::Danger: DisplayTheme::button(button, DisplayTheme::danger(), DisplayTheme::onPrimary()); break;
            default: DisplayTheme::secondaryButton(button); break;
            }
        }

        // The theme has no calendar glyph, so the icon is a few lines of its own.
        void drawCalendarIcon(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            lv_layer_t *layer = lv_event_get_layer(e);
            const lv_color_t color = lv_obj_get_style_text_color(obj, LV_PART_MAIN);
            draw::border(layer, at.x1, at.y1 + 2, CALENDAR_ICON, CALENDAR_ICON - 2, color, 2, 3);
            draw::rect(layer, at.x1 + 1, at.y1 + 7, CALENDAR_ICON - 2, 2, color);
            draw::rect(layer, at.x1 + 5, at.y1, 2, 5, color);
            draw::rect(layer, at.x1 + CALENDAR_ICON - 7, at.y1, 2, 5, color);
        }

        lv_obj_t *addIcon(lv_obj_t *button, const Node &node)
        {
            if (node.button.icon == ButtonIcon::Calendar)
            {
                lv_obj_t *icon = lv_obj_create(button);
                lv_obj_remove_style_all(icon);
                lv_obj_remove_flag(icon, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
                lv_obj_set_size(icon, CALENDAR_ICON, CALENDAR_ICON);
                if (!node.button.selected && node.button.variant != ButtonVariant::Primary &&
                    node.button.variant != ButtonVariant::Danger)
                    lv_obj_set_style_text_color(icon, DisplayTheme::primary(), LV_PART_MAIN);
                lv_obj_add_event_cb(icon, drawCalendarIcon, LV_EVENT_DRAW_MAIN, nullptr);
                return icon;
            }
            lv_obj_t *icon = lv_label_create(button);
            FirmwareI18n::setDynamicLabel(icon, node.button.icon == ButtonIcon::Previous ? LV_SYMBOL_LEFT : LV_SYMBOL_RIGHT) /* i18n-data: Language-neutral LVGL icon glyph. */;
            lv_obj_set_style_text_font(icon, &lv_font_montserrat_20, LV_PART_MAIN);
            return icon;
        }

        lv_obj_t *addText(lv_obj_t *button, const char *text, const lv_font_t *font)
        {
            lv_obj_t *label = lv_label_create(button);
            FirmwareI18n::setDynamicLabel(label, text) /* i18n-data: Plugin button text, localized by the plugin and sanitized to Latin-1 by the host. */;
            lv_obj_set_style_text_font(label, font, LV_PART_MAIN);
            return label;
        }

        void setFlow(lv_obj_t *button, lv_flex_flow_t flow, lv_flex_align_t main, lv_flex_align_t cross, int32_t gap)
        {
            lv_obj_set_flex_flow(button, flow);
            lv_obj_set_flex_align(button, main, cross, LV_FLEX_ALIGN_CENTER);
            lv_obj_set_style_pad_row(button, gap, LV_PART_MAIN);
            lv_obj_set_style_pad_column(button, gap, LV_PART_MAIN);
        }

        void addContent(lv_obj_t *button, const SlotRecord &rec, const Node &node)
        {
            const ButtonSpec &spec = node.button;
            const bool hasText = node.textLen > 0;
            const bool card = spec.captionLen > 0;
            if (spec.icon != ButtonIcon::None && !hasText)
            {
                lv_obj_center(addIcon(button, node));
                return;
            }
            // Cards and buttons that open something read from the left, everything else is centred.
            const bool left = card || spec.chevron;
            lv_obj_t *text = nullptr;
            if (card)
            {
                setFlow(button, LV_FLEX_FLOW_COLUMN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START, 2);
                lv_obj_t *caption = addText(button, rec.caption(node), &attractap_font_montserrat_latin1_14);
                lv_obj_set_width(caption, lv_pct(100));
                lv_obj_set_height(caption, lv_font_get_line_height(&attractap_font_montserrat_latin1_14));
                lv_label_set_long_mode(caption, LV_LABEL_LONG_DOT);
                const bool filled = !spec.selected && (spec.variant == ButtonVariant::Primary || spec.variant == ButtonVariant::Danger);
                if (!filled)
                    lv_obj_set_style_text_color(caption, spec.selected ? DisplayTheme::onPrimarySoft() : DisplayTheme::muted(),
                                                LV_PART_MAIN);
                text = addText(button, rec.text(node), &attractap_font_montserrat_latin1_18);
            }
            else
            {
                setFlow(button, LV_FLEX_FLOW_ROW, left ? LV_FLEX_ALIGN_START : LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, 10);
                if (spec.icon != ButtonIcon::None) addIcon(button, node);
                text = addText(button, rec.text(node), &attractap_font_montserrat_latin1_18);
            }
            lv_obj_add_flag(text, TEXT_FLAG);
            lv_obj_set_style_text_align(text, left ? LV_TEXT_ALIGN_LEFT : LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
            if (!spec.chevron) return;
            lv_obj_t *arrow = lv_label_create(button);
            FirmwareI18n::setDynamicLabel(arrow, LV_SYMBOL_RIGHT) /* i18n-data: Language-neutral LVGL icon glyph. */;
            lv_obj_set_style_text_font(arrow, &lv_font_montserrat_20, LV_PART_MAIN);
            if (card) lv_obj_add_flag(arrow, LV_OBJ_FLAG_IGNORE_LAYOUT);
            lv_obj_align(arrow, LV_ALIGN_RIGHT_MID, 0, 0);
            if (!card) lv_obj_set_flex_grow(text, 1);
        }
    }

    lv_obj_t *createPluginButton(lv_obj_t *parent, const SlotRecord &rec, const Node &node, int32_t height,
                                 bool autoIsPrimary)
    {
        const ButtonSpec &spec = node.button;
        lv_obj_t *button = lv_button_create(parent);
        if (!button) return nullptr;
        lv_obj_remove_flag(button, LV_OBJ_FLAG_SCROLLABLE);
        const bool isAuto = spec.variant == ButtonVariant::Auto;
        if (isAuto && !spec.selected) lv_obj_add_flag(button, AUTO_FLAG);
        const ButtonVariant variant = !isAuto ? spec.variant : autoIsPrimary ? ButtonVariant::Primary : ButtonVariant::Secondary;
        dress(button, variant);
        // The default pressed-state growth would be clipped by the row.
        lv_obj_set_style_transform_width(button, 0, LV_STATE_PRESSED);
        lv_obj_set_style_transform_height(button, 0, LV_STATE_PRESSED);
        if (spec.selected)
        {
            lv_obj_set_style_bg_color(button, DisplayTheme::primarySoft(), LV_PART_MAIN);
            lv_obj_set_style_text_color(button, DisplayTheme::onPrimarySoft(), LV_PART_MAIN);
            lv_obj_set_style_border_color(button, DisplayTheme::primary(), LV_PART_MAIN);
            lv_obj_set_style_border_width(button, 2, LV_PART_MAIN);
        }
        if (spec.current)
        {
            const bool filled = !spec.selected && variant != ButtonVariant::Secondary;
            lv_obj_set_style_border_color(button, filled ? DisplayTheme::text() : DisplayTheme::primary(), LV_PART_MAIN);
            lv_obj_set_style_border_width(button, 3, LV_PART_MAIN);
        }
        lv_obj_set_height(button, spec.captionLen > 0 ? CARD_HEIGHT : height);
        const bool narrow = spec.width > 0 && spec.width < 100;
        lv_obj_set_style_pad_hor(button, narrow ? 4 : 14, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(button, 0, LV_PART_MAIN);
        if (spec.width) lv_obj_set_width(button, spec.width);
        addContent(button, rec, node);
        if (spec.disabled)
        {
            lv_obj_add_state(button, LV_STATE_DISABLED);
            lv_obj_set_style_opa(button, LV_OPA_50, LV_PART_MAIN);
        }
        return button;
    }

    void fitButton(lv_obj_t *button, const Node &node, const lv_font_t *largest)
    {
        lv_obj_t *text = nullptr;
        int32_t beside = 0; // icon, arrow and gaps in the same line
        for (uint32_t i = 0; i < lv_obj_get_child_count(button); i++)
        {
            lv_obj_t *child = lv_obj_get_child(button, static_cast<int32_t>(i));
            if (lv_obj_has_flag(child, TEXT_FLAG)) text = child;
            else if (!node.button.captionLen || lv_obj_has_flag(child, LV_OBJ_FLAG_IGNORE_LAYOUT))
                beside += lv_obj_get_width(child) + 10;
        }
        if (!text) return;
        const int32_t width = lv_obj_get_content_width(button) - beside;
        const int32_t height = lv_obj_get_content_height(button) - (node.button.captionLen ? 20 : 0);
        const lv_font_t *const fonts[] = {&attractap_font_montserrat_latin1_20, &attractap_font_montserrat_latin1_18,
                                          &attractap_font_montserrat_latin1_16, &attractap_font_montserrat_latin1_14};
        constexpr size_t FONTS = sizeof fonts / sizeof fonts[0];
        size_t first = 0;
        while (first < FONTS - 1 && fonts[first] != largest) first++;
        const char *content = lv_label_get_text(text);
        for (size_t i = first; i < FONTS; i++)
        {
            if (draw::textWidth(content, fonts[i]) > width) continue;
            lv_obj_set_style_text_font(text, fonts[i], LV_PART_MAIN);
            return;
        }
        // Two lines, then an ellipsis as the last resort.
        const lv_font_t *font = fonts[FONTS - 1];
        for (size_t i = FONTS - 2; i < FONTS; i++)
        {
            lv_point_t size;
            lv_text_get_size(&size, content, fonts[i], 0, 0, width, LV_TEXT_FLAG_NONE);
            if (size.y > height) continue;
            lv_obj_set_style_text_font(text, fonts[i], LV_PART_MAIN);
            if (!node.button.chevron || node.button.captionLen) lv_obj_set_width(text, width);
            lv_label_set_long_mode(text, LV_LABEL_LONG_WRAP);
            return;
        }
        lv_obj_set_style_text_font(text, font, LV_PART_MAIN);
        const int32_t line = lv_font_get_line_height(font);
        if (!node.button.chevron || node.button.captionLen) lv_obj_set_width(text, width);
        lv_obj_set_height(text, line * LV_MAX(1, height / line));
        lv_obj_update_layout(text);
        lv_label_set_long_mode(text, LV_LABEL_LONG_DOT);
    }

    void setAutoButtons(lv_obj_t *container, bool primary)
    {
        for (uint32_t i = 0; container && i < lv_obj_get_child_count(container); i++)
        {
            lv_obj_t *child = lv_obj_get_child(container, static_cast<int32_t>(i));
            if (lv_obj_has_flag(child, AUTO_FLAG)) dress(child, primary ? ButtonVariant::Primary : ButtonVariant::Secondary);
            else if (!lv_obj_check_type(child, &lv_button_class)) setAutoButtons(child, primary); // depth: MAX_DEPTH + 1
        }
    }

    void setBusy(lv_obj_t *button)
    {
        lv_obj_add_flag(button, BUSY_FLAG);
        lv_obj_set_style_opa(button, LV_OPA_60, LV_PART_MAIN);
    }

    void clearBusy(lv_obj_t *container)
    {
        for (uint32_t i = 0; container && i < lv_obj_get_child_count(container); i++)
        {
            lv_obj_t *child = lv_obj_get_child(container, static_cast<int32_t>(i));
            if (lv_obj_has_flag(child, BUSY_FLAG))
            {
                lv_obj_remove_flag(child, BUSY_FLAG);
                lv_obj_remove_local_style_prop(child, LV_STYLE_OPA, LV_PART_MAIN);
            }
            else if (!lv_obj_check_type(child, &lv_button_class)) clearBusy(child);
        }
    }
}
