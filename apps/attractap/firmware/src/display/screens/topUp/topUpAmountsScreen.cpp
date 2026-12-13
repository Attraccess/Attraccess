#include "topUpAmountsScreen.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    // Inside the chrome insets, like the keypad page: header, title, explanation, amounts, other amount.
    constexpr int32_t TitleY = 50;
    constexpr int32_t ExplanationY = 84;
    constexpr int32_t AmountsY = 110;
    constexpr int32_t AmountWidth = 220;
    constexpr int32_t AmountHeight = 80;
    constexpr int32_t Gap = 8;
    constexpr int32_t OtherY = AmountsY + 2 * (AmountHeight + Gap) + 10;
}

void TopUpAmountsScreen::init()
{
    if (screen) return;
    screen = ScreenChrome::createScreen();
    lv_obj_t *header = ReaderHeader::createFlowHeader(screen, [](lv_event_t *e) {
        auto *self = static_cast<TopUpAmountsScreen *>(lv_event_get_user_data(e));
        if (!self->sending && self->callbacks.onCancel) self->callbacks.onCancel(); }, this);
    cancelButton = lv_obj_get_child(header, 0);
    balanceLabel = ReaderHeader::createPageIndicator(header);

    title = ScreenChrome::createOneLineLabel(screen, ScreenChrome::ContentWidth, &attractap_font_montserrat_latin1_24);
    lv_obj_set_style_text_color(title, DisplayTheme::text(), 0);
    lv_obj_align(title, LV_ALIGN_TOP_LEFT, 0, TitleY);
    explanation = ScreenChrome::createOneLineLabel(screen, ScreenChrome::ContentWidth, &attractap_font_montserrat_latin1_14);
    lv_obj_set_style_text_color(explanation, DisplayTheme::muted(), 0);
    lv_obj_align(explanation, LV_ALIGN_TOP_LEFT, 0, ExplanationY);

    for (int i = 0; i < AmountCount; ++i)
    {
        lv_obj_t *button = amountButtons[i] = lv_button_create(screen);
        DisplayTheme::button(button);
        lv_obj_set_size(button, AmountWidth, AmountHeight);
        lv_obj_align(button, LV_ALIGN_TOP_LEFT, (i % 2) * (AmountWidth + Gap), AmountsY + (i / 2) * (AmountHeight + Gap));
        amountLabels[i] = lv_label_create(button);
        lv_obj_center(amountLabels[i]);
        lv_obj_set_user_data(button, reinterpret_cast<void *>(static_cast<uintptr_t>(Amounts[i])));
        lv_obj_add_event_cb(button, [](lv_event_t *e) {
            auto *self = static_cast<TopUpAmountsScreen *>(lv_event_get_user_data(e));
            auto *target = static_cast<lv_obj_t *>(lv_event_get_current_target(e));
            if (self->sending || !self->callbacks.onAmount) return;
            self->amountError.clear();
            self->callbacks.onAmount(static_cast<uint32_t>(reinterpret_cast<uintptr_t>(lv_obj_get_user_data(target)))); }, LV_EVENT_CLICKED, this);
    }

    otherButton = lv_button_create(screen);
    DisplayTheme::secondaryButton(otherButton);
    lv_obj_set_size(otherButton, ScreenChrome::ContentWidth, 60);
    lv_obj_align(otherButton, LV_ALIGN_TOP_LEFT, 0, OtherY);
    lv_obj_t *label = lv_label_create(otherButton);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, 0);
    FirmwareI18n::setLabel(label, FirmwareI18n::Message::OtherAmount);
    lv_obj_center(label);
    lv_obj_add_event_cb(otherButton, [](lv_event_t *e) {
        auto *self = static_cast<TopUpAmountsScreen *>(lv_event_get_user_data(e));
        if (!self->sending && self->callbacks.onOther) self->callbacks.onOther(); }, LV_EVENT_CLICKED, this);
    refresh();
}

void TopUpAmountsScreen::configure(Config value)
{
    config = std::move(value);
    sending = 0;
    amountError.clear();
    refresh();
}

void TopUpAmountsScreen::setBalance(const FirmwareI18n::Text &value)
{
    balance = value;
    if (balanceLabel) FirmwareI18n::setLabel(balanceLabel, balance);
}

void TopUpAmountsScreen::setSending(uint32_t amount)
{
    sending = amount;
    if (sending) amountError.clear();
    refresh();
}

void TopUpAmountsScreen::showError(uint32_t amount, const FirmwareI18n::Text &text)
{
    setSending(0);
    for (int i = 0; i < AmountCount; ++i)
        if (Amounts[i] == amount) amountError.show(amountButtons[i], text);
}

void TopUpAmountsScreen::refresh()
{
    if (!screen) return;
    FirmwareI18n::setLabel(balanceLabel, balance);
    FirmwareI18n::setLabel(title, config.title);
    FirmwareI18n::setLabel(explanation, config.explanation);
    for (lv_obj_t *button : {cancelButton, otherButton}) lv_obj_set_state(button, LV_STATE_DISABLED, sending != 0);
    for (int i = 0; i < AmountCount; ++i)
    {
        const bool tapped = sending == Amounts[i];
        lv_obj_set_state(amountButtons[i], LV_STATE_DISABLED, sending && !tapped);
        lv_obj_set_style_text_font(amountLabels[i], tapped ? &attractap_font_montserrat_latin1_20 : &attractap_font_montserrat_latin1_26, 0);
        if (tapped) FirmwareI18n::setLabel(amountLabels[i], FirmwareI18n::Message::SendingTopUp);
        else FirmwareI18n::setDynamicLabel(amountLabels[i], (std::to_string(Amounts[i]) + " " + config.currency).c_str()) /* i18n-data: Fixed amount with the server's currency code. */;
    }
}

void TopUpAmountsScreen::destroy()
{
    amountError.clear();
    if (screen) lv_obj_delete(screen);
    screen = cancelButton = balanceLabel = title = explanation = otherButton = nullptr;
    for (int i = 0; i < AmountCount; ++i) amountButtons[i] = amountLabels[i] = nullptr;
}
