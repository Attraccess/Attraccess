#pragma once

#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#include "../../../api/api.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../../shared/buttonError.hpp"
#include "../../shared/sessionHeader.hpp"
#include "../IScreen.hpp"

// What the pages that list running sessions share: the normal header (back, sign out, name, time left), a title, a
// scrolling list of rows with buttons, the progress overlay and a failure shown on the button that caused it.
class SessionPage : public IScreen
{
public:
    void init() override;
    void onScreenLeave() override;
    void loop() override;
    lv_obj_t *getScreen() override { return screen; }
    void destroy() override;

    void setNavigation(std::function<void()> onBack, std::function<void()> onLogout);
    void setUser(const std::string &displayName) { header.setUser(displayName); }
    void setSessionTimeoutTime(uint32_t deadline) { header.setDeadline(deadline); }
    void setSessionTimeoutPaused(bool paused) { header.setPaused(paused); }
    void extendSessionTimeoutBy(uint32_t delta) { header.extend(delta); }

    void showActionProgress(const FirmwareI18n::Text &title, const FirmwareI18n::Text &resource);
    void hideActionProgress();
    // Shows `text` for a few seconds on the button pressed last; false when its row is gone. It waits for the
    // progress overlay to go, survives a rebuild of the rows and leaves the button as a retry.
    bool showActionError(const FirmwareI18n::Text &text);

protected:
    enum class Action : uint8_t
    {
        End,
        Extend,
    };

    // Title and whatever else stands above the list.
    virtual void buildTop(lv_obj_t *parent) = 0;
    virtual void buildRows() = 0;
    // Runs with every loop pass: texts that move with time.
    virtual void refreshRows() = 0;
    virtual void onAction(uint32_t usageId, Action action) = 0;

    // Builds the rows again, keeping the scroll position and a failure that is still shown.
    void rebuildRows();
    lv_obj_t *addRow(int32_t height);
    // The name and the second line at the left of a row.
    lv_obj_t *addTexts(lv_obj_t *row, const std::string &name, int32_t padRight = 12);
    lv_obj_t *addButton(lv_obj_t *row, uint32_t usageId, Action action, const FirmwareI18n::Text &caption, int32_t width,
                        int32_t height, lv_color_t bg, lv_color_t fg);
    // A centred, muted line instead of (or after) the rows.
    void addNote(const FirmwareI18n::Text &text, const lv_font_t *font);
    bool isBusy() const { return busy; }
    static void showSecondLine(lv_obj_t *line, const FirmwareI18n::Text &text, lv_color_t color);

    lv_obj_t *screen = nullptr;
    lv_obj_t *list = nullptr;

private:
    struct Button
    {
        lv_obj_t *object;
        uint32_t usageId;
        Action action;
    };
    struct EventData
    {
        SessionPage *self;
        uint32_t usageId;
        Action action;
    };

    SessionHeader header;
    ActionOverlay overlay;
    ButtonError buttonError;
    std::function<void()> back, logout;
    std::vector<Button> buttons;
    bool busy = false;
    FirmwareI18n::Text progressTitle, progressResource;
    // The button pressed last, by what it does: it outlives rebuilt rows.
    uint32_t lastUsageId = 0;
    Action lastAction = Action::End;
    bool errorPending = false;
    FirmwareI18n::Text errorText;
    uint32_t errorUntil = 0; // 0 until the error is visible

    lv_obj_t *lastButton() const;
    void applyError();
    void dropError();
    static void onClicked(lv_event_t *event);
};
