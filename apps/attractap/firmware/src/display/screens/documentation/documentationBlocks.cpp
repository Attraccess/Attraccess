#include "documentationBlocks.hpp"

#include <algorithm>
#include <cstring>

#include "../../fonts/attractap_fonts.hpp"
#include "../../i18n.hpp"
#include "../../theme.hpp"

namespace
{
    constexpr int32_t ListIndent = 28;
    constexpr int32_t TableCellPadding = 8;

    // Shared by all chapters: a style on the object itself would cost pool memory for every paragraph.
    struct Styles
    {
        lv_style_t heading, box, quote, code, marker, table, tableCell, details, detailsCell;

        Styles()
        {
            lv_style_init(&heading);
            lv_style_set_text_font(&heading, &attractap_font_montserrat_latin1_20);
            lv_style_set_text_color(&heading, DisplayTheme::onPrimarySoft());
            lv_style_set_margin_top(&heading, 4);
            lv_style_set_margin_bottom(&heading, -4);

            lv_style_init(&box);
            lv_style_set_radius(&box, DisplayTheme::Radius);
            lv_style_set_bg_opa(&box, LV_OPA_COVER);
            lv_style_set_pad_all(&box, 12);

            lv_style_init(&quote);
            lv_style_set_bg_color(&quote, DisplayTheme::warningSoft());
            lv_style_set_border_color(&quote, DisplayTheme::warning());
            lv_style_set_border_width(&quote, 1);
            lv_style_set_text_color(&quote, DisplayTheme::warning());

            lv_style_init(&code);
            lv_style_set_bg_color(&code, DisplayTheme::surfaceSecondary());
            lv_style_set_text_font(&code, &attractap_font_montserrat_latin1_16);
            lv_style_set_pad_all(&code, 10);

            lv_style_init(&marker);
            lv_style_set_text_color(&marker, DisplayTheme::primary());

            lv_style_init(&table);
            lv_style_set_radius(&table, DisplayTheme::Radius);
            lv_style_set_clip_corner(&table, true);
            lv_style_set_border_color(&table, DisplayTheme::border());
            lv_style_set_border_width(&table, 1);
            lv_style_set_border_side(&table, LV_BORDER_SIDE_FULL);
            lv_style_set_bg_opa(&table, LV_OPA_TRANSP);
            lv_style_set_pad_all(&table, 0);

            lv_style_init(&tableCell);
            lv_style_set_text_font(&tableCell, &attractap_font_montserrat_latin1_16);
            lv_style_set_text_color(&tableCell, DisplayTheme::text());
            // Filled like the screen: without a fill there is no draw task that onTableDraw could colour.
            lv_style_set_bg_color(&tableCell, DisplayTheme::background());
            lv_style_set_bg_opa(&tableCell, LV_OPA_COVER);
            lv_style_set_pad_all(&tableCell, TableCellPadding);
            lv_style_set_border_color(&tableCell, DisplayTheme::border());
            lv_style_set_border_width(&tableCell, 1);
            lv_style_set_border_side(&tableCell, LV_BORDER_SIDE_TOP);

            lv_style_init(&details);
            lv_style_set_bg_color(&details, DisplayTheme::surface());
            lv_style_set_bg_opa(&details, LV_OPA_COVER);
            lv_style_set_pad_ver(&details, 8);

            lv_style_init(&detailsCell);
            lv_style_set_bg_opa(&detailsCell, LV_OPA_TRANSP);
            lv_style_set_border_width(&detailsCell, 0);
            lv_style_set_pad_ver(&detailsCell, 2);
        }
    };

    Styles &styles()
    {
        static Styles instance;
        return instance;
    }

    bool isPlain(JsonArrayConst runs)
    {
        return runs.size() == 1 && runs[0].is<const char *>();
    }

    const char *textOf(JsonVariantConst run)
    {
        return run.is<const char *>() ? run.as<const char *>() : run["x"] | "";
    }

    lv_obj_t *createLabel(lv_obj_t *parent, const char *text)
    {
        lv_obj_t *label = lv_label_create(parent);
        lv_obj_set_width(label, lv_pct(100));
        FirmwareI18n::setStaticLabel(label, text) /* i18n-data: Text of the resource's documentation; preserve exact contents. */;
        return label;
    }

