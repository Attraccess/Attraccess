// What the reader shows when something did not work or is done: status screens over the
// current screen, errors in place on the button that started an action, and which server
// errors get any UI at all.
// FEATURE: application-session

#include "application.hpp"
#include "../api/ota/ota_events.hpp"

#ifdef HAS_LVGL_DISPLAY
Application::RoutingKey Application::routingKey() const {
  return {this->state, this->unlocked, this->resourceIsSelected, this->selectedResourceId};
}

void Application::showStatus(StatusScreen::Config config, bool resumeRouting, std::function<void()> next) {
  config.onDismiss = [this, resumeRouting, next = std::move(next)] {
    this->statusHeld = false;
    if (next) return next();
    if (resumeRouting || !Display::returnFromTransient()) this->rerouteRequested = true;
  };
  this->statusHeld = true;
  this->statusHoldKey = this->routingKey();
  Display::showStatus(std::move(config));
}

bool Application::dismissSignedOutStatus() {
  if (!this->statusHeld || this->unlocked || !Display::isActive(&Display::statusScreen)) return false;
  const auto purpose = Display::statusScreen.purpose();
  const IScreen *origin = Display::transientOrigin();
  // "Sign-in failed" only over the screens a card signs in from; "status unavailable" follows a
  // logout, so its origin is a signed-in screen that must not come back.
  const bool signInOrigin = origin == &Display::lockscreen || origin == &Display::resourceListScreen;
  if (!(purpose == StatusScreen::Purpose::SignInFailed && signInOrigin) && purpose != StatusScreen::Purpose::StatusUnavailable)
    return false;
  this->statusHeld = false;
  this->state = this->resourceIsSelected ? APPLICATION_STATE_LOCKED : APPLICATION_STATE_RESOURCE_LIST;
  Display::resourceListScreen.setAuthenticatedUser("");
  Display::transitionToScreen(this->resourceIsSelected ? static_cast<IScreen *>(&Display::lockscreen) : &Display::resourceListScreen);
  return true;
}

std::string Application::resourceNameOf(uint32_t resourceId) const {
  for (uint16_t i = 0; i < this->resourceList.count; ++i)
    if (this->resourceList.items[i].id == resourceId) return this->resourceList.items[i].name;
  for (const auto &session : this->resourceList.sessionsElsewhere)
    if (session.resourceId == resourceId) return session.resourceName;
  return std::string();
}

void Application::showActionFailure(uint32_t resourceId, const std::string &errorCode, const FirmwareI18n::Text &preferred,
                                    bool returnToList) {
  if (this->reportSessionPageFailure(errorCode, false)) return;
  // The raw server error is for the log; the screen only shows text the reader can localize.
  this->logger.errorf("Action failed: %s", errorCode.c_str());
  this->beeper.errorBeep();
  // An action started from the list (its form may have opened the details) fails on its row.
  if (returnToList && !this->resourceIsSelected && Display::isActive(&Display::resourceDetailsScreen)) {
    this->state = APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED;
    Display::resourceListScreen.setAuthenticatedUser(this->cardAuthenticationData.username, this->cardAuthenticationData.displayName);
    Display::transitionToScreen(&Display::resourceListScreen);
  }
  FirmwareI18n::Text text = preferred.empty() ? FirmwareI18n::knownReaderError(errorCode) : preferred;
  if (text.empty()) text = FirmwareI18n::Message::ActionFailedTapToRetry;
  const auto showFullScreen = [this, errorCode] {
    const FirmwareI18n::Text known = FirmwareI18n::knownReaderError(errorCode);
    this->showStatus(StatusScreen::generic(known.empty() ? FirmwareI18n::Text(FirmwareI18n::Message::PleaseTryAgain) : known, errorCode));
  };
  bool shown = false;
  if (Display::isActive(&Display::resourceDetailsScreen)) {
    shown = Display::resourceDetailsScreen.showActionError(text, [this, showFullScreen] {
      // A sign-out or a lost connection also lifts the overlay: nobody is left to read the reason then.
      if (this->unlocked && !this->waitingForResourceRefresh) showFullScreen();
    });
  } else if (Display::isActive(&Display::resourceListScreen)) {
    shown = Display::resourceListScreen.showActionError(resourceId, text);
  } else if (this->state == APPLICATION_STATE_OTHER_SESSIONS) {
    // Its buttons are too narrow for a reason; the page has a line for it.
    Display::otherSessionsScreen.showNotice(text);
    shown = true;
  } else if (SessionPage *page = this->activeSessionPage()) {
    if (errorCode == "MachineBusyError" || errorCode == "SESSION_CHANGE_IN_PROGRESS") text = FirmwareI18n::Message::MachineIsBusy;
    shown = page->showActionError(text);
  }
  if (!shown) showFullScreen();
}

