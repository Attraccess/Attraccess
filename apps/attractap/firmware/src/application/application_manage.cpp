// "Manage" on the resource details (ATT-1567): what the signed-in person may manage here, and the requests behind it.
// FEATURE: application-manage

#include "application.hpp"
#include "../platform.hpp"
#include "../display/shared/maintenanceText.hpp"

#ifdef HAS_LVGL_DISPLAY
// Every action of "Manage", in display order. This is the one place that decides whether the button shows: it does as
// soon as there is a tile.
std::vector<ManageTile> Application::manageTiles(const API::ResourceBrief &resource) {
  std::vector<ManageTile> tiles;
  this->addMaintenanceTiles(resource, tiles);
  this->addIntroductionTiles(resource, tiles);
  return tiles;
}

void Application::addMaintenanceTiles(const API::ResourceBrief &resource, std::vector<ManageTile> &tiles) {
  const auto &management = resource.maintenanceManagement;
  if (!management.allowed || !management.licensed) return;
  using FirmwareI18n::Message;
  using FirmwareI18n::Text;

  ManageTile maintenance;
  if (resource.maintenance.count == 0) {
    maintenance.title = Message::ManageStartMaintenance;
    maintenance.context = Message::ManageStartMaintenanceHint;
    maintenance.onTap = [this] {
      this->manageReport = {};
      this->openMaintenanceStart();
    };
  } else {
    maintenance.title = Message::ManageFinishMaintenance;
    maintenance.titleHighlighted = true;
    maintenance.onTap = [this] { this->openMaintenanceFinish(); };
    maintenance.context = Text::format(Message::ManageRunningSince, {MaintenanceText::timeOrDay(resource.maintenance.start)});
  }
  tiles.push_back(std::move(maintenance));

  ManageTile reports;
  reports.title = Message::ReportedProblems;
  reports.count = management.openReports;
  reports.context = management.openReports == 0 ? Text(Message::NoneOpen)
      : management.hasNewestReport
          ? Text::format(Message::NewestReport, {MaintenanceText::age(MaintenanceText::newestReportAge(management))})
          : MaintenanceText::reportCount(management.openReports);
  reports.onTap = [this] { this->openReports(); };
  tiles.push_back(std::move(reports));
}

bool Application::selectedListIsPersonal() const {
  return this->unlocked && this->cardAuthenticationData.username == this->resourceList.authenticatedUsername;
}

static bool maintains(const API::ResourceBrief *resource) {
  return resource && resource->maintenanceManagement.allowed && resource->maintenanceManagement.licensed;
}

void Application::refreshManage() {
  ManagePage::setUser(this->cardAuthenticationData.displayName.empty() ? this->cardAuthenticationData.username
                                                                      : this->cardAuthenticationData.displayName);
  const auto *resource = this->selectedListIsPersonal() ? this->selectedResourceBrief() : nullptr;
  auto tiles = resource ? this->manageTiles(*resource) : std::vector<ManageTile>();
  uint32_t count = 0;
  for (const auto &tile : tiles) count += tile.count;
  Display::resourceDetailsScreen.setManageButton(!tiles.empty(), count);
  this->manageTilesRefreshedAt = millis();
  if (resource) this->loadManageDetails(*resource);
  if (resource && Display::isActive(&Display::manageTextScreen) && this->manageReport.id != 0 && this->manageRequest.id == 0 &&
      this->manageReportInMaintenance != resource->isUnderMaintenance)
    this->showReport();
  if (resource && this->manageReportsPage != 0 && this->manageRequest.id == 0 && Display::isActive(&Display::manageListScreen) &&
      maintains(resource) && resource->maintenanceManagement.openReports != this->manageReportsOpen)
    this->loadReports(this->manageReportsPage, true);
  if (!Display::isActive(&Display::manageScreen)) return;
  if (!tiles.empty()) return Display::manageScreen.setTiles(std::move(tiles));
  if (this->manageOpenedAsMaintainer && !maintains(resource)) {
    this->beeper.errorBeep();
    this->showStatus(StatusScreen::warning(FirmwareI18n::Message::NoLongerPossible, FirmwareI18n::Message::NoLongerAllowedToManage));
  } else {
    // Nothing left to manage: back to the details, which have no button any more.
    Display::returnFromTransient();
  }
}

void Application::openManage() {
  const auto *resource = this->selectedListIsPersonal() ? this->selectedResourceBrief() : nullptr;
  auto tiles = resource ? this->manageTiles(*resource) : std::vector<ManageTile>();
  if (tiles.empty()) {
    if (Display::transientActive()) Display::returnFromTransient();
    return;
  }
  this->manageOpenedAsMaintainer = maintains(resource);
  Display::manageScreen.setTiles(std::move(tiles));
  Display::manageScreen.configure(resource->name, [] { Display::returnFromTransient(); });
  Display::transitionToScreen(&Display::manageScreen);
}

