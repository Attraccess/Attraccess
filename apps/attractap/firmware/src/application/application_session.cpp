#include "../state/state.hpp"
// Session coordination: resource/project selection, action buttons, pause timing
// FEATURE: application-session

#include "application.hpp"
#include "../platform.hpp"
#include <cstdlib>
#include <cstring>
#include <string>

#ifdef HAS_LVGL_DISPLAY
void Application::handleConnectionConfigurationSave(
    const ConnectionConfigurationScreen::ConnectionConfig &cfg) {
  // The desktop host accepts a full URL while the embedded screen stores host,
  // port, and TLS separately. Normalize either form before persisting it.
  std::string host = cfg.host;
  bool useSSL = cfg.useSSL;
  if (host.rfind("http://", 0) == 0) {
    host.erase(0, 7);
    useSSL = false;
  } else if (host.rfind("https://", 0) == 0) {
    host.erase(0, 8);
    useSSL = true;
  }
  const size_t pathPos = host.find_first_of("/?#");
  if (pathPos != std::string::npos) host.erase(pathPos);
  std::string hostname = host;
  std::string port = useSSL ? "443" : "80";
  size_t colonPos = host.find(":");
  if (colonPos != std::string::npos) {
    hostname = host.substr(0, colonPos);
    port = host.substr(colonPos + 1);
  }
  Settings::saveNetworkConfig(std::string(cfg.ssid.c_str()),
                              std::string(cfg.password.c_str()));
  Settings::saveAttraccessApiConfig(
      hostname, (uint16_t)strtol(port.c_str(), nullptr, 10), useSSL);

    Settings::setDevicePin(std::string(cfg.devicePin.c_str()));
    Settings::setBeeperEnabled(cfg.beeperEnabled);

    this->state = APPLICATION_STATE_INIT;
    this->settingsOpenedByUser = false;
    this->api.enableConnectionAttempts();
    Display::transitionToScreen(&Display::initScreen);
};

void Application::handleResourceListUpdate(
    const API::ResourceList &resourceList) {
  this->logger.infof("Resource list updated: %d resources", resourceList.count);

  this->resourceList = resourceList;
  this->resourceCount = resourceList.count;
  this->resourceListUpdated = true;
  if (this->waitingForResourceRefresh && resourceList.requestId == this->resourceRefreshRequestId &&
      this->cardAuthenticationData.username == resourceList.authenticatedUsername) {
    this->waitingForResourceRefresh = false;
    this->endActionPause();
    Display::resourceListScreen.hideActionProgress();
    Display::resourceDetailsScreen.hideActionProgress();
    if (!this->actionCompletionMessage.empty() && !this->billingSummaryShown) {
      // Back on the list when the action was started there; routing does that once the screen is done.
      if (this->actionCompletionIsWarning)
        this->showStatus(StatusScreen::warning(this->actionCompletionMessage, FirmwareI18n::Message::ReportNotSentAfterStop),
                         this->returnToListAfterAction);
      else
        this->showStatus(StatusScreen::success(this->actionCompletionMessage,
                                               FirmwareI18n::Text::literal(this->completionSubject) /* i18n-data: Server-supplied resource or project name, or the localized NoProject text; preserve exact contents. */),
                         this->returnToListAfterAction);
    }
    this->billingSummaryShown = false;
    this->actionCompletionIsWarning = false;
    this->returnToListAfterAction = false;
    this->actionCompletionMessage.clear();
  }

  // Permissions belong to the resource, not the resource used to authenticate.
  if (this->selectedResourceId != 0) this->selectedResourceChanged = true;

}

void Application::selectResource(const API::ResourceBrief &resource) {
  this->logger.infof("Resource selected: %s", resource.name);
  this->resourceIsSelected = true;
  this->selectedResourceId = resource.id;
  this->restartResourceSelectionTimeout();
  this->selectedResourceChanged = true;
}

void Application::handleTouch(int16_t x, int16_t y) {
  if (this->sessionSummaryActive) {
    if (this->sessionSummaryVisible && Display::touchPressSequence != this->sessionSummaryTouchSequence)
      this->sessionSummaryDismissRequested = true;
    return;
  }
  if (this->unlocked && this->actionInProgressCount == 0 && this->pendingUiAction.empty() && !this->waitingForResourceRefresh) {
    this->restartSessionTimeout();
  }
}

