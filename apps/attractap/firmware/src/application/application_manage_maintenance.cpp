// Maintenance behind "Manage" (ATT-1567): its full reason, starting and finishing one.
// FEATURE: application-manage

#include "application.hpp"
#include "../display/shared/maintenanceText.hpp"

#ifdef HAS_LVGL_DISPLAY
using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace {
// The editor takes 500 characters, so a longer report starts there with its beginning.
std::string firstCharacters(const std::string &text, size_t limit) {
  size_t count = 0;
  for (size_t i = 0; i < text.size(); ++i)
    if ((static_cast<unsigned char>(text[i]) & 0xC0) != 0x80 && ++count > limit) return text.substr(0, i);
  return text;
}

Text nameText(const std::string &name) {
  return FirmwareI18n::Text::literal(name) /* i18n-data: Server-supplied resource or person name; preserve exact contents. */;
}
Text reasonText(const std::string &reason) {
  if (reason.empty()) return Message::MaintenanceNoReason;
  return FirmwareI18n::Text::literal(reason) /* i18n-data: User-supplied maintenance reason; preserve exact contents. */;
}

// "Kim Sommer is using it": a maintenance does not end a running session. Empty when nobody is.
Text usedBy(const API::ResourceBrief &resource, const std::string &username) {
  if (!resource.hasActiveUsage && resource.activeSessionCount == 0) return {};
  if (resource.isMultiSession() && resource.activeSessionCount > 1)
    return Text::format(Message::UsedByMany, {MaintenanceText::number(resource.activeSessionCount)});
  if (resource.isOwnedBy(username, true)) return Message::UsedByYou;
  return Text::format(Message::UsedByOther, {nameText(resource.activeUserDisplayName[0] ? resource.activeUserDisplayName : resource.activeUser)});
}
}

// The card shows three lines; this shows all of it, for everybody.
void Application::openMaintenanceReasonText() {
  const auto *resource = this->selectedResourceBrief();
  if (!resource || resource->maintenance.count == 0) return;
  this->manageReport = {};
  ManageTextScreen::Config config;
  config.title = Message::MaintenanceReasonHeading;
  config.resourceName = resource->name;
  config.onBack = [this] {
    this->cancelManageRequest();
    Display::returnFromTransient();
  };
  config.loading = Message::PleaseWait;
  config.failure = Message::CouldNotBeLoaded;
  config.onRetry = [this] { this->openMaintenanceReasonText(); };
  const auto join = [](const std::vector<API::ActiveMaintenance> &maintenances) {
    std::string text;
    for (const auto &entry : maintenances)
      if (!entry.reason.empty()) text += (text.empty() ? "" : "\n\n") + entry.reason;
    return text;
  };
  if (const auto *details = this->currentManageDetails()) config.text = join(details->maintenances);
  else if (!resource->maintenance.reasonShortened) config.text = resource->maintenance.reason;
  if (!config.text.empty()) {
    Display::manageTextScreen.configure(std::move(config));
  } else {
    Display::manageTextScreen.showLoading(config);
    this->awaitManageAnswer(this->api.requestMaintenanceDetails(resource->id), [config, join](const API::MaintenanceAnswer &answer) {
      if (!answer.success()) return Display::manageTextScreen.showFailure();
      auto loaded = config;
      loaded.text = join(answer.maintenances);
      Display::manageTextScreen.configure(std::move(loaded));
    });
  }
  if (!Display::isActive(&Display::manageTextScreen)) Display::transitionToScreen(&Display::manageTextScreen);
}

// From the tile, or from the report in `manageReport`, which then is the reason.
void Application::openMaintenanceStart() {
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return;
  const bool fromReport = this->manageReport.id != 0;
  MaintenanceStartScreen::Config config;
  config.subtitle = usedBy(*resource, this->cardAuthenticationData.username);
  config.subtitleHighlighted = !config.subtitle.empty();
  if (config.subtitle.empty())
    config.subtitle = fromReport ? Text::format(Message::FromReportOf, {this->manageReport.reporter.empty() ? Text(Message::UnknownReporter) : nameText(this->manageReport.reporter)})
                                 : nameText(resource->name);
  if (fromReport) config.reason = this->manageReport.text;
  config.onEditReason = [this] { this->openMaintenanceStartText(); };
  config.onStart = [this] { this->sendMaintenanceStart(); };
  config.onCancel = [this, fromReport] {
    if (fromReport) this->showReport();
    else this->openManage();
  };
  Display::maintenanceStartScreen.configure(std::move(config));
  Display::transitionToScreen(&Display::maintenanceStartScreen);
}

