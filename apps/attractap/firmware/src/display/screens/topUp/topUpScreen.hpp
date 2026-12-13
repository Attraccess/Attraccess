#pragma once

#include <cstdint>
#include <functional>
#include <string>

#include "../IScreen.hpp"
#include "../../shared/buttonError.hpp"

// Asks how much to top up: "Other amount" of a top-up, or the only step of one with
// an older server. A routed screen over the one the user was on: any server-driven
// transition (logout, timeout, disconnect) replaces it.
// The amount is typed on a fixed numeric keypad that is part of the layout.
class TopUpScreen : public IScreen
{
public:
    struct Config
    {
        FirmwareI18n::Text title;
        FirmwareI18n::Text explanation;
        std::string currency; // the sign or code after the amount
    };

    void init() override;
    void onScreenLeave() override;
    void loop() override;
    lv_obj_t *getScreen() override;
    std::string getName() override;
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void configure(Config config);
    // Clears the amount and any error; call before a new top-up. A refused request
    // reopens the screen without it, so the typed amount is still there to retry.
    void reset();
    // `onTopUp` receives the typed amount in whole units of the currency.
    void setCallbacks(std::function<void(uint32_t amount)> onTopUp, std::function<void()> onCancel);
    // "Balance: …" at the top right; empty hides it.
    void setBalance(const FirmwareI18n::Text &value);
    // The amount is on its way: the button says so and every control is locked.
    void setSending(bool value);
    // Shows `text` in place on the "Top up" button (invalid amount, rejected request).
    void showError(const FirmwareI18n::Text &text);

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *amountLabel = nullptr;
    lv_obj_t *topUpButton = nullptr;
    lv_obj_t *topUpLabel = nullptr;
    lv_obj_t *titleLabel = nullptr;
    lv_obj_t *explanationLabel = nullptr;
    lv_obj_t *cancelButton = nullptr;
    lv_obj_t *balanceLabel = nullptr;
    lv_obj_t *keyButtons[12] = {};
    Config config;
    FirmwareI18n::Text balance;
    bool sending = false;
    std::string digits;
    ButtonError buttonError;
    std::function<void(uint32_t)> onTopUp;
    std::function<void()> onCancel;

    void refresh();
    void updateAmount();
    void submit();
    static void onKey(lv_event_t *e);
};
