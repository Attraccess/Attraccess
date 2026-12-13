#include "application.hpp"
#include "../platform.hpp"
#include "lite_door_tap.hpp"
#include "../api/conversion/conversion_ui.hpp"

void Application::processState() {
#ifdef HAS_LVGL_DISPLAY
  this->tickPluginScreen();
#endif
  // The "Secure this reader" conversion (ATT-1208) owns NFC and the screen while it runs, like an OTA update.
  const ConversionUi::Phase conversionPhase = ConversionUi::phase();
  if (conversionPhase != ConversionUi::Phase::None) {
    if (!this->conversionNfcSuspended) {
      this->conversionNfcSuspended = true;
      this->nfc.suspend();
#ifdef HAS_LVGL_DISPLAY
      this->massIntroduction.preempt(millis());
#endif
    }
#ifdef HAS_LVGL_DISPLAY
    if (Display::activeScreenName() != Display::secureConversionScreen.getName())
      Display::transitionToScreen(&Display::secureConversionScreen);
    Display::secureConversionScreen.show(conversionPhase, ConversionUi::percent());
#endif
    this->state = APPLICATION_STATE_FIRMWARE_UPDATE;
    return;
  }
  // OTA owns the UI even across disconnects and late card-flow callbacks.
  // Do not run sticky enrollment/reset workflows against suspended NFC.
  if (this->firmwareUpdateActive) {
#ifdef HAS_LVGL_DISPLAY
    this->massIntroduction.preempt(millis());
    if (this->state != APPLICATION_STATE_FIRMWARE_UPDATE)
      Display::transitionToScreen(&Display::firmwareUpdateScreen);
    Display::firmwareUpdateScreen.setProgress(this->firmwareUpdateProgressPct);
    Display::firmwareUpdateScreen.setAvailableVersion(this->availableFirmwareVersion);
#endif
    this->state = APPLICATION_STATE_FIRMWARE_UPDATE;
#ifdef HAS_WS2812_LED
    this->updateLedState();
#endif
    return;
  }
#ifdef HAS_WS2812_LED
  this->updateLedState();
#endif

  if (processConfigurationState()) return;
  if (processConnectionState()) return;
#ifdef HAS_LVGL_DISPLAY
  this->tickStopWarnings();
#endif
  if (processCardFlowState()) return;
  if (processAuthenticationState()) return;
  renderResourceState();
}

bool Application::processConfigurationState()
{
#ifdef DEMO_MODE
  // In demo mode, handle a pending card scan for the settings screen.
  if (this->demoPendingScanReady) {
    this->demoPendingScanReady = false;
    this->nfc.disableCardDetection();
    Display::demoSettingsScreen.onCardScanned(this->demoScanUid);
    this->demoScanUid.clear();
    return true;
  }
  // In demo mode the settings screen is always accessible and connection
  // config / PIN prompts are suppressed.
  if (this->state == APPLICATION_STATE_CONFIGURATION_REQUIRED) {
    return true;
  }
#else
  AttraccessApiConfig attraccessApiConfig = Settings::getAttraccessApiConfig();
  bool connectionIsConfigured = !attraccessApiConfig.hostname.empty() &&
                                attraccessApiConfig.hostname != "" &&
                                attraccessApiConfig.port > 0;

    if (!connectionIsConfigured)
    {
        if (this->state != APPLICATION_STATE_CONFIGURATION_REQUIRED)
        {
            this->logger.debug("Connection not configured, showing config screen");
            this->state = APPLICATION_STATE_CONFIGURATION_REQUIRED;

#ifdef HAS_LVGL_DISPLAY
      Display::connectionConfigurationScreen.disablePinLock();
      Display::transitionToScreen(&Display::connectionConfigurationScreen);
#endif
    }

    return true;
  }

    if (this->state == APPLICATION_STATE_CONFIGURATION_REQUIRED)
    {
        if (this->settingsOpenedByUser) return true;
        // Configured over USB or the Bluetooth setup while "not configured" showed: connect now.
        this->state = APPLICATION_STATE_INIT;
#ifdef HAS_LVGL_DISPLAY
        Display::transitionToScreen(&Display::initScreen);
#endif
    }
#endif // DEMO_MODE

#ifdef HAS_LVGL_DISPLAY
  if (!this->bootDone &&
      millis() - this->bootTime > APPLICATION_BOOT_SCREEN_DURATION) {
    this->logger.debug("Boot screen duration reached, hiding boot screen");
    this->bootDone = true;
  }

  if (!this->bootDone) {
    return true;
  }

#ifndef DEMO_MODE
  bool pinIsSet = Settings::getDeviceConfig().passCode != "0000";
  if (!pinIsSet) {
    if (this->state == APPLICATION_STATE_PIN_NOT_SET) {
      return true;
    }

    this->logger.debug("PIN is not set, showing pin screen");
    this->state = APPLICATION_STATE_PIN_NOT_SET;

    Display::transitionToScreen(&Display::setPinScreen);
    return true;
  }
#endif // !DEMO_MODE
#endif // HAS_LVGL_DISPLAY

  return false;
}

