#pragma once

#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#include "../IScreen.hpp"
#include "../../shared/actionOverlay.hpp"

// What an introduction is for: this machine, or one of the groups the introducer may introduce to (ATT-1568). Used to
// check an introduction by card before it is saved, and to start a mass introduction.
class IntroductionTargetScreen : public IScreen
{
public:
    struct Group
    {
        uint32_t id = 0;
        std::string name;
        uint16_t resourceCount = 0;
    };

    struct Config
    {
        FirmwareI18n::Text title;
        FirmwareI18n::Text subtitle;
        std::string personName; // empty: no person box
        FirmwareI18n::Text note; // empty: none
        std::string resourceName;
        std::vector<Group> groups; // empty: nothing to choose
        uint32_t selectedGroupId = 0; // 0: only the resource
        FirmwareI18n::Text secondaryLabel; // empty: the primary button takes the whole width
        FirmwareI18n::Text primaryLabel;
        std::function<void()> onBack;
        std::function<void()> onSecondary;
        std::function<void(uint32_t groupId)> onPrimary;
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override {}
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "IntroductionTargetScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void configure(Config config);
    // Covers the screen while the server works on it.
    void showProgress(const FirmwareI18n::Text &title, const FirmwareI18n::Text &target);

private:
    struct Row
    {
        uint32_t groupId;
        lv_obj_t *row;
        lv_obj_t *box;
        lv_obj_t *check;
    };

    lv_obj_t *screen = nullptr;
    std::vector<Row> rows;
    ActionOverlay overlay;
    Config config;

    void build();
    void createRow(lv_obj_t *parent, uint32_t groupId, const FirmwareI18n::Text &text, const FirmwareI18n::Text &detail);
    void select(uint32_t groupId);
    static void call(lv_event_t *e, std::function<void()> Config::*callback);
};