void Application::reportActionFailure(const API::ActionResult &result, uint32_t resourceId, bool returnToList,
                                      bool stopCarriedReason) {
  if (this->activeSessionPage() && this->reportSessionPageFailure(result.error, stopCarriedReason)) return;
  if (result.type == "STOP_RESOURCE_USAGE_SESSION" && result.error == "SESSION_ALREADY_ENDED") {
    // The session of the tap is gone and nothing was ended; the refreshed list shows what runs now (ATT-1450).
    this->logger.errorf("Action failed: %s", result.error.c_str());
    this->showSessionAlreadyEnded(stopCarriedReason, returnToList);
  } else if (result.type == "STOP_RESOURCE_USAGE_SESSION" && result.error == "SESSION_NOT_ACTIVE") {
    // The named session no longer runs, so the resent row takes its button away and an in-place error would vanish
    // unseen (ATT-1459). Nothing to retry: the reason gets a screen of its own.
    this->logger.errorf("Action failed: %s", result.error.c_str());
    this->beeper.errorBeep();
    this->showStatus(StatusScreen::warning(stopCarriedReason ? FirmwareI18n::Message::ReportNotSent
                                                             : FirmwareI18n::Message::NothingEnded,
                                           FirmwareI18n::Message::ErrorSessionNotActive),
                     returnToList);
  } else if (result.error == "INSUFFICIENT_BALANCE") {
    this->beeper.errorBeep();
    this->showInsufficientBalance(result.sumUpEnabled, returnToList);
  } else if (result.type == "SWITCH_SESSION_PROJECT" &&
             (result.error == "NoOwnActiveSessionError" || result.error == "PROJECT_SWITCH_SESSION_CHANGED")) {
    // The session the switch meant is gone or was changed elsewhere, and its button goes with the refreshed row, which
    // may come before or after this answer. There is nothing to retry, so the reason gets a screen of its own in both
    // orders.
    this->logger.errorf("Action failed: %s", result.error.c_str());
    this->showProjectNotChanged(result.error == "NoOwnActiveSessionError" ? FirmwareI18n::Message::ErrorSwitchSessionGone
                                                                          : FirmwareI18n::Message::ErrorSwitchSessionChanged,
                                returnToList);
  } else if (result.error == "START_DEVICE_FAILED") {
    this->logger.errorf("Action failed: %s", result.error.c_str());
    this->showStartFailure(result.failure, returnToList);
  } else if (result.error == "START_BLOCKED" && !result.blockTitle.empty()) {
    // A plugin refused the start: its own words, and only those, as a full-screen warning.
    this->beeper.errorBeep();
    this->showStatus(StatusScreen::warning(
                         FirmwareI18n::Text::literal(result.blockTitle) /* i18n-data: Plugin block reason title, localized by the plugin. */,
                         FirmwareI18n::Text::literal(result.blockBody) /* i18n-data: Plugin block reason body, localized by the plugin. */),
                     returnToList);
  } else if (result.type == "CREATE_MAINTENANCE_REQUEST" &&
             (result.error == "RESOURCE_NOT_FOUND" || result.error == "MAINTENANCE_NOT_LICENSED")) {
    // The card holder cannot report here any more, so the refresh that follows takes the button away: an error on it
    // would vanish unseen.
    this->logger.errorf("Action failed: %s", result.error.c_str());
    this->beeper.errorBeep();
    this->showStatus(StatusScreen::warning(FirmwareI18n::Message::ReportNotSent, FirmwareI18n::Message::ReportNoLongerAllowed),
                     returnToList);
  } else {
    this->showActionFailure(resourceId, result.error,
                            result.type == "CREATE_MAINTENANCE_REQUEST"
                                ? FirmwareI18n::Text(FirmwareI18n::Message::ReportNotSent)
                                : FirmwareI18n::Text(),
                            returnToList);
  }
}

