#include "billingTableScreen.hpp"

#include "../../shared/billingPage.hpp"

namespace
{
    constexpr int32_t ContentY = 146;

    lv_obj_t *createPanel(lv_obj_t *parent)
    {
        lv_obj_t *panel = lv_obj_create(parent);
        DisplayTheme::applySurface(panel);
        lv_obj_remove_flag(panel, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_size(panel, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_set_style_pad_all(panel, 12, 0);
        lv_obj_set_flex_flow(panel, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_style_pad_row(panel, 8, 0);
        return panel;
    }
}

void BillingTableScreen::init()
{
    if (screen) return;
    screen = BillingPage::createScreen();
    sessionHeader.create(screen, [this] { if (callbacks.onLogout) callbacks.onLogout(); },
                         [this] { if (callbacks.onBack) callbacks.onBack(); },
                         [this] { if (callbacks.onBalance) callbacks.onBalance(); });
    title = BillingPage::createLine(screen, 78, &attractap_font_montserrat_latin1_28, DisplayTheme::text());
    resourceName = BillingPage::createLine(screen, 114, &attractap_font_montserrat_latin1_16, DisplayTheme::muted());
    content = lv_obj_create(screen);
    lv_obj_remove_style_all(content);
    lv_obj_set_size(content, BillingPage::Width, 480 - ContentY - ScreenChrome::Bottom);
    lv_obj_align(content, LV_ALIGN_TOP_LEFT, 0, ContentY - BillingPage::Margin);
    lv_obj_set_flex_flow(content, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(content, 12, 0);
    lv_obj_set_scroll_dir(content, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(content, LV_SCROLLBAR_MODE_AUTO);
    build();
}

void BillingTableScreen::showTable(BillingText::Table value)
{
    table = std::move(value);
    build();
}

void BillingTableScreen::addRow(lv_obj_t *panel, const BillingText::Row &row, const lv_font_t *font, lv_color_t valueColor)
{
    lv_obj_t *line = lv_obj_create(panel);
    lv_obj_remove_style_all(line);
    lv_obj_remove_flag(line, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(line, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(line, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_column(line, BillingText::RowGap, 0);
    const auto addText = [&](const FirmwareI18n::Text &text, lv_color_t color) {
        lv_obj_t *label = lv_label_create(line);
        lv_obj_set_style_text_font(label, font, 0);
        lv_obj_set_style_text_color(label, color, 0);
        FirmwareI18n::setLabel(label, text);
        return label;
    };
    // A long name wraps next to its amount, which always stays whole.
    lv_obj_t *label = addText(row.label, DisplayTheme::muted());
    lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
    lv_obj_set_flex_grow(label, 1);
    if (!row.value.empty()) addText(row.value, valueColor);
}

void BillingTableScreen::build()
{
    if (!content) return;
    FirmwareI18n::setLabel(title, table.title);
    FirmwareI18n::setDynamicLabel(resourceName, table.resourceName.c_str()) /* i18n-data: Server-supplied resource name; preserve exact contents. */;
    const int32_t scroll = lv_obj_get_scroll_y(content);
    lv_obj_clean(content);
    const lv_font_t *rowFont = BillingText::rowFont();

    if (!table.placeholder.empty())
    {
        lv_obj_t *label = lv_label_create(createPanel(content));
        lv_obj_set_style_text_font(label, rowFont, 0);
        lv_obj_set_style_text_color(label, table.retry ? DisplayTheme::warning() : DisplayTheme::muted(), 0);
        FirmwareI18n::setLabel(label, table.placeholder);
        if (table.retry)
            BillingPage::createButton(content, FirmwareI18n::Message::TryAgain, true, [](lv_event_t *e) {
                auto *self = static_cast<BillingTableScreen *>(lv_event_get_user_data(e));
                if (self->callbacks.onRetry) self->callbacks.onRetry(); }, this);
        return;
    }
    if (!table.rows.empty() || !table.total.label.empty())
    {
        lv_obj_t *panel = createPanel(content);
        for (const auto &row : table.rows) addRow(panel, row, rowFont, DisplayTheme::text());
        if (!table.total.label.empty())
        {
            if (!table.rows.empty())
            {
                lv_obj_t *separator = lv_obj_create(panel);
                lv_obj_remove_style_all(separator);
                lv_obj_set_size(separator, lv_pct(100), 1);
                lv_obj_set_style_bg_color(separator, DisplayTheme::border(), 0);
                lv_obj_set_style_bg_opa(separator, LV_OPA_COVER, 0);
            }
            addRow(panel, table.total, &attractap_font_montserrat_latin1_20, table.totalColor);
        }
    }
    if (!table.highlight.empty())
    {
        lv_obj_t *box = createPanel(content);
        lv_obj_set_style_bg_color(box, DisplayTheme::primarySoft(), 0);
        lv_obj_set_style_border_color(box, DisplayTheme::primary(), 0);
        lv_obj_t *label = lv_label_create(box);
        lv_obj_set_width(label, lv_pct(100));
        lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
        lv_obj_set_style_text_font(label, rowFont, 0);
        lv_obj_set_style_text_color(label, DisplayTheme::onPrimarySoft(), 0);
        FirmwareI18n::setLabel(label, table.highlight);
    }
    for (const auto &note : table.notes)
        BillingPage::createNote(content, note.text, note.attention ? DisplayTheme::warning() : DisplayTheme::muted());
    lv_obj_update_layout(content);
    lv_obj_scroll_to_y(content, scroll, LV_ANIM_OFF);
}

void BillingTableScreen::destroy()
{
    if (screen) lv_obj_delete(screen);
    screen = title = resourceName = content = nullptr;
    sessionHeader.detach();
}
