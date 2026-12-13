#pragma once

#include <cstdint>
#include <functional>
#include <string>

#include "../IScreen.hpp"
#include "../../shared/buttonError.hpp"

// Four fixed amounts and the way to the keypad (ATT-1570). A tap sends the amount to the payment terminal right away.
class TopUpAmountsScreen : public IScreen
{
public:
    struct Config
    {
        FirmwareI18n::Text title;
        FirmwareI18n::Text explanation; // under the title; empty for none
        std::string currency;           // code shown after each amount
    };
    struct Callbacks
    {
        std::function<void(uint32_t amount)> onAmount; // whole units of the currency
        std::function<void()> onOther;
        std::function<void()> onCancel;
    };

    void init() override;
    void onScreenLeave() override { amountError.clear(); }
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "TopUpAmountsScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void setCallbacks(Callbacks value) { callbacks = std::move(value); }
    // Shows the amounts anew: nothing is being sent and no error is left.
    void configure(Config value);
    // "Balance: …" at the top right; empty hides it.
    void setBalance(const FirmwareI18n::Text &value);
    // `amount` is on its way: its button says so and every control is locked. 0 unlocks them.
    void setSending(uint32_t amount);
    void showError(uint32_t amount, const FirmwareI18n::Text &text);

private:
    static constexpr int AmountCount = 4;
    static constexpr uint32_t Amounts[AmountCount] = {10, 20, 50, 100};
    Config config;
    Callbacks callbacks;
    FirmwareI18n::Text balance;
    uint32_t sending = 0;
    ButtonError amountError;
    lv_obj_t *screen = nullptr;
    lv_obj_t *cancelButton = nullptr;
    lv_obj_t *balanceLabel = nullptr;
    lv_obj_t *title = nullptr;
    lv_obj_t *explanation = nullptr;
    lv_obj_t *otherButton = nullptr;
    lv_obj_t *amountButtons[AmountCount] = {};
    lv_obj_t *amountLabels[AmountCount] = {};

    void refresh();
};
