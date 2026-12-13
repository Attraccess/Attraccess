#pragma once

#include <functional>
#include "resourceDetailsTypes.hpp"
#include "resourceDetailsUsageState.hpp"

#include <string>
#include <utility>
#include <vector>

#include "../IScreen.hpp"
#include "../../../logger/logger.hpp"
#include "../../theme.hpp"
#include "../../shared/sessionHeader.hpp"
#include "../../shared/billingLine.hpp"
#include "../../shared/actionOverlay.hpp"
#include "../../shared/buttonError.hpp"
#include "../../shared/sessionsElsewhereNotice.hpp"
#include "../../../utils.hpp"
#include "../../../api/api.hpp"
#include "../../ui/ui_plugin_tap.hpp"

class ResourceDetailsScreen : public ResourceDetailsTypes, public IScreen, protected ResourceDetailsUsageState
{
public:

    ResourceDetailsScreen() : logger("ResourceDetailsScreen"), loginUsernameCache("INITIAL_VALUE")
    {
    }
    void init();
    void onScreenLeave();
    void loop() override;
    lv_obj_t *getScreen() override;
    std::string getName() override;
    void destroy() override;

    void setResourceAndUsageDetails(const API::ResourceBrief &resource);
    void setUsageStats(const API::UsageStats &stats);
    void setSessionTimeoutTime(uint32_t sessionTimeoutTime);
    void setSessionTimeoutPaused(bool paused);
    void extendSessionTimeoutBy(uint32_t ms);

    void setUserDetails(UserDetails userDetails);

    void setButtonClickCallback(std::function<void(ButtonClickEventData)> callback);
    void setProjectSelectionCallback(std::function<void(uint32_t, const std::string &)> callback);
    // The project button opens the project picker, which the application routes.
    void setOpenProjectsCallback(std::function<void()> callback);
    void setSelectedProject(uint32_t projectId, const char *projectName);
    // The Extend button of a running session with an automatic end opens the extension screen (ATT-43). Its
    // argument names the session like a force-stop: 0 for the card holder's own, else the other person's usageId.
    void setOpenExtendCallback(std::function<void(uint32_t)> callback) { this->openExtendCallback = std::move(callback); }
    // Balance, price and running cost (resourceDetailsBilling.cpp).
    struct BillingCallbacks { std::function<void()> onOpenBalance, onOpenPrices, onOpenCost; };
    void setBillingCallbacks(BillingCallbacks callbacks) { this->billingCallbacks = std::move(callbacks); }
    // The cost of the card holder's own session here, nullptr without one; `fresh`: recent enough to show.
    const API::SessionCost *sessionCost(bool &fresh) const;
    // The own session's first answer is still out, for a machine that costs something.
    bool costPending() const;
    uint32_t usageStatsTime() const { return this->usageStatsReceivedAt; }
    // The person signed out: their price, cost and currency go.
    void forgetBilling();
    // A failure of an action that has no button here (the extension) must not appear on the last button used.
    void forgetLastAction() { this->lastActionType = BUTTON_CLICK_TYPE_BACK; this->dropActionError(); }

    // The card holder's own sessions on other machines: a line under the header, which opens their page.
    void setSessionsElsewhere(const std::vector<API::SessionElsewhere> &sessions, uint16_t total) { this->sessionsElsewhere.set(sessions, total); }
    void setSessionsElsewhereCallback(std::function<void()> callback) { this->openSessionsElsewhereCallback = std::move(callback); }

    // "Manage" beside the resource name; `count` is its amber number (0: none).
    void setManageButton(bool shown, uint32_t count);
    // The faults of the resource, one by one. Until they are here the card shows the reason from the list.
    void setFaults(uint32_t resourceId, std::vector<API::ResourceFault> faults);

    // UI helpers for async actions
    void showActionProgress(const FirmwareI18n::Text &text);
    void hideActionProgress();
    // Shows `text` in place on the button that started the failed action (start, stop,
    // a door or a flow button); false when that button is not on screen. While the
    // status refresh that follows a failure covers the screen the error waits, and
    // its 4 s start once it is visible. It survives the refresh rebuilding the flow
    // buttons, and is dropped when the button now means something else (start became
    // "Take over", a stop now ends another user's session) or the screen is left.
    // `onSwitchButtonGone` is for a refused project switch: it runs when "Change project"
    // disappears before the refreshed row has kept it, so the reason was never readable.
    bool showActionError(const FirmwareI18n::Text &text, std::function<void()> onSwitchButtonGone = nullptr);
    // The refreshed row is on screen: an error still on its button has been shown there.
    void keepActionErrorOnItsButton() { this->switchButtonGoneCallback = nullptr; }

    void setProjects(const API::ProjectsOfUserResponse &projects);
    // Rebuilds the plugin slot containers (header, body, session) from the slot cache. Needs lv_lock().
    // No-op unless this resource's details slots or the session block's visibility changed since the last build.
    // `defer` builds one plugin contribution per lv_async_call, so a full screen entry never holds the LVGL lock
    // for long (measured: 8 nodes ~15 ms, a full set of slots > 25 ms).
    void refreshUiSlots(bool defer = false);
    void invalidateUiSlots() { this->uiBuilt = false; } // the next refreshUiSlots() rebuilds (self-test timing)
    uint32_t uiBuildMaxStepUs = 0;
    void buildUiSlotStep(uint32_t generation, uint8_t slotIndex, uint16_t item); // async chain, see refreshUiSlots