void Application::restartSessionTimeout() {
  uint32_t now = millis();
  const uint32_t timeout = this->sessionTimeoutMs();
  Display::resourceDetailsScreen.setSessionTimeoutTime(now + timeout);
  Display::resourceListScreen.setSessionTimeoutTime(now + timeout);
  ManagePage::setDeadline(now + timeout);
  Display::pluginScreen.setSessionTimeoutTime(now + timeout);
  this->timeOfUnlockedMs = now;
  this->resetPauseAccounting();
}

#endif

// Session coordination: resource/project selection, action buttons, pause timing
// FEATURE: application-session

#ifdef HAS_LVGL_DISPLAY
void Application::resetPauseAccounting() {
  this->pauseStartMs = 0;
  this->accumulatedPauseMs = 0;
  this->actionInProgressCount = 0;
  // Ensure not paused visually
  Display::resourceDetailsScreen.setSessionTimeoutPaused(false);
  Display::resourceListScreen.setSessionTimeoutPaused(false);
  ManagePage::setPaused(false);
}

void Application::resetSessionOnDisconnect() {
  bool sessionActive = this->unlocked || this->resourceIsSelected || this->cardAuthenticationPending ||
                       this->pendingActionType != PENDING_ACTION_NONE ||
                       this->hasPendingFormRequest ||
                       this->hasPendingServerFormFlow ||
                       this->currentProjectsUser.length() > 0;

  this->closeUiStep();
  this->resetReaderFlows();
  if (!sessionActive) {
    return;
  }

  this->sessionSummaryActive = false;
  this->sessionSummaryVisible = false;
  this->sessionSummaryDismissRequested = false;
  Display::sessionSummaryScreen.clearSummary();
  this->forgetManage();
  this->logger.info("Connectivity lost; resetting session state");

  // Ensure any in-progress UI overlays are dismissed
  Display::resourceDetailsScreen.hideActionProgress();
  Display::resourceListScreen.hideActionProgress();
  Display::resourceListScreen.setAuthenticatedUser("");
  Display::lockscreen.hideActionProgress();
  Display::lockscreen.holdPluginStatus(false); // the slot cache was cleared with the connection
  this->cardAuthenticationPending = false;
  this->api.cancelResourceAction();
  this->pendingUiAction.clear();
  this->returnToListAfterAction = false;
  this->waitingForResourceRefresh = false;
  this->actionCompletionMessage.clear();
  this->actionCompletionIsWarning = false;
  Display::formsScreen.resetForm();
  this->billingSummaryShown = false;
  this->topUpPending = false;
  this->formPageSubmitPending = false;
  this->rerouteRequested = false;
  this->resetPauseAccounting();

  this->resetPendingAction();
  this->hasPendingFormRequest = false;
  this->hasPendingServerFormFlow = false;
  this->pendingFormRequestResourceId = 0;
  this->pendingFormRequestAction = API::ResourceUsageFormActionType::UNKNOWN;
  this->pendingFormFieldsReady = false;
  this->pendingFormPageResultReady = false;
  this->formCursorFormIdx = 0;
  this->formCursorOffset = 0;

  this->clearProjectSelection();
  this->currentProjectsUser = "";

  this->selectedResourceId = 0;
  this->resourceIsSelected = false;
  this->selectedResourceChanged = false;

  this->unlocked = false;
  State::setUserLanguage(false);
  this->externalState = EXTERNAL_STATE_NONE;
  this->nfc.enableCardDetection();
}

// The card holder as the card authentication describes them, before a personalised resource list arrives.
void Application::showCardHolderDetails() {
  Display::resourceDetailsScreen.setUserDetails(ResourceDetailsScreen::UserDetails{
      .username = this->cardAuthenticationData.username,
      .canManageResource = this->cardAuthenticationData.canManageResource,
      .hasIntroduction = this->cardAuthenticationData.hasIntroduction,
      .isIntroducer = this->cardAuthenticationData.isIntroducer,
      .requiresSupervisor = this->cardAuthenticationData.requiresSupervisor,
      .displayName = this->cardAuthenticationData.displayName});
}