// The server refuses a usage form's fields or page with START_RESOURCE_USAGE_SESSION {"error"} and
// no request id, for start and stop forms alike (the forms handler's resource-action guard).
void Application::handleFormFlowError(const API::ActionResult &result) {
  this->logger.errorf("Usage form refused: %s", result.error.c_str());
  // A session elsewhere that has ended takes its form along: no retry can send it.
  const bool endedElsewhere = this->state == APPLICATION_STATE_SESSIONS_ELSEWHERE && result.error == "RESOURCE_NOT_ASSOCIATED_WITH_READER";
  if (this->formPageSubmitPending && !endedElsewhere && Display::isActive(&Display::formsScreen)) {
    // The page could not be taken: stay on the form, in place on Next/Submit.
    this->formPageSubmitPending = false;
    this->beeper.errorBeep();
    const FirmwareI18n::Text known = FirmwareI18n::knownReaderError(result.error);
    Display::formsScreen.showSubmitError(known.empty() ? FirmwareI18n::Text(FirmwareI18n::Message::ActionFailedTapToRetry) : known);
    return;
  }
  // The fields could not be loaded: the form closes and the button that opened it says why.
  const uint32_t resourceId = this->pendingUiResourceId;
  const bool returnToList = this->returnToListAfterAction;
  const bool stopCarriedReason = !this->pendingActionMaintenanceReason.empty();
  this->handleFormsCancel();
  this->reportActionFailure(result, resourceId, returnToList, stopCarriedReason);
}

void Application::showSignInFailed(const FirmwareI18n::Text &message) {
  StatusScreen::Config config = StatusScreen::error(FirmwareI18n::Message::SignInFailed, message);
  config.purpose = StatusScreen::Purpose::SignInFailed;
  this->showStatus(std::move(config));
}

void Application::handleReaderError(const std::string &eventType, const std::string &code) {
  const FirmwareI18n::Text known = FirmwareI18n::knownReaderError(code);
  const FirmwareI18n::Text retry = known.empty() ? FirmwareI18n::Text(FirmwareI18n::Message::ActionFailedTapToRetry) : known;
  if (eventType == "CARD_AUTHENTICATION_DATA") {
    // Only a sign-in in progress is answered on screen; anything else is stale.
    const bool signingIn = !this->unlocked && (this->cardAuthenticationPending || this->state == APPLICATION_STATE_LOCKED ||
                                               this->state == APPLICATION_STATE_RESOURCE_LIST);
    if (this->cardAuthenticationPending) this->finishCardAuthentication(false);
    if (!signingIn) return;
    this->refusedCardGuard.recordVerdict(code, millis()); // a card verdict silences that card
    this->beeper.errorBeep();
    this->nfc.enableCardDetection();
    // Unknown, inactive and unverifiable cards get one answer (as a wrong-key card did on firmware
    // 1.x), so a copied UID does not reveal whether it belongs to a member. Other reasons (busy,
    // card pulled, update needed, ...) are the reader's to fix and are named.
    const bool rejectedCard = code == "CARD_AUTHENTICATION_FAILED" || code == "CARD_NOT_FOUND" || code == "CARD_NOT_ACTIVE";
    this->showSignInFailed(rejectedCard ? FirmwareI18n::Text(FirmwareI18n::Message::PleaseTapAValidNfcCard)
                                        : FirmwareI18n::readerError(code));
  } else if (eventType == "BILLING_REQUEST_TOPUP") {
    // The top-up request was refused: back to the amount, with the reason on "Top up". Only for
    // the request this reader is waiting on, and never over another flow.
    if (!this->topUpPending) return;
    this->topUpPending = false;
    const bool elsewhere = this->hasPendingFormRequest || Display::isActive(&Display::formsScreen) ||
                           Display::isActive(&Display::projectSelectScreen) || Display::isActive(&Display::confirmScreen) ||
                           (this->state != APPLICATION_STATE_UNLOCKED && this->state != APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED &&
                            this->state != APPLICATION_STATE_TOP_UP);
    if (!this->unlocked || elsewhere) return;
    this->beeper.errorBeep();
    this->openTopUp(true);
    Display::topUpScreen.showError(retry);
  } else if (eventType == "PROJECTS_OF_USER") {
    this->beeper.errorBeep();
    Display::projectSelectScreen.showLoadError();
  } else if (eventType.rfind("ENROLL_NEW_CARD", 0) == 0) {
    if (Display::isActive(&Display::enrollmentScreen)) {
      this->beeper.errorBeep();
      Display::enrollmentScreen.setStatus(EnrollmentScreen::STATUS_ERROR);
      Display::enrollmentScreen.setStatusMessage(FirmwareI18n::readerError(code));
    }
  } else if (eventType == "RESET_NFC_CARD") {
    if (Display::isActive(&Display::resetScreen)) {
      this->beeper.errorBeep();
      Display::resetScreen.setStatus(ResetScreen::STATUS_ERROR);
      Display::resetScreen.setStatusMessage(FirmwareI18n::readerError(code));
    }
  } else if (eventType == OTA_FAILED_EVENT) {
    // No beep: an update may fail again and again with nobody around.
    Display::firmwareUpdateScreen.showFailed();
  }
  // Anything else is background traffic (resource list refreshes, language, firmware notices):
  // the API has logged it, and nobody is waiting on it.
}

#endif
