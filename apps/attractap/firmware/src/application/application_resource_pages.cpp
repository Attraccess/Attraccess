// The pages behind the resource page (ATT-1581): its description, all of a maintenance and the faults, and the
// consumption of the own session. The last two show what the reader knows now, for as long as they are open.
// FEATURE: application-session

#include "application.hpp"
#include "../platform.hpp"
#include "../utils.hpp"
#include "../display/shared/maintenanceText.hpp"
#include "../display/shared/meterText.hpp"
#include "../display/shared/sessionOccupancy.hpp"

#ifdef HAS_LVGL_DISPLAY
using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace {
Text supplied(const std::string &text) {
  return Text::literal(text) /* i18n-data: Server-supplied reason, name, reading or rate; preserve exact contents. */;
}

std::string joined(const std::vector<std::string> &names) {
  std::string all;
  for (const std::string &name : names) all += (all.empty() ? "" : ", ") + name;
  return all;
}

FactsScreen::Section maintenanceSection(const std::string &reason, const ApiMaintenance::ReaderTime &start,
                                        const ApiMaintenance::ReaderTime &end, bool overdue) {
  FactsScreen::Section section;
  section.tone = FactsScreen::Tone::Attention;
  section.title = MaintenanceText::isOverdue(overdue, end) ? Message::InMaintenanceOverdue : Message::UnderMaintenance;
  if (reason.empty()) section.text = Message::MaintenanceNoReason;
  else section.text = supplied(reason);
  if (start.known()) section.facts.push_back({Message::MaintenanceSince, MaintenanceText::dayAndTime(start)});
  section.facts.push_back({Message::MaintenanceExpectedEnd, end.known() ? MaintenanceText::expectedEnd(end) : Text(Message::MaintenanceEndOpen)});
  return section;
}
} // namespace

void Application::openDescription() {
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return;
  ManageTextScreen::Config config;
  config.title = Message::AboutThisResource;
  config.resourceName = resource->name;
  config.onBack = [] { Display::returnFromTransient(); };
  // Also here the name has one line; the whole of it stands before the description.
  if (Display::resourceDetailsScreen.nameIsShortened()) config.text = resource->name;
  if (!resource->description.empty()) config.text += (config.text.empty() ? "" : "\n\n") + resource->description;
  if (config.text.empty()) return;
  this->manageReport = {};
  Display::manageTextScreen.configure(std::move(config));
  Display::transitionToScreen(&Display::manageTextScreen);
}

void Application::openBlockedDetails() { this->openFacts(FactsPage::Blocked); }
void Application::openConsumption() { this->openFacts(FactsPage::Consumption); }

void Application::openFacts(FactsPage page) {
  this->factsPage = page;
  if (this->refreshFacts()) Display::transitionToScreen(&Display::factsScreen);
  // "Cancel" of a question about a fault that has gone in the meantime: there is no page to go back to.
  else if (Display::transientActive()) Display::returnFromTransient();
}

// Nothing left to show: the maintenance or the session is over, or the person has signed out.
void Application::tickFacts() {
  if (!Display::isActive(&Display::factsScreen) || millis() - this->factsRefreshedAt < 500) return;
  if (!this->refreshFacts()) Display::returnFromTransient();
}

bool Application::refreshFacts() {
  this->factsRefreshedAt = millis();
  const auto *resource = this->unlocked ? this->selectedResourceBrief() : nullptr;
  if (!resource) return false;
  FactsScreen::Config config;
  config.resourceName = resource->name;
  config.onBack = [] { Display::returnFromTransient(); };
  const bool shown = this->factsPage == FactsPage::Blocked ? this->blockedFacts(*resource, config) : this->consumptionFacts(config);
  if (shown) Display::factsScreen.show(std::move(config));
  return shown;
}