void Application::openMaintenanceStartText() {
  const std::string initial = firstCharacters(Display::maintenanceStartScreen.reason(), MaintenanceReasonScreen::MaxCharacters);
  const auto back = [] { Display::transitionToScreen(&Display::maintenanceStartScreen); };
  MaintenanceReasonScreen::Config config{
      this->selectedResourceName(), Message::ApplyText,
      [initial, back](const std::string &reason) {
        // Unchanged: a report longer than the editor keeps its full text.
        if (reason != MaintenanceReasonScreen::trimmed(initial)) Display::maintenanceStartScreen.setReason(reason);
        back();
      },
      back, initial};
  config.title = Message::MaintenanceReasonHeading;
  config.placeholder = Message::MaintenanceReasonExample;
  // Without a reason the server takes the text of the report, so that one cannot be emptied.
  config.minCharacters = this->manageReport.id != 0 ? 1 : 0;
  Display::maintenanceReasonScreen.configure(std::move(config));
  Display::transitionToScreen(&Display::maintenanceReasonScreen);
}

void Application::sendMaintenanceStart() {
  if (this->manageRequest.id != 0) return;
  auto &form = Display::maintenanceStartScreen;
  const uint32_t reportId = this->manageReport.id;
  const std::string reason = reportId != 0 && !form.reasonChanged() ? std::string() : form.reason();
  form.showProgress(Message::StartingMaintenance);
  this->awaitManageAnswer(
      this->api.startMaintenance(this->selectedResourceId, reason, form.durationMinutes(), reportId),
      [this, reportId](const API::MaintenanceAnswer &answer) {
        if (answer.success())
          this->showManageResult(StatusScreen::success(Message::MaintenanceStarted, reportId != 0 ? Text(Message::MaintenanceStartedReportDone)
                                                                                                  : nameText(this->selectedResourceName())));
        else if (answer.error == "MAINTENANCE_ALREADY_ACTIVE")
          this->showManageResult(StatusScreen::warning(Message::AlreadyInMaintenance, Message::SomebodyStartedMaintenance));
        else if (answer.error == "MAINTENANCE_REPORT_RESOLVED")
          this->showReportHandled();
        else if (!this->manageRefused(answer))
          Display::maintenanceStartScreen.showError(Message::ActionFailedTapToRetry);
      });
}

void Application::openMaintenanceFinish() {
  this->manageReportsPage = 0; // the same list screen now shows maintenances
  if (this->currentManageDetails()) return this->pickMaintenanceToFinish();
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return;
  ManageListScreen::Config config;
  config.title = Message::ManageFinishMaintenance;
  config.resourceName = resource->name;
  config.onBack = [this] {
    this->cancelManageRequest();
    this->openManage();
  };
  config.loading = Message::PleaseWait;
  config.failure = Message::CouldNotBeLoaded;
  config.onRetry = [this] { this->openMaintenanceFinish(); };
  Display::manageListScreen.configure(std::move(config));
  if (!Display::isActive(&Display::manageListScreen)) Display::transitionToScreen(&Display::manageListScreen);
  this->awaitManageAnswer(this->api.requestMaintenanceDetails(resource->id), [this](const API::MaintenanceAnswer &answer) {
    if (!answer.success()) return Display::manageListScreen.showFailure();
    this->manageDetails.maintenances = answer.maintenances;
    this->manageDetails.faults = answer.faults;
    this->pickMaintenanceToFinish();
  });
}