void Application::updateSelectedResourceDetails() {
  for (uint16_t i = 0; i < this->resourceList.count; ++i) {
    const auto &resource = this->resourceList.items[i];
    if (resource.id != this->selectedResourceId) continue;
    Display::lockscreen.setResourceName(resource.name);
    Display::lockscreen.setUsageInfo(resource);
    Display::resourceDetailsScreen.setResourceAndUsageDetails(resource);
    if (Display::isActive(&Display::extendSessionScreen)) {
      // Live update (an extension from the web or another reader); the screen closes when there is nothing to extend.
      if (this->extendTargets(resource)) Display::extendSessionScreen.update(resource);
      else Display::returnFromTransient();
    }
    this->closeStaleProjectSwitch(resource);
    this->refreshManage();
    const bool personalized = resource.accessKnown && this->cardAuthenticationData.username == this->resourceList.authenticatedUsername;
    const bool legacy = !resource.accessKnown && this->authenticationResourceId == resource.id;
    Display::resourceDetailsScreen.setUserDetails({
      this->cardAuthenticationData.username,
      personalized ? resource.canManageResource : legacy && this->cardAuthenticationData.canManageResource,
      personalized ? resource.hasIntroduction : legacy && this->cardAuthenticationData.hasIntroduction,
      personalized ? resource.isIntroducer : legacy && this->cardAuthenticationData.isIntroducer,
      personalized ? resource.requiresSupervisor : legacy && this->cardAuthenticationData.requiresSupervisor,
      personalized && resource.canEndOtherSessions,
      personalized,
      this->cardAuthenticationData.displayName});
    if (!this->waitingForResourceRefresh) Display::resourceDetailsScreen.keepActionErrorOnItsButton();
    return;
  }
  // The selected resource was removed while the user was looking at it.
  if (this->pendingUiAction.empty()) { this->resourceIsSelected = false; this->selectedResourceId = 0; }
}

void Application::handleResourceListAction(const API::ResourceBrief &resource, ResourceListAction action) {
  if (!this->unlocked || !this->pendingUiAction.empty() || this->waitingForResourceRefresh || this->resourceIsSelected ||
      this->cardAuthenticationData.username != this->resourceList.authenticatedUsername) return;
  // Re-resolve against the latest application list, not a row's earlier snapshot.
  const API::ResourceBrief *current = nullptr;
  for (uint16_t i = 0; i < this->resourceList.count; ++i)
    if (this->resourceList.items[i].id == resource.id) current = &this->resourceList.items[i];
  if (!current || action != resourceListAction(*current, this->cardAuthenticationData.username)) return;
  this->selectResource(*current);
  this->updateSelectedResourceDetails();
  this->clearSelectedProject();
  if (action == ResourceListAction::Takeover) return;
  this->resourceIsSelected = false;
  this->returnToListAfterAction = true;
  auto type = ResourceDetailsScreen::BUTTON_CLICK_TYPE_START_SESSION;
  if (action == ResourceListAction::Stop) type = ResourceDetailsScreen::BUTTON_CLICK_TYPE_STOP_SESSION;
  if (action == ResourceListAction::OpenDoor)
    type = resourceListDoorActionUnlatches(*current) ? ResourceDetailsScreen::BUTTON_CLICK_TYPE_UNLATCH_DOOR
                                                     : ResourceDetailsScreen::BUTTON_CLICK_TYPE_UNLOCK_DOOR;
  this->handleResourceDetailsButtonClick({&Display::resourceDetailsScreen, type, {}});
}

void Application::showReaderActionProgress(const FirmwareI18n::Text &title) {
  if (this->returnToListAfterAction && !this->resourceIsSelected) {
    const char *name = "";
    for (uint16_t i = 0; i < this->resourceList.count; ++i)
      if (this->resourceList.items[i].id == this->pendingUiResourceId) name = this->resourceList.items[i].name;
    Display::resourceListScreen.showActionProgress(title, FirmwareI18n::Text::literal(name));
  } else Display::resourceDetailsScreen.showActionProgress(title);
}


#endif

// Session coordination: resource/project selection, action buttons, pause timing
// FEATURE: application-session