bool Application::blockedFacts(const API::ResourceBrief &resource, FactsScreen::Config &config) {
  const bool maintenance = resource.isUnderMaintenance, fault = !resource.isHealthy;
  if (!maintenance && !fault) return false;
  config.title = !fault ? Message::MaintenanceHeading : !maintenance ? Message::FaultsHeading : Message::MaintenanceAndFaultsHeading;
  const ManageDetails *details = this->currentManageDetails();
  const bool personal = this->listIsPersonal();
  // Somebody who may work on the machine needs no names of others who may.
  const bool showTeam = maintenance && personal && !resource.canManageMaintenance;
  const std::string team = joined(resource.introducerDisplayNames.size() == resource.introducers.size() ? resource.introducerDisplayNames
                                                                                                        : resource.introducers);
  if (maintenance && resource.maintenance.count > 0) {
    if (details && !details->maintenances.empty()) {
      for (const auto &entry : details->maintenances)
        config.sections.push_back(maintenanceSection(entry.reason, entry.start, entry.end, entry.overdue));
    } else {
      const auto &listed = resource.maintenance;
      config.sections.push_back(maintenanceSection(listed.reason, listed.start, listed.end, listed.overdue));
      if (listed.reasonShortened) this->offerFullReason(config.sections.back());
    }
    if (showTeam && !team.empty()) config.footer = Text::format(Message::MaintenanceTeam, {supplied(team)});
  } else if (maintenance) {
    // An older server sends neither reason nor end.
    FactsScreen::Section section;
    section.tone = FactsScreen::Tone::Attention;
    section.title = Message::UnderMaintenance;
    section.text = Message::ThisResourceIsUnavailableDuringMaintenanceOnlyThePeopleListedBelowMayPerformMain;
    section.note = team.empty() ? Text(Message::NoIntroducerAvailable) : supplied(team);
    config.sections.push_back(std::move(section));
  }
  if (!fault) return true;

  const bool mayClear = personal && resource.maintenanceManagement.allowed;
  const auto addFault = [&](const std::string &text) -> FactsScreen::Section & {
    FactsScreen::Section section;
    section.tone = FactsScreen::Tone::Danger;
    section.title = Message::OutOfOrder;
    if (!resource.maintenanceSupported) section.note = Message::ThisResourceIsCurrentlyUnavailableAndCannotBeUsed;
    if (text.empty()) section.text = Message::NoReasonProvided;
    else section.text = supplied(text);
    config.sections.push_back(std::move(section));
    return config.sections.back();
  };
  if (!details || details->faults.empty()) {
    addFault(resource.healthReason);
    return true;
  }
  for (const auto &entry : details->faults) {
    auto &section = addFault(entry.text);
    if (entry.reportedAt.known()) section.note = Text::format(Message::LastReported, {MaintenanceText::dayAndTime(entry.reportedAt, true)});
    if (!mayClear) continue;
    section.button = Message::MarkAsHealthy;
    section.onTap = [this, id = entry.id] { this->openClearFault(id); };
  }
  return true;
}

// The list carries the start of a long reason. The rest is on its way, or its request failed and can be repeated.
void Application::offerFullReason(FactsScreen::Section &section) {
  if (this->manageDetails.requestId != 0) {
    section.note = Message::PleaseWait;
    return;
  }
  section.note = Message::CouldNotBeLoaded;
  section.button = Message::TryAgain;
  section.onTap = [this] {
    const auto *resource = this->selectedResourceBrief();
    if (!resource) return;
    this->manageDetails = {};
    this->loadManageDetails(*resource);
    this->refreshFacts();
  };
}

bool Application::consumptionFacts(FactsScreen::Config &config) {
  bool fresh = false;
  const API::UsageStats *stats = Display::resourceDetailsScreen.sessionConsumption(fresh);
  if (!stats) return false;
  config.title = Message::Consumption;
  for (const auto &meter : stats->meters) {
    FactsScreen::Section section;
    section.facts.push_back({supplied(meter.name), !fresh || meter.value.empty() ? Text(Message::WaitForReading) : supplied(MeterText::decimal(meter.value))});
    if (meter.creditsPerUnit >= 0 && !meter.formattedRate.empty())
      section.note = Text::format(Message::RatePerUnit, {supplied(meter.formattedRate)});
    config.sections.push_back(std::move(section));
  }
  FactsScreen::Section operating;
  Text duration = Message::NoData;
  if (fresh && stats->operatingDurationMs >= 0) {
    duration = Text::literal(millisToTimeString(stats->operatingDurationMs)) /* i18n-data: Supplied duration; the caption above owns its meaning. */;
    if (stats->isOperating >= 0)
      duration = Text::format(Message::OperatingState, {duration, stats->isOperating ? Message::Running : Message::Idle});
  }
  operating.facts.push_back({Message::OperatingTime, duration});
  config.sections.push_back(std::move(operating));
  return true;
}
#endif
