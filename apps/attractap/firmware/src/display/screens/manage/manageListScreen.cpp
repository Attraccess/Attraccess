#include "manageListScreen.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/maintenanceText.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    constexpr int32_t RowHeight = 57;
    constexpr int32_t RowPad = 14;
    constexpr int32_t ChevronWidth = 24;
}

void ManageListScreen::configure(Config next)
{
    config = std::move(next);
    shown = Shown::Loading;
    rows.clear();
    page = pages = 1;
    rebuild();
    if (content) lv_obj_scroll_to_y(content, 0, LV_ANIM_OFF);
}

void ManageListScreen::showRows(std::vector<Row> next, uint32_t shownPage, uint32_t pageCount)
{
    shown = Shown::Rows;
    rows = std::move(next);
    page = shownPage;
    pages = pageCount;
    rebuild();
}

void ManageListScreen::showFailure()
{
    shown = Shown::Failure;
    rebuild();
}

FirmwareI18n::Text ManageListScreen::subtitle() const
{
    return FirmwareI18n::Text::literal(config.resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */;
}

void ManageListScreen::goBack()
{
    if (const auto callback = config.onBack) callback();
}

void ManageListScreen::build()
{
    // More maintenances than fit can be running at once.
    lv_obj_add_flag(content, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_scroll_dir(content, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(content, LV_SCROLLBAR_MODE_AUTO);
    // Four rows and the pager fit without scrolling.
    lv_obj_set_style_pad_row(content, 7, LV_PART_MAIN);
    if (shown == Shown::Loading) return buildLoading(config.loading);
    if (shown == Shown::Failure)
        return buildFailure(config.failure, [](lv_event_t *e) {
            auto *self = static_cast<ManageListScreen *>(lv_event_get_user_data(e));
            if (const auto retry = self->config.onRetry) retry();
        }, this);
    if (rows.empty()) return buildEmpty(config.empty);
    for (size_t i = 0; i < rows.size(); ++i) addRow(i);
    if (pages > 1) addPager();
}

void ManageListScreen::addRow(size_t index)
{
    const Row &row = rows[index];
    lv_obj_t *button = lv_button_create(content);
    DisplayTheme::secondaryButton(button);
    ReaderHeader::keepButtonInBounds(button);
    lv_obj_set_style_border_color(button, DisplayTheme::border(), LV_PART_MAIN);
    lv_obj_set_size(button, lv_pct(100), RowHeight);
    lv_obj_set_style_pad_hor(button, RowPad, LV_PART_MAIN);
    lv_obj_set_style_pad_ver(button, 6, LV_PART_MAIN);
    lv_obj_remove_flag(button, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_user_data(button, reinterpret_cast<void *>(index));
    lv_obj_add_event_cb(button, [](lv_event_t *e) {
        auto *self = static_cast<ManageListScreen *>(lv_event_get_user_data(e));
        const auto tapped = reinterpret_cast<size_t>(lv_obj_get_user_data(static_cast<lv_obj_t *>(lv_event_get_current_target(e))));
        if (tapped >= self->rows.size()) return;
        // A copy: the action may leave this screen.
        if (const auto onTap = self->rows[tapped].onTap) onTap();
    }, LV_EVENT_CLICKED, this);

    constexpr int32_t textWidth = ContentWidth - 2 * RowPad - 2 - ChevronWidth;
    lv_obj_t *titleLabel = ScreenChrome::createOneLineLabel(button, textWidth, &attractap_font_montserrat_latin1_18);
    FirmwareI18n::setLabel(titleLabel, row.title);
    lv_obj_align(titleLabel, LV_ALIGN_TOP_LEFT, 0, 0);
    lv_obj_t *detailLabel = ScreenChrome::createOneLineLabel(button, textWidth, &attractap_font_montserrat_latin1_14);
    lv_obj_set_style_text_color(detailLabel, DisplayTheme::muted(), LV_PART_MAIN);
    FirmwareI18n::setLabel(detailLabel, row.detail);
    lv_obj_align(detailLabel, LV_ALIGN_BOTTOM_LEFT, 0, 0);
    lv_obj_t *chevron = lv_label_create(button);
    lv_obj_set_style_text_font(chevron, &lv_font_montserrat_16, LV_PART_MAIN);
    lv_obj_set_style_text_color(chevron, DisplayTheme::muted(), LV_PART_MAIN);
    FirmwareI18n::setLabel(chevron, FirmwareI18n::Text::literal(LV_SYMBOL_RIGHT) /* i18n-data: Language-neutral LVGL icon glyph. */);
    lv_obj_align(chevron, LV_ALIGN_RIGHT_MID, 0, 0);
}

void ManageListScreen::addPager()
{
    const ReaderHeader::FlowFooter footer = ReaderHeader::createFlowFooter(
        content, [](lv_event_t *e) { static_cast<ManageListScreen *>(lv_event_get_user_data(e))->changePage(-1); },
        [](lv_event_t *e) { static_cast<ManageListScreen *>(lv_event_get_user_data(e))->changePage(1); }, this);
    lv_obj_t *row = lv_obj_get_parent(footer.back);
    lv_obj_set_style_pad_top(row, 0, LV_PART_MAIN);
    lv_obj_set_state(footer.back, LV_STATE_DISABLED, page <= 1);
    lv_obj_set_state(footer.next, LV_STATE_DISABLED, page >= pages);
}

void ManageListScreen::changePage(int32_t by)
{
    const auto next = static_cast<int64_t>(page) + by;
    if (next < 1 || next > static_cast<int64_t>(pages)) return;
    if (const auto callback = config.onPage) callback(static_cast<uint32_t>(next));
}