#ifdef HAS_LVGL_DISPLAY
void Application::handleResourceDetailsButtonClick(
    ResourceDetailsScreen::ButtonClickEventData evt) {
  this->logger.infof("Resource details button clicked: %d",
                     evt.buttonClickType);

  if (!this->unlocked || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) {
    return;
  }

  if (evt.buttonClickType != ResourceDetailsScreen::BUTTON_CLICK_TYPE_BACK &&
      evt.buttonClickType != ResourceDetailsScreen::BUTTON_CLICK_TYPE_LOGOUT) {
    if (this->pluginFlow.isPending()) return; // a plugin button waits for its answer
    this->pendingUiResourceId = this->selectedResourceId;
    this->pendingUiStartedAt = millis();
  }
  switch (evt.buttonClickType) {
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_START_SESSION: {
    this->pendingUiAction = "START_RESOURCE_USAGE_SESSION";
    // Detect takeover: another user has an active session and the resource allows it
    bool isTakeover = false;
    for (uint16_t i = 0; i < this->resourceList.count; ++i) {
      if (this->resourceList.items[i].id == this->selectedResourceId) {
        const auto &res = this->resourceList.items[i];
        // Takeover only exists on single-session machines; parallel machines just use a free slot.
        const bool personalized = res.accessKnown &&
                                  this->cardAuthenticationData.username == this->resourceList.authenticatedUsername;
        isTakeover = !res.isMultiSession() && res.hasActiveUsage && res.allowTakeOver &&
                     !res.isOwnedBy(this->cardAuthenticationData.username, personalized);
        break;
      }
    }

    // A machine that requires an estimate asks first (also for a takeover or a supervised start); the answer
    // re-enters this case and the estimate travels with the start request, and with its retries after forms.
    uint32_t maxMinutes = 0;
    if (this->needsDurationEstimate(this->selectedResourceId, maxMinutes)) {
      if (!this->durationEstimateChosen) {
        this->pendingUiAction.clear();
        this->durationStartPending = true;
        this->openDurationInput(maxMinutes);
        break;
      }
    } else {
      this->pendingActionEstimateMinutes = 0;
    }
    this->durationEstimateChosen = false;

    // Resource-first authentication can finish before its personalized list.
    // Match the same verified-card fallback used by the details screen.
    bool requiresSupervisor = this->authenticationResourceId == this->selectedResourceId &&
                              this->cardAuthenticationData.requiresSupervisor;
    for (uint16_t i = 0; i < this->resourceList.count; ++i)
      if (this->resourceList.items[i].id == this->selectedResourceId && this->resourceList.items[i].accessKnown &&
          this->cardAuthenticationData.username == this->resourceList.authenticatedUsername)
        requiresSupervisor = this->resourceList.items[i].requiresSupervisor;
    if (requiresSupervisor && !isTakeover) {
      this->beginActionPause();
      this->supervision.beginReaderInitiated(this->cardAuthenticationData.displayName, this->selectedResourceId,
                                             this->pendingActionEstimateMinutes);
      this->state = APPLICATION_STATE_SUPERVISION;
      this->externalState = EXTERNAL_STATE_NONE;
      break;
    }

    this->showReaderActionProgress(
        isTakeover ? FirmwareI18n::Message::TakingOverSession : FirmwareI18n::Message::StartingSession);
    this->beginActionPause();
    this->pendingActionType = PENDING_ACTION_START_SESSION;
    this->pendingActionResourceId = this->selectedResourceId;
    this->pendingActionProjectId = isTakeover ? 0 : this->selectedProjectId;
    this->pendingActionIsTakeover = isTakeover;
    this->hasPendingFormRequest = false;
    this->formFlowSubmitted = false;
    this->api.startResourceUsageSession(this->selectedResourceId,
                                        isTakeover ? 0 : this->selectedProjectId,
                                        isTakeover, nullptr, nullptr, this->pendingActionEstimateMinutes);
    break;
  }
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_STOP_SESSION: {
    // An own stop names the session running at the tap, through the check, the end forms and their resend: an answer
    // given later must never end a newer session (ATT-1450). A force-stop names the other person's session.
    const uint32_t usageId = evt.usageId ? evt.usageId : this->ownUsageIdOfSelected();
    // Without one the server would end the newest own session; the End button comes from the same list, so this
    // only happens when the list changed under the tap.
    if (!usageId) this->logger.warnf("Stop without a session id on resource %u", (unsigned)this->selectedResourceId);
    if (!this->maintenanceCheckAnswered) {
      this->pendingActionMaintenanceReason.clear();
      if (this->asksMaintenanceCheck(usageId)) {
        this->openMaintenanceCheck(usageId);
        break;
      }
    }
    this->pendingUiAction = "STOP_RESOURCE_USAGE_SESSION";
    this->showReaderActionProgress(FirmwareI18n::Message::EndingUsage);
    this->beginActionPause();
    this->pendingActionType = PENDING_ACTION_STOP_SESSION;
    this->pendingActionResourceId = this->selectedResourceId;
    this->pendingActionProjectId = 0;
    this->pendingActionIsTakeover = false;
    this->pendingActionUsageId = usageId;
    this->hasPendingFormRequest = false;
    this->formFlowSubmitted = false;
    this->api.stopResourceUsageSession(this->selectedResourceId, usageId, this->pendingActionMaintenanceReason.c_str());
    break;
  }
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_LOCK_DOOR:
    this->pendingUiAction = "LOCK_DOOR";
    this->showReaderActionProgress(FirmwareI18n::Message::LockingDoor);
    this->beginActionPause();
    this->api.lockDoor(this->selectedResourceId);
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_UNLOCK_DOOR: {
    // An access-only door's Open is an unlock on the wire.
    bool accessOnly = false;
    for (uint16_t i = 0; i < this->resourceList.count; ++i)
      if (this->resourceList.items[i].id == this->selectedResourceId) accessOnly = this->resourceList.items[i].accessOnly;
    this->pendingUiAction = "UNLOCK_DOOR";
    this->showReaderActionProgress(accessOnly ? FirmwareI18n::Message::OpeningDoor : FirmwareI18n::Message::UnlockingDoor);
    this->beginActionPause();
    this->api.unlockDoor(this->selectedResourceId);
    break;
  }
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_UNLATCH_DOOR:
    this->pendingUiAction = "UNLATCH_DOOR";
    this->showReaderActionProgress(FirmwareI18n::Message::ReleasingDoorLatch);
    this->beginActionPause();
    this->api.unlatchDoor(this->selectedResourceId);
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_FLOW_BUTTON:
    this->pendingUiAction = "TRIGGER_FLOW_BUTTON";
    this->showReaderActionProgress(FirmwareI18n::Message::RunningAction);
    this->beginActionPause();
    this->api.triggerFlowButton(this->selectedResourceId, evt.flowButtonId);
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_REPORT_PROBLEM:
    this->openProblemReport();
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_DOCUMENTATION:
    this->documentation.open(this->selectedResourceId);
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_REQUEST_INTRODUCTION:
    this->introduction.openRequest(this->selectedResourceId);
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_LOGOUT:
    this->logoutReader();
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_BACK:
    this->resourceIsSelected = false;
    this->selectedResourceId = 0;
    this->returnToListAfterAction = false;
    this->clearSelectedProject();
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_SWITCH_PROJECT:
    this->openProjectSwitch();
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_MANAGE:
    this->openManage();
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_SHOW_REASON:
    this->openMaintenanceReasonText();
    break;
  case ResourceDetailsScreen::BUTTON_CLICK_TYPE_CLEAR_FAULT:
    this->openClearFault(evt.usageId);
    break;
  }
}

