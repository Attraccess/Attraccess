// Sessions that are about to stop by themselves: the beeps 15 and 5 minutes before, the full-screen warning of a
// reader nobody is signed in to, and where a card held against a warning leads.
// FEATURE: application-session

#include "application.hpp"
#include "../platform.hpp"
#include <algorithm>

#ifdef HAS_LVGL_DISPLAY
namespace {
constexpr uint32_t ShownMs = 60000;
}

void Application::tickStopWarnings() {
  const auto cue = this->stopWarnings.tick(millis());
  if (cue == StopWarnings::Cue::FifteenMinutes) this->beeper.stopWarningBeep();
  if (cue == StopWarnings::Cue::FiveMinutes) {
    this->beeper.lastStopWarningBeep();
    this->stopWarningPending = true;
  }
  // Never over the work of somebody signed in: the sound and the yellow row are theirs.
  if (this->unlocked) this->stopWarningPending = false;
}

void Application::clearStopWarnings() {
  this->stopWarnings.clear();
  this->stopWarningPending = false;
  this->warnedResourceIds.clear();
}

bool Application::configureStopWarning() {
  std::vector<StopWarningScreen::Machine> machines;
  for (const auto &due : StopWarnings::due(this->resourceList, millis(), SessionDeadline::LastWarnSeconds))
    machines.push_back({due.resource->name, due.session->shownName(), due.resource->isMultiSession(), due.session->deadline});
  if (machines.empty()) return false;
  Display::stopWarningScreen.configure(std::move(machines));
  return true;
}

// True while the warning owns the screen.
bool Application::showStopWarning(bool listChanged) {
  if (this->unlocked) return false;
  const uint32_t now = millis();
  const bool showing = this->state == APPLICATION_STATE_STOP_WARNING;
  if (!showing) {
    const bool idle = (this->state == APPLICATION_STATE_RESOURCE_LIST || this->state == APPLICATION_STATE_LOCKED) &&
                      !this->cardAuthenticationPending && !this->statusHeld && !Display::transientActive();
    if (!this->stopWarningPending || !idle) return false;
  }
  if (this->stopWarningPending || listChanged) {
    const bool restart = this->stopWarningPending;
    this->stopWarningPending = false;
    if (!this->configureStopWarning()) {
      if (showing) this->closeStopWarning();
      return false;
    }
    if (restart) this->stopWarningShownAt = now;
    if (!showing) {
      this->resourceIsSelected = false;
      this->selectedResourceId = 0;
      this->stopWarningShownAt = now;
      this->state = APPLICATION_STATE_STOP_WARNING;
      Display::stopWarningScreen.setHideCallback([this] { this->closeStopWarning(); });
      Display::transitionToScreen(&Display::stopWarningScreen);
    }
  }
  if (now - this->stopWarningShownAt >= ShownMs) {
    this->closeStopWarning();
    return false;
  }
  return true;
}

// Routing shows the signed-out list again.
void Application::closeStopWarning() {
  if (this->state == APPLICATION_STATE_STOP_WARNING) this->state = APPLICATION_STATE_INIT;
}

// A card was held against a warning: the full screen, or the lock screen of a machine that stops soon. Remembers the
// machines it was about; the warning gives way to the list, where the sign-in shows.
void Application::noteCardOnWarning() {
  if (this->unlocked) return; // the same card read again before the card holder's list came: the first one counts
  this->warnedResourceIds.clear();
  if (this->state == APPLICATION_STATE_STOP_WARNING) {
    for (const auto &due : StopWarnings::due(this->resourceList, millis(), SessionDeadline::LastWarnSeconds))
      this->warnedResourceIds.push_back(due.resource->id);
    this->state = APPLICATION_STATE_RESOURCE_LIST;
    Display::resourceListScreen.setAuthenticatedUser("");
    Display::transitionToScreen(&Display::resourceListScreen);
    return;
  }
  if (this->state != APPLICATION_STATE_LOCKED) return;
  const auto *resource = this->selectedResourceBrief();
  const auto *session = resource ? resource->soonestStop(millis()) : nullptr;
  if (session && session->deadline.isDue(millis())) this->warnedResourceIds.push_back(resource->id);
}

// Once the card holder's own list is here: the owner goes straight to extending, whoever may manage the session of
// the one machine warned about to its details, and everybody else where a card leads anyway.
void Application::openWarnedResource() {
  if (this->warnedResourceIds.empty() || !this->listIsPersonal()) return;
  const std::vector<uint32_t> warned = std::move(this->warnedResourceIds);
  this->warnedResourceIds.clear();
  const auto isWarned = [&warned](uint32_t id) { return std::find(warned.begin(), warned.end(), id) != warned.end(); };
  // Somebody who has already opened something else goes on with that.
  if (Display::transientActive() || this->activeSessionPage() || !this->pendingUiAction.empty() ||
      (this->resourceIsSelected && !isWarned(this->selectedResourceId)))
    return;
  const uint32_t now = millis();
  const API::ResourceBrief *own = nullptr, *managed = nullptr;
  for (uint16_t i = 0; i < this->resourceList.count; ++i) {
    const auto &resource = this->resourceList.items[i];
    if (!isWarned(resource.id)) continue;
    if (resource.hasOwnUsage && resource.deadline().isDue(now) && (!own || resource.deadline().before(own->deadline(), now))) own = &resource;
    for (const auto &session : resource.activeSessions)
      if (warned.size() == 1 && session.canManage && session.deadline.isDue(now)) managed = &resource;
  }
  const auto *target = own ? own : managed;
  if (!target) return;
  this->selectResource(*target);
  this->updateSelectedResourceDetails();
  this->state = APPLICATION_STATE_UNLOCKED;
  Display::transitionToScreen(&Display::resourceDetailsScreen);
  if (own) this->openExtendScreen(0);
}

#endif
