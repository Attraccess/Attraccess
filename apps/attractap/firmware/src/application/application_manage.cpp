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
  } else {
    maintenance.title = Message::ManageFinishMaintenance;
    maintenance.titleHighlighted = true;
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
  tiles.push_back(std::move(reports));
}

bool Application::selectedListIsPersonal() const {
  return this->unlocked && this->cardAuthenticationData.username == this->resourceList.authenticatedUsername;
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
  if (!Display::isActive(&Display::manageScreen)) return;
  // Nothing left to manage: back to the details, which have no button any more.
  if (tiles.empty()) Display::returnFromTransient();
  else Display::manageScreen.setTiles(std::move(tiles));
}

void Application::openManage() {
  const auto *resource = this->selectedListIsPersonal() ? this->selectedResourceBrief() : nullptr;
  if (!resource) return;
  auto tiles = this->manageTiles(*resource);
  if (tiles.empty()) return;
  Display::manageScreen.setTiles(std::move(tiles));
  Display::manageScreen.configure(resource->name, [] { Display::returnFromTransient(); });
  Display::transitionToScreen(&Display::manageScreen);
}

void Application::tickManage() {
  const uint32_t now = millis();
  if (Display::isActive(&Display::manageScreen) && now - this->manageTilesRefreshedAt > 1000) this->refreshManage();
}
#endif