void Application::restartResourceSelectionTimeout() {
  uint32_t now = millis();
  this->timeOfResourceSelectionMs = now;
}

void Application::beginActionPause() {
  this->actionInProgressCount++;
  if (this->actionInProgressCount == 1) {
    this->pauseStartMs = millis();
    // Freeze the UI indicator
    Display::resourceDetailsScreen.setSessionTimeoutPaused(true);
    Display::resourceListScreen.setSessionTimeoutPaused(true);
    ManagePage::setPaused(true);
  }
}

void Application::endActionPause() {
  if (this->actionInProgressCount == 0) {
    return;
  }
  this->actionInProgressCount--;
  if (this->actionInProgressCount == 0) {
    uint32_t now = millis();
    uint32_t delta = now - this->pauseStartMs;
    this->accumulatedPauseMs += delta;
    // Extend the UI deadline by the same delta and unfreeze
    Display::resourceDetailsScreen.extendSessionTimeoutBy(delta);
    Display::resourceListScreen.extendSessionTimeoutBy(delta);
    ManagePage::extendDeadline(delta);
    Display::resourceDetailsScreen.setSessionTimeoutPaused(false);
    Display::resourceListScreen.setSessionTimeoutPaused(false);
    ManagePage::setPaused(false);
  }
}


void Application::openTopUp(bool keepAmount) {
  // A late balance error for a session that already ended has nobody to top up.
  if (!this->unlocked || this->state == APPLICATION_STATE_TOP_UP) return;
  if (!keepAmount) Display::topUpScreen.reset();
  Display::topUpScreen.setCallbacks(
      [this](uint32_t amountCents) {
        if (this->state != APPLICATION_STATE_TOP_UP || !this->unlocked) return;
        this->leaveTopUp();
        this->api.requestBillingTopup(amountCents);
        this->topUpPending = true;
        this->showStatus(StatusScreen::info(FirmwareI18n::Message::TopUpStarted, FirmwareI18n::Message::PleaseContinueAtThePaymentTerminal));
      },
      [this]() { this->leaveTopUp(); });
  this->state = APPLICATION_STATE_TOP_UP;
  Display::transitionToScreen(&Display::topUpScreen);
}

