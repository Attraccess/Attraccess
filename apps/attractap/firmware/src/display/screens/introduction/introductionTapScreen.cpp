#include "introductionTapScreen.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/headerButton.hpp"

using FirmwareI18n::Message;

namespace
{
    // A card with three waves on its right, 150 x 104.
    void createCardDrawing(lv_obj_t *parent)
    {
        const auto plain = [](lv_obj_t *object, int32_t x, int32_t y, int32_t w, int32_t h) {
            lv_obj_remove_style_all(object);
            lv_obj_remove_flag(object, LV_OBJ_FLAG_SCROLLABLE);
            lv_obj_remove_flag(object, LV_OBJ_FLAG_CLICKABLE);
            lv_obj_set_pos(object, x, y);
            lv_obj_set_size(object, w, h);
        };
        lv_obj_t *drawing = lv_obj_create(parent);
        plain(drawing, 0, 0, 150, 104);

        lv_obj_t *card = lv_obj_create(drawing);
        plain(card, 4, 16, 96, 66);
        lv_obj_set_style_radius(card, 8, 0);
        lv_obj_set_style_bg_color(card, DisplayTheme::primarySoft(), 0);
        lv_obj_set_style_bg_opa(card, LV_OPA_COVER, 0);
        lv_obj_set_style_border_width(card, 4, 0);
        lv_obj_set_style_border_color(card, DisplayTheme::primary(), 0);
        const auto stripe = [&](int32_t y, int32_t width) {
            lv_obj_t *line = lv_obj_create(drawing);
            plain(line, 18, y, width, 4);
            lv_obj_set_style_radius(line, 2, 0);
            lv_obj_set_style_bg_color(line, DisplayTheme::primary(), 0);
            lv_obj_set_style_bg_opa(line, LV_OPA_COVER, 0);
        };
        stripe(48, 18);
        stripe(60, 30);
        for (const int32_t radius : {24, 40, 56})
        {
            lv_obj_t *wave = lv_arc_create(drawing);
            plain(wave, 92 - radius, 50 - radius, 2 * radius, 2 * radius);
            lv_arc_set_bg_angles(wave, 324, 36);
            lv_obj_set_style_arc_width(wave, 4, LV_PART_MAIN);
            lv_obj_set_style_arc_rounded(wave, true, LV_PART_MAIN);
            lv_obj_set_style_arc_color(wave, DisplayTheme::primary(), LV_PART_MAIN);
        }
    }
}

void IntroductionTapScreen::configure(Config next)
{
    config = std::move(next);
    showWaiting();
    if (screen) build();
}

void IntroductionTapScreen::init()
{
    if (screen) return;
    screen = FlowPanel::createScreen();
    build();
}

void IntroductionTapScreen::build()
{
    lv_obj_clean(screen);
    title = hint = notice = noticeLabel = nullptr;
    ReaderHeader::createFlowHeader(screen, [](lv_event_t *e) {
        const auto run = static_cast<IntroductionTapScreen *>(lv_event_get_user_data(e))->config.onCancel;
        if (run) run();
    }, this);
    FlowPanel::createTitle(screen, Message::GrantIntroduction, FirmwareI18n::Text::literal(config.resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */);

    lv_obj_t *middle = FlowPanel::createBox(screen, LV_FLEX_FLOW_COLUMN, 14);
    lv_obj_set_flex_grow(middle, 1);
    lv_obj_set_flex_align(middle, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    createCardDrawing(middle);
    title = ResultLayout::createText(middle, FirmwareI18n::Text(), &attractap_font_montserrat_latin1_28, DisplayTheme::text(), 2);
    hint = ResultLayout::createText(middle, FirmwareI18n::Text(), &attractap_font_montserrat_latin1_18, DisplayTheme::muted(), 3);
    notice = FlowPanel::createPanel(middle, 10);
    FlowPanel::makeNotice(notice);
    lv_obj_set_width(notice, LV_SIZE_CONTENT);
    lv_obj_set_style_max_width(notice, lv_pct(100), 0);
    lv_obj_set_style_pad_hor(notice, 14, 0);
    noticeLabel = lv_label_create(notice);
    lv_obj_set_style_text_font(noticeLabel, &attractap_font_montserrat_latin1_18, 0);
    lv_obj_set_style_text_align(noticeLabel, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_max_width(noticeLabel, ScreenChrome::ContentWidth - 30, 0);
    lv_label_set_long_mode(noticeLabel, LV_LABEL_LONG_WRAP);
    apply();
}

void IntroductionTapScreen::apply()
{
    if (!title) return;
    FirmwareI18n::setLabel(title, shownTitle);
    FirmwareI18n::setLabel(hint, shownHint);
    lv_obj_set_flag(hint, LV_OBJ_FLAG_HIDDEN, shownHint.empty());
    FirmwareI18n::setLabel(noticeLabel, shownNotice);
    lv_obj_set_flag(notice, LV_OBJ_FLAG_HIDDEN, shownNotice.empty());
    lv_obj_update_layout(screen);
}

void IntroductionTapScreen::showWaiting()
{
    shownTitle = Message::TapCard;
    shownHint = Message::CardOfIntroducedPerson;
    shownNotice.clear();
    apply();
}

void IntroductionTapScreen::showChecking()
{
    shownTitle = Message::CheckingCard;
    shownHint = Message::CardReadPleaseKeepItStill;
    shownNotice.clear();
    apply();
}

void IntroductionTapScreen::showRefused(const FirmwareI18n::Text &reason)
{
    shownTitle = Message::TapCard;
    shownHint.clear();
    shownNotice = reason;
    apply();
}

void IntroductionTapScreen::destroy()
{
    if (screen) lv_obj_delete(screen);
    screen = title = hint = notice = noticeLabel = nullptr;
}
