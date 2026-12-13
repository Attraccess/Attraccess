// "Report a problem" and the "Is the machine OK?" check before the card holder's own session ends. The answer of the
// check travels with the stop, and with its resend after the end forms.
// FEATURE: application-maintenance

#include "application.hpp"
#include "../platform.hpp"

#ifdef HAS_LVGL_DISPLAY
const API::ResourceBrief *Application::selectedResourceBrief() const {
  for (uint16_t i = 0; i < this->resourceList.count; ++i)
    if (this->resourceList.items[i].id == this->selectedResourceId) return &this->resourceList.items[i];
  return nullptr;
}

const API::ResourceBrief *Application::ownSessionOfSelected() const {
  // Only a list personalised for the card holder knows which session is theirs.
  if (this->cardAuthenticationData.username != this->resourceList.authenticatedUsername) return nullptr;
  const auto *resource = this->selectedResourceBrief();
  return resource && resource->hasOwnUsage ? resource : nullptr;
}

const API::ResourceBrief *Application::ownSessionToStop(uint32_t usageId) const {
  // Never a force-stop of somebody else's session, and only the one session named.
  const auto *resource = this->ownSessionOfSelected();
  return resource && usageId != 0 && usageId == resource->ownUsageId ? resource : nullptr;
}

uint32_t Application::ownUsageIdOfSelected() const {
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return 0;
  // The same rule as the details screen: a list without access data (an older server) names only the active session.
  const bool personalized =
      resource->accessKnown && this->cardAuthenticationData.username == this->resourceList.authenticatedUsername;
  if (!resource->isOwnedBy(this->cardAuthenticationData.username, personalized)) return 0;
  return personalized ? resource->ownUsageId : resource->activeUsageId;
}

void Application::showSessionAlreadyEnded(bool reasonTyped, bool returnToList) {
  // A typed reason must not vanish without a word; it stays the draft and is offered again.
  this->beeper.errorBeep();
  this->showStatus(reasonTyped ? StatusScreen::warning(FirmwareI18n::Message::ReportNotSent,
                                                       FirmwareI18n::Message::SessionAlreadyEndedReportAgain)
                               : StatusScreen::warning(FirmwareI18n::Message::NothingEnded,
                                                       FirmwareI18n::Message::SessionAlreadyEnded),
                   returnToList);
}

bool Application::asksMaintenanceCheck(uint32_t usageId) const {
  const auto *resource = this->ownSessionToStop(usageId);
  return resource && resource->askMaintenanceCheckOnEnd;
}

void Application::openMaintenanceCheck(uint32_t resourceId, uint32_t usageId) {
  this->maintenanceResourceId = resourceId;
  this->maintenanceStopUsageId = usageId;
  Display::maintenanceCheckScreen.configure(
      this->resourceNameOf(this->maintenanceResourceId),
      {[this] { this->continueStopAfterCheck(std::string()); },
       [this] {
         this->openMaintenanceReason(FirmwareI18n::Message::Next, [this](const std::string &reason) {
           this->continueStopAfterCheck(reason);
         });
       },
       // Cancel here keeps a reason kept from before: this screen never showed it.
       [this] {
         this->returnToListAfterAction = false;
         Display::returnFromTransient();
       }});
  Display::transitionToScreen(&Display::maintenanceCheckScreen);
}

void Application::openProblemReport() {
  this->maintenanceResourceId = this->selectedResourceId;
  this->openMaintenanceReason(FirmwareI18n::Message::MaintenanceSend,
                              [this](const std::string &reason) { this->sendProblemReport(reason); });
}

