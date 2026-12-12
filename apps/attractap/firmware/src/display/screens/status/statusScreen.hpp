#pragma once

#include <cstdint>
#include <functional>
#include <string>

#include "../IScreen.hpp"

// Full-screen result: a round badge, a title, an optional message and a way
// back. One layout per kind of result; all are routed screens, so whatever
// replaces them (logout, timeout, disconnect, ...) leaves nothing behind.
class StatusScreen : public IScreen
{
public:
    enum class Variant
    {
        Error,   // sign-in failed and similar: red cross, OK, 6 s
        Success, // usage started / ended: green check, resource name, tap anywhere, 2.5 s
        Done,    // a payment arrived: green check with a message, OK
        Billing, // session total: amount, OK, 8 s
        Warning, // status unavailable, no payment possible: "!", OK, 6 s
        Info,    // a step continues elsewhere (payment terminal): blue check, 6 s
        Generic  // something went wrong: triangle, code chip, Back
    };

    // Why the screen is up, for whoever has to tell its own screens from others.
    enum class Purpose
    {
        Other,
        SignInFailed,
        StatusUnavailable,
        TouchUnavailable
    };

    struct Config
    {
        Variant variant = Variant::Error;
        Purpose purpose = Purpose::Other;
        FirmwareI18n::Text title;
        FirmwareI18n::Text message; // Success: the resource name
        FirmwareI18n::Text detail;  // Billing: the amount. Generic: the error code
        FirmwareI18n::Text buttonLabel;
        bool button = true;
        int32_t buttonWidth = 200;
        // A second, primary button to the right of the (then secondary) first one; empty for none.
        FirmwareI18n::Text alternativeLabel;
        std::function<void()> onAlternative;
        uint32_t autoReturnMs = 0; // 0: only the button leaves
        bool countdown = true;     // show the time left of autoReturnMs
        // Called instead of onDismiss when autoReturnMs is over; unset: the same.
        std::function<void()> onTimeout;
        // Called when the screen is done; set by Display to return to the origin.
        std::function<void()> onDismiss;
    };

    static Config error(const FirmwareI18n::Text &title, const FirmwareI18n::Text &message);
    static Config success(const FirmwareI18n::Text &title, const FirmwareI18n::Text &resourceName);
    static Config billing(const FirmwareI18n::Text &amount, const FirmwareI18n::Text &resourceName);
    static Config warning(const FirmwareI18n::Text &title, const FirmwareI18n::Text &message, bool button = true);
    static Config info(const FirmwareI18n::Text &title, const FirmwareI18n::Text &message);
    // `code` is shown as "Code: …" only when it is a token (isShowableErrorCode); a server sentence goes to the log only.
    static Config generic(const FirmwareI18n::Text &message, const std::string &code);
    // A server error code the screen may show: no whitespace, no control characters, at most 48 bytes.
    static bool isShowableErrorCode(const std::string &code);

    void init() override;
    void onScreenLeave() override;
    void loop() override;
    lv_obj_t *getScreen() override;
    std::string getName() override;
    void destroy() override;
    bool parksOrigin() const override { return true; }

    // Shows `config`, replacing what the screen currently shows.
    void configure(Config config);
    Purpose purpose() const { return config.purpose; }

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *bar = nullptr;
    Config config;
    uint32_t shownAt = 0;
    uint32_t lastBarUpdate = 0;
    bool dismissed = false;

    void build();
    void dismiss();
    void finish(const std::function<void()> &callback);
};
