#include "paymentWaitScreen.hpp"

#include "../../shared/billingText.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/statusGlyph.hpp"

void PaymentWaitScreen::init()
{
    if (screen) return;
    screen = ScreenChrome::createScreen();
    lv_obj_t *column = ResultLayout::createColumn(screen);
    StatusGlyph::create(column, StatusGlyph::Kind::Waiting, DisplayTheme::primary());
    ResultLayout::createText(column, FirmwareI18n::Message::PayAtTheTerminal, &attractap_font_montserrat_latin1_28, DisplayTheme::text(), 2);
    message = ResultLayout::createText(column, text, &attractap_font_montserrat_latin1_18, DisplayTheme::muted(), 4);
    bar = ResultLayout::createCountdown(column);
    lv_bar_set_value(bar, remaining, LV_ANIM_OFF);
    ResultLayout::createButton(column, FirmwareI18n::Message::Back, DisplayTheme::primary(), true, [](lv_event_t *e) {
        auto *self = static_cast<PaymentWaitScreen *>(lv_event_get_user_data(e));
        if (self->onBack) self->onBack(); }, this, ResultLayout::WideButtonWidth);
    ResultLayout::createButton(column, FirmwareI18n::Message::SignOut, DisplayTheme::danger(), false, [](lv_event_t *e) {
        auto *self = static_cast<PaymentWaitScreen *>(lv_event_get_user_data(e));
        if (self->onLogout) self->onLogout(); }, this, ResultLayout::WideButtonWidth);
    lv_obj_update_layout(screen);
}

void PaymentWaitScreen::configure(const std::string &amount, const std::string &terminal)
{
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;
    const Text where = terminal.empty() ? Text::format(Message::AmountAtTerminal, {BillingText::amount(amount)})
                                        : Text::format(Message::AmountAtNamedTerminal, {BillingText::amount(amount), BillingText::amount(terminal)});
    text = Text::format(Message::Lines, {where, Message::WaitingForPayment});
    if (message) FirmwareI18n::setLabel(message, text);
    setRemaining(100);
}

void PaymentWaitScreen::setRemaining(int32_t percent)
{
    if (percent == remaining) return;
    remaining = percent;
    if (bar) lv_bar_set_value(bar, remaining, LV_ANIM_OFF);
}

void PaymentWaitScreen::destroy()
{
    if (screen) lv_obj_delete(screen);
    screen = message = bar = nullptr;
}
