#pragma once

#include <functional>
#include <string>

#include "../IScreen.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../../shared/buttonError.hpp"
#include "../../shared/sessionHeader.hpp"

// Base of the screens behind "Manage" (ATT-1567): shown over the resource details, with the same session header (back,
// sign out, countdown), then a title and the muted name of the resource.
class ManagePage : public IScreen
{
public:
    // The reader login, the same for every page; the application keeps it current.
    static void setUser(const std::string &displayName);
    static void setDeadline(uint32_t deadline);
    static void extendDeadline(uint32_t ms);
    static void setPaused(bool paused);
    static void setLogoutCallback(std::function<void()> callback);

    void init() override;
    void onScreenLeave() override { this->error.clear(); }
    void loop() override;
    lv_obj_t *getScreen() override { return this->screen; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    // Blocks the input while a request runs.
    void showProgress(const FirmwareI18n::Text &title);
    void hideProgress();

protected:
    static constexpr int32_t ContentWidth = 440;

    // Fills `content`, a column below the title.
    virtual void build() = 0;
    // Called before the widgets of `content` go.
    virtual void forget() {}
    virtual FirmwareI18n::Text title() const = 0;
    virtual FirmwareI18n::Text subtitle() const = 0;
    virtual void goBack() = 0;
    // After a change of what the page shows; no-op while the page is not loaded.
    void rebuild();
    // What a page shows instead of its content: a request running, a failed one with "Try again", nothing there.
    void buildLoading(const FirmwareI18n::Text &text);
    void buildFailure(const FirmwareI18n::Text &text, lv_event_cb_t onRetry, void *userData);
    void buildEmpty(const FirmwareI18n::Text &text);

    lv_obj_t *content = nullptr;
    ButtonError error;

private:
    struct Login
    {
        std::string user;
        uint32_t deadline = 0;
        bool paused = false;
        std::function<void()> logout;
    };
    static Login login;

    lv_obj_t *screen = nullptr;
    lv_obj_t *titleLabel = nullptr;
    lv_obj_t *subtitleLabel = nullptr;
    SessionHeader header;
    ActionOverlay overlay;
    std::string shownUser;
    uint32_t shownDeadline = 0;

    void syncHeader(bool force);
    // A centred mark with a text below, in the upper half of the page.
    void buildNotice(lv_obj_t *mark, const FirmwareI18n::Text &text, lv_color_t color);
};
