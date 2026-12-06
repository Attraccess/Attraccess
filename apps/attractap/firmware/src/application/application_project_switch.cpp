// The project picker, for the project of a start and for changing the project of the card holder's running session
// (ATT-1421). A change goes on to the choice between moving the whole session and splitting it from now on, then to the
// request, which goes through the usage form flow like a start or a stop.
// FEATURE: application-session

#include "application.hpp"
#include "../platform.hpp"
#include <string>

#ifdef HAS_LVGL_DISPLAY
void Application::openProjects() {
  this->projectSwitchUsageId = 0;
  Display::projectSelectScreen.setSwitchTarget(false);
  Display::projectSelectScreen.setSelectedProject(this->selectedProjectId);
  Display::projectSelectScreen.setResourceName(this->resourceNameOf(this->selectedResourceId));
  Display::projectSelectScreen.begin();
  Display::transitionToScreen(&Display::projectSelectScreen);
}

bool Application::requestProjectsPage(uint32_t page, const std::string &search) {
  if (page == 0) {
    page = 1;
  }
  return this->api.requestProjectsOfUser(page, search);
}

void Application::clearProjectSelection() {
  this->clearSelectedProject();
  this->projectSwitchUsageId = 0;
  lv_lock();
  Display::projectSelectScreen.resetProjectsSearch();
  lv_unlock();
  this->projectsCurrentPage = 1;
  this->projectsTotalCount = 0;
  this->projectsHasMore = false;
  this->projectsOfUserResponse.count = 0;
  this->projectsOfUserResponse.page = 1;
  this->projectsOfUserResponse.total = 0;
  this->projectsOfUserResponse.limit = API::MAX_PROJECTS_PER_PAGE;
  this->projectsOfUserResponse.hasMore = false;
  this->projectsOfUserResponse.search.clear();
  this->projectsOfUserResponseUpdated = true;
 }

void Application::clearSelectedProject() {
  this->selectedProjectId = 0;
  this->selectedProjectName.clear();
  lv_lock();
  Display::resourceDetailsScreen.setSelectedProject(0, nullptr);
  lv_unlock();
}

void Application::handleProjectSelection(uint32_t projectId,
                                         const std::string &projectName) {
  this->selectedProjectId = projectId;
  this->selectedProjectName = projectName;
  Display::resourceDetailsScreen.setSelectedProject(projectId,
                                                    projectName.c_str());
}

void Application::openProjectSwitch() {
  for (uint16_t i = 0; i < this->resourceList.count; ++i) {
    const auto &resource = this->resourceList.items[i];
    if (resource.id != this->selectedResourceId || !resource.canSwitchProject) continue;
    this->projectSwitchResourceId = resource.id;
    this->projectSwitchUsageId = resource.ownUsageId;
    this->projectSwitchFromProjectId = resource.ownProjectId;
    Display::projectSelectScreen.setSwitchTarget(true, resource.ownProjectId);
    // No highlight: the current project is the disabled entry, and its caption has to stay readable.
    Display::projectSelectScreen.setSelectedProject(0);
    Display::projectSelectScreen.setResourceName(resource.name);
    // Every switch starts on the first page of all projects, not where the picker was last left.
    Display::projectSelectScreen.resetProjectsSearch();
    Display::projectSelectScreen.begin();
    Display::transitionToScreen(&Display::projectSelectScreen);
    return;
  }
}

ProjectSwitchRow::State Application::projectSwitchRowState(const API::ResourceBrief &resource, uint32_t usageId) const {
  return ProjectSwitchRow::of({resource.ownUsageId, resource.canSwitchProject, resource.ownProjectId}, usageId,
                              this->projectSwitchFromProjectId);
}

// The session the picker, the choice or the usage forms of a switch are for has ended, was moved elsewhere, or is no
// longer offered for a switch: they close. The picker and the choice close silently (nothing typed yet); open forms say
// why (ATT-1459). A request whose forms have not come yet is checked when they come (handleFormsRequest); its refreshed
// row may also precede the answer.
void Application::closeStaleProjectSwitch(const API::ResourceBrief &resource) {
  if (this->cardAuthenticationData.username != this->resourceList.authenticatedUsername) return;
  const bool picking = this->projectSwitchUsageId != 0 && Display::isActive(&Display::projectSelectScreen);
  const bool choosing = this->projectSwitchUsageId != 0 && Display::isActive(&Display::projectChangeModeScreen);
  const bool filling = this->pendingActionType == PENDING_ACTION_SWITCH_PROJECT && this->hasPendingFormRequest;
  if (!picking && !choosing && !filling) return;
  const bool open = picking || choosing;
  const uint32_t resourceId = open ? this->projectSwitchResourceId : this->pendingActionResourceId;
  const uint32_t usageId = open ? this->projectSwitchUsageId : this->pendingActionUsageId;
  if (resource.id != resourceId) return;
  // Moving the whole session elsewhere keeps its record; the picker and the choice would describe the old project,
  // and answering the forms would override that move or split under another project than the choice named.
  const ProjectSwitchRow::State row = this->projectSwitchRowState(resource, usageId);
  if (row == ProjectSwitchRow::State::Current) return;
  if (open) {
    this->cancelProjectPicker();
    return;
  }
  this->abandonStaleProjectSwitch(row);
}

