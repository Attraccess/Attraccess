// Pages about other running sessions: the card holder's own ones on machines of other readers, and the sessions of
// other people on a shared machine. Both are routed states that stay until Back, so a confirmation, a form or a result
// shown over them returns to them. Also the extension screen, which the second page shares with the details.
// FEATURE: application-session

#include "application.hpp"
#include "../platform.hpp"
#include "../display/shared/sessionText.hpp"

#ifdef HAS_LVGL_DISPLAY
namespace {
// The question of a confirmation. A long name is cut, so the question keeps its verb on the two lines of the title.
FirmwareI18n::Text questionAbout(FirmwareI18n::Message question, const std::string &name) {
  return SessionText::fitted(
      name, [question](const FirmwareI18n::Text &shown) { return FirmwareI18n::Text::format(question, {shown}); },
      &ConfirmScreen::titleFits);
}
} // namespace

SessionPage *Application::activeSessionPage() const {
  if (this->state == APPLICATION_STATE_SESSIONS_ELSEWHERE) return &Display::sessionsElsewhereScreen;
  if (this->state == APPLICATION_STATE_OTHER_SESSIONS) return &Display::otherSessionsScreen;
  return nullptr;
}

void Application::hideReaderActionProgress() {
  Display::resourceDetailsScreen.hideActionProgress();
  Display::resourceListScreen.hideActionProgress();
  Display::sessionsElsewhereScreen.hideActionProgress();
  Display::otherSessionsScreen.hideActionProgress();
  Display::sessionEndFailureScreen.hideProgress();
}

void Application::setupSessionPages() {
  for (SessionPage *page : {static_cast<SessionPage *>(&Display::sessionsElsewhereScreen),
                            static_cast<SessionPage *>(&Display::otherSessionsScreen)})
    page->setNavigation([this] { this->leaveSessionPage(); }, [this] { this->logoutReader(); });
  Display::sessionsElsewhereScreen.setStopCallback([this](uint32_t usageId) { this->confirmStopElsewhere(usageId); });
  Display::otherSessionsScreen.setCallbacks([this](uint32_t usageId) { this->openExtendScreen(usageId); },
                                            [this](uint32_t usageId) { this->confirmEndOtherSession(usageId); });
  Display::resourceListScreen.setSessionsElsewhereCallback([this] { this->openSessionsElsewhere(); });
  Display::resourceDetailsScreen.setSessionsElsewhereCallback([this] { this->openSessionsElsewhere(); });
}

bool Application::listIsPersonal() const {
  return this->unlocked && !this->cardAuthenticationData.username.empty() &&
         this->cardAuthenticationData.username == this->resourceList.authenticatedUsername;
}

const API::SessionElsewhere *Application::sessionElsewhere(uint32_t usageId) const {
  if (!this->listIsPersonal()) return nullptr;
  for (const auto &session : this->resourceList.sessionsElsewhere)
    if (session.id == usageId) return &session;
  return nullptr;
}

// The card holder's running session on that machine. A project switch gives it a new id while a question is open; the
// stop still names the session of the tap, and the server decides whether this one continues it (ATT-1450).
const API::SessionElsewhere *Application::sessionElsewhereOn(uint32_t resourceId) const {
  if (!this->listIsPersonal()) return nullptr;
  for (const auto &session : this->resourceList.sessionsElsewhere)
    if (session.resourceId == resourceId) return &session;
  return nullptr;
}

void Application::openSessionsElsewhere() {
  if (!this->listIsPersonal() || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) return;
  this->state = APPLICATION_STATE_SESSIONS_ELSEWHERE;
  this->updateSessionPages();
  Display::transitionToScreen(&Display::sessionsElsewhereScreen);
}

void Application::openOtherSessions() {
  if (!this->listIsPersonal() || !this->pendingUiAction.empty() || this->waitingForResourceRefresh ||
      !this->resourceIsSelected)
    return;
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return;
  this->managesAllOtherSessions = resource->canManageSessions;
  this->shownOtherSessions.clear();
  this->failedOtherUsageId = this->extendedOtherUsageId = 0;
  Display::otherSessionsScreen.reset();
  this->state = APPLICATION_STATE_OTHER_SESSIONS;
  this->updateSessionPages();
  Display::transitionToScreen(&Display::otherSessionsScreen);
}