    int32_t textWidth(const char *text, int32_t maxWidth)
    {
        lv_point_t size;
        lv_text_get_size(&size, text, &attractap_font_montserrat_latin1_16, 0, 0, maxWidth, LV_TEXT_FLAG_NONE);
        return size.x;
    }

    // Colours the head row (table) or the label column (details), which a table cannot style by itself.
    void onTableDraw(lv_event_t *event)
    {
        const bool details = lv_event_get_user_data(event) != nullptr;
        lv_draw_task_t *task = lv_event_get_draw_task(event);
        const auto *base = static_cast<lv_draw_dsc_base_t *>(lv_draw_task_get_draw_dsc(task));
        if (base->part != LV_PART_ITEMS || (details ? base->id2 : base->id1) != 0) return;
        if (auto *label = lv_draw_task_get_label_dsc(task)) label->color = DisplayTheme::muted();
        auto *fill = details ? nullptr : lv_draw_task_get_fill_dsc(task);
        if (!fill) return;
        fill->color = DisplayTheme::surfaceSecondary();
        fill->opa = LV_OPA_COVER;
    }

    // One object for the whole table. `rows` are arrays of texts; `details`: label and value per row.
    void createTable(lv_obj_t *parent, JsonArrayConst rows, bool details)
    {
        const size_t columns = rows[0].size();
        if (!columns) return;
        lv_obj_t *table = lv_table_create(parent);
        lv_obj_add_style(table, &styles().table, LV_PART_MAIN);
        lv_obj_add_style(table, &styles().tableCell, LV_PART_ITEMS);
        if (details)
        {
            lv_obj_add_style(table, &styles().details, LV_PART_MAIN);
            lv_obj_add_style(table, &styles().detailsCell, LV_PART_ITEMS);
        }
        // A drag over the table scrolls the chapter.
        lv_obj_remove_flag(table, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(table, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_flag(table, LV_OBJ_FLAG_SEND_DRAW_TASK_EVENTS);
        lv_obj_add_event_cb(table, onTableDraw, LV_EVENT_DRAW_TASK_ADDED, details ? table : nullptr);

        // Columns as wide as their longest cell; when they do not fit, wide columns give way to narrow ones.
        lv_obj_update_layout(parent);
        const int32_t available = lv_obj_get_content_width(parent) - 2;
        std::vector<int32_t> widths(columns, 0);
        for (JsonArrayConst row : rows)
            for (size_t column = 0; column < columns; ++column)
                widths[column] = std::max(widths[column], textWidth(row[column] | "", available) + 2 * TableCellPadding + 1);
        int32_t used = 0;
        for (const int32_t width : widths) used += width;
        if (details)
        {
            widths[0] = std::min(widths[0], available * 45 / 100);
            widths[1] = available - widths[0];
        }
        else if (used > available)
        {
            const int32_t fair = available / static_cast<int32_t>(columns);
            int32_t free = available, wide = 0;
            for (const int32_t width : widths)
            {
                if (width <= fair) free -= width;
                else wide += width;
            }
            for (int32_t &width : widths)
                if (width > fair) width = width * free / wide;
        }
        else
        {
            for (int32_t &width : widths) width = width * available / used;
        }

        lv_table_set_column_count(table, columns);
        lv_table_set_row_count(table, rows.size());
        for (size_t column = 0; column < columns; ++column) lv_table_set_column_width(table, column, widths[column]);
        uint32_t line = 0;
        for (JsonArrayConst row : rows)
        {
            for (size_t column = 0; column < columns; ++column) lv_table_set_cell_value(table, line, column, row[column] | "");
            ++line;
        }
    }
}

lv_obj_t *DocumentationBlocks::createText(lv_obj_t *parent, JsonArrayConst runs)
{
    if (isPlain(runs)) return createLabel(parent, textOf(runs[0]));
    lv_obj_t *group = lv_spangroup_create(parent);
    lv_obj_set_width(group, lv_pct(100));
    lv_spangroup_set_mode(group, LV_SPAN_MODE_BREAK);
    bool linked = false;
    for (JsonVariantConst run : runs)
    {
        lv_span_t *span = lv_spangroup_add_span(group);
        lv_span_set_text_static(span, textOf(run));
        const bool link = run["l"].is<uint32_t>();
        // There is no bold font: bold text has the accent colour.
        if (link || run["b"].is<int>()) lv_style_set_text_color(lv_span_get_style(span), DisplayTheme::primary());
        if (link) lv_style_set_text_decor(lv_span_get_style(span), LV_TEXT_DECOR_UNDERLINE);
        linked = linked || link;
    }
    lv_spangroup_refresh(group);
    lv_obj_remove_flag(group, LV_OBJ_FLAG_SCROLLABLE);
    if (!linked)
    {
        lv_obj_remove_flag(group, LV_OBJ_FLAG_CLICKABLE);
        return group;
    }
    linkedTexts.push_back({group, runs});
    lv_obj_add_flag(group, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(group, [](lv_event_t *e) {
        static_cast<DocumentationBlocks *>(lv_event_get_user_data(e))
            ->onTextTapped(static_cast<lv_obj_t *>(lv_event_get_current_target(e)));
    }, LV_EVENT_CLICKED, this);
    return group;
}

void DocumentationBlocks::onTextTapped(lv_obj_t *object)
{
    const auto text = std::find_if(linkedTexts.begin(), linkedTexts.end(), [object](const LinkedText &entry) { return entry.object == object; });
    lv_indev_t *input = lv_indev_active();
    if (text == linkedTexts.end() || !input) return;
    lv_point_t tapped;
    lv_indev_get_point(input, &tapped);
    // A line is narrower than a fingertip: the lines just above and below count as well.
    for (const int32_t offset : {0, -12, 12})
    {
        const lv_point_t point{tapped.x, tapped.y + offset};
        const lv_span_t *span = lv_spangroup_get_span_by_point(object, &point);
        if (!span) continue;
        int32_t index = 0;
        for (JsonVariantConst run : text->runs)
        {
            if (lv_spangroup_get_child(object, index++) != span) continue;
            if (!run["l"].is<uint32_t>()) break;
            const uint32_t link = run["l"].as<uint32_t>();
            // A copy: the callback may leave the chapter.
            const auto open = onLink;
            if (open) open(link);
            return;
        }
    }
}

void DocumentationBlocks::createListItem(lv_obj_t *parent, JsonObjectConst block)
{
    lv_obj_t *text = createText(parent, block["r"].as<JsonArrayConst>());
    lv_obj_set_style_pad_left(text, ListIndent * (1 + (block["d"] | 0)), 0);
    const char *marker = block["m"] | static_cast<const char *>(nullptr);
    if (!marker) return; // the same item goes on
    // In the indent, so the text of every line starts at the same edge.
    lv_obj_t *label = lv_label_create(text);
    lv_obj_add_style(label, &styles().marker, 0);
    FirmwareI18n::setStaticLabel(label, *marker ? marker : LV_SYMBOL_BULLET) /* i18n-data: List marker of the documentation, or the language-neutral bullet. */;
    lv_obj_set_pos(label, -ListIndent, 0);
}

void DocumentationBlocks::build(lv_obj_t *column, JsonArrayConst blocks, DocumentationPictures &pictures, std::function<void(uint32_t)> linkCallback)
{
    clear();
    onLink = std::move(linkCallback);
    for (JsonObjectConst block : blocks)
    {
        const char *type = block["t"] | "";
        const auto is = [type](const char *name) { return strcmp(type, name) == 0; };
        if (is("h")) lv_obj_add_style(createLabel(column, block["x"] | ""), &styles().heading, 0);
        else if (is("p")) createText(column, block["r"].as<JsonArrayConst>());
        else if (is("li")) createListItem(column, block);
        else if (is("q"))
        {
            lv_obj_t *quote = createText(column, block["r"].as<JsonArrayConst>());
            lv_obj_add_style(quote, &styles().box, 0);
            lv_obj_add_style(quote, &styles().quote, 0);
        }
        else if (is("c"))
        {
            lv_obj_t *code = createLabel(column, block["x"] | "");
            lv_obj_add_style(code, &styles().box, 0);
            lv_obj_add_style(code, &styles().code, 0);
        }
        else if (is("t")) createTable(column, block["rows"].as<JsonArrayConst>(), false);
        else if (is("g")) createTable(column, block["rows"].as<JsonArrayConst>(), true);
        else if (is("i")) pictures.add(column, block["n"] | 0u, block["a"] | "", block["h"] | 0);
        else if (is("x")) pictures.addUnavailable(column, block["a"] | "");
    }
}