void Application::leaveTopUp() {
  if (this->state != APPLICATION_STATE_TOP_UP) return;
  if (this->resourceIsSelected) {
    this->state = APPLICATION_STATE_UNLOCKED;
    Display::transitionToScreen(&Display::resourceDetailsScreen);
  } else {
    this->state = APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED;
    Display::resourceListScreen.setAuthenticatedUser(this->cardAuthenticationData.username, this->cardAuthenticationData.displayName);
    Display::transitionToScreen(&Display::resourceListScreen);
  }
}

// Back from the form screen: to the details it was raised over, or to the list when the action
// was started there (the selection is already cleared then).
void Application::leaveForms() {
  Display::formsScreen.resetForm();
  this->formPageSubmitPending = false;
  if (!Display::isActive(&Display::formsScreen)) return;
  if (this->resourceIsSelected) {
    Display::returnFromTransient();
    return;
  }
  this->state = this->unlocked ? APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED : APPLICATION_STATE_RESOURCE_LIST;
  Display::resourceListScreen.setAuthenticatedUser(this->unlocked ? this->cardAuthenticationData.username : "",
                                                         this->unlocked ? this->cardAuthenticationData.displayName : "");
  Display::transitionToScreen(&Display::resourceListScreen);
}

bool Application::needsDurationEstimate(uint32_t resourceId, uint32_t &maxMinutes) const {
  for (uint16_t i = 0; i < this->resourceList.count; ++i) {
    const auto &resource = this->resourceList.items[i];
    if (resource.id != resourceId) continue;
    maxMinutes = resource.maxSessionDurationMinutes;
    return resource.type == 0 && resource.requireSessionDurationEstimate;
  }
  return false;
}

void Application::openDurationInput(uint32_t maxMinutes) {
  Display::durationInputScreen.configure(
      this->resourceNameOf(this->selectedResourceId), maxMinutes,
      [this](uint32_t minutes) {
        // Back to the screen the start came from, then the interrupted start runs with the estimate.
        Display::returnFromTransient();
        if (!this->durationStartPending) return;
        this->durationStartPending = false;
        this->pendingActionEstimateMinutes = minutes;
        this->durationEstimateChosen = true;
        this->handleResourceDetailsButtonClick({&Display::resourceDetailsScreen, ResourceDetailsScreen::BUTTON_CLICK_TYPE_START_SESSION, {}});
      },
      [this]() {
        this->durationStartPending = false;
        this->durationEstimateChosen = false;
        this->pendingActionEstimateMinutes = 0;
        this->returnToListAfterAction = false;
        Display::returnFromTransient();
      });
  Display::transitionToScreen(&Display::durationInputScreen);
}

// usageId 0 extends the card holder's own session; otherwise the other person's session the details offer to stop
// (the server checks the rule of ending a session).
void Application::openExtendScreen(uint32_t usageId) {
  this->extendUsageId = usageId;
  for (uint16_t i = 0; i < this->resourceList.count; ++i) {
    const auto &resource = this->resourceList.items[i];
    if (resource.id != this->selectedResourceId || !this->extendTargets(resource)) continue;
    Display::extendSessionScreen.configure(
        resource, [this](uint32_t minutes, bool toMax) { this->handleExtend(minutes, toMax); },
        []() { Display::returnFromTransient(); }, usageId != 0 ? resource.activeUserDisplayName : "");
    Display::transitionToScreen(&Display::extendSessionScreen);
    return;
  }
}

bool Application::extendTargets(const API::ResourceBrief &resource) const {
  if (!resource.hasAutoEnd || !resource.hasActiveUsage) return false;
  return this->extendUsageId == 0 ? resource.hasOwnUsage
                                  : !resource.hasOwnUsage && resource.activeUsageId == this->extendUsageId;
}

void Application::handleExtend(uint32_t minutes, bool toMax) {
  if (!this->unlocked || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) return;
  // The request is answered on the details, where the progress shows and the refreshed deadline appears.
  Display::returnFromTransient();
  this->pendingUiAction = "EXTEND_RESOURCE_USAGE_SESSION";
  this->pendingUiResourceId = this->selectedResourceId;
  this->pendingUiStartedAt = millis();
  Display::resourceDetailsScreen.forgetLastAction();
  this->showReaderActionProgress(FirmwareI18n::Message::ExtendingSession);
  this->beginActionPause();
  this->hasPendingFormRequest = false;
  this->formFlowSubmitted = false;
  this->api.extendResourceUsageSession(this->selectedResourceId, this->extendUsageId, minutes, toMax);
}

#endif