// The tile of a shared machine on "Manage". Who may manage every session there keeps it while nobody else uses the
// machine; a supervisor has it only as long as a session they supervise runs.
void Application::addOtherSessionsTile(const API::ResourceBrief &resource, std::vector<ManageTile> &tiles) {
  if (!resource.isMultiSession()) return;
  const uint32_t now = millis();
  const API::ActiveSession *soonest = nullptr;
  size_t count = 0;
  for (const auto &session : resource.activeSessions) {
    if (!session.canManage) continue;
    ++count;
    if (!soonest || session.deadline.before(soonest->deadline, now)) soonest = &session;
  }
  if (count == 0 && !resource.canManageSessions) return;
  using FirmwareI18n::Message;
  using FirmwareI18n::Text;
  ManageTile tile;
  tile.title = Message::OtherSessionsTitle;
  if (soonest && soonest->deadline.isDue(now)) {
    tile.contextHighlighted = true;
    const uint32_t minutes = soonest->deadline.remainingMinutes(now);
    tile.context = SessionText::fitted(
        soonest->shownName(),
        [minutes](const Text &name) { return Text::format(Message::OtherTileStopsIn, {name, DurationText::minutes(minutes)}); },
        [](const Text &text) {
          return SessionOccupancy::detail::fitsWidth(text, &attractap_font_montserrat_latin1_14, ManageScreen::ContextWidth);
        });
  } else {
    tile.context = count == 0   ? Text(Message::OtherTileNone)
                   : count == 1 ? Text(Message::OtherTileOne)
                                : Text::format(Message::OtherTileCount, {DurationText::number(count)});
  }
  tile.onTap = [this] { this->openOtherSessions(); };
  tiles.push_back(std::move(tile));
}

void Application::leaveSessionPage() {
  if (!this->activeSessionPage() || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) return;
  const bool openedFromManage = this->state == APPLICATION_STATE_OTHER_SESSIONS;
  this->showSignedInOrigin();
  // "Manage" shows over the details.
  if (openedFromManage) this->openManage();
}

// The details of the selected resource, or the list: where a routed page over them returns to.
void Application::showSignedInOrigin() {
  if (this->resourceIsSelected) {
    this->state = APPLICATION_STATE_UNLOCKED;
    Display::transitionToScreen(&Display::resourceDetailsScreen);
  } else {
    this->state = APPLICATION_STATE_RESOURCE_LIST_AUTHENTICATED;
    Display::resourceListScreen.setAuthenticatedUser(this->cardAuthenticationData.username, this->cardAuthenticationData.displayName);
    Display::transitionToScreen(&Display::resourceListScreen);
  }
}

// The open page follows the latest list.
void Application::updateSessionPages() {
  SessionPage *page = this->activeSessionPage();
  if (!page || !this->listIsPersonal()) return;
  page->setUser(this->cardAuthenticationData.displayName.empty() ? this->cardAuthenticationData.username
                                                                 : this->cardAuthenticationData.displayName);
  if (this->state == APPLICATION_STATE_SESSIONS_ELSEWHERE) {
    Display::sessionsElsewhereScreen.setSessions(this->resourceList.sessionsElsewhere, this->resourceList.sessionsElsewhereTotal);
    return;
  }
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return; // gone: routing leaves the page
  std::vector<API::ActiveSession> sessions;
  // Rights taken away while the page is open: a session shown before still runs and is not theirs to manage any more.
  // `canManageSessions` alone does not say it: the server also clears it when nobody else uses the machine.
  bool forbidden = false;
  for (const auto &session : resource->activeSessions) {
    if (session.canManage) sessions.push_back(session);
    else if (session.id != resource->ownUsageId)
      for (const uint32_t shown : this->shownOtherSessions) forbidden = forbidden || shown == session.id;
  }
  // A supervisor goes on with the others that are left.
  forbidden = forbidden && (sessions.empty() || (this->managesAllOtherSessions && !resource->canManageSessions));
  if (forbidden && this->pendingUiAction.empty()) {
    this->leaveOtherSessionsForbidden();
    return;
  }
  if (!forbidden) { // otherwise the list after the pending action says it
    this->managesAllOtherSessions = resource->canManageSessions;
    this->shownOtherSessions.clear();
    for (const auto &session : sessions) this->shownOtherSessions.push_back(session.id);
  }
  Display::otherSessionsScreen.setSessions(resource->name, std::move(sessions));
  if (this->failedOtherUsageId && !this->waitingForResourceRefresh) {
    // The action failed because the session was over: its row, and the reason on its button, are gone now.
    if (!resource->listedSession(this->failedOtherUsageId)) this->showOtherSessionEnded();
    this->failedOtherUsageId = 0;
  }
  if (this->extendedOtherUsageId && !this->waitingForResourceRefresh) {
    Display::otherSessionsScreen.markExtended(this->extendedOtherUsageId);
    this->extendedOtherUsageId = 0;
  }
}