void Application::tickManage() {
  const uint32_t now = millis();
  if (this->manageRequest.id != 0) {
    if (!this->unlocked || !this->resourceIsSelected) {
      this->cancelManageRequest();
    } else if (now - this->manageRequest.sentAt > MANAGE_REQUEST_TIMEOUT_MS) {
      API::MaintenanceAnswer answer;
      answer.requestId = this->manageRequest.id;
      answer.error = "REQUEST_FAILED";
      this->handleMaintenanceAnswer(answer);
    }
  }
  // Not answered, or answered with an error: without the faults one by one there is no button to clear them.
  if (this->manageDetails.resourceId != 0 && !this->manageDetails.loaded && now - this->manageDetails.requestedAt > MANAGE_REQUEST_TIMEOUT_MS) {
    this->manageDetails.requestId = 0;
    const auto *resource = this->selectedListIsPersonal() ? this->selectedResourceBrief() : nullptr;
    if (resource) this->loadManageDetails(*resource);
  }
  if (Display::isActive(&Display::manageScreen) && now - this->manageTilesRefreshedAt > 1000) this->refreshManage();
}

void Application::forgetManage() {
  this->cancelManageRequest();
  this->manageDetails = {};
  this->manageReport = {};
  this->manageReportBack = nullptr;
  this->manageReportsPage = 0;
  Display::resourceDetailsScreen.setFaults(0, {});
}

void Application::awaitManageAnswer(uint32_t requestId, std::function<void(const API::MaintenanceAnswer &)> onAnswer) {
  this->cancelManageRequest();
  this->manageRequest = {requestId, millis(), std::move(onAnswer)};
  this->beginActionPause();
}

void Application::cancelManageRequest() {
  if (this->manageRequest.id == 0) return;
  this->manageRequest = {};
  this->endActionPause();
}

void Application::handleMaintenanceAnswer(const API::MaintenanceAnswer &answer) {
  if (answer.requestId == 0) return;
  if (answer.requestId == this->manageDetails.requestId) return this->storeManageDetails(answer);
  if (answer.requestId != this->manageRequest.id) return; // cancelled, or given up on
  // Moved out: the callback may send the next request.
  const auto onAnswer = std::move(this->manageRequest.onAnswer);
  this->cancelManageRequest();
  if (!answer.success()) this->beeper.errorBeep();
  if (onAnswer) onAnswer(answer);
}

bool Application::manageRefused(const API::MaintenanceAnswer &answer) {
  if (answer.error != "MAINTENANCE_NOT_LICENSED" && answer.error != "MAINTENANCE_NOT_ALLOWED" && answer.error != "RESOURCE_NOT_FOUND")
    return false;
  this->showManageResult(StatusScreen::warning(FirmwareI18n::Message::NoLongerPossible, FirmwareI18n::Message::NoLongerAllowedToManage));
  return true;
}

// The outcome of an action. The current list comes meanwhile, so the screen after it is up to date.
void Application::showManageResult(StatusScreen::Config config, std::function<void()> next) {
  config.messageLines = 2;
  this->manageDetails.loaded = false;
  this->manageDetails.basis.clear();
  this->api.requestResourceList();
  this->showStatus(std::move(config), false, std::move(next));
}

// What of a list entry its maintenances and faults depend on.
static std::string manageBasis(const API::ResourceBrief &resource) {
  const auto &listed = resource.maintenance;
  return std::to_string(listed.count) + '|' + listed.reason + '|' + std::to_string(listed.start.epoch) + '|' +
         std::to_string(listed.end.epoch) + '|' + (resource.isHealthy ? "" : "!") + std::to_string(resource.healthReasonHash);
}

void Application::loadManageDetails(const API::ResourceBrief &resource) {
  if (!resource.maintenanceSupported) return;
  auto &details = this->manageDetails;
  const bool same = details.resourceId == resource.id && details.basis == manageBasis(resource);
  // After a failure it waits before it asks again.
  if (same && (details.loaded || details.requestId != 0 || millis() - details.requestedAt < MANAGE_REQUEST_TIMEOUT_MS)) return;
  if (resource.maintenance.count == 0 && resource.isHealthy) {
    details = {};
    Display::resourceDetailsScreen.setFaults(resource.id, {});
    return;
  }
  // Those of another resource must not stay; the old ones of this resource do until the new ones are here.
  if (details.resourceId != resource.id) details = {};
  details.resourceId = resource.id;
  details.basis = manageBasis(resource);
  details.loaded = false;
  details.requestedAt = millis();
  details.requestId = this->api.requestMaintenanceDetails(resource.id);
}

void Application::storeManageDetails(const API::MaintenanceAnswer &answer) {
  auto &details = this->manageDetails;
  details.requestId = 0;
  // Without them the card shows the text of the list; tickManage() asks again.
  details.loaded = answer.success();
  if (!answer.success()) {
    details.requestedAt = millis();
    return;
  }
  details.maintenances = answer.maintenances;
  details.faults = answer.faults;
  Display::resourceDetailsScreen.setFaults(details.resourceId, details.faults);
}

const ApplicationManageState::ManageDetails *Application::currentManageDetails() const {
  const auto *resource = this->selectedResourceBrief();
  const auto &details = this->manageDetails;
  return resource && details.loaded && details.resourceId == resource->id && details.basis == manageBasis(*resource) ? &details : nullptr;
}
#endif
