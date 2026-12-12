#pragma once

#include <functional>
#include <string>

#include "../IScreen.hpp"

// "Tap the card" of the person who is introduced (ATT-1568). The introducer stays signed in; a card that cannot be
// used is named in an amber box and the next one can be tapped at once.
class IntroductionTapScreen : public IScreen
{
public:
    struct Config
    {
        std::string resourceName;
        std::function<void()> onCancel;
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "IntroductionTapScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void configure(Config config);
    void showWaiting();
    void showChecking();
    void showRefused(const FirmwareI18n::Text &reason);

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *title = nullptr;
    lv_obj_t *hint = nullptr;
    lv_obj_t *notice = nullptr;
    lv_obj_t *noticeLabel = nullptr;
    Config config;
    FirmwareI18n::Text shownTitle = FirmwareI18n::Message::TapCard;
    FirmwareI18n::Text shownHint = FirmwareI18n::Message::CardOfIntroducedPerson;
    FirmwareI18n::Text shownNotice;

    void build();
    void apply();
};