    // A tap on a plugin button; returns whether it was sent. The button looks busy until releasePluginActions().
    void setPluginActionCallback(std::function<bool(const ui::PluginTap &)> callback) { this->pluginActionCallback = std::move(callback); }
    void releasePluginActions();

private:
    // Plugin buttons below the host's own (slot resource.details.actions), resourceDetailsPluginActions.cpp.
    lv_obj_t *pluginActions = nullptr;
    bool pluginActionsPrimary = false; // the page offers nothing itself: buttons with the variant `auto` stand out
    std::function<bool(const ui::PluginTap &)> pluginActionCallback;
    void createPluginActions();
    void rebuildPluginActions();
    void updatePluginActions();
    bool showsOwnAction() const;
    static void onPluginAction(lv_event_t *e);

    enum class UiSlotKind { Header, Body, Session };
    void createUiSlotContainer(UiSlotKind kind);
    uint32_t uiBuildGeneration = 0;
    bool uiBuilt = false; // what the containers show: slot cache stamp, resource and session visibility
    bool uiBuiltActive = false;
    uint32_t uiBuiltId = 0;
    uint32_t uiBuiltStamp = 0;
    lv_obj_t *uiSlotHeader = nullptr;
    lv_obj_t *uiSlotBody = nullptr;
    lv_obj_t *uiSlotSession = nullptr;
    void createResourceHeader();
    // The picture of the resource over the top (ATT-1574): resourceDetailsBanner.cpp.
    void createBanner();
    lv_obj_t *createStatusChip(lv_obj_t *parent);
    void refreshBanner();
    void refreshBannerIfChanged();
    void forgetBanner();
    lv_obj_t *createNameRow(lv_obj_t *parent); // resourceDetailsManage.cpp
    void createManageButton(lv_obj_t *row);
    void applyManageButton();
    lv_obj_t *manageButton = nullptr;
    lv_obj_t *manageCountBadge = nullptr;
    bool manageShown = false;
    uint32_t manageCount = 0;
    void createStatusCards(); // resourceDetailsCards.cpp
    void updateStatusCards();
    void tickStatusCards();
    void createFaultCard(const std::string &text, bool titled, uint32_t faultId);
    bool showsMaintenanceCard() const;
    bool showsFaultCards() const;
    lv_obj_t *statusCards = nullptr;
    std::string statusCardsShown;
    uint32_t statusCardsCheckedAt = 0;
    uint32_t faultsResourceId = 0;
    std::vector<API::ResourceFault> faults;
    void createSessionDetails();
    void createSessionControls();
    void createDoorControls();
    void createStatusPanels();
    void createReportProblemButton(); // resourceDetailsMaintenance.cpp
    void updateReportProblemButton();
    void placeReportProblemButton(bool stopShown);
    // "Documentation", beside "Report a problem" while that is not beside the stop button
    // (resourceDetailsIntroductions.cpp).
    lv_obj_t *helpRow = nullptr;
    lv_obj_t *documentationButton = nullptr;
    void createHelpRow();
    lv_obj_t *createStopSessionRow();
    lv_obj_t *stopSessionRow = nullptr;
    lv_obj_t *reportProblemButton = nullptr;
    Logger logger;
    lv_obj_t *screen = nullptr;
    lv_obj_t *body = nullptr; // the scrolling part under the session header

    std::string loginUsernameCache;
    std::string loginDisplayNameCache; // what the header shows
    SessionHeader sessionHeader;
    SessionsElsewhereNotice sessionsElsewhere;
    std::function<void()> openSessionsElsewhereCallback;
    ActionOverlay actionOverlay;
    FirmwareI18n::Text actionTitle;

    lv_obj_t *sessionDetailsContainer = nullptr;
    time_t sessionStartTime = 0;

    lv_obj_t *resourceName = nullptr;
    lv_obj_t *banner = nullptr, *bannerShades[3] = {}, *statusChip = nullptr, *statusChipLabel = nullptr;
    uint32_t shownPictures = 0;
    lv_obj_t *resourceDescription = nullptr;
    lv_obj_t *sessionStartTimeLabel = nullptr;
    lv_obj_t *currentUser = nullptr;

    lv_obj_t *sessionControls = nullptr;
    lv_obj_t *projectSelectionRow = nullptr;

    API::ResourceBrief resourceCache{};
    bool resourceCacheValid = false;

    UserDetails userDetailsCache{};
    bool userDetailsInitialized = false;

