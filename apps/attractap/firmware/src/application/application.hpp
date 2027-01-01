#pragma once
#include "state/end_failure.hpp"
#include "state/billing.hpp"
#include "refused_card_guard.hpp"
#include "project_switch_row.hpp"
#include "resource_pictures.hpp"

class Application : protected ApplicationEndFailureState
#ifdef HAS_LVGL_DISPLAY
    , private ReaderFlowHost
#endif
{
public:
    Application(INfc &nfc, API &api) : nfc(nfc), logger("Application"), api(api) {}

    void setup();
    void loop();

private:
    bool processConfigurationState();
    bool processConnectionState();
#ifdef HAS_LVGL_DISPLAY
    void setupConnectionProblemScreen();
    void openConnectionSettings();
    void dropCardFlows();
    void enterProblemScreen();
    bool showConnectionProblem();
    bool showReaderModuleProblem();
#endif
    bool processCardFlowState();
    bool processAuthenticationState();
    void renderResourceState();
    void setupApiCallbacks();
    void setupErrorCallbacks();
    void setupActionCallbacks();
    void setupUiCallbacks();
    void setupDisplayCallbacks();
    void setupCardCallbacks();
    void setupFormCallbacks();
    void setupNfcCallbacks();
#ifdef HAS_IO_EXPANDER
    IOExpander ioExpander;
#endif
    INfc &nfc;
    Logger logger;
    API &api;
    bool firmwareUpdateActive = false;
    // The "Secure this reader" conversion took NFC and the screen (ATT-1208); the reader restarts to give them back.
    bool conversionNfcSuspended = false;
    Beeper beeper;
    // The card the server last refused; its repeat detections are ignored (ATT-882).
    RefusedCardGuard refusedCardGuard;

    // Runs card commands for the server (the reader holds no card keys or session).
    CardRelay cardRelay{CardRelay::Hooks{
        [this](const uint8_t *apdu, uint8_t length, uint8_t *response, uint8_t *responseLength) {
          return this->nfc.transceive(apdu, length, response, responseLength);
        },
        [this](const char *id, uint32_t seq, const uint8_t *response, uint8_t length) {
          this->api.sendCardApduResponse(id, seq, response, length);
        },
        [this](const char *id) { this->api.sendCardRemoved(id); },
        [this](bool active) { this->nfc.setConversationActive(active); }}};
    // Non-display readers log out after each card action; the server is told shortly afterwards,
    // unless a new tap starts first (that tap replaces the verified user anyway).
    uint32_t sessionEndNotifyAtMs = 0;

#ifdef HAS_LVGL_DISPLAY
    SupervisionFlow supervision{api, nfc, beeper, logger, Display::supervisionScreen};
    MassIntroductionFlow massIntroduction{api, nfc, beeper, logger, Display::massIntroductionScreen};
    IntroductionFlow introduction{api, nfc, beeper, logger, *this};
    DocumentationFlow documentation{api, beeper, logger, *this};
    // The pictures of resources (ATT-1574), used by the list, the lock screen, the details and the result.
    ResourcePictures resourcePictures{api, logger};

    // The flows above the resource details (application_reader_flows.cpp).
    void setupReaderFlowCallbacks();
    void tickReaderFlows(uint32_t now);
    void resetReaderFlows();
    // How long a signed-in person may do nothing on the screen they see.
    uint32_t sessionTimeoutMs() const;
    const API::ResourceBrief *flowResource(uint32_t resourceId) const override;
    const std::string &flowUsername() const override;
    void pauseSignOut() override;
    void resumeSignOut() override;
    void restartSignOut() override;
    void refreshResources() override;
    void showFlowStatus(StatusScreen::Config config) override;
    void leaveFlow() override;
    void leaveFlowToManage() override;
    void dropCardConversation() override;
#endif

#ifdef HAS_WS2812_LED
    LedController led;
    void updateLedState();
    uint8_t problemBlinks(LedController::LedState shown) const;
#endif

    // Bluetooth setup (ATT-1371, src/bt_setup), every main-loop pass: the first opens the window on an unpaired reader
    // (after setup(), so NimBLE starts once the display, Wi-Fi and the tasks have their memory) and wires the Touch's
    // "Bluetooth setup" button; later ones close the window on time.
    void tickBtSetup();
    bool btSetupStarted = false;
    // The user opened the settings: they stay until saved or cancelled. A configuration missing at boot that arrives
    // over USB or the Bluetooth setup instead leaves the "not configured" state by itself.
    bool settingsOpenedByUser = false;

#ifdef HAS_LVGL_DISPLAY

    void beginEnrollment();
    void processEnrollment();
    void exitEnrollment();

    void beginReset();
    void processReset();
    void exitReset();

#endif

#ifdef DEMO_MODE
    // Demo-mode card scan for the settings screen (register card → role)
#endif

    // Runs on a PSRAM stack: it reaches NVS through Settings and esp_wifi, and must never map flash
    // (psram_task.hpp).
    static void
    networkTask(void *parameter);

#ifdef HAS_WS2812_LED
    static void ledTask(void *parameter);
#endif

    void processState();

    void setupBootDiagnostics();
    void snapshotBootDiagnostics();

#ifdef HAS_LVGL_DISPLAY
    void handleConnectionConfigurationSave(const ConnectionConfigurationScreen::ConnectionConfig &cfg);

    void handleTouch(int16_t x, int16_t y);

#endif
#ifdef HAS_LVGL_DISPLAY

    void restartSessionTimeout();
    // When the signed-in person is signed out: 30 s after the last tap, not counting the pauses.
    uint32_t sessionDeadline(uint32_t now) const;
    void resetPauseAccounting();
    void showSessionTimeoutPaused(bool paused);
    void resetSessionOnDisconnect();

    void restartResourceSelectionTimeout();

    void handleResourceListAction(const API::ResourceBrief &resource, ResourceListAction action);
    void updateSelectedResourceDetails();
    void showCardHolderDetails();
    void showReaderActionProgress(const FirmwareI18n::Text &title);
    void finishReaderAction(bool success);
    void logoutReader();
    // Ends the reader login on the server (READER_SESSION_ENDED, CARD_SESSION_ENDED) and drops the row statuses
    // received during it. Part of every sign-out; also for a card session nobody is signed in to (a sign-in that
    // timed out, or a verified card the reader no longer waits for).
    void endReaderLogin();
    void beginSessionSummary(const API::ActionResult &result);
    void dismissSessionSummary();
    // Full-screen result over the current screen. `resumeRouting`: leaving it lets the application
    // route from its state (e.g. to the lockscreen after a logout) instead of returning to the origin.
    // Leaving the status returns to the screen it was raised over, or runs `next`.
    void showStatus(StatusScreen::Config config, bool resumeRouting = false, std::function<void()> next = nullptr);
    std::string resourceNameOf(uint32_t resourceId) const;
    // An action failed: in place on the button that started it, or a full-screen error when that is gone.
    void showActionFailure(uint32_t resourceId, const std::string &errorCode,
                           const FirmwareI18n::Text &preferred = FirmwareI18n::Text(), bool returnToList = false);
    // "Sign-in failed" with `message`; a card tapped meanwhile dismisses it (dismissSignedOutStatus).
    void showSignInFailed(const FirmwareI18n::Text &message);
    // A refused action: top-up, "insufficient balance" or showActionFailure. `stopCarriedReason`: the refused stop
    // carried a maintenance reason.
    void reportActionFailure(const API::ActionResult &result, uint32_t resourceId, bool returnToList,
                             bool stopCarriedReason = false);
    // The server refused a usage form request (its fields or a page).
    void handleFormFlowError(const API::ActionResult &result);
    RoutingKey routingKey() const;
    // A card tapped while "sign-in failed" or "status unavailable" is up: back to the signed-out
    // screen the state dictates, so the tap signs in as usual.
    bool dismissSignedOutStatus();
    // An error the server reported for `eventType`; only errors that belong to something on screen get UI.
    void handleReaderError(const std::string &eventType, const std::string &code);
    // The server refused an action for want of balance.
    void showInsufficientBalance(bool sumUpEnabled, bool returnToList = false);
    // Top-up is a routed screen over the origin; the form and project screens likewise.
    // `keepAmount`: a refused request comes back with the amount that was typed.
    void openTopUp(bool keepAmount = false);
    void leaveTopUp();
    // Balance, prices, running cost and top-up, application_billing.cpp
    BillingFlow billing;
    void setupBillingCallbacks();
    // Runs `handler` with an API answer on the LVGL task, unless the person changed meanwhile.
    template <typename Result> void whileSignedIn(const Result &result, void (Application::*handler)(const Result &));
    // The signed-in person's list came from a server that bills them.
    bool billingAvailable() const;
    bool canOpenBillingPage() const;
    void showBillingPage(BillingFlow::Page page, IScreen *screen);
    void openBalance();
    void requestBalance();
    void leaveBalance();
    void handleBalance(const API::BalanceResult &result);
    void openPrices();
    void requestPrices();
    void handlePrices(const API::PricesResult &result);
    void openCost();
    void refreshCostPage(bool force);
    void openTopUpAmounts(bool afterRefusedStart);
    void openTopUpKeypad();
    void sendTopUp(uint32_t amount);
    void showTopUpError(const FirmwareI18n::Text &text);
    void handleTopUpStart(const API::TopUpStartResult &result);
    void handleTopUpOutcome(const API::TopUpOutcome &outcome);
    void showPaymentResult(StatusScreen::Config config);
    void showPaymentStillOpen();
    void endPaymentWait();
    void tickBilling();
    // Forgets everything about the person's money and drops answers still on their way. `signedOut`: also what the list
    // and the details show of it.
    void resetBilling(bool signedOut);
    void leaveForms();
    void openProjects();
    // Project switch of the card holder's running session (ATT-1421), application_project_switch.cpp.
    void openProjectSwitch();
    void handleProjectPicked(uint32_t projectId, const std::string &projectName);
    void cancelProjectPicker();
    // The picker of a switch is followed by the choice of what the change applies to.
    void openProjectChangeModes(const std::string &newProjectName);
    void handleProjectChangeMode(API::ProjectChangeMode mode);
    void closeStaleProjectSwitch(const API::ResourceBrief &resource);
    ProjectSwitchRow::State projectSwitchRowState(const API::ResourceBrief &resource, uint32_t usageId) const;
    // Forms that arrive for a switch whose row is already stale do not open; the switch ends with the reason. True then.
    bool projectSwitchFormsAreStale(const API::ResourceUsageFormRequest &request);
    // Ends a switch whose session changed meanwhile like a refusal: forms cancelled, "Project not changed" and why.
    void abandonStaleProjectSwitch(ProjectSwitchRow::State row);
    void showProjectNotChanged(FirmwareI18n::Message reason, bool returnToList);
    void startProjectSwitch(uint32_t resourceId, uint32_t usageId, uint32_t projectId, API::ProjectChangeMode mode);
    // Duration estimate and extension (ATT-43)
    bool needsDurationEstimate(uint32_t resourceId, uint32_t &maxMinutes) const;
    void openDurationInput(uint32_t maxMinutes);
    void openExtendScreen(uint32_t usageId);
    // Whether the list still shows the session the extension screen extends, with a deadline.
    bool extendTargets(const API::ResourceBrief &resource, SessionDeadline &deadline) const;
    void updateExtendScreen(const API::ResourceBrief &resource);
    void handleExtend(uint32_t minutes, bool toMax);
    // Sessions on machines elsewhere and other people's sessions, application_sessions.cpp
    void setupSessionPages();
    SessionPage *activeSessionPage() const;
    void openSessionsElsewhere();
    void leaveSessionPage();
    void showSignedInOrigin();
    void updateSessionPages();
    void leaveOtherSessionsForbidden();
    void showOtherSessionEnded();
    bool reportSessionPageFailure(const std::string &errorCode, bool stopCarriedReason);
    void hideReaderActionProgress();
    // The list on hand was sent for the signed-in card holder.
    bool listIsPersonal() const;
    const API::SessionElsewhere *sessionElsewhere(uint32_t usageId) const;
    const API::SessionElsewhere *sessionElsewhereOn(uint32_t resourceId) const;
    bool rememberOtherSession(uint32_t usageId);
    void confirmStopElsewhere(uint32_t usageId);
    void confirmEndOther(const std::string &person, const std::string &machine, std::function<void()> end);
    void confirmEndOtherSession(uint32_t usageId);
    void confirmForeignStop(uint32_t usageId);
    void sendStop(uint32_t resourceId, uint32_t usageId, bool force = false);
    // A session end that a device did not carry out (ATT-1760), application_end_failure.cpp
    bool handleEndFailure(const API::ActionResult &result);
    void showEndFailure();
    void retryFailedEnd(bool force);
    void confirmForcedEnd();
    void contactMachineManager();
    void handleContactAnswer(uint32_t requestId, const std::string &error);
    void tickEndFailure();
    void backFromEndFailure();
    void leaveEndFailure();
    void forgetEndFailure();
    void showStartFailure(const API::DeviceFailure &failure, bool returnToList);
    // Warnings before an automatic stop, application_stop_warnings.cpp
    void tickStopWarnings();
    void clearStopWarnings();
    bool configureStopWarning();
    bool showStopWarning(bool listChanged);
    void closeStopWarning();
    void noteCardOnWarning();
    void openWarnedResource();
    // Maintenance requests, application_maintenance.cpp
    // The selected resource's row in the list, nullptr when it is not listed.
    const API::ResourceBrief *selectedResourceBrief() const;
    // The selected resource, if the card holder has a session of their own on it.
    const API::ResourceBrief *ownSessionOfSelected() const;
    // The selected resource, if `usageId` names the card holder's own session on it.
    const API::ResourceBrief *ownSessionToStop(uint32_t usageId) const;
    // The card holder's own session on the selected resource, 0 without one. An own stop names it (ATT-1450).
    uint32_t ownUsageIdOfSelected() const;
    // The stop found nothing to end: says so, and a typed reason (kept as the draft) is asked for again.
    void showSessionAlreadyEnded(bool reasonTyped, bool returnToList = false);
    bool asksMaintenanceCheck(uint32_t usageId) const;
    void openMaintenanceCheck(uint32_t resourceId, uint32_t usageId);
    void openProblemReport();
    void openMaintenanceReason(const FirmwareI18n::Text &confirmLabel, std::function<void(const std::string &)> onConfirm);
    void cancelMaintenanceInput();
    void continueStopAfterCheck(const std::string &reason);
    void sendProblemReport(const std::string &reason);
    // "Manage" (ATT-1567), application_manage.cpp
    std::vector<ManageTile> manageTiles(const API::ResourceBrief &resource);
    void addMaintenanceTiles(const API::ResourceBrief &resource, std::vector<ManageTile> &tiles);
    void addIntroductionTiles(const API::ResourceBrief &resource, std::vector<ManageTile> &tiles);
    void addOtherSessionsTile(const API::ResourceBrief &resource, std::vector<ManageTile> &tiles);
    // The page behind that tile: the other people's sessions of the selected machine.
    void openOtherSessions();
    void refreshManage();
    void openManage();
    void tickManage();
    void forgetManage(); // the person signed out
    std::string selectedResourceName() const { return this->resourceNameOf(this->selectedResourceId); }
    void handleMaintenanceAnswer(const API::MaintenanceAnswer &answer);
    // Calls `onAnswer` with the answer to the request `requestId`, or with REQUEST_FAILED when none comes. The
    // sign-out countdown stands still meanwhile.
    void awaitManageAnswer(uint32_t requestId, std::function<void(const API::MaintenanceAnswer &)> onAnswer);
    void cancelManageRequest();
    // True when the answer means that the person may not manage this resource (any more): the reader said so.
    bool manageRefused(const API::MaintenanceAnswer &answer);
    void showManageResult(StatusScreen::Config config, std::function<void()> next = nullptr);
    void loadManageDetails(const API::ResourceBrief &resource);
    void storeManageDetails(const API::MaintenanceAnswer &answer);
    // The maintenances and faults of the selected resource, when they fit its current list entry.
    const ManageDetails *currentManageDetails() const;
    // The pages behind the resource page, application_resource_pages.cpp
    void openDescription();
    void openBlockedDetails();
    void openConsumption();
    void openFacts(FactsPage page);
    void tickFacts();
    bool refreshFacts(); // false: nothing left to show
    bool blockedFacts(const API::ResourceBrief &resource, FactsScreen::Config &config);
    bool consumptionFacts(FactsScreen::Config &config);
    void offerFullReason(FactsScreen::Section &section);
    // Maintenance, application_manage_maintenance.cpp
    void openMaintenanceStart();
    void openMaintenanceStartText();
    void sendMaintenanceStart();
    void openMaintenanceFinish();
    void pickMaintenanceToFinish();
    void askToFinishMaintenance(const API::ActiveMaintenance &maintenance);
    void sendMaintenanceFinish(uint32_t maintenanceId);
    // Problem reports and faults, application_manage_reports.cpp
    void openReports(uint32_t page = 1);
    void loadReports(uint32_t page, bool refresh);
    void openReport(uint32_t reportId, std::function<void()> onBack);
    void showReport();
    void askToDismissReport();
    void sendReportDismissal();
    void showReportHandled();
    void openClearFault(uint32_t faultId);
    void sendClearFault(uint32_t faultId);
    // Whether the kept reason is the signed-in card holder's, for the resource of the open maintenance screens.
    bool maintenanceReasonDraftFits() const;
    void clearMaintenanceReasonDraft();
    // Forgets the start or stop in progress: its type, target, takeover flag, estimate and chosen session.
    void resetPendingAction();
    void finishCardAuthentication(bool success);

#else
#endif


#ifdef HAS_LVGL_DISPLAY
    // Own a persistent copy of the latest resource list to avoid dangling references

    FormPageCacheEntry *findFormPageCache(uint32_t formId, uint32_t offset);
    FormPageCacheEntry *storeFormPageCache(const API::ResourceUsageFormFieldsPage &page);
    void invalidateFormPageCache(uint32_t formId, uint32_t offset);
    void clearFormPageCache();
    void renderFormFieldPage(const API::ResourceUsageFormFieldsPage &page);
    bool computeNextFormCursor(uint8_t &formIdx, uint32_t &offset) const;
    void prefetchNextFormField();

    void selectResource(const API::ResourceBrief &resource);

    bool requestProjectsPage(uint32_t page, const std::string &search);
    void clearProjectSelection();
    void clearSelectedProject();
    void handleProjectSelection(uint32_t projectId, const std::string &projectName);
    // The form action of the pending start, takeover, stop or project switch.
    API::ResourceUsageFormActionType pendingFormAction() const;
    void handleFormsRequest(const API::ResourceUsageFormRequest &request);
    void handleFormFields(const API::ResourceUsageFormFieldsPage &page);
    void handleFormPageResult(const API::ResourceUsageFormPageResult &result);
    void handleFormPageNext(const API::FormPageSubmission &page);
    void handleFormPageBack();
    void handleFormsCancel();
    void clearFormFlow(); // only here: the server keeps its draft
    void pollUsageStats();
    void pollFormImageCount();
    void requestCurrentFormField();
    void advanceFormCursor();
    void retreatFormCursor();
    void finishFormFlow();
    uint32_t totalFormFields() const;
    uint32_t globalFormFieldNumber() const;
    bool isLastFormField() const;
    void onActionResult(const std::string &eventType);

    // Plugin steps (ATT-1187), application_steps.cpp
    void handleUiStepRequest(const ui::StepRequest &step);
    void rejectUiStep(const ui::StepRequest &step);
    void handleUiStepAction(const std::string &stepId, const std::string &action, bool isChoice);
    void handleUiStepCancel(const std::string &stepId);
    void closeUiStep();
    void tickUiStep();
    void clearPendingStartLocally();

    // Plugin screens and buttons (ATT-1572), application_plugin_screen.cpp
    void setupPluginScreenCallbacks();
    bool sendPluginTap(ui::PluginTap tap);
    bool pluginScreenMayOpen(uint32_t resourceId) const;
    void handlePluginScreenOpen(ui::ScreenRecord *record);
    void handlePluginScreenClose(const API::UiScreenClose &close);
    void handlePluginScreenBack();
    void leavePluginScreen();
    void showPluginStatus(StatusScreen::Config config, bool wasOpen);
    void showPluginNotice(const API::UiScreenClose &close, bool wasOpen);
    void failPluginScreen();
    void dismissPluginScreen(ui::ScreenDismiss reason);
    void releasePluginTap();
    void resetPluginScreen();
    void tickPluginScreen();
#endif
#if defined(HAS_WS2812_LED) && !defined(HAS_LVGL_DISPLAY)
    void handleLiteStepRequest(const ui::StepRequest &step);
    void closeLiteStep();
    void showLiteBlocked(const API::ActionResult &result);
#endif

#ifdef HAS_LVGL_DISPLAY
#else
#endif

#ifdef HAS_LVGL_DISPLAY
    void handleResourceListUpdate(const API::ResourceList &resourceList);
#endif
    void processCardAuthenticationData();

#ifdef HAS_LVGL_DISPLAY
    void handleResourceDetailsButtonClick(ResourceDetailsScreen::ButtonClickEventData evt);

    // Action pause tracking (while server actions are running)
    void beginActionPause();
    void endActionPause();

#endif
};