void Application::pickMaintenanceToFinish() {
  const auto &maintenances = this->manageDetails.maintenances;
  if (maintenances.empty())
    return this->showManageResult(StatusScreen::warning(Message::AlreadyFinished, Message::SomebodyFinishedMaintenance));
  if (maintenances.size() == 1) return this->askToFinishMaintenance(maintenances.front());
  ManageListScreen::Config config;
  config.title = Message::WhichMaintenanceToFinish;
  config.resourceName = this->selectedResourceName();
  config.onBack = [this] { this->openManage(); };
  Display::manageListScreen.configure(std::move(config));
  std::vector<ManageListScreen::Row> rows;
  for (const auto &entry : maintenances) {
    // One line; the question shows more of it.
    std::string line = firstCharacters(entry.reason, 80);
    for (char &c : line)
      if (c == '\n' || c == '\r') c = ' ';
    const Text start = MaintenanceText::timeOrDate(entry.start);
    rows.push_back({reasonText(line),
                    !entry.end.known() ? Text::format(Message::MaintenanceSinceEndOpen, {start})
                    : MaintenanceText::isOverdue(entry.overdue, entry.end)
                        ? Text::format(Message::MaintenanceSinceOverdue, {start})
                        : Text::format(Message::MaintenanceSinceUntil, {start, MaintenanceText::timeOrDate(entry.end)}),
                    [this, id = entry.id] {
                      for (const auto &active : this->manageDetails.maintenances)
                        if (active.id == id) return this->askToFinishMaintenance(active);
                      // Finished elsewhere meanwhile: the choice between the others.
                      this->openMaintenanceFinish();
                    }});
  }
  Display::manageListScreen.showRows(std::move(rows));
  if (!Display::isActive(&Display::manageListScreen)) Display::transitionToScreen(&Display::manageListScreen);
}

void Application::askToFinishMaintenance(const API::ActiveMaintenance &maintenance) {
  const auto *resource = this->selectedResourceBrief();
  if (!resource) return;
  using Line = ManageQuestionScreen::Line;
  const auto &details = this->manageDetails;
  const bool several = details.maintenances.size() > 1;
  ManageQuestionScreen::Config config;
  config.about = nameText(resource->name);
  config.title = Message::FinishMaintenanceQuestion;
  config.lines.push_back({reasonText(maintenance.reason), maintenance.reason.empty() ? Line::Color::Muted : Line::Color::Text, 3});
  if (!resource->isHealthy)
    config.lines.push_back({details.faults.empty() || details.faults.front().name.empty()
                                ? Text(Message::StaysBlockedByFault)
                                : Text::format(Message::StaysBlockedByFaultOf, {nameText(details.faults.front().name)}),
                            Line::Color::Danger});
  else config.lines.push_back({several ? Message::StaysInOtherMaintenance : Message::EverybodyCanUseItAfterwards,
                               several ? Line::Color::Warning : Line::Color::Muted});
  const uint32_t reports = resource->maintenanceManagement.openReports;
  if (reports > 0)
    config.lines.push_back({reports == 1 ? Text(Message::OneReportStillOpen)
                                         : Text::format(Message::ReportsStillOpen, {MaintenanceText::number(reports)}),
                            Line::Color::Warning});
  config.confirmLabel = Message::FinishIt;
  config.onConfirm = [this, id = maintenance.id] { this->sendMaintenanceFinish(id); };
  config.onCancel = [this, several] {
    if (several) this->pickMaintenanceToFinish();
    else this->openManage();
  };
  Display::manageQuestionScreen.configure(std::move(config));
  Display::transitionToScreen(&Display::manageQuestionScreen);
}

void Application::sendMaintenanceFinish(uint32_t maintenanceId) {
  if (this->manageRequest.id != 0) return;
  Display::manageQuestionScreen.showProgress(Message::FinishingMaintenance);
  this->awaitManageAnswer(this->api.finishMaintenance(this->selectedResourceId, maintenanceId), [this](const API::MaintenanceAnswer &answer) {
    if (answer.success())
      this->showManageResult(StatusScreen::success(
          Message::MaintenanceFinished, answer.remainingFaults > 0      ? Text(Message::StaysBlockedByFault)
                                        : answer.activeMaintenances > 0 ? Text(Message::StillInMaintenance)
                                                                        : Text::format(Message::ResourceFreeAgain, {nameText(this->selectedResourceName())})));
    else if (answer.error == "MAINTENANCE_ALREADY_FINISHED")
      this->showManageResult(StatusScreen::warning(Message::AlreadyFinished, Message::SomebodyFinishedMaintenance));
    else if (!this->manageRefused(answer))
      Display::manageQuestionScreen.showError(Message::TapAgain);
  });
}
#endif
