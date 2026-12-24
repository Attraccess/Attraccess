// A session end that a device of the machine did not carry out (ATT-1760): the screen with its ways on, whichever page
// the end came from. The session still runs; trying again sends the same stop, so nothing is asked twice.
// FEATURE: application-session

#include "application.hpp"
#include "../platform.hpp"
#include "../state/state.hpp"

#ifdef HAS_LVGL_DISPLAY
#include "../display/shared/deviceFailureText.hpp"

namespace {
// Without an answer for this long the message counts as not sent.
constexpr uint32_t ContactTimeoutMs = 20000;

FirmwareI18n::Text contactRefusal(const std::string &error) {
  using FirmwareI18n::Message;
  if (error == "NO_MANAGER") return Message::NoManagerToContact;
  if (error == "RATE_LIMITED") return Message::TooManyMessages;
  if (error == "SESSION_NOT_ACTIVE" || error == "NOT_ALLOWED_TO_END_SESSION") return FirmwareI18n::knownReaderError(error);
  return Message::ManagerNotContacted;
}
} // namespace

// True when the answer belongs to the failure screen, which then shows it.
bool Application::handleEndFailure(const API::ActionResult &result) {
  if (result.success || result.type != "STOP_RESOURCE_USAGE_SESSION" || this->pendingActionType != PENDING_ACTION_STOP_SESSION)
    return false;
  const bool forceRefused = this->endFailure.open && result.error == "NOT_ALLOWED_TO_FORCE_END";
  if (result.error != "SESSION_END_DEVICE_FAILED" && !forceRefused) return false;
  this->logger.errorf("Action failed: %s", result.error.c_str());
  if (!this->endFailure.open || this->endFailure.resourceId != this->pendingActionResourceId) this->forgetEndFailure();
  EndFailure &end = this->endFailure;
  const bool failedAgain = end.open;
  end.open = true;
  end.resourceId = this->pendingActionResourceId;
  end.usageId = result.failure.usageId ? result.failure.usageId : this->pendingActionUsageId;
  end.maintenanceReason = this->pendingActionMaintenanceReason;
  end.returnToList = this->returnToListAfterAction;
  if (forceRefused) end.failure.canForceEnd = false;
  else end.failure = result.failure;

  // The action is over, but nothing changed: unlike after other refusals the screen need not wait for a new list. The
  // server keeps the answers of the end forms for the next try, so they are only forgotten here.
  this->clearFormFlow();
  this->leaveForms();
  this->pendingUiAction.clear();
  this->returnToListAfterAction = false;
  if (end.returnToList) this->resourceIsSelected = false;
  this->api.cancelResourceAction();
  this->hideReaderActionProgress();
  this->restartSessionTimeout();
  this->api.requestResourceList();
  this->beeper.errorBeep();

  Display::sessionEndFailureScreen.configure({this->resourceNameOf(end.resourceId), end.failure,
                                              [this] { this->retryFailedEnd(false); },
                                              [this] { this->contactMachineManager(); },
                                              [this] { this->confirmForcedEnd(); },
                                              [this] { this->backFromEndFailure(); }});
  if (forceRefused) Display::sessionEndFailureScreen.showNotice(FirmwareI18n::Message::ErrorNotAllowedToForceEnd);
  // The same screen again must not look as if nothing had happened.
  else if (failedAgain) Display::sessionEndFailureScreen.showNotice(FirmwareI18n::Message::FailedThisTimeToo);
  this->showEndFailure();
  return true;
}

void Application::showEndFailure() {
  // Like a status screen: routing leaves it alone until the person signs out or the resource goes.
  this->statusHeld = true;
  this->statusHoldKey = this->routingKey();
  if (!Display::isActive(&Display::sessionEndFailureScreen)) Display::transitionToScreen(&Display::sessionEndFailureScreen);
}

void Application::retryFailedEnd(bool force) {
  if (!this->endFailure.open || !this->unlocked || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) return;
  this->returnToListAfterAction = this->endFailure.returnToList;
  this->pendingActionMaintenanceReason = this->endFailure.maintenanceReason;
  this->sendStop(this->endFailure.resourceId, this->endFailure.usageId, force);
}

