#pragma once

#include <functional>
#include <string>
#include <vector>

#include "../../../api/session_deadline.hpp"
#include "../IScreen.hpp"

// The full-screen warning shortly before running sessions stop by themselves. Only a reader nobody is signed in to
// shows it; a tap, the button or a card takes it away.
class StopWarningScreen : public IScreen
{
public:
    struct Machine
    {
        std::string name;
        std::string user;
        bool shared = false; // several people use it: the user belongs to the machine's name, if both fit its line
        SessionDeadline deadline;
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override { refresh(); }
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "StopWarningScreen"; }
    void destroy() override;

    // Soonest stop first.
    void configure(std::vector<Machine> machines);
    void setHideCallback(std::function<void()> callback) { onHide = std::move(callback); }

private:
    lv_obj_t *screen = nullptr;
    std::vector<Machine> machines;
    std::vector<lv_obj_t *> countdowns; // in the order of `machines`
    std::function<void()> onHide;

    void build();
    void buildSingle(lv_obj_t *column);
    void buildSeveral(lv_obj_t *column);
    void buildPrompt(lv_obj_t *column);
    void refresh();
    static FirmwareI18n::Text title(const Machine &machine);
    static FirmwareI18n::Text when(const Machine &machine);
};
