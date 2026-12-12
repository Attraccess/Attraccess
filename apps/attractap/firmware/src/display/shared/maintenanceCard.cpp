#include "maintenanceCard.hpp"

#include "../../state/state.hpp"
#include "../fonts/attractap_fonts.hpp"
#include "../theme.hpp"
#include "maintenanceText.hpp"
#include "screenChrome.hpp"

namespace
{
    using FirmwareI18n::Message;

    const lv_font_t *const BodyFont = &attractap_font_montserrat_latin1_18;

    lv_obj_t *createBox(lv_obj_t *parent, lv_flex_flow_t flow)
    {
        lv_obj_t *box = lv_obj_create(parent);
        lv_obj_remove_style_all(box);
        lv_obj_set_size(box, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(box, flow);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_CLICKABLE);
        return box;
    }

    lv_obj_t *createLabel(lv_obj_t *parent, const FirmwareI18n::Text &text, const lv_font_t *font, lv_color_t color)
    {
        lv_obj_t *label = lv_label_create(parent);
        lv_obj_set_style_text_font(label, font, LV_PART_MAIN);
        lv_obj_set_style_text_color(label, color, LV_PART_MAIN);
        FirmwareI18n::setLabel(label, text);
        return label;
    }

    FirmwareI18n::Text endText(const ApiMaintenance::ListedMaintenance &maintenance)
    {
        return maintenance.end.known() ? MaintenanceText::expectedEnd(maintenance.end) : FirmwareI18n::Text(Message::MaintenanceEndOpen);
    }

    void createTime(lv_obj_t *row, Message caption, const FirmwareI18n::Text &value)
    {
        lv_obj_t *column = createBox(row, LV_FLEX_FLOW_COLUMN);
        createLabel(column, caption, &attractap_font_montserrat_latin1_14, DisplayTheme::muted());
        createLabel(column, value, BodyFont, DisplayTheme::text());
    }

    void createOverdueChip(lv_obj_t *titleRow)
    {
        lv_obj_t *chip = createBox(titleRow, LV_FLEX_FLOW_ROW);
        lv_obj_set_style_radius(chip, 12, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(chip, 4, LV_PART_MAIN);
        lv_obj_set_style_pad_hor(chip, 10, LV_PART_MAIN);
        lv_obj_set_style_bg_color(chip, DisplayTheme::danger(), LV_PART_MAIN);
        lv_obj_set_style_bg_opa(chip, LV_OPA_COVER, LV_PART_MAIN);
        createLabel(chip, Message::MaintenanceOverdue, &attractap_font_montserrat_latin1_14, DisplayTheme::onPrimary());
    }
}

namespace MaintenanceCard
{
    lv_obj_t *createFrame(lv_obj_t *parent, lv_color_t background, lv_color_t color)
    {
        lv_obj_t *card = createBox(parent, LV_FLEX_FLOW_COLUMN);
        DisplayTheme::applySurface(card);
        lv_obj_set_width(card, Width);
        lv_obj_set_style_bg_color(card, background, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(card, LV_OPA_COVER, LV_PART_MAIN);
        lv_obj_set_style_border_color(card, color, LV_PART_MAIN);
        lv_obj_set_style_border_width(card, 1, LV_PART_MAIN);
        lv_obj_set_style_radius(card, DisplayTheme::Radius, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(card, 14, LV_PART_MAIN);
        lv_obj_set_style_pad_hor(card, PadHorizontal, LV_PART_MAIN);
        lv_obj_set_style_pad_row(card, 0, LV_PART_MAIN);
        return card;
    }

    lv_obj_t *createTitle(lv_obj_t *card, const FirmwareI18n::Text &title, lv_color_t color)
    {
        lv_obj_t *row = createBox(card, LV_FLEX_FLOW_ROW);
        lv_obj_set_width(row, lv_pct(100));
        lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(row, 8, LV_PART_MAIN);
        createLabel(row, FirmwareI18n::Text::literal(LV_SYMBOL_WARNING) /* i18n-data: Language-neutral LVGL icon glyph. */, &lv_font_montserrat_20, color);
        lv_obj_t *label = createLabel(row, title, &attractap_font_montserrat_latin1_20, color);
        lv_obj_set_flex_grow(label, 1);
        return row;
    }

    lv_obj_t *createText(lv_obj_t *card, const FirmwareI18n::Text &text, lv_color_t color, int32_t maxLines)
    {
        lv_obj_t *label = lv_label_create(card);
        lv_obj_set_style_text_font(label, BodyFont, LV_PART_MAIN);
        lv_obj_set_style_text_color(label, color, LV_PART_MAIN);
        lv_obj_set_width(label, TextWidth);
        lv_obj_set_height(label, LV_SIZE_CONTENT);
        lv_obj_set_style_max_height(label, maxLines * lv_font_get_line_height(BodyFont), LV_PART_MAIN);
        lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
        FirmwareI18n::setLabel(label, text);
        return label;
    }

    bool isCut(const std::string &text, int32_t maxLines)
    {
        lv_point_t size;
        lv_text_get_size(&size, text.c_str(), BodyFont, 0, 0, TextWidth, LV_TEXT_FLAG_NONE);
        return size.y > maxLines * lv_font_get_line_height(BodyFont);
    }

    lv_obj_t *create(lv_obj_t *parent, const ApiMaintenance::ListedMaintenance &maintenance, int32_t reasonLines, bool offerMore)
    {
        lv_obj_t *card = createFrame(parent, DisplayTheme::warningSoft(), DisplayTheme::warning());
        lv_obj_t *titleRow = createTitle(card, Message::UnderMaintenance, DisplayTheme::warning());
        if (MaintenanceText::isOverdue(maintenance.overdue, maintenance.end)) createOverdueChip(titleRow);

        const bool hasReason = !maintenance.reason.empty();
        lv_obj_t *reason = createText(card, hasReason ? FirmwareI18n::Text::literal(maintenance.reason) /* i18n-data: User-supplied maintenance reason; preserve exact contents. */
                                                      : FirmwareI18n::Text(Message::MaintenanceNoReason),
                                      hasReason ? DisplayTheme::text() : DisplayTheme::muted(), reasonLines);
        lv_obj_set_style_margin_top(reason, 5, LV_PART_MAIN);
        if (offerMore && (maintenance.reasonShortened || isCut(maintenance.reason, reasonLines)))
        {
            lv_obj_t *more = createLabel(card, Message::ShowMore, &attractap_font_montserrat_latin1_16, DisplayTheme::primary());
            lv_obj_set_style_margin_top(more, 3, LV_PART_MAIN);
        }

        lv_obj_t *times = createBox(card, LV_FLEX_FLOW_ROW);
        lv_obj_set_style_margin_top(times, 8, LV_PART_MAIN);
        lv_obj_set_style_pad_column(times, 24, LV_PART_MAIN);
        createTime(times, Message::MaintenanceSince, MaintenanceText::timeOrDate(maintenance.start));
        createTime(times, Message::MaintenanceExpectedEnd, endText(maintenance));
        return card;
    }

    std::string contents(const ApiMaintenance::ListedMaintenance &maintenance)
    {
        if (maintenance.count == 0) return std::string();
        const auto language = State::getActiveLanguage();
        std::string text = language;
        for (const std::string &part : {maintenance.reason, std::string(maintenance.reasonShortened ? "+" : ""),
                                        MaintenanceText::timeOrDate(maintenance.start).render(language), endText(maintenance).render(language),
                                        std::string(MaintenanceText::isOverdue(maintenance.overdue, maintenance.end) ? "!" : "")})
            text += '\x1f' + part;
        return text;
    }
}