bool Application::processConnectionState()
{
  State::ApiState apiState = State::getApiState();
  State::NetworkState networkState = State::getNetworkState();
  State::WebsocketState websocketState = State::getWebsocketState();
  if (!apiState.authenticated ||
      (!networkState.ethernet_connected && !networkState.wifi_connected) ||
      !websocketState.connected) {
    // The server's commands for an open card conversation can no longer arrive, and a late one
    // after the reconnect belongs to a session the server already dropped: close it now instead of
    // keeping the card (and presence probing) blocked until the relay's own timeout.
    this->cardRelay.cancel();
#ifdef HAS_LVGL_DISPLAY
    this->resetSessionOnDisconnect();
    // Drop any pending/active enrollment. The trigger is set asynchronously by
    // the websocket task; if a disconnect races it, a stale trigger would
    // relaunch a dead enrollment screen on reconnect (server session is gone),
    // looping USER_NOT_SET errors until timeout. Clear it here, before the
    // INIT early-return below.
    if (this->externalState == EXTERNAL_STATE_ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO ||
        this->enrollPhase != ENROLL_PHASE_NONE) {
      this->externalState = EXTERNAL_STATE_NONE;
      this->enrollPhase = ENROLL_PHASE_NONE;
    }
    // Same rationale for a pending/active reset: a stale trigger would relaunch
    // a dead reset screen on reconnect (the server session is gone).
    if (this->externalState == EXTERNAL_STATE_RESET_NFC_CARD ||
        this->resetPhase != RESET_PHASE_NONE) {
      this->externalState = EXTERNAL_STATE_NONE;
      this->resetPhase = RESET_PHASE_NONE;
    }
    this->supervision.onDisconnect();
    this->massIntroduction.onDisconnect();
    this->resourcePictures.onDisconnect();
#endif
    // A reader without credentials shows the code (screen) or pattern (ring) an admin approves.
    const State::EnrollmentState enrollment = State::getEnrollmentState();
    if (enrollment.pending || enrollment.pairingRemoved) {
      if (this->state != APPLICATION_STATE_PENDING_APPROVAL) {
        this->logger.debug("Waiting for pairing approval");
        this->state = APPLICATION_STATE_PENDING_APPROVAL;
#ifdef HAS_LVGL_DISPLAY
        Display::transitionToScreen(&Display::pendingApprovalScreen);
#endif
      }
      return true;
    }

#ifdef HAS_LVGL_DISPLAY
        // The network status shows the drop to whoever watches it; the init screen follows
        // once it is closed.
        if (Display::isActive(&Display::networkStatusScreen))
        {
            return true;
        }
#endif

        if (this->state == APPLICATION_STATE_INIT)
        {
            return true;
        }

        // User intentionally opened settings from the init screen — don't force back to init.
        if (this->state == APPLICATION_STATE_CONFIGURATION_REQUIRED)
        {
            return true;
        }

    this->logger.debug(
        "API state is not authenticated, network state is not connected, "
        "websocket state is not connected, showing init screen");
    this->state = APPLICATION_STATE_INIT;

#ifdef HAS_LVGL_DISPLAY
    Display::transitionToScreen(&Display::initScreen);
#endif
    return true;
  }

  return false;
}