void Application::leaveOtherSessionsForbidden() {
  this->beeper.errorBeep();
  this->state = APPLICATION_STATE_UNLOCKED;
  Display::transitionToScreen(&Display::resourceDetailsScreen);
  this->showStatus(StatusScreen::warning(FirmwareI18n::Message::NoLongerPossible, FirmwareI18n::Message::OtherSessionsNotAllowed));
}

void Application::showOtherSessionEnded() {
  Display::otherSessionsScreen.showNotice(
      FirmwareI18n::Text::format(FirmwareI18n::Message::OtherAlreadyEnded, {SessionText::name(this->otherSessionName)}));
}

// A refused or unanswered action of an open page. True when the page has said it all.
bool Application::reportSessionPageFailure(const std::string &errorCode, bool stopCarriedReason) {
  const bool ended = errorCode == "SESSION_ALREADY_ENDED" || errorCode == "SESSION_NOT_ACTIVE";
  if (this->state == APPLICATION_STATE_SESSIONS_ELSEWHERE) {
    // "Not this reader's resource" is what the server answers once the session is no longer the card holder's own
    // running one: there is nothing left to stop from here.
    if (!ended && errorCode != "RESOURCE_NOT_ASSOCIATED_WITH_READER") return false;
    this->logger.errorf("Action failed: %s", errorCode.c_str());
    this->showSessionAlreadyEnded(stopCarriedReason);
    return true;
  }
  if (this->state != APPLICATION_STATE_OTHER_SESSIONS) return false;
  if (errorCode == "NOT_ALLOWED_TO_END_SESSION") {
    this->logger.errorf("Action failed: %s", errorCode.c_str());
    this->leaveOtherSessionsForbidden();
    return true;
  }
  const bool unanswered = errorCode == "ACTION_NOT_CONFIRMED";
  if (!ended && !unanswered) {
    this->failedOtherUsageId = this->otherUsageId;
    return false;
  }
  this->logger.errorf("Action failed: %s", errorCode.c_str());
  this->beeper.errorBeep();
  if (ended) this->showOtherSessionEnded();
  else Display::otherSessionsScreen.showNotice(FirmwareI18n::Message::NoConnectionTryAgain);
  return true;
}

// ---- Ending sessions ---------------------------------------------------------------------------------------------

// `usageId` names the session in every case; 0 only when the list did not know the own one.
void Application::sendStop(uint32_t resourceId, uint32_t usageId, bool force) {
  this->pendingUiAction = "STOP_RESOURCE_USAGE_SESSION";
  this->pendingUiResourceId = resourceId;
  this->pendingUiStartedAt = millis();
  this->showReaderActionProgress(FirmwareI18n::Message::EndingUsage);
  this->beginActionPause();
  this->pendingActionType = PENDING_ACTION_STOP_SESSION;
  this->pendingActionResourceId = resourceId;
  this->pendingActionProjectId = 0;
  this->pendingActionIsTakeover = false;
  this->pendingActionUsageId = usageId;
  this->pendingActionForce = force;
  this->hasPendingFormRequest = false;
  this->formFlowSubmitted = false;
  this->api.stopResourceUsageSession(resourceId, usageId, this->pendingActionMaintenanceReason.c_str(), force);
}

// The machine is out of sight and may lose its power at once, so this always asks.
void Application::confirmStopElsewhere(uint32_t usageId) {
  const auto *session = this->sessionElsewhere(usageId);
  if (!session || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) return;
  ConfirmScreen::Config config;
  config.title = questionAbout(FirmwareI18n::Message::ElsewhereEndTitle, session->resourceName);
  config.message = FirmwareI18n::Message::ElsewhereEndHint;
  config.confirmLabel = FirmwareI18n::Message::EndNow;
  config.onConfirm = [this, usageId, resourceId = session->resourceId] {
    Display::returnFromTransient();
    const auto *current = this->sessionElsewhereOn(resourceId);
    if (!current) {
      if (this->unlocked) this->showSessionAlreadyEnded(false);
      return;
    }
    this->pendingActionMaintenanceReason.clear();
    if (current->askMaintenanceCheckOnEnd) this->openMaintenanceCheck(current->resourceId, usageId);
    else this->sendStop(current->resourceId, usageId);
  };
  Display::showConfirm(std::move(config));
}

