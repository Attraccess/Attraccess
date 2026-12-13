#pragma once

#include <functional>
#include <string>

#include "../IScreen.hpp"
#include "../../i18n.hpp"

// The reason of a maintenance request: a text area with the on-screen keyboard, Cancel and a confirm button that is
// enabled from a minimum number of characters on. Used by "Report a problem" and by the check before a session ends, and with its
// own title for the message of an introduction request.
class MaintenanceReasonScreen : public IScreen
{
public:
    // The server accepts up to 2000 characters; the reader keeps it short for its memory.
    static constexpr uint32_t MaxCharacters = 500;
    static constexpr uint32_t MinCharacters = 3;

    struct Config
    {
        std::string resourceName;
        FirmwareI18n::Text confirmLabel;
        // The reason without surrounding spaces.
        std::function<void(const std::string &)> onConfirm;
        std::function<void()> onCancel;
        // What the text area starts with: a reason that could not be sent before.
        std::string initialText;
        // The reason of a maintenance somebody starts here uses its own texts and may be short or empty (ATT-1567).
        FirmwareI18n::Text title = FirmwareI18n::Message::MaintenanceReasonTitle;
        FirmwareI18n::Text placeholder = FirmwareI18n::Message::MaintenanceReasonPlaceholder;
        uint32_t minCharacters = MinCharacters;
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "MaintenanceReasonScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    // Starts with `config.initialText`, usually empty.
    void configure(Config config);

    // As typed or tapped by the user (host tests).
    void setText(const std::string &text);
    std::string reason() const;
    // `text` as reason() gives it: without the white space around it.
    static std::string trimmed(const std::string &text);
    bool canConfirm() const;
    void confirm();
    void cancel();

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *textArea = nullptr;
    lv_obj_t *confirmButton = nullptr;
    lv_obj_t *keyboard = nullptr;
    Config config;

    void build();
    void refresh();
};
