#include "documentationScreen.hpp"

#include <algorithm>

#include "../../shared/flowPanel.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/qrCard.hpp"

using FirmwareI18n::Message;
using FirmwareI18n::Text;

void DocumentationScreen::init()
{
    if (screen) return;
    screen = FlowPanel::createScreen();
    build();
}

void DocumentationScreen::clean()
{
    // The pictures and the linked texts belong to objects that go now.
    pictures.clear();
    blocks.clear();
    overlay.detach();
    rows.clear();
    scroller = bottomRow = warning = warningLabel = nullptr;
    warningSeconds = 0;
    if (screen) lv_obj_clean(screen);
}

void DocumentationScreen::build()
{
    if (!screen) return;
    clean();
    if (view == View::Contents) buildContents();
    else if (view == View::Page) buildPage();
    else if (view == View::Qr) buildQr();
    else
    {
        buildHeader(Message::Back, false);
        FlowPanel::createTitle(screen, Message::Documentation, FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */);
    }
    lv_obj_update_layout(screen);
    if (loading) showLoading(resourceName);
}

void DocumentationScreen::showLoading(const std::string &name)
{
    loading = true;
    resourceName = name;
    overlay.show(screen, Message::DocumentationLoading, FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */);
}

void DocumentationScreen::showContents(const std::string &name, std::vector<Chapter> next)
{
    loading = false;
    resourceName = name;
    chapters = std::move(next);
    view = View::Contents;
    build();
    pageView = {};
}

void DocumentationScreen::showPage(PageView next)
{
    loading = false;
    // The reply on screen must live until its objects are gone.
    const PageView previous = std::move(pageView);
    pageView = std::move(next);
    view = View::Page;
    build();
}

void DocumentationScreen::showQr(QrView next)
{
    loading = false;
    qrView = std::move(next);
    view = View::Qr;
    build();
}

void DocumentationScreen::buildHeader(Message back, bool phone)
{
    lv_obj_t *header = ReaderHeader::createFlowHeader(screen, [](lv_event_t *e) { call(e, &Actions::onBack); }, this, back);
    if (phone && actions.onPhone)
        ReaderHeader::createFlowHeaderAction(header, Message::OnThePhone, [](lv_event_t *e) { call(e, &Actions::onPhone); }, this);
}