void Application::confirmForcedEnd() {
  if (!this->endFailure.open || !this->pendingUiAction.empty()) return;
  ConfirmScreen::Config config;
  config.title = FirmwareI18n::Message::ForceEndTitle;
  config.message = FirmwareI18n::Message::ForceEndHint;
  config.confirmLabel = FirmwareI18n::Message::EndNow;
  config.warning = true;
  config.onConfirm = [this] {
    if (!this->endFailure.open || !this->unlocked) return;
    this->showEndFailure();
    this->retryFailedEnd(true);
  };
  config.onCancel = [this] {
    if (this->endFailure.open && this->unlocked) this->showEndFailure();
  };
  Display::showConfirm(std::move(config));
}

void Application::contactMachineManager() {
  EndFailure &end = this->endFailure;
  if (!end.open || !this->unlocked || end.contactRequestId != 0 || !this->pendingUiAction.empty()) return;
  Display::sessionEndFailureScreen.showNotice(FirmwareI18n::Text());
  Display::sessionEndFailureScreen.setContact(SessionEndFailureScreen::Contact::Sending);
  end.contactSentAt = millis();
  end.contactRequestId = this->api.contactMachineManager(end.resourceId, end.usageId);
}

void Application::handleContactAnswer(uint32_t requestId, const std::string &error) {
  EndFailure &end = this->endFailure;
  if (!end.open || end.contactRequestId == 0 || requestId != end.contactRequestId) return; // given up on, or left
  end.contactRequestId = 0;
  const bool sent = error.empty();
  Display::sessionEndFailureScreen.setContact(sent ? SessionEndFailureScreen::Contact::Sent : SessionEndFailureScreen::Contact::Idle);
  if (!sent) {
    this->beeper.errorBeep();
    Display::sessionEndFailureScreen.showNotice(contactRefusal(error));
  }
  // Time to read it; a try that is running has stopped the countdown anyway.
  if (this->pendingUiAction.empty()) this->restartSessionTimeout();
}

void Application::tickEndFailure() {
  if (!this->endFailure.open) return;
  if (this->endFailure.contactRequestId != 0 && millis() - this->endFailure.contactSentAt > ContactTimeoutMs)
    this->handleContactAnswer(this->endFailure.contactRequestId, "REQUEST_FAILED");
  // Something else took the screen: ending the session again starts afresh.
  if (this->pendingUiAction.empty() && !Display::isActive(&Display::sessionEndFailureScreen) && !Display::isActive(&Display::confirmScreen))
    this->forgetEndFailure();
}

// Back to where the end came from.
void Application::backFromEndFailure() {
  if (!this->endFailure.open || !this->pendingUiAction.empty()) return;
  const bool toList = this->endFailure.returnToList;
  this->forgetEndFailure();
  this->statusHeld = false;
  if (toList || !Display::returnFromTransient()) this->rerouteRequested = true;
}

// The next try has another outcome: it is reported where the end came from, as without this screen.
void Application::leaveEndFailure() {
  if (!this->endFailure.open) return;
  this->forgetEndFailure();
  if (!Display::isActive(&Display::sessionEndFailureScreen)) return;
  this->statusHeld = false;
  Display::returnFromTransient();
}

void Application::forgetEndFailure() {
  // The server keeps the answers of the end forms for the next try, by machine. Without one they must not be taken for
  // the next end there, which may be of somebody else's session.
  if (this->endFailure.open && this->unlocked)
    this->api.cancelForm(this->endFailure.resourceId, API::ResourceUsageFormActionType::END);
  this->endFailure = {};
  Display::sessionEndFailureScreen.reset();
}

// A start a device did not carry out (ATT-1764). Nothing runs, so the way on is the start button itself.
void Application::showStartFailure(const API::DeviceFailure &failure, bool returnToList) {
  this->beeper.errorBeep();
  StatusScreen::Config config =
      StatusScreen::warning(FirmwareI18n::Message::SessionNotStarted, DeviceFailureText::notStarted(failure.kind));
  config.detail = DeviceFailureText::details(failure, State::getActiveLanguage());
  if (!config.detail.empty()) config.autoReturnMs = 10000;
  this->showStatus(std::move(config), returnToList);
}

#endif
