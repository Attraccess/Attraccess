#include "ui_screen_builder.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../i18n.hpp"
#include "../theme.hpp"
#include "ui_builder.hpp"
#include "ui_screen_geometry.hpp"

namespace ui
{
    namespace
    {
        constexpr int32_t CONTENT_WIDTH = 440;
        constexpr int32_t BUTTON_HEIGHT = 52;
        constexpr int32_t CALENDAR_NAV_HEIGHT = 46; // leaves six weeks enough height
        constexpr int32_t DEFAULT_GAP = 8; // between buttons in the actions slot
        constexpr int32_t MIN_LIST_BUTTON_HEIGHT = 46;
        constexpr int32_t PANEL_PADDING = 12;
        constexpr int32_t TIGHT_PANEL_PADDING = 8;
        constexpr int32_t RESULT_ICON = 70;

        const lv_font_t *const TEXT_FONTS[] = {
            &attractap_font_montserrat_latin1_36, &attractap_font_montserrat_latin1_24, &attractap_font_montserrat_latin1_20,
            &attractap_font_montserrat_latin1_18, &attractap_font_montserrat_latin1_16, &attractap_font_montserrat_latin1_14};
        constexpr size_t TEXT_FONT_COUNT = sizeof TEXT_FONTS / sizeof TEXT_FONTS[0];

        size_t fontIndex(TextStyle style)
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

        bool isRow(const ScreenRecord &rec, const Node &node)
        {
            return node.parent != NO_PARENT && rec.tree.nodes[node.parent].type == NodeType::Row;
        }

        // Tone of the panel around a node: its texts take the colour of the panel.
        Tone panelTone(const ScreenRecord &rec, const Node &node)
        {
            for (uint8_t at = node.parent; at != NO_PARENT; at = rec.tree.nodes[at].parent)
                if (rec.tree.nodes[at].tone != Tone::None) return rec.tree.nodes[at].tone;
            return Tone::None;
        }