bool Application::processCardFlowState()
{
#ifdef HAS_LVGL_DISPLAY
  if (this->sessionSummaryActive) {
    // Late card-auth replies cannot interrupt a member's completed stop.
    if (this->externalState == EXTERNAL_STATE_AUTHENTICATE_CARD)
      this->externalState = EXTERNAL_STATE_NONE;
    if (this->externalState != EXTERNAL_STATE_NONE) {
      const auto interrupt = this->externalState;
      this->sessionSummaryReturnsToPage = false;
      this->dismissSessionSummary();
      this->externalState = interrupt;
    } else {
      // The post-stop question holds the summary (auto-dismiss, touch, sign-out) until answered or expired.
      this->tickUiStep();
      if (!this->uiStepOpen && (this->sessionSummaryDismissRequested || (this->sessionSummaryVisible &&
          millis() - this->sessionSummaryShownAt >= Display::sessionSummaryScreen.displayDurationMs()))) this->dismissSessionSummary();
      else return true;
    }
  }
  // Enrollment is a sticky, self-contained sub-flow. Once started it owns the
  // screen until success, cancel or timeout — the generic routing below must
  // never run while enrolling, otherwise the enrollment screen gets stolen.
  if (this->externalState ==
          EXTERNAL_STATE_ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO &&
      this->state != APPLICATION_STATE_ENROLLMENT) {
    this->beginEnrollment();
    return true;
  }

  if (this->state == APPLICATION_STATE_ENROLLMENT) {
    this->processEnrollment();
    return true;
  }

  // Card reset is a sticky, self-contained sub-flow just like enrollment — it
  // owns the screen until success, cancel or timeout so the generic routing
  // below can never steal the reset screen.
  if (this->externalState == EXTERNAL_STATE_RESET_NFC_CARD &&
      this->state != APPLICATION_STATE_RESET) {
    this->beginReset();
    return true;
  }

  if (this->state == APPLICATION_STATE_RESET) {
    this->processReset();
    return true;
  }

  // The server can arm supervision without anyone tapping first (ATT-816): the requester picked this
  // reader in the web UI. Enrollment and reset return before this point, so the flag may sit unread
  // for as long as one of those runs — check it against the server's TTL rather than assuming the
  // request is still live, and tell the server when we cannot serve it.
  if (this->supervision.takePendingWebStart(
          millis(), this->state == APPLICATION_STATE_SUPERVISION ||
                         this->state == APPLICATION_STATE_MASS_INTRODUCTION ||
                         this->cardAuthenticationPending || this->unlocked ||
                         this->state == APPLICATION_STATE_AUTHENTICATE_CARD)) {
    this->state = APPLICATION_STATE_SUPERVISION;
    this->externalState = EXTERNAL_STATE_NONE;
    return true;
  }

  // Mass introduction is server-armed as well (ATT-1151). A signed-in user or another flow owns the
  // reader, so refuse at once: the server then detaches this reader instead of listing it as armed.
  // Somebody signed in who asked for it here (ATT-1568) is signed out first.
  const uint32_t massStartRequest = this->introduction.pendingMassStart();
  if (this->state != APPLICATION_STATE_MASS_INTRODUCTION && this->massIntroduction.startArrived(millis(), massStartRequest))
    this->logoutReader();
  if (this->state != APPLICATION_STATE_MASS_INTRODUCTION &&
      this->massIntroduction.takePendingStart(
          millis(), this->state == APPLICATION_STATE_SUPERVISION ||
                         this->cardAuthenticationPending || this->unlocked ||
                         this->state == APPLICATION_STATE_AUTHENTICATE_CARD,
          massStartRequest)) {
    this->state = APPLICATION_STATE_MASS_INTRODUCTION;
    this->externalState = EXTERNAL_STATE_NONE;
    return true;
  }

  // Two-card supervision is a sticky, self-contained sub-flow like enrollment/reset — it owns the
  // screen until success, cancel or timeout.
  if (this->state == APPLICATION_STATE_SUPERVISION) {
    SupervisionFlow::Outcome outcome = this->supervision.tick(millis());
    if (outcome != SupervisionFlow::Outcome::None) {
      // Cancelled or timed out while the server may still talk to the supervisor card: free it.
      if (outcome == SupervisionFlow::Outcome::ReturnToRouting) this->cardRelay.cancel();
      this->externalState = EXTERNAL_STATE_NONE;
      this->state = APPLICATION_STATE_INIT;
      const bool hadLogin = this->unlocked;
      this->unlocked = hadLogin || outcome == SupervisionFlow::Outcome::Unlock ||
                       outcome == SupervisionFlow::Outcome::UnlockAndStartSession;
      if (outcome == SupervisionFlow::Outcome::UnlockAndStartSession) {
        this->pendingUiStartedAt = millis();
        this->showReaderActionProgress(FirmwareI18n::Message::StartingUsage);
        if (this->actionInProgressCount == 0) this->beginActionPause();
        this->pendingActionType = PENDING_ACTION_START_SESSION;
        this->pendingActionResourceId = this->selectedResourceId;
        this->pendingActionProjectId = this->selectedProjectId;
        this->pendingActionIsTakeover = false;
        this->hasPendingFormRequest = false;
        this->api.startResourceUsageSession(this->selectedResourceId, this->selectedProjectId, false, nullptr, nullptr,
                                            this->pendingActionEstimateMinutes);
      } else if (hadLogin) {
        this->finishReaderAction(outcome == SupervisionFlow::Outcome::Unlock);
      }

    }
    return true;
  }

  // The scan screen is sticky like supervision: it owns the reader until the session ends, the
  // countdown runs out or someone presses cancel. Nobody is signed in, so routing starts fresh.
  if (this->state == APPLICATION_STATE_MASS_INTRODUCTION) {
    if (this->massIntroduction.tick(millis()) == MassIntroductionFlow::Outcome::ReturnToRouting) {
      this->cardRelay.cancel(); // the session ended mid-card: the server's commands stop reaching it
      this->externalState = EXTERNAL_STATE_NONE;
      this->state = APPLICATION_STATE_INIT;
    }
    return true;
  }
#endif

  return false;
}

