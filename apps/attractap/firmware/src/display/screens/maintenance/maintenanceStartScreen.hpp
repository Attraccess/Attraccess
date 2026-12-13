#pragma once

#include "../IScreen.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../../shared/buttonError.hpp"

// "Start maintenance" (ATT-1567): an optional reason, picked or typed, an optional expected duration and the start.
// What was entered stays while the text editor is open and after a failed start.
class MaintenanceStartScreen : public IScreen
{
public:
    struct Config
    {
        // Below the title: the resource, or the report it is started from; amber when somebody is using the machine.
        FirmwareI18n::Text subtitle;
        bool subtitleHighlighted = false;
        // The text of the report, or empty. A pick that is taken away again leaves it, not an empty reason: that would
        // publish the text of the report behind a form that shows none.
        std::string reason;
        // Opens the text editor.
        std::function<void()> onEditReason;
        std::function<void()> onStart;
        std::function<void()> onCancel;
    };

    void configure(Config config);
    const std::string &reason() const { return config.reason; }
    void setReason(std::string reason);
    // Whether the reason is another than the one the form opened with.
    bool reasonChanged() const { return changed; }
    uint32_t durationMinutes() const; // 0: open

    void showProgress(const FirmwareI18n::Text &text);
    // In place on the start button; tapping it tries again.
    void showError(const FirmwareI18n::Text &text);

    void init() override;
    void onScreenLeave() override { error.clear(); }
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "MaintenanceStartScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *reasonRow = nullptr;
    lv_obj_t *durationRow = nullptr;
    lv_obj_t *reasonLabel = nullptr;
    lv_obj_t *startButton = nullptr;
    Config config;
    std::string openedWith; // config.reason at first
    bool changed = false;
    size_t duration = 0; // index of the picked duration
    ActionOverlay overlay;
    ButtonError error;

    void build();
    void refresh();
    void createReasonField();
    void pickReason(size_t index);
    lv_obj_t *createChips(const FirmwareI18n::Text *labels, size_t count, lv_event_cb_t onPick);
};