void Application::openMaintenanceReason(const FirmwareI18n::Text &confirmLabel,
                                        std::function<void(const std::string &)> onConfirm) {
  const bool draftFits = this->maintenanceReasonDraftFits();
  Display::maintenanceReasonScreen.configure(
      {this->resourceNameOf(this->maintenanceResourceId), confirmLabel,
       [this, onConfirm = std::move(onConfirm)](const std::string &reason) {
         // Kept until the request is filed, so a failed send or a refused stop can offer it again.
         this->maintenanceReasonDraft = reason;
         this->maintenanceReasonDraftUser = this->cardAuthenticationData.username;
         this->maintenanceReasonDraftResourceId = this->maintenanceResourceId;
         onConfirm(reason);
       },
       [this] { this->cancelMaintenanceInput(); }, draftFits ? this->maintenanceReasonDraft : std::string()});
  Display::transitionToScreen(&Display::maintenanceReasonScreen);
}

bool Application::maintenanceReasonDraftFits() const {
  return this->maintenanceReasonDraftResourceId == this->maintenanceResourceId &&
         this->maintenanceReasonDraftUser == this->cardAuthenticationData.username;
}

void Application::clearMaintenanceReasonDraft() {
  this->maintenanceReasonDraft.clear();
  this->maintenanceReasonDraftUser.clear();
  this->maintenanceReasonDraftResourceId = 0;
}

// Cancel keeps the session running; nothing is sent, and the kept reason the screen showed is discarded. Somebody
// else's, or one of another resource, was never shown here and stays.
void Application::cancelMaintenanceInput() {
  this->returnToListAfterAction = false;
  if (this->maintenanceReasonDraftFits()) this->clearMaintenanceReasonDraft();
  Display::returnFromTransient();
}

void Application::continueStopAfterCheck(const std::string &reason) {
  // Back to the screen the stop came from, then the interrupted stop runs with the answer.
  Display::returnFromTransient();
  if (this->state == APPLICATION_STATE_SESSIONS_ELSEWHERE) {
    if (!this->unlocked) return;
    if (!this->sessionElsewhereOn(this->maintenanceResourceId)) {
      this->showSessionAlreadyEnded(!reason.empty());
      return;
    }
    this->pendingActionMaintenanceReason = reason;
    this->sendStop(this->maintenanceResourceId, this->maintenanceStopUsageId);
    return;
  }
  // Only the session counts here: a setting or license that changed while the question was open must not swallow the
  // stop. Any own session lets it through: the reader cannot tell the continuation of a project switch from a newer
  // session, so the stop names the session of the tap and the server decides (ATT-1450).
  if (!this->unlocked || this->selectedResourceId != this->maintenanceResourceId || !this->ownSessionOfSelected()) {
    // The session ended while the question was open: there is nothing left to stop.
    this->returnToListAfterAction = false;
    if (this->unlocked) this->showSessionAlreadyEnded(!reason.empty());
    return;
  }
  this->pendingActionMaintenanceReason = reason;
  this->maintenanceCheckAnswered = true;
  this->handleResourceDetailsButtonClick({&Display::resourceDetailsScreen,
                                          ResourceDetailsScreen::BUTTON_CLICK_TYPE_STOP_SESSION,
                                          {},
                                          this->maintenanceStopUsageId});
  this->maintenanceCheckAnswered = false;
}

void Application::sendProblemReport(const std::string &reason) {
  Display::returnFromTransient();
  if (!this->unlocked) return;
  if (!this->pendingUiAction.empty() || this->waitingForResourceRefresh ||
      this->selectedResourceId != this->maintenanceResourceId) {
    // Not sent; the reason is kept for the next try.
    this->showStatus(StatusScreen::warning(FirmwareI18n::Message::ReportNotSent, FirmwareI18n::Message::PleaseTryAgain));
    return;
  }
  this->pendingUiAction = "CREATE_MAINTENANCE_REQUEST";
  this->pendingUiResourceId = this->maintenanceResourceId;
  this->pendingUiStartedAt = millis();
  this->returnToListAfterAction = false;
  this->showReaderActionProgress(FirmwareI18n::Message::SendingReport);
  this->beginActionPause();
  this->api.createMaintenanceRequest(this->maintenanceResourceId, reason.c_str());
}

#endif