bool Application::processAuthenticationState()
{
#ifndef HAS_LVGL_DISPLAY
  if (this->cardDetected && !this->cardRemoved) {
    unsigned long currentPresentationDurationMs =
        millis() - this->cardDetectionTimeMs;
    if (currentPresentationDurationMs > NFC_CARD_LONG_PRESENTATION_TIME_MS &&
        !this->cardPresentationWasLong) {
      if (liteLongTapCue(this->resourceIsDoor && this->resourceIsAccessOnlyDoor)) {
        this->beeper.indicateBeep();
#ifdef HAS_WS2812_LED
        this->led.triggerIndicate();
#endif
      }
      this->cardPresentationWasLong = true;
    }
  }
#endif

#ifdef HAS_LVGL_DISPLAY
  // This must run before the AUTHENTICATE_CARD early return (no server verdict
  // for the tapped card). Otherwise that wait would never expire.
  if (this->cardAuthenticationPending && millis() - this->cardAuthenticationStartedAt > 30000) {
    // The server may have verified the card meanwhile and sent that user's rows: end its login like a sign-out
    // before the lock screen may show plugin statuses again.
    this->endReaderLogin();
    this->finishCardAuthentication(false);
    this->beeper.errorBeep();
    this->showSignInFailed(FirmwareI18n::Message::PleaseTapTheNfcCardAgain);
  }
#endif

  // A late or duplicate card-auth response (double-tap on the lockscreen sends
  // two requests; the websocket task sets the trigger asynchronously) must not
  // hijack the state machine while the user is already unlocked. Otherwise
  // state flips to AUTHENTICATE_CARD with the resource-details screen still
  // shown and the early-return below wedges the UI: buttons are guarded on
  // state == UNLOCKED and the logout timeout is never evaluated (ATT-718).
  if (this->externalState == EXTERNAL_STATE_AUTHENTICATE_CARD &&
      this->unlocked) {
    this->logger.debug(
        "Dropping card-auth trigger while unlocked (stale/duplicate response)");
    this->externalState = EXTERNAL_STATE_NONE;
  }

  if (this->externalState == EXTERNAL_STATE_AUTHENTICATE_CARD) {
    if (this->state == APPLICATION_STATE_AUTHENTICATE_CARD) {
      return true;
    }

#ifdef HAS_LVGL_DISPLAY
    this->showCardHolderDetails();
#endif

    this->state = APPLICATION_STATE_AUTHENTICATE_CARD;

#ifdef HAS_LVGL_DISPLAY
    this->nfc.enableCardDetection();
#endif
    // The server already verified the card through the relay, so there is nothing left to do with
    // the card itself: show the outcome right away.
    this->processCardAuthenticationData();
    return true;
  }

  return false;
}