        void styleFlow(lv_obj_t *obj, const Node &node, bool centred)
        {
            const bool row = node.type == NodeType::Row;
            lv_obj_set_flex_flow(obj, row ? LV_FLEX_FLOW_ROW : LV_FLEX_FLOW_COLUMN);
            lv_obj_set_flex_align(obj, centred ? LV_FLEX_ALIGN_CENTER : LV_FLEX_ALIGN_START,
                                  row ? LV_FLEX_ALIGN_CENTER : LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
            lv_obj_set_style_pad_row(obj, node.gap, LV_PART_MAIN);
            lv_obj_set_style_pad_column(obj, node.gap, LV_PART_MAIN);
            if (node.pad) lv_obj_set_style_pad_all(obj, node.pad, LV_PART_MAIN);
        }

        lv_obj_t *buildContainer(lv_obj_t *parent, const ScreenRecord &rec, const Node &node)
        {
            lv_obj_t *obj = lv_obj_create(parent);
            if (!obj) return nullptr;
            lv_obj_remove_style_all(obj);
            lv_obj_remove_flag(obj, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
            lv_obj_set_height(obj, LV_SIZE_CONTENT);
            styleFlow(obj, node, false);
            if (node.tone != Tone::None)
            {
                lv_obj_set_style_bg_color(obj, toneSoftColor(node.tone), LV_PART_MAIN);
                lv_obj_set_style_bg_opa(obj, LV_OPA_COVER, LV_PART_MAIN);
                lv_obj_set_style_border_color(obj, toneColor(node.tone), LV_PART_MAIN);
                lv_obj_set_style_border_width(obj, 1, LV_PART_MAIN);
                lv_obj_set_style_radius(obj, DisplayTheme::Radius, LV_PART_MAIN);
                if (!node.pad) lv_obj_set_style_pad_all(obj, PANEL_PADDING, LV_PART_MAIN);
            }
            if (isRow(rec, node)) lv_obj_set_flex_grow(obj, 1);
            else
            {
                lv_obj_set_width(obj, lv_pct(100));
                if (node.fill) lv_obj_set_flex_grow(obj, 1);
            }
            return obj;
        }

        lv_color_t textColor(const ScreenRecord &rec, const Node &node)
        {
            const Tone panel = panelTone(rec, node);
            const Tone tone = node.tone != Tone::None ? node.tone : panel;
            if (tone == Tone::Primary && panel == Tone::None) return DisplayTheme::primary();
            if (tone != Tone::None) return toneColor(tone);
            return node.style == TextStyle::Small ? DisplayTheme::muted() : DisplayTheme::text();
        }

        lv_obj_t *buildText(lv_obj_t *parent, const ScreenRecord &rec, const Node &node)
        {
            lv_obj_t *label = lv_label_create(parent);
            if (!label) return nullptr;
            FirmwareI18n::setDynamicLabel(label, rec.tree.text(node)) /* i18n-data: Plugin text, localized by the plugin and sanitized to Latin-1 by the host. */;
            lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
            lv_obj_set_style_text_font(label, TEXT_FONTS[fontIndex(node.style)], LV_PART_MAIN);
            lv_obj_set_style_text_color(label, textColor(rec, node), LV_PART_MAIN);
            if (node.center) lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
            if (isRow(rec, node)) lv_obj_set_flex_grow(label, 1);
            else lv_obj_set_width(label, lv_pct(100));
            return label;
        }

        // A value between two steppers has one line: a smaller font before a second line.
        void fitRowText(lv_obj_t *label, const Node &node)
        {
            const int32_t width = lv_obj_get_content_width(label);
            for (size_t i = fontIndex(node.style); i < TEXT_FONT_COUNT; i++)
            {
                if (draw::textWidth(lv_label_get_text(label), TEXT_FONTS[i]) > width) continue;
                lv_obj_set_style_text_font(label, TEXT_FONTS[i], LV_PART_MAIN);
                return;
            }
        }

        void line(lv_layer_t *layer, int32_t x1, int32_t y1, int32_t x2, int32_t y2, lv_color_t color)
        {
            lv_draw_line_dsc_t dsc;
            lv_draw_line_dsc_init(&dsc);
            dsc.color = color;
            dsc.width = 5;
            dsc.round_start = dsc.round_end = 1;
            dsc.p1.x = x1;
            dsc.p1.y = y1;
            dsc.p2.x = x2;
            dsc.p2.y = y2;
            lv_draw_line(layer, &dsc);
        }

        // The result symbol: a circle with a tick or a clock. LVGL's fonts have no clock and no glyph of this size.
        void drawResultIcon(lv_event_t *e)
        {
            auto *obj = static_cast<lv_obj_t *>(lv_event_get_target(e));
            const auto *node = static_cast<const Node *>(lv_event_get_user_data(e));
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            lv_layer_t *layer = lv_event_get_layer(e);
            const int32_t x = at.x1 + (lv_obj_get_width(obj) - RESULT_ICON) / 2, y = at.y1;
            const lv_color_t color = lv_obj_get_style_text_color(obj, LV_PART_MAIN);
            draw::border(layer, x, y, RESULT_ICON, RESULT_ICON, color, 5, LV_RADIUS_CIRCLE);
            if (node->icon == Icon::Ok)
            {
                line(layer, x + 21, y + 36, x + 31, y + 46, color);
                line(layer, x + 31, y + 46, x + 50, y + 26, color);
            }
            else if (node->icon == Icon::Clock)
            {
                line(layer, x + 35, y + 18, x + 35, y + 37, color);
                line(layer, x + 35, y + 37, x + 47, y + 44, color);
            }
            else
            {
                draw::text(layer, x, y + (RESULT_ICON - lv_font_get_line_height(&lv_font_montserrat_28)) / 2, RESULT_ICON,
                           symbolFor(node->icon), &lv_font_montserrat_28, color, LV_TEXT_ALIGN_CENTER);
            }
        }

        lv_obj_t *buildResultIcon(lv_obj_t *parent, const Node &node)
        {
            lv_obj_t *obj = lv_obj_create(parent);
            if (!obj) return nullptr;
            lv_obj_remove_style_all(obj);
            lv_obj_remove_flag(obj, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
            lv_obj_set_size(obj, lv_pct(100), RESULT_ICON + 4);
            const Tone tone = node.tone != Tone::None     ? node.tone
                              : node.icon == Icon::Ok     ? Tone::Success
                                                          : Tone::Warning;
            lv_obj_set_style_text_color(obj, toneColor(tone), LV_PART_MAIN);
            lv_obj_add_event_cb(obj, drawResultIcon, LV_EVENT_DRAW_MAIN, const_cast<Node *>(&node));
            return obj;
        }

        void onButton(lv_event_t *e)
        {
            auto *button = static_cast<lv_obj_t *>(lv_event_get_current_target(e));
            auto *view = static_cast<ScreenView *>(lv_event_get_user_data(e));
            const auto *node = static_cast<const Node *>(lv_obj_get_user_data(button));
            if (!view->record || !view->onTap || !node) return;
            const ButtonSpec &spec = node->button;
            if (view->onTap(view->record->tree.buttonId(*node), spec.hasValue, spec.value)) setBusy(button);
        }

        lv_obj_t *buildButton(lv_obj_t *parent, ScreenView *view, const Node &node, bool inRow)
        {
            const ScreenRecord &rec = *view->record;
            lv_obj_t *button = createPluginButton(parent, rec.tree, node, rec.hasCalendar ? CALENDAR_NAV_HEIGHT : BUTTON_HEIGHT,
                                                  true);
            if (!button) return nullptr;
            if (!node.button.width && inRow) lv_obj_set_flex_grow(button, node.button.grow);
            else if (!node.button.width) lv_obj_set_width(button, lv_pct(100));
            lv_obj_set_user_data(button, const_cast<Node *>(&node));
            lv_obj_add_event_cb(button, onButton, LV_EVENT_CLICKED, view);
            return button;
        }

        // The wide button between the arrows shows the day or month larger.
        const lv_font_t *buttonFont(const ScreenRecord &rec, const Node &node)
        {
            const ButtonSpec &b = node.button;
            const bool narrow = b.width > 0 && b.width < 100;
            // A step sign is the whole button; a word in a narrow one ("Today") is smaller than its neighbours.
            if (narrow) return node.textLen > 2 ? &attractap_font_montserrat_latin1_16 : &attractap_font_montserrat_latin1_20;
            const bool heading = b.icon == ButtonIcon::Calendar || (rec.hasCalendar && isRow(rec, node));
            return heading ? &attractap_font_montserrat_latin1_20 : &attractap_font_montserrat_latin1_18;
        }

        lv_obj_t *buildNode(lv_obj_t *parent, ScreenView *view, const Node &node, uint32_t nowMillis)
        {
            const ScreenRecord &rec = *view->record;
            switch (node.type)
            {
            case NodeType::Col:
            case NodeType::Row: return buildContainer(parent, rec, node);
            case NodeType::Text: return buildText(parent, rec, node);
            case NodeType::Button: return buildButton(parent, view, node, isRow(rec, node));
            case NodeType::Calendar: return createCalendar(parent, view);
            case NodeType::Timeline: return createTimeline(parent, view, CONTENT_WIDTH);
            case NodeType::Icon:
                if (node.large) return buildResultIcon(parent, node);
                break;
            case NodeType::Spacer:
            {
                lv_obj_t *spacer = buildBasicNode(parent, rec.tree, node, nowMillis);
                if (spacer && node.fill) lv_obj_set_flex_grow(spacer, 1);
                return spacer;
            }
            default: break;
            }
            return buildBasicNode(parent, rec.tree, node, nowMillis);
        }

        // A page that is a little too long is tightened before it has to scroll: the padding of panels, then the height of
        // lists, then the text in panels.
        void tighten(lv_obj_t *body, const ScreenRecord &rec, lv_obj_t *const *objs)
        {
            const auto overflow = [body] {
                lv_obj_update_layout(body);
                return lv_obj_get_scroll_bottom(body);
            };
            const auto isListButton = [&rec](const Node &node) {
                return node.type == NodeType::Button && node.button.chevron && !node.button.captionLen && !isRow(rec, node);
            };
            if (overflow() <= 0) return;
            int32_t entries = 0;
            for (uint8_t i = 1; i < rec.tree.nodeCount; i++)
            {
                const Node &node = rec.tree.nodes[i];
                if (node.type == NodeType::Col && node.tone != Tone::None && !node.pad)
                    lv_obj_set_style_pad_ver(objs[i], TIGHT_PANEL_PADDING, LV_PART_MAIN);
                entries += isListButton(node);
            }
            int32_t missing = overflow();
            if (missing > 0 && entries)
            {
                const int32_t height = LV_MAX(BUTTON_HEIGHT - (missing + entries - 1) / entries, MIN_LIST_BUTTON_HEIGHT);
                for (uint8_t i = 1; i < rec.tree.nodeCount; i++)
                    if (isListButton(rec.tree.nodes[i])) lv_obj_set_height(objs[i], height);
                missing = overflow();
            }
            for (const lv_font_t *font : {&attractap_font_montserrat_latin1_16, &attractap_font_montserrat_latin1_14})
            {
                if (missing <= 0) return;
                for (uint8_t i = 1; i < rec.tree.nodeCount; i++)
                {
                    const Node &node = rec.tree.nodes[i];
                    if (node.type == NodeType::Text && node.style == TextStyle::Body && panelTone(rec, node) != Tone::None)
                        lv_obj_set_style_text_font(objs[i], font, LV_PART_MAIN);
                }
                missing = overflow();
            }
        }

        bool startsWithResultIcon(const ScreenRecord &rec)
        {
            return rec.tree.nodeCount > 1 && rec.tree.nodes[1].type == NodeType::Icon && rec.tree.nodes[1].large;
        }
    }

    uint32_t screenPoolCost(const ScreenRecord &rec)
    {
        constexpr uint32_t BUTTON_COST_BYTES = 1500; // with its label and icon; tests/lvgl-memory
        uint32_t cost = 1200; // layout and scrolling of the page itself
        for (uint8_t i = 0; i < rec.tree.nodeCount; i++)
            cost += rec.tree.nodes[i].type == NodeType::Button ? BUTTON_COST_BYTES : NODE_COST_BYTES;
        return cost + rec.actionCount * BUTTON_COST_BYTES;
    }

    bool poolHasRoomForScreen(const ScreenRecord &rec)
    {
        return poolHasRoomFor(static_cast<int>((screenPoolCost(rec) + NODE_COST_BYTES - 1) / NODE_COST_BYTES));
    }

    bool buildScreen(lv_obj_t *body, lv_obj_t *actions, ScreenView *view, uint32_t nowMillis)
    {
        const ScreenRecord &rec = *view->record;
        view->busyDay = view->busyMinute = -1;
        view->calendar = view->timeline = nullptr;

        // The outer column of the plugin is the body itself.
        const Node &root = rec.tree.nodes[0];
        const bool merged = root.type == NodeType::Col && root.tone == Tone::None;
        lv_obj_set_flex_flow(body, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_style_pad_all(body, 0, LV_PART_MAIN);
        // A result stands in the middle of the free space, everything else starts at the top.
        if (merged) styleFlow(body, root, startsWithResultIcon(rec));
        lv_obj_t *objs[MAX_SCREEN_NODES] = {};
        for (uint8_t i = 0; i < rec.tree.nodeCount; i++)
        {
            const Node &node = rec.tree.nodes[i];
            if (i == 0 && merged)
            {
                objs[0] = body;
                continue;
            }
            objs[i] = buildNode(node.parent == NO_PARENT ? body : objs[node.parent], view, node, nowMillis);
            if (!objs[i]) return false;
        }
        lv_obj_t *buttons[MAX_SCREEN_ACTIONS] = {};
        for (uint8_t i = 0; i < rec.actionCount; i++)
        {
            buttons[i] = buildButton(actions, view, rec.actions[i], true);
            if (!buttons[i]) return false;
            lv_obj_set_height(buttons[i], BUTTON_HEIGHT);
        }

        tighten(body, rec, objs);
        // Widths are known after the layout pass; now every text takes the font that fits.
        for (uint8_t i = 0; i < rec.tree.nodeCount; i++)
        {
            const Node &node = rec.tree.nodes[i];
            if (node.type == NodeType::Button) fitButton(objs[i], node, buttonFont(rec, node));
            else if (node.type == NodeType::Text && isRow(rec, node)) fitRowText(objs[i], node);
        }
        for (uint8_t i = 0; i < rec.actionCount; i++)
            fitButton(buttons[i], rec.actions[i], &attractap_font_montserrat_latin1_18);
        return true;
    }

    lv_obj_t *buildActions(lv_obj_t *parent, const SlotRecord &rec, uint32_t nowMillis, bool autoIsPrimary,
                           lv_event_cb_t onClick, void *context)
    {
        if (!parent || rec.removal || rec.nodeCount == 0 || !poolHasRoomFor(rec.nodeCount * 3)) return nullptr;
        lv_obj_t *root = lv_obj_create(parent);
        lv_obj_remove_style_all(root);
        lv_obj_remove_flag(root, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
        lv_obj_set_size(root, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(root, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_user_data(root, reinterpret_cast<void *>(static_cast<uintptr_t>(rec.stamp)));
        lv_obj_t *objs[MAX_NODES] = {};
        for (uint8_t i = 0; i < rec.nodeCount; i++)
        {
            const Node &node = rec.nodes[i];
            lv_obj_t *under = node.parent == NO_PARENT ? root : objs[node.parent];
            const bool inRow = node.parent != NO_PARENT && rec.nodes[node.parent].type == NodeType::Row;
            objs[i] = node.type == NodeType::Button ? createPluginButton(under, rec, node, BUTTON_HEIGHT, autoIsPrimary)
                                                    : buildBasicNode(under, rec, node, nowMillis);
            if (!objs[i])
            {
                lv_obj_delete(root);
                return nullptr;
            }
            if (!node.gap && (node.type == NodeType::Col || node.type == NodeType::Row))
            {
                lv_obj_set_style_pad_row(objs[i], DEFAULT_GAP, LV_PART_MAIN);
                lv_obj_set_style_pad_column(objs[i], DEFAULT_GAP, LV_PART_MAIN);
            }
            if (node.type != NodeType::Button) continue;
            if (!node.button.width && inRow) lv_obj_set_flex_grow(objs[i], node.button.grow);
            else if (!node.button.width) lv_obj_set_width(objs[i], lv_pct(100));
            lv_obj_set_user_data(objs[i], reinterpret_cast<void *>(static_cast<uintptr_t>(i) + 1));
            lv_obj_add_event_cb(objs[i], onClick, LV_EVENT_CLICKED, context);
        }
        lv_obj_update_layout(root);
        for (uint8_t i = 0; i < rec.nodeCount; i++)
            if (rec.nodes[i].type == NodeType::Button) fitButton(objs[i], rec.nodes[i], &attractap_font_montserrat_latin1_18);
        return root;
    }
}
