#pragma once

#include <cstdint>
#include <functional>
#include <string>

#include "../IScreen.hpp"

// "Please pay at the terminal" (ATT-1570): names the amount and the terminal while the reader waits for the result.
// Leaving it does not cancel the payment.
class PaymentWaitScreen : public IScreen
{
public:
    void init() override;
    void onScreenLeave() override {}
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "PaymentWaitScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void setCallbacks(std::function<void()> back, std::function<void()> logout) { onBack = std::move(back); onLogout = std::move(logout); }
    // `amount` as the server formatted it; `terminal` may be empty.
    void configure(const std::string &amount, const std::string &terminal);
    // How much of the waiting time is left.
    void setRemaining(int32_t percent);

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *message = nullptr;
    lv_obj_t *bar = nullptr;
    int32_t remaining = 100;
    FirmwareI18n::Text text;
    std::function<void()> onBack, onLogout;
};
