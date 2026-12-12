#include "balanceScreen.hpp"

#include "../../shared/billingPage.hpp"
#include "../../shared/billingText.hpp"

namespace
{
    constexpr int32_t ContentY = 132;
    constexpr int32_t PanelHeight = 150;
    constexpr int32_t ButtonY = 300 - ContentY;
    constexpr int32_t NoteY = 366 - ContentY;
    constexpr int32_t AmountWidth = BillingPage::Width - 26;

    // 44 px like the mockup is no font of the reader; 48 px digits fit most balances, longer ones step down.
    const lv_font_t *amountFont(const std::string &amount)
    {
        static lv_font_t large;
        if (!large.get_glyph_dsc)
        {
            large = lv_font_montserrat_48;
            large.fallback = &attractap_font_montserrat_latin1_36;
        }
        for (const lv_font_t *font : {static_cast<const lv_font_t *>(&large), &attractap_font_montserrat_latin1_36, &attractap_font_montserrat_latin1_28})
            if (lv_text_get_width(amount.c_str(), amount.size(), font, 0) <= AmountWidth) return font;
        return &attractap_font_montserrat_latin1_24;
    }
}

void BalanceScreen::init()
{
    if (screen) return;
    screen = BillingPage::createScreen();
    sessionHeader.create(screen, [this] { if (callbacks.onLogout) callbacks.onLogout(); },
                         [this] { if (callbacks.onBack) callbacks.onBack(); });
    FirmwareI18n::setLabel(BillingPage::createLine(screen, 82, &attractap_font_montserrat_latin1_28, DisplayTheme::text()), FirmwareI18n::Message::MyBalance);
    content = lv_obj_create(screen);
    lv_obj_remove_style_all(content);
    lv_obj_remove_flag(content, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(content, BillingPage::Width, 480 - ContentY - ScreenChrome::Bottom);
    lv_obj_align(content, LV_ALIGN_TOP_LEFT, 0, ContentY - BillingPage::Margin);
    build();
}

void BalanceScreen::showLoading()
{
    state = State::Loading;
    balance = {};
    build();
}

void BalanceScreen::showBalance(const ApiBillingTypes::BalanceResult &result)
{
    state = result.error.empty() && !result.balance.empty() ? State::Ready : State::Failed;
    balance = state == State::Ready ? result : ApiBillingTypes::BalanceResult{};
    build();
}

void BalanceScreen::build()
{
    if (!content) return;
    using FirmwareI18n::Message;
    lv_obj_clean(content);

    lv_obj_t *panel = lv_obj_create(content);
    DisplayTheme::applySurface(panel);
    lv_obj_remove_flag(panel, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(panel, BillingPage::Width, PanelHeight);
    lv_obj_set_style_pad_all(panel, 12, 0);
    lv_obj_t *caption = lv_label_create(panel);
    lv_obj_set_style_text_font(caption, &attractap_font_montserrat_latin1_18, 0);
    lv_obj_set_style_text_color(caption, DisplayTheme::muted(), 0);
    FirmwareI18n::setLabel(caption, Message::CurrentBalance);
    lv_obj_align(caption, LV_ALIGN_TOP_MID, 0, 14);
    lv_obj_t *amount = lv_label_create(panel);
    const bool ready = state == State::Ready;
    lv_obj_set_style_text_font(amount, ready ? amountFont(balance.balance) : &attractap_font_montserrat_latin1_24, 0);
    lv_obj_set_style_text_color(amount, state == State::Loading ? DisplayTheme::muted()
                                        : state == State::Failed ? DisplayTheme::warning()
                                        : balance.negative       ? DisplayTheme::danger()
                                                                 : DisplayTheme::success(), 0);
    FirmwareI18n::setLabel(amount, ready ? BillingText::amount(balance.balance)
                                   : FirmwareI18n::Text(state == State::Loading ? Message::LoadingAlt : Message::NotAvailable));
    lv_obj_align(amount, LV_ALIGN_TOP_MID, 0, 44);

    if (state == State::Failed)
    {
        lv_obj_t *retry = BillingPage::createButton(content, Message::TryAgain, true, [](lv_event_t *e) {
            auto *self = static_cast<BalanceScreen *>(lv_event_get_user_data(e));
            if (self->callbacks.onRetry) self->callbacks.onRetry(); }, this);
        lv_obj_align(retry, LV_ALIGN_TOP_LEFT, 0, ButtonY);
        return;
    }
    lv_obj_t *notes = lv_obj_create(content);
    lv_obj_remove_style_all(notes);
    lv_obj_remove_flag(notes, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(notes, BillingPage::Width, LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(notes, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(notes, 8, 0);
    const bool canTopUp = !ready || balance.topUpAvailable;
    lv_obj_align(notes, LV_ALIGN_TOP_LEFT, 0, canTopUp ? NoteY : ButtonY);
    if (canTopUp)
    {
        lv_obj_t *topUp = BillingPage::createButton(content, Message::TopUpBalance, false, [](lv_event_t *e) {
            auto *self = static_cast<BalanceScreen *>(lv_event_get_user_data(e));
            if (self->callbacks.onTopUp) self->callbacks.onTopUp(); }, this);
        lv_obj_align(topUp, LV_ALIGN_TOP_LEFT, 0, ButtonY);
        if (!ready) lv_obj_add_state(topUp, LV_STATE_DISABLED);
    }
    else BillingPage::createNote(notes, Message::NoTopUpAtThisReader, DisplayTheme::muted());
    if (ready && balance.negative && canTopUp) BillingPage::createNote(notes, Message::BalanceIsNegative, DisplayTheme::warning());
    if (ready && balance.runningSession) BillingPage::createNote(notes, Message::RunningSessionsNotDeducted, DisplayTheme::muted());
}

void BalanceScreen::destroy()
{
    if (screen) lv_obj_delete(screen);
    screen = content = nullptr;
    sessionHeader.detach();
}
