#pragma once

#include <functional>
#include <string>
#include <vector>

#include "../IScreen.hpp"
#include "../../shared/actionOverlay.hpp"

// Asking for an introduction (ATT-1568): who gets the request, the message, and Send. A tap on the message opens the
// full-screen editor, which the application routes.
class IntroductionRequestScreen : public IScreen
{
public:
    struct Config
    {
        std::string resourceName;
        // Display names and how many there really are; the server lists only the first few.
        std::vector<std::string> receivers;
        uint16_t receiverCount = 0;
        FirmwareI18n::Text message;
        std::function<void()> onEditMessage;
        std::function<void()> onSend;
        std::function<void()> onCancel;
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "IntroductionRequestScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void configure(Config config);
    void setMessage(const FirmwareI18n::Text &message);
    // Covers the screen while the request is on its way.
    void showSending();
    void hideSending();

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *messageLabel = nullptr;
    ActionOverlay overlay;
    Config config;

    void build();
    static void call(lv_event_t *e, std::function<void()> Config::*callback);
};