bool Application::projectSwitchFormsAreStale(const API::ResourceUsageFormRequest &request) {
  if (this->pendingActionType != PENDING_ACTION_SWITCH_PROJECT) return false;
  if (this->cardAuthenticationData.username != this->resourceList.authenticatedUsername) return false;
  for (uint16_t i = 0; i < this->resourceList.count; ++i) {
    const auto &resource = this->resourceList.items[i];
    if (resource.id != request.resourceId) continue;
    const ProjectSwitchRow::State row = this->projectSwitchRowState(resource, this->pendingActionUsageId);
    if (row == ProjectSwitchRow::State::Current) return false;
    // The server waits for these forms: cancel them as a closed form would, then say why.
    this->hasPendingServerFormFlow = true;
    this->pendingFormRequestResourceId = request.resourceId;
    this->pendingFormRequestAction = request.action;
    this->abandonStaleProjectSwitch(row);
    return true;
  }
  return false;
}

void Application::abandonStaleProjectSwitch(ProjectSwitchRow::State row) {
  const bool returnToList = this->returnToListAfterAction;
  this->logger.warnf("Project switch abandoned: the session changed meanwhile");
  this->handleFormsCancel();
  this->showProjectNotChanged(row == ProjectSwitchRow::State::Gone ? FirmwareI18n::Message::ErrorSwitchSessionGone
                                                                   : FirmwareI18n::Message::ErrorSwitchSessionChanged,
                              returnToList);
}

void Application::showProjectNotChanged(FirmwareI18n::Message reason, bool returnToList) {
  this->beeper.errorBeep();
  this->showStatus(StatusScreen::warning(FirmwareI18n::Message::ProjectNotChanged, reason), returnToList);
}

void Application::handleProjectPicked(uint32_t projectId, const std::string &projectName) {
  if (this->projectSwitchUsageId == 0) {
    this->handleProjectSelection(projectId, projectName);
    Display::returnFromTransient();
    return;
  }
  this->projectSwitchToProjectId = projectId;
  Display::returnFromTransient();
  this->openProjectChangeModes(projectId == 0 ? std::string() : projectName);
}

void Application::openProjectChangeModes(const std::string &newProjectName) {
  for (uint16_t i = 0; i < this->resourceList.count; ++i) {
    const auto &resource = this->resourceList.items[i];
    if (resource.id != this->projectSwitchResourceId) continue;
    Display::projectChangeModeScreen.configure(
        {.resourceName = resource.name,
         .currentProjectName = resource.ownProjectName,
         .newProjectName = newProjectName,
         .continuation = resource.ownSessionContinued,
         .onChoose = [this](API::ProjectChangeMode mode) { this->handleProjectChangeMode(mode); },
         .onCancel = [this]() { this->cancelProjectPicker(); }});
    Display::transitionToScreen(&Display::projectChangeModeScreen);
    return;
  }
  this->projectSwitchUsageId = 0;
}

void Application::handleProjectChangeMode(API::ProjectChangeMode mode) {
  const uint32_t resourceId = this->projectSwitchResourceId;
  const uint32_t usageId = this->projectSwitchUsageId;
  const uint32_t projectId = this->projectSwitchToProjectId;
  this->projectSwitchUsageId = 0;
  Display::returnFromTransient();
  if (usageId != 0) this->startProjectSwitch(resourceId, usageId, projectId, mode);
}

void Application::cancelProjectPicker() {
  this->projectSwitchUsageId = 0;
  Display::returnFromTransient();
}

void Application::startProjectSwitch(uint32_t resourceId, uint32_t usageId, uint32_t projectId,
                                     API::ProjectChangeMode mode) {
  if (!this->unlocked || !this->pendingUiAction.empty() || this->waitingForResourceRefresh) return;
  this->pendingUiAction = "SWITCH_SESSION_PROJECT";
  this->pendingUiResourceId = resourceId;
  this->pendingUiStartedAt = millis();
  this->showReaderActionProgress(FirmwareI18n::Message::SwitchingProject);
  this->beginActionPause();
  this->pendingActionType = PENDING_ACTION_SWITCH_PROJECT;
  this->pendingActionResourceId = resourceId;
  this->pendingActionProjectId = projectId;
  this->pendingActionUsageId = usageId;
  this->pendingActionIsTakeover = false;
  this->pendingProjectChangeMode = mode;
  this->hasPendingFormRequest = false;
  this->formFlowSubmitted = false;
  this->api.switchSessionProject(resourceId, usageId, projectId, this->projectSwitchFromProjectId, mode);
}
#endif