    lv_obj_t *startSessionButton = nullptr;
    lv_obj_t *startSessionButtonLabel = nullptr;
    lv_obj_t *stopSessionButton = nullptr;
    lv_obj_t *stopSessionButtonLabel = nullptr;
    lv_obj_t *stopOtherUserNote = nullptr;
    // Parallel sessions: occupancy caption in the header.
    lv_obj_t *occupancyLabel = nullptr;
    // Limit 1 force-stop: the usageId of the foreign session shown; 0 while the button stops one's own.
    uint32_t stopSessionUsageId = 0;
    bool ownsActiveUsage() const;
    bool managesForeignSession() const;
    // Another person's session that stops within 15 minutes, for somebody who may not extend or end it.
    bool showsForeignStopTime() const;
    // Remaining time and the Extend button of the own session, or of the one a manager may stop
    // (resourceDetailsAutoEnd.cpp).
    lv_obj_t *autoEndLabel = nullptr;
    lv_obj_t *extendButton = nullptr;
    uint32_t autoEndShownSeconds = UINT32_MAX;
    std::function<void(uint32_t)> openExtendCallback;
    void createAutoEnd();
    void updateAutoEnd();
    void updateOccupancy();
    // The project of the card holder's own running session, with "Change project" (resourceDetailsProjectSwitch.cpp).
    lv_obj_t *sessionProjectLabel = nullptr;
    lv_obj_t *switchProjectButton = nullptr;
    void createProjectSwitch();
    void updateProjectSwitch();
    BillingLine billingLine;
    BillingCallbacks billingCallbacks;
    bool billingLineShowsCost = false;
    uint32_t billingUsageId = 0; // the own session the line counts for, and since when
    uint32_t billingUsageSince = 0;
    void createBillingLine();
    void updateBillingLine();
    lv_obj_t *doorControls = nullptr;

    lv_obj_t *flowButtonsContainer = nullptr;
    std::vector<std::pair<std::string, lv_obj_t *>> flowButtons;

    void updateUsageStatsDisplay();
    void updateElapsedTimeDisplay();
    lv_obj_t *elapsedTime = nullptr;

    void updateSessionTimeoutIndicator();

    std::function<void(ButtonClickEventData)> buttonClickCallback;
    std::function<void(uint32_t, const std::string &)> projectSelectionCallback;
    static void onButtonClick(lv_event_t *e);
    static void onContainerDelete(lv_event_t *e);
    // The button takes over data and frees it when it is deleted.
    void bindClickEvent(lv_obj_t *button, ButtonClickEventData *data);
    static void onProjectsButtonClick(lv_event_t *e);
    static void onClearProjectSelectionClick(lv_event_t *e);

    lv_obj_t *noIntroductionPanel = nullptr;
    lv_obj_t *introductionNeededLabel = nullptr;
    lv_obj_t *introducersListLabel = nullptr;
    lv_obj_t *introductionRequestedLabel = nullptr;
    lv_obj_t *requestIntroductionButton = nullptr;
    lv_obj_t *requestIntroductionLabel = nullptr;
    void createIntroductionPanel(); // resourceDetailsIntroductions.cpp
    void updateIntroductionPanel(bool blocked);
    lv_obj_t *maintenancePanel = nullptr;
    lv_obj_t *maintenanceIntroducersLabel = nullptr;
    lv_obj_t *healthPanel = nullptr;
    lv_obj_t *healthReasonLabel = nullptr;
    std::string buildIntroducersText(const API::ResourceBrief &resource);
    void refreshAccessState();

    bool actionInProgress = false;

    // The button that started the last action, by role: it outlives refreshes that rebuild buttons.
    button_click_type_t lastActionType = BUTTON_CLICK_TYPE_BACK;
    std::string lastActionFlowId;
    std::string lastActionRole;
    // The failure shown, or waiting to be shown, on that button.
    bool actionErrorPending = false;
    FirmwareI18n::Text actionErrorText;
    uint32_t actionErrorDeadline = 0; // 0 until the error is visible
    std::function<void()> switchButtonGoneCallback;
    lv_obj_t *lockDoorButton = nullptr;
    lv_obj_t *unlockDoorButton = nullptr;
    lv_obj_t *unlatchDoorButton = nullptr;
    // An access-only door has one full-width Open button (the unlock button). Other doors have Lock and Unlock, plus
    // Unlatch only with a separate unlatch (Lock and Unlock widen to fill the row without it).
    void showDoorButtons(bool accessOnly, bool separateUnlockAndUnlatch);
    bool startIsTakeover = false;
    bool stopIsForeign = false;
    lv_obj_t *buttonFor(button_click_type_t type, const std::string &flowId) const;
    std::string roleOf(button_click_type_t type) const;
    void applyActionError();
    void dropActionError();

    // Project selection state shown on the button; the picker is its own screen.
    uint32_t selectedProjectId = 0;
    std::string selectedProjectName;
    lv_obj_t *projectsButton = nullptr;
    lv_obj_t *projectsButtonLabel = nullptr;
    lv_obj_t *clearProjectButton = nullptr;
    std::function<void()> openProjectsCallback;
    ButtonError actionError;

    void refreshProjectsButtonLabel();
    void updateClearProjectButtonState();
    void clearSelectedProject();
    void applyCachedState();
    void hideActionProgressVisual();
};