void Application::renderResourceState()
{
#ifdef HAS_LVGL_DISPLAY
  uint32_t now = millis();
  this->tickUiStep();
  this->tickManage();
  // An open plugin step is exempt from the watchdog like a pending form request: the user is deciding.
  if (!this->pendingUiAction.empty() && !this->hasPendingFormRequest && !this->uiStepOpen &&
      now - this->pendingUiStartedAt > 60000) {
    const uint32_t resourceId = this->pendingUiResourceId;
    const bool returnToList = this->returnToListAfterAction;
    this->finishReaderAction(false);
    this->handleFormsCancel();
    this->showActionFailure(resourceId, "ACTION_NOT_CONFIRMED", FirmwareI18n::Message::ActionNotConfirmed, returnToList);
  }
  // Finishing an action starts a new refresh timer; do not subtract its newer
  // timestamp from the earlier sample and wrap the unsigned elapsed duration.
  now = millis();
  if (this->waitingForResourceRefresh && now - this->pendingUiStartedAt > 30000) {
    this->logoutReader();
    // The message first; leaving it (or tapping a card) routes to the signed-out screen.
    this->beeper.errorBeep();
    StatusScreen::Config config = StatusScreen::warning(FirmwareI18n::Message::StatusUnavailable, FirmwareI18n::Message::SignInAgainToLoadTheCurrentResourceStatus);
    config.purpose = StatusScreen::Purpose::StatusUnavailable;
    this->showStatus(std::move(config), true);
  }
  this->resourcePictures.tick(now);
  if (this->unlocked) this->tickReaderFlows(now);
  if (this->unlocked) {
    now = millis(); // a flow may have restarted the countdown
    uint32_t effectivePause = this->accumulatedPauseMs;
    if (this->actionInProgressCount > 0) effectivePause += now - this->pauseStartMs;
    uint32_t elapsed = now - this->timeOfUnlockedMs;
    elapsed = elapsed > effectivePause ? elapsed - effectivePause : 0;
    const uint32_t timeout = this->sessionTimeoutMs();
    if (elapsed > timeout) {
      this->dismissPluginScreen(ui::ScreenDismiss::Timeout);
      this->logoutReader();
    } else {
      this->documentation.onSignOutIn(timeout - elapsed);
    }
  }
  if (this->selectedResourceChanged) {
    this->updateSelectedResourceDetails();
    this->selectedResourceChanged = false;
  }
  if (this->projectsOfUserResponseUpdated && this->unlocked) {
    Display::projectSelectScreen.setProjects(this->projectsOfUserResponse);
    Display::resourceDetailsScreen.setSelectedProject(this->selectedProjectId, this->selectedProjectName.c_str());
    this->projectsOfUserResponseUpdated = false;
  }
  const bool listChanged = this->resourceListUpdated;
  if (this->resourceListUpdated) {
    Display::resourceListScreen.setResourceList(this->resourceList);
    this->resourceListUpdated = false;
  }
  if (this->unlocked) this->openWarnedResource();
  if (this->resourceCount == 0) {
    if (this->state != APPLICATION_STATE_NO_RESOURCES) {
      this->logoutReader();
      this->state = APPLICATION_STATE_NO_RESOURCES;
      Display::transitionToScreen(&Display::noResourcesScreen);
    }
    return;
  }
  if (this->showStopWarning(listChanged)) return;
  // A status screen the application raised holds its place until the state it was raised in
  // changes (logout, timeout, ...). The session timeout above keeps running meanwhile.
  if (this->statusHeld && !Display::transientActive()) this->statusHeld = false;
  if (this->statusHeld && this->routingKey() == this->statusHoldKey) return;
  // The top-up screen and a plugin screen own the reader while someone is signed in.
  if ((this->state == APPLICATION_STATE_TOP_UP || this->state == APPLICATION_STATE_PLUGIN_SCREEN) && this->unlocked) return;
  // A status screen left without a screen to return to: show what the state dictates.
  const bool reroute = this->rerouteRequested;
  this->rerouteRequested = false;
  // The pages about other sessions stay until Back; the one of a shared machine goes with its resource.
  SessionPage *page = this->unlocked ? this->activeSessionPage() : nullptr;
  if (page && (this->state == APPLICATION_STATE_SESSIONS_ELSEWHERE || this->resourceIsSelected)) {
    if (reroute) Display::transitionToScreen(page);
    return;
  }
  if (!this->resourceIsSelected) {
    Display::resourceListScreen.setAuthenticatedUser(this->unlocked ? this->cardAuthenticationData.username : "", this->unlocked ? this->cardAuthenticationData.displayName : "");
    const auto target = this->unlocked ? APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED : APPLICATION_STATE_RESOURCE_LIST;
    if (this->state != target || reroute) {
      this->state = target;
      Display::transitionToScreen(&Display::resourceListScreen);
      if (!this->unlocked && !this->cardAuthenticationPending) this->nfc.enableCardDetection();
    }
    return;
  }
  if (!this->unlocked) {
    if (this->state == APPLICATION_STATE_LOCKED && !reroute) {
      if (!this->cardAuthenticationPending && now - this->timeOfResourceSelectionMs > this->RESOURCE_SELECTION_TIMEOUT_MS) {
        this->resourceIsSelected = false;
        this->selectedResourceId = 0;
      }
      return;
    }
    this->state = APPLICATION_STATE_LOCKED;
    Display::transitionToScreen(&Display::lockscreen, [this] { this->nfc.enableCardDetection(); });
    return;
  }
  if (this->state != APPLICATION_STATE_UNLOCKED || reroute) {
    this->state = APPLICATION_STATE_UNLOCKED;
    Display::transitionToScreen(&Display::resourceDetailsScreen);
  }
#else

  if (this->sessionEndNotifyAtMs != 0 && static_cast<int32_t>(millis() - this->sessionEndNotifyAtMs) >= 0) {
    this->sessionEndNotifyAtMs = 0;
    this->api.sendReaderSessionEnded();
  }

#ifdef HAS_WS2812_LED
  // Card-confirm window over: nothing starts (fail closed).
  if (this->liteStep.expired(millis())) this->closeLiteStep();
#endif
  // Process unlocked card actions for non-display mode
  if (this->state == APPLICATION_STATE_AUTHENTICATE_CARD) {
    if (!this->cardDetected) {
      return;
    }

    if (!this->unlocked) {
      return;
    }

    if (!this->cardRemoved) {
      return;
    }

    this->logger.debug("Card detected and removed and unlocked, processing");

    // Reset state flags before triggering action
    this->unlocked = false;
    this->cardDetected = false;
    this->cardRemoved = false;

    if (this->resourceIsDoor) {
      if (liteDoorAction(this->resourceIsAccessOnlyDoor, this->cardPresentationWasLong) == LiteDoorAction::Lock) {
        this->api.lockDoor(this->selectedResourceId);
      } else {
        this->api.unlockDoor(this->selectedResourceId);
      }
    } else {
      // Parallel sessions (ATT-1189): a short tap starts the card holder's own session, a long tap
      // ends only their own (no usageId, never someone else's). A full machine or an existing own
      // session comes back as a server error, which the generic error callback signals with the
      // error beep.
      if (this->cardPresentationWasLong) {
#ifdef HAS_WS2812_LED
        this->closeLiteStep(); // a long hold ends things, it never confirms
#endif
        this->api.stopResourceUsageSession(this->selectedResourceId);
      } else {
#ifdef HAS_WS2812_LED
        // Second short tap of the same user while the confirm window runs: start with the step id.
        // Another user's tap never confirms it; the step is dropped and that user starts normally.
        const std::string stepId = this->liteStep.takeForTap(this->cardAuthenticationData.username, millis());
        this->led.endConfirmWait();
        this->api.startResourceUsageSession(this->selectedResourceId, 0, false, stepId.empty() ? nullptr : stepId.c_str());
#else
        this->api.startResourceUsageSession(this->selectedResourceId);
#endif
      }
    }

    // The card action is done: the server forgets the user once the action request is behind it.
    this->sessionEndNotifyAtMs = millis() + 1500;

    // Reset state back to waiting for card
    this->state = APPLICATION_STATE_WAIT_FOR_CARD;
    this->nfc.enableCardDetection();
    return;
  }

  if (this->state != APPLICATION_STATE_WAIT_FOR_CARD) {
    this->logger.debug("Waiting for card detection");
    this->state = APPLICATION_STATE_WAIT_FOR_CARD;
    this->nfc.enableCardDetection();
    return;
  }
#endif
}
