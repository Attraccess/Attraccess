#pragma once

#include <string>
#include "../IScreen.hpp"
#include "../../../logger/logger.hpp"
#include "../../../api/api.hpp"
#include "../../images/logo_400w_png.hpp"

class FirmwareUpdateScreen : public IScreen
{
public:
    FirmwareUpdateScreen() : logger("FirmwareUpdateScreen") {}
    void init() override;
    void onScreenLeave();
    void loop() override;
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "FirmwareUpdate"; }
    void destroy() override;

    void setAvailableVersion(std::string version);
    void setProgress(int percent);
    // The update was aborted and the reader restarts in a few seconds: stays until then, whatever progress follows.
    void showFailed();

private:
    Logger logger;
    lv_obj_t *screen = nullptr;
    lv_obj_t *title = nullptr;
    lv_obj_t *versionsLabel = nullptr;
    lv_obj_t *progressBar = nullptr;
    std::string availableVersionCache;
    int progressPercent = 0;
    bool failed = false;

    void renderFailed();
};