void Application::confirmEndOther(const std::string &person, const std::string &machine, std::function<void()> end) {
  ConfirmScreen::Config config;
  config.title = questionAbout(FirmwareI18n::Message::EndOtherTitle, person);
  config.message = FirmwareI18n::Text::format(FirmwareI18n::Message::EndOtherHint, {SessionText::name(machine)});
  config.confirmLabel = FirmwareI18n::Message::EndNow;
  config.warning = true;
  config.onConfirm = [end = std::move(end)] {
    Display::returnFromTransient();
    end();
  };
  Display::showConfirm(std::move(config));
}

void Application::confirmEndOtherSession(uint32_t usageId) {
  if (!this->rememberOtherSession(usageId)) return;
  this->confirmEndOther(this->otherSessionName, this->resourceNameOf(this->selectedResourceId), [this, usageId] {
    if (this->state != APPLICATION_STATE_OTHER_SESSIONS || !this->unlocked || !this->pendingUiAction.empty() ||
        this->waitingForResourceRefresh)
      return;
    const auto *resource = this->selectedResourceBrief();
    if (!resource || !resource->listedSession(usageId)) {
      this->showOtherSessionEnded();
      return;
    }
    this->pendingActionMaintenanceReason.clear();
    this->sendStop(this->selectedResourceId, usageId);
  });
}

// "End another person's session" of a machine for one person, on the details.
void Application::confirmForeignStop(uint32_t usageId) {
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return;
  const uint32_t resourceId = resource->id;
  this->confirmEndOther(resource->activeUserDisplayName, resource->name, [this, resourceId, usageId] {
    if (!this->unlocked || this->selectedResourceId != resourceId || !this->pendingUiAction.empty() ||
        this->waitingForResourceRefresh)
      return;
    const auto *current = this->selectedResourceBrief();
    if (!current || current->activeUsageId != usageId) {
      this->showSessionAlreadyEnded(false);
      return;
    }
    this->pendingActionMaintenanceReason.clear();
    this->sendStop(resourceId, usageId);
  });
}

bool Application::rememberOtherSession(uint32_t usageId) {
  if (!this->pendingUiAction.empty() || this->waitingForResourceRefresh) return false;
  const auto *resource = this->selectedResourceBrief();
  const auto *session = resource ? resource->listedSession(usageId) : nullptr;
  if (!session) return false;
  this->otherUsageId = usageId;
  this->otherSessionName = session->shownName();
  this->failedOtherUsageId = 0;
  return true;
}

// ---- Extending (ATT-43) ------------------------------------------------------------------------------------------

// usageId 0 extends the card holder's own session; otherwise the other person's session chosen on the details or on
// the page of other sessions (the server checks the rule of ending a session).
void Application::openExtendScreen(uint32_t usageId) {
  if (usageId != 0 && !this->rememberOtherSession(usageId)) return;
  this->extendUsageId = usageId;
  const auto *resource = this->selectedResourceBrief();
  SessionDeadline deadline;
  if (!resource || !this->extendTargets(*resource, deadline)) return;
  const bool chosen = this->state == APPLICATION_STATE_OTHER_SESSIONS;
  Display::extendSessionScreen.configure(
      deadline, [this](uint32_t minutes, bool toMax) { this->handleExtend(minutes, toMax); },
      []() { Display::returnFromTransient(); }, usageId != 0 ? this->otherSessionName : std::string(),
      chosen ? std::string(resource->name) : std::string());
  Display::transitionToScreen(&Display::extendSessionScreen);
}

bool Application::extendTargets(const API::ResourceBrief &resource, SessionDeadline &deadline) const {
  if (this->extendUsageId == 0) {
    deadline = resource.deadline();
    return resource.hasOwnUsage && deadline.hasAutoEnd;
  }
  const auto *session = resource.listedSession(this->extendUsageId);
  if (!session || session->id == resource.ownUsageId) return false;
  deadline = session->deadline;
  return deadline.hasAutoEnd;
}

// Live update (an extension from the web or another reader); the screen closes when there is nothing to extend.
void Application::updateExtendScreen(const API::ResourceBrief &resource) {
  if (!Display::isActive(&Display::extendSessionScreen)) return;
  SessionDeadline deadline;
  if (this->extendTargets(resource, deadline)) {
    Display::extendSessionScreen.update(deadline);
    return;
  }
  Display::returnFromTransient();
  if (this->state == APPLICATION_STATE_OTHER_SESSIONS && !resource.listedSession(this->extendUsageId)) this->showOtherSessionEnded();
}

void Application::handleExtend(uint32_t minutes, bool toMax) {
  if (!this->unlocked || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) return;
  // The request is answered where the screen was opened: the progress shows there, and the refreshed deadline appears.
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
