#pragma once

#include <functional>
#include <string>

#include "../../../api/device_failure_types.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../IScreen.hpp"

// A session that did not end because a device of the machine did not do its part (ATT-1760): what happened, that the
// session still runs, and what the card holder can do. Stays until one of the ways out is taken.
class SessionEndFailureScreen : public IScreen
{
public:
    enum class Contact : uint8_t { Idle, Sending, Sent };

    struct Config
    {
        std::string machine;
        ApiDeviceFailure::DeviceFailure failure;
        std::function<void()> onRetry;
        std::function<void()> onContact;
        std::function<void()> onForceEnd;
        std::function<void()> onBack;
    };

    // Another failure of the same session keeps what became of the message to the manager; reset() forgets it.
    void configure(Config config);
    void reset();

    void setContact(Contact contact);
    // One line about the last try, above the buttons; it stays until the next one. Empty: none.
    void showNotice(const FirmwareI18n::Text &text);
    void showProgress(const FirmwareI18n::Text &title);
    void hideProgress() { overlay.hide(); }

    void init() override;
    void loop() override;
    void onScreenLeave() override { overlay.hide(); }
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "SessionEndFailureScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *contactButton = nullptr;
    lv_obj_t *contactLabel = nullptr;
    lv_obj_t *noticeLabel = nullptr;
    Config config;
    Contact contact = Contact::Idle;
    FirmwareI18n::Text notice;
    std::string language; // the reason comes in two languages and is chosen when the screen is built
    ActionOverlay overlay;

    void build();
    void refreshContact();
    void refreshNotice();
    lv_obj_t *addButton(lv_obj_t *parent, const FirmwareI18n::Text &text, lv_color_t color, bool secondary,
                        lv_event_cb_t onClick);
};
