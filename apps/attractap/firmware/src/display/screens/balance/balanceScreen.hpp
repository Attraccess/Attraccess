#pragma once

#include <functional>
#include <string>

#include "../IScreen.hpp"
#include "../../../api/billing_types.hpp"
#include "../../shared/sessionHeader.hpp"

// "My balance" (ATT-1570): the signed-in person's balance and the way to top it up. It opens over the list, the
// details, or the price or cost page; Back returns there.
class BalanceScreen : public IScreen
{
public:
    struct Callbacks
    {
        std::function<void()> onBack;
        std::function<void()> onLogout;
        std::function<void()> onTopUp;
        std::function<void()> onRetry;
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override { sessionHeader.update(); }
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "BalanceScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void setCallbacks(Callbacks value) { callbacks = std::move(value); }
    void setUser(const std::string &name) { sessionHeader.setUser(name); }
    void setSessionDeadline(uint32_t deadline) { sessionHeader.setDeadline(deadline); }

    // "My balance", or the reason when a refused start opened this page.
    void setTitle(FirmwareI18n::Message value);
    void showLoading();
    // A result with an error shows "Not available" and a button to try again.
    void showBalance(const ApiBillingTypes::BalanceResult &result);
    // Forgets the amount: it belongs to the person who signed out.
    void clear()
    {
        setTitle(FirmwareI18n::Message::MyBalance);
        showLoading();
    }

private:
    enum class State { Loading, Ready, Failed } state = State::Loading;
    ApiBillingTypes::BalanceResult balance;
    Callbacks callbacks;
    SessionHeader sessionHeader;
    lv_obj_t *screen = nullptr;
    lv_obj_t *titleLabel = nullptr;
    lv_obj_t *content = nullptr;
    FirmwareI18n::Message title = FirmwareI18n::Message::MyBalance;

    void build();
};