lv_obj_t *DocumentationScreen::buildScroller()
{
    scroller = lv_obj_create(screen);
    lv_obj_remove_style_all(scroller);
    lv_obj_set_width(scroller, lv_pct(100));
    lv_obj_set_flex_grow(scroller, 1);
    lv_obj_add_flag(scroller, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_scroll_dir(scroller, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(scroller, LV_SCROLLBAR_MODE_AUTO);
    lv_obj_set_style_bg_color(scroller, DisplayTheme::fieldBorder(), LV_PART_SCROLLBAR);
    lv_obj_set_style_bg_opa(scroller, LV_OPA_COVER, LV_PART_SCROLLBAR);
    lv_obj_set_style_width(scroller, 4, LV_PART_SCROLLBAR);
    lv_obj_set_style_radius(scroller, 2, LV_PART_SCROLLBAR);
    return scroller;
}

void DocumentationScreen::buildContents()
{
    const int32_t leftAt = contentsScroll; // placeRows() follows the new list, which starts at the top
    buildHeader(Message::Back, true);
    FlowPanel::createTitle(screen, Message::Documentation, FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */);
    buildScroller();
    // Gives the list its full height; the rows move along.
    lv_obj_t *extent = lv_obj_create(scroller);
    lv_obj_remove_style_all(extent);
    lv_obj_remove_flag(extent, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_size(extent, 1, static_cast<int32_t>(chapters.size()) * (RowHeight + RowGap) - RowGap);
    lv_obj_update_layout(screen);

    const size_t fitting = lv_obj_get_height(scroller) / (RowHeight + RowGap) + 2;
    for (size_t i = 0; i < std::min(fitting, chapters.size()); ++i)
    {
        Row row;
        row.button = lv_button_create(scroller);
        DisplayTheme::secondaryButton(row.button);
        lv_obj_set_style_bg_color(row.button, DisplayTheme::surface(), 0);
        lv_obj_set_style_border_color(row.button, DisplayTheme::border(), 0);
        ReaderHeader::keepButtonInBounds(row.button);
        lv_obj_set_size(row.button, lv_pct(98), RowHeight);
        lv_obj_set_style_pad_hor(row.button, 12, 0);
        lv_obj_set_style_pad_ver(row.button, 0, 0);
        lv_obj_set_style_text_font(row.button, &attractap_font_montserrat_latin1_18, 0);
        row.number = lv_label_create(row.button);
        lv_obj_set_style_text_color(row.number, DisplayTheme::primary(), 0);
        lv_obj_align(row.number, LV_ALIGN_LEFT_MID, 0, 0);
        row.title = ScreenChrome::createOneLineLabel(row.button, 350, &attractap_font_montserrat_latin1_18);
        lv_obj_align(row.title, LV_ALIGN_LEFT_MID, 34, 0);
        lv_obj_t *icon = lv_label_create(row.button);
        lv_obj_set_style_text_font(icon, &lv_font_montserrat_16, 0);
        FirmwareI18n::setLabel(icon, FirmwareI18n::Text::literal(LV_SYMBOL_RIGHT) /* i18n-data: Language-neutral LVGL icon glyph. */);
        lv_obj_align(icon, LV_ALIGN_RIGHT_MID, 0, 0);
        lv_obj_add_event_cb(row.button, [](lv_event_t *e) {
            auto *self = static_cast<DocumentationScreen *>(lv_event_get_user_data(e));
            const auto index = reinterpret_cast<uintptr_t>(lv_obj_get_user_data(static_cast<lv_obj_t *>(lv_event_get_current_target(e))));
            if (index >= self->chapters.size()) return;
            const auto open = self->actions.onPage;
            if (open) open(self->chapters[index].page);
        }, LV_EVENT_CLICKED, this);
        rows.push_back(row);
    }
    placeRows();
    lv_obj_add_event_cb(scroller, [](lv_event_t *e) {
        static_cast<DocumentationScreen *>(lv_event_get_user_data(e))->placeRows();
    }, LV_EVENT_SCROLL, this);
    // Back from a chapter: the list stands where it was left.
    lv_obj_update_layout(screen);
    lv_obj_scroll_to_y(scroller, leftAt, LV_ANIM_OFF);
    placeRows();
}

void DocumentationScreen::placeRows()
{
    contentsScroll = lv_obj_get_scroll_y(scroller);
    const size_t last = chapters.size() - rows.size();
    const size_t first = std::min<size_t>(std::max<int32_t>(contentsScroll, 0) / (RowHeight + RowGap), last);
    for (size_t i = first; i < first + rows.size(); ++i)
    {
        // A chapter keeps its row while it is visible, so a pressed row is never swapped under the finger.
        const Row &row = rows[i % rows.size()];
        lv_obj_set_user_data(row.button, reinterpret_cast<void *>(static_cast<uintptr_t>(i)));
        lv_obj_set_pos(row.button, 0, static_cast<int32_t>(i) * (RowHeight + RowGap));
        FirmwareI18n::setLabel(row.number, FirmwareI18n::Text::literal(std::to_string(chapters[i].number)) /* i18n-data: Language-neutral chapter number. */);
        FirmwareI18n::setLabel(row.title, FirmwareI18n::Text::literal(chapters[i].title) /* i18n-data: Chapter title of the documentation; preserve exact contents. */);
    }
}

void DocumentationScreen::buildPage()
{
    buildHeader(Message::Back, true);
    FlowPanel::createLine(screen, pageView.title, &attractap_font_montserrat_latin1_24, DisplayTheme::text());
    buildScroller();
    lv_obj_set_flex_flow(scroller, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(scroller, 12, 0);
    lv_obj_set_style_pad_right(scroller, 8, 0);
    const bool last = pageView.page + 1 >= pageView.pageCount;
    if (pageView.pageCount > 1) buildBottomRow();
    lv_obj_update_layout(screen);

    pictures.begin(scroller, actions.onPhone);
    blocks.build(scroller, pageView.reply->payload["blocks"].as<JsonArrayConst>(), pictures, actions.onLink);
    if (last && pageView.truncated)
    {
        FlowPanel::createWrapped(FlowPanel::createPanel(scroller), Message::DocumentationTooLong, &attractap_font_montserrat_latin1_18, DisplayTheme::text());
        if (actions.onPhone)
            FlowPanel::createWideButton(scroller, Message::ContinueOnThePhone, false, [](lv_event_t *e) { call(e, &Actions::onPhone); }, this);
    }
}

// One page back, the chapter list, and on: as wide as they matter.
void DocumentationScreen::buildBottomRow()
{
    bottomRow = FlowPanel::createBox(screen, LV_FLEX_FLOW_ROW, 8);
    lv_obj_t *back = FlowPanel::createWideButton(bottomRow, FirmwareI18n::Text::literal(LV_SYMBOL_LEFT) /* i18n-data: Language-neutral LVGL icon glyph. */, true, [](lv_event_t *e) {
        auto *self = static_cast<DocumentationScreen *>(lv_event_get_user_data(e));
        const auto open = self->actions.onPage;
        if (open && self->pageView.page > 0) open(self->pageView.page - 1);
    }, this);
    lv_obj_set_width(back, 64);
    lv_obj_set_style_text_font(lv_obj_get_child(back, 0), &lv_font_montserrat_24, 0);
    lv_obj_set_state(back, LV_STATE_DISABLED, pageView.page == 0);
    if (actions.onContents)
        lv_obj_set_flex_grow(FlowPanel::createWideButton(bottomRow, Message::DocumentationContents, true, [](lv_event_t *e) { call(e, &Actions::onContents); }, this), 1);
    const bool last = pageView.page + 1 >= pageView.pageCount;
    lv_obj_t *next = FlowPanel::createWideButton(bottomRow, last ? Message::Finished : Message::Next, false, [](lv_event_t *e) {
        auto *self = static_cast<DocumentationScreen *>(lv_event_get_user_data(e));
        if (self->pageView.page + 1 >= self->pageView.pageCount) return call(e, &Actions::onFinish);
        const auto open = self->actions.onPage;
        if (open) open(self->pageView.page + 1);
    }, this);
    lv_obj_set_flex_grow(next, 2);
}

void DocumentationScreen::buildQr()
{
    buildHeader(Message::Back, false);
    FlowPanel::createTitle(screen, qrView.title, qrView.subtitle);
    lv_obj_t *row = FlowPanel::createBox(screen, LV_FLEX_FLOW_ROW, 18);
    lv_obj_set_flex_grow(row, 1);
    lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    const bool code = QrCard::create(row, qrView.code, 230) != nullptr;
    lv_obj_t *side = FlowPanel::createBox(row, LV_FLEX_FLOW_COLUMN, 12);
    lv_obj_set_flex_grow(side, 1);
    if (code) FlowPanel::createWrapped(side, Message::ScanWithPhoneCamera, &attractap_font_montserrat_latin1_18, DisplayTheme::text());
    lv_obj_t *address = ResultLayout::createText(side, FirmwareI18n::Text::literal(qrView.address) /* i18n-data: Web address; preserve exact contents. */,
                                                 &attractap_font_montserrat_latin1_16, DisplayTheme::muted(), 8, lv_pct(100));
    lv_obj_set_style_text_align(address, LV_TEXT_ALIGN_LEFT, 0);
}

void DocumentationScreen::showSignOutWarning(uint32_t seconds)
{
    if (!screen || seconds == warningSeconds) return;
    warningSeconds = seconds;
    if (bottomRow) lv_obj_set_flag(bottomRow, LV_OBJ_FLAG_HIDDEN, seconds > 0);
    if (!seconds)
    {
        if (warning) lv_obj_add_flag(warning, LV_OBJ_FLAG_HIDDEN);
        return;
    }
    if (!warning)
    {
        warning = FlowPanel::createPanel(screen);
        FlowPanel::makeNotice(warning);
        // As high as the row it covers, so the text above does not move.
        lv_obj_set_height(warning, FlowPanel::ButtonHeight);
        lv_obj_set_flex_align(warning, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
        warningLabel = FlowPanel::createLine(warning, Text(), &attractap_font_montserrat_latin1_18, DisplayTheme::warning());
        lv_obj_set_width(warningLabel, lv_pct(100));
    }
    lv_obj_remove_flag(warning, LV_OBJ_FLAG_HIDDEN);
    FirmwareI18n::setLabel(warningLabel, Text::format(Message::SignOutTapToKeepReading, {FirmwareI18n::Text::literal(std::to_string(seconds)) /* i18n-data: Language-neutral number of seconds. */}));
}

void DocumentationScreen::loop() { pictures.tick(); }

void DocumentationScreen::call(lv_event_t *e, std::function<void()> Actions::*action)
{
    // A copy: the action may show another view or leave.
    const auto run = static_cast<DocumentationScreen *>(lv_event_get_user_data(e))->actions.*action;
    if (run) run();
}

void DocumentationScreen::destroy()
{
    clean();
    if (screen) lv_obj_delete(screen);
    screen = nullptr;
    // Nothing of a person's reading stays in memory.
    view = View::Empty;
    loading = false;
    contentsScroll = 0;
    pageView = {};
    chapters.clear();
}
