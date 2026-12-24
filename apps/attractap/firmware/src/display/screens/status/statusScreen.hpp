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
        Success, // usage started / ended: green check, resource name, tap anywhere, 2.5 s; with a button: a sentence
        Billing, // session total: amount, OK, 8 s
        Warning, // status unavailable, no payment possible: "!", OK, 6 s
        Info,    // a step continues elsewhere (payment terminal): blue check, 6 s
        Failure, // not sent, not saved and similar: red "!", usually Cancel and Try again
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
        FirmwareI18n::Text detail;  // Billing: the amount. Generic: the error code. Warning: small print
        FirmwareI18n::Text buttonLabel;
        bool button = true;
        int32_t buttonWidth = 200;
        // What the button does; empty: like leaving the screen. A second button appears on its left with a label.
        std::function<void()> onButton;
        FirmwareI18n::Text secondaryLabel;
        std::function<void()> onSecondary;
        int32_t messageLines = 1; // Success only: the other kinds have room for three
        uint32_t pictureResourceId = 0; // Success only: the resource whose picture takes the place of the check ring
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
    // Stays until one of the two buttons is pressed.
    static Config failure(const FirmwareI18n::Text &title, const FirmwareI18n::Text &message);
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
    // Usage started with the picture of the resource: its image and what it shows (ATT-1574).
    lv_obj_t *badgeImage = nullptr;
    const lv_image_dsc_t *shownBadge = nullptr;
    uint32_t shownPictures = 0;
    Config config;
    uint32_t shownAt = 0;
    uint32_t lastBarUpdate = 0;
    bool dismissed = false;

    void build();
    void refreshBadge();
    void dismiss();
    void finish(const std::function<void()> &callback);
    void press(const std::function<void()> &action);
};
