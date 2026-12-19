#pragma once

#include <string>
#include <vector>
#include <lvgl.h>
#include "../../images/logo_40h.hpp"
#include "../IScreen.hpp"
#include "../../../api/api.hpp"
#include "../../shared/actionOverlay.hpp"
#include <functional>
#include "../../ui/ui_record.hpp"

class Lockscreen : public IScreen
{
public:
    void init();
    void onScreenLeave();
    lv_obj_t *getScreen() override;
    void loop() override;
    std::string getName() override;
    void destroy() override;
    void setBackCallback(std::function<void()> callback) { backCallback = std::move(callback); }
    void showActionProgress() { authenticating = true; overlay.show(screen, FirmwareI18n::Message::CheckingCard, FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name in the authentication overlay; preserve exact data. */); }
    void hideActionProgress() { authenticating = false; overlay.hide(); }

    /* The lockscreen is re-entered on every card removal / session end, so
     * keeping its LVGL tree alive avoids the destroy+rebuild cost per
     * transition (docs/en/developer/attractap-firmware-performance.md M4: hot screens persistent). */
    bool shouldAutoUnload() const override { return false; }

    void setResourceName(const char *resourceName);
    void setUsageInfo(bool hasActiveUsage, const char *username, bool isUnderMaintenance, bool isHealthy = true);
    // Machines with several parallel sessions show their users and the count ("Alex, Sam \u00B7 2/3"), or
    // "In use k/N" / "Full" when the server sends no names.
    void setUsageInfo(const API::ResourceBrief &resource);
    // Re-reads the plugin status line now (slot updates, expiry); the loop does it twice a second.
    void refreshUiSlots() { this->patchPluginStatus(); }
    // While a card is checked and until the next sign-out, no plugin status shows here: what the server sends
    // in that time may be the card holder's own row. The core text shows instead.
    void holdPluginStatus(bool held)
    {
        this->pluginStatusHeld = held;
        this->patchPluginStatus();
    }

private:
    ActionOverlay overlay;
    bool authenticating = false;
    std::function<void()> backCallback;
    lv_obj_t *screen = nullptr;

    lv_obj_t *resourceNameLabel = nullptr;
    lv_obj_t *usageInfoLabel = nullptr;
    lv_obj_t *signInPromptLabel = nullptr;
    std::string renderedLanguage;
    lv_obj_t *clockContainer = nullptr;
    lv_obj_t *clockTimeLabel = nullptr;
    lv_obj_t *clockDateLabel = nullptr;
    lv_obj_t *cardPrompt = nullptr;
    int64_t shownClockMinute = -2;

    char resourceName[API::MAX_RESOURCE_NAME_LEN];
    char username[API::MAX_DISPLAY_NAME_LEN]; // the name shown (display name, or the username)
    bool hasActiveUsage = false;
    // The server's one status rule (maintenance > out of order > in use > free), as on the resource list row.
    API::ResourceStatus status = API::ResourceStatus::Free;
    // Parallel sessions: the counts and users the occupancy caption needs.
    bool multiSession = false;
    uint16_t occupancyActiveCount = 0;
    uint16_t occupancyLimit = 1;
    // Every listed session, also of a machine for one person: the automatic stop comes with it.
    std::vector<API::ActiveSession> occupancySessions;

    // The reservation (or other plugin) status of the resource, shown in place of "Available". Only ever a
    // contribution built without a card session: the firmware drops row contributions when a card session ends.
    uint32_t resourceId = 0;
    // The picture of the resource behind the screen, once downloaded (ATT-1574); the built-in background otherwise.
    lv_obj_t *picture = nullptr;
    lv_obj_t *pictureShades[4] = {};
    uint32_t shownPictures = 0;
    bool pictureShown = false;
    void refreshPicture();
    void showPicture(const lv_image_dsc_t *image);
    void releasePicture();
    lv_obj_t *pluginStatus = nullptr;
    uint32_t pluginStamp = 0;
    uint32_t pluginPolledAt = 0;
    bool coreStatusShown = true;
    bool pluginStatusHeld = false;
    // The maintenance of the resource as a card between the clock and the card prompt (ATT-1567).
    API::ListedMaintenance maintenance;
    lv_obj_t *maintenanceCard = nullptr;
    std::string maintenanceCardShown;
    void updateMaintenanceCard();
    void patchPluginStatus();
    void storeUsage(bool hasActiveUsage, const char *username, API::ResourceStatus status);

    void updateUsageInfo();
    // The session that stops by itself within 15 minutes takes the place of the clock (lockscreenStopPanel.cpp).
    uint32_t stoppingUsageId = 0; // 0 while none does
    lv_obj_t *stopPanel = nullptr, *stopCountdown = nullptr, *stopClock = nullptr, *stopMaximum = nullptr, *cardPromptText = nullptr;
    void createStopPanel();
    const API::ActiveSession *stoppingSession() const;
    void updateStopPanel();
    void initWallClock();
    void updateWallClock();
};
