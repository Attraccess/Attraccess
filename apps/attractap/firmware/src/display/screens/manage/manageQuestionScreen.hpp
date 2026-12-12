#pragma once

#include <vector>

#include "../IScreen.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../../shared/buttonError.hpp"

// The one confirmation of an action behind "Manage": what it is about, the question, what it means and two buttons.
// The request runs over it, and a failure shows on the button that started it.
class ManageQuestionScreen : public IScreen
{
public:
    struct Line
    {
        FirmwareI18n::Text text;
        enum class Color { Text, Muted, Warning, Danger } color = Color::Muted;
        int32_t maxLines = 3;
        bool small = false; // 16 px instead of 18
    };
    struct Config
    {
        FirmwareI18n::Text about; // the resource or the report
        FirmwareI18n::Text title;
        std::vector<Line> lines;
        FirmwareI18n::Text confirmLabel;
        bool destructive = false;
        std::function<void()> onConfirm;
        std::function<void()> onCancel;
    };

    void configure(Config config);
    void showProgress(const FirmwareI18n::Text &text);
    void hideProgress() { overlay.hide(); }
    // In place on the confirm button; tapping it tries again.
    void showError(const FirmwareI18n::Text &text);

    void init() override;
    void onScreenLeave() override { error.clear(); }
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "ManageQuestionScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *confirmButton = nullptr;
    Config config;
    ActionOverlay overlay;
    ButtonError error;

    void build();
};
