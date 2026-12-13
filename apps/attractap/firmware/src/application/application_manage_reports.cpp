// Problem reports behind "Manage" and faults on the resource details (ATT-1567).
// FEATURE: application-manage

#include "application.hpp"
#include "../display/shared/maintenanceText.hpp"

#ifdef HAS_LVGL_DISPLAY
using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace {
// "Coolant: Level too low" inside a sentence: "Coolant, Level too low".
std::string asPhrase(std::string fault) {
  const auto colon = fault.find(": ");
  if (colon != std::string::npos) fault[colon] = ',';
  while (!fault.empty() && fault.back() == '.') fault.pop_back();
  return fault;
}

Text nameText(const std::string &name) {
  return FirmwareI18n::Text::literal(name) /* i18n-data: Server-supplied resource, person or fault name; preserve exact contents. */;
}
Text reporterOf(const API::MaintenanceReport &report) {
  return report.reporter.empty() ? Text(Message::UnknownReporter) : nameText(report.reporter);
}
Text reporterAndTime(const API::MaintenanceReport &report) {
  return Text::format(Message::ReporterAndTime, {reporterOf(report), MaintenanceText::dayAndTime(report.createdAt)});
}
}

void Application::openReports(uint32_t page) {
  this->manageReport = {};
  ManageListScreen::Config config;
  config.title = Message::ReportedProblems;
  config.resourceName = this->selectedResourceName();
  config.onBack = [this] {
    this->cancelManageRequest();
    this->openManage();
  };
  config.loading = Message::LoadingReports;
  config.failure = Message::ReportsNotLoaded;
  config.empty = Message::NoOpenReports;
  config.onRetry = [this, page] { this->openReports(page); };
  config.onPage = [this](uint32_t next) { this->openReports(next); };
  Display::manageListScreen.configure(std::move(config));
  if (!Display::isActive(&Display::manageListScreen)) Display::transitionToScreen(&Display::manageListScreen);
  this->loadReports(page, false);
}

// `refresh`: the page is on screen and a report came or was handled. Its rows stay until the new ones are here.
void Application::loadReports(uint32_t page, bool refresh) {
  const auto *resource = this->selectedResourceBrief();
  this->manageReportsPage = page;
  this->manageReportsOpen = resource ? resource->maintenanceManagement.openReports : 0;
  this->awaitManageAnswer(this->api.requestMaintenanceReports(this->selectedResourceId, page), [this, page, refresh](const API::MaintenanceAnswer &answer) {
    if (this->manageRefused(answer)) return;
    if (!answer.success()) {
      if (!refresh) Display::manageListScreen.showFailure();
      return;
    }
    // Others were faster and emptied this page.
    if (answer.reports.empty() && page > 1) return this->openReports(1);
    if (!refresh && answer.total == 1 && answer.reports.size() == 1)
      return this->openReport(answer.reports.front().id, [this] { this->openManage(); });
    std::vector<ManageListScreen::Row> rows;
    for (const auto &report : answer.reports) {
      std::string line = report.text;
      for (char &c : line)
        if (c == '\n' || c == '\r') c = ' ';
      rows.push_back({FirmwareI18n::Text::literal(line) /* i18n-data: User-supplied problem report; preserve exact contents. */, reporterAndTime(report),
                      [this, id = report.id, page] { this->openReport(id, [this, page] { this->openReports(page); }); }});
    }
    const uint32_t limit = answer.limit ? answer.limit : 1;
    Display::manageListScreen.showRows(std::move(rows), page, (answer.total + limit - 1) / limit);
    // A list that came while this page was on its way may know of a report that the page does not have yet.
    const auto *current = this->selectedResourceBrief();
    const uint32_t open = current ? current->maintenanceManagement.openReports : 0;
    if (open != this->manageReportsOpen && open != answer.total) this->loadReports(page, true);
  });
}

void Application::openReport(uint32_t reportId, std::function<void()> onBack) {
  this->manageReportBack = std::move(onBack);
  ManageTextScreen::Config config;
  config.title = Message::ReportedProblem;
  config.resourceName = this->selectedResourceName();
  config.onBack = [this] {
    this->cancelManageRequest();
    if (const auto back = this->manageReportBack) back();
  };
  config.loading = Message::LoadingReports;
  config.failure = Message::CouldNotBeLoaded;
  config.onRetry = [this, reportId] { this->openReport(reportId, this->manageReportBack); };
  Display::manageTextScreen.showLoading(std::move(config));
  if (!Display::isActive(&Display::manageTextScreen)) Display::transitionToScreen(&Display::manageTextScreen);
  this->awaitManageAnswer(this->api.requestMaintenanceReport(this->selectedResourceId, reportId), [this](const API::MaintenanceAnswer &answer) {
    if (this->manageRefused(answer)) return;
    if (answer.error == "MAINTENANCE_REPORT_RESOLVED") return this->showReportHandled();
    if (!answer.success() || answer.reports.empty()) return Display::manageTextScreen.showFailure();
    this->manageReport = answer.reports.front();
    this->showReport();
  });
}

// The report in `manageReport`, with what can be done with it now.
void Application::showReport() {
  const auto *resource = this->selectedResourceBrief();
  if (!resource || this->manageReport.id == 0) return;
  this->manageReportInMaintenance = resource->isUnderMaintenance;
  ManageTextScreen::Config config;
  config.title = Message::ReportedProblem;
  config.resourceName = resource->name;
  config.onBack = [this] {
    if (const auto back = this->manageReportBack) back();
  };
  config.meta = reporterAndTime(this->manageReport);
  config.text = this->manageReport.text;
  config.secondary = {Message::DismissReport, [this] { this->askToDismissReport(); }};
  if (this->manageReportInMaintenance) config.note = Message::MaintenanceAlreadyRunning;
  else config.primary = {Message::ManageStartMaintenance, [this] { this->openMaintenanceStart(); }};
  Display::manageTextScreen.configure(std::move(config));
  if (!Display::isActive(&Display::manageTextScreen)) Display::transitionToScreen(&Display::manageTextScreen);
}

void Application::askToDismissReport() {
  ManageQuestionScreen::Config config;
  config.about = Text::format(Message::ReportBy, {reporterOf(this->manageReport)});
  config.title = Message::DismissReportQuestion;
  config.lines.push_back({Message::DismissReportHint});
  config.confirmLabel = Message::DismissReport;
  config.destructive = true;
  config.onConfirm = [this] { this->sendReportDismissal(); };
  config.onCancel = [this] { this->showReport(); };
  Display::manageQuestionScreen.configure(std::move(config));
  Display::transitionToScreen(&Display::manageQuestionScreen);
}

void Application::sendReportDismissal() {
  if (this->manageRequest.id != 0) return;
  Display::manageQuestionScreen.showProgress(Message::DismissingReport);
  this->awaitManageAnswer(this->api.dismissMaintenanceReport(this->selectedResourceId, this->manageReport.id), [this](const API::MaintenanceAnswer &answer) {
    if (answer.success()) {
      const uint32_t left = answer.openReports;
      this->showManageResult(StatusScreen::success(Message::ReportDismissed, left == 0 ? Text(Message::NoOpenReports)
                                                                                      : Text::format(Message::ReportsLeft, {MaintenanceText::number(left)})),
                             [this, left] {
                               if (left == 0) this->openManage();
                               else this->openReports();
                             });
    } else if (answer.error == "MAINTENANCE_REPORT_RESOLVED") {
      this->showReportHandled();
    } else if (!this->manageRefused(answer)) {
      Display::manageQuestionScreen.showError(Message::TapAgain);
    }
  });
}

void Application::showReportHandled() {
  this->showManageResult(StatusScreen::warning(Message::AlreadyDone, Message::SomebodyHandledReport), [this] { this->openReports(); });
}

void Application::openClearFault(uint32_t faultId) {
  const auto *resource = this->selectedResourceBrief();
  if (!resource || !resource->maintenanceManagement.allowed) return;
  const auto &faults = this->manageDetails.faults;
  for (const auto &fault : faults) {
    if (fault.id != faultId) continue;
    using Line = ManageQuestionScreen::Line;
    ManageQuestionScreen::Config config;
    config.about = nameText(resource->name);
    config.title = Message::FaultFixedQuestion;
    config.lines.push_back({nameText(fault.text), Line::Color::Text, 3});
    config.lines.push_back({Text::format(Message::LastReported, {MaintenanceText::dayAndTime(fault.reportedAt, true)}), Line::Color::Muted, 1, true});
    // Only promised when nothing else blocks the machine.
    const bool free = faults.size() == 1 && !resource->isUnderMaintenance;
    config.lines.push_back({free ? Message::FaultCheckFirstThenFree : Message::FaultCheckFirst, Line::Color::Muted, 4});
    config.confirmLabel = Message::FaultIsFixed;
    config.onConfirm = [this, faultId] { this->sendClearFault(faultId); };
    config.onCancel = [] { Display::returnFromTransient(); };
    Display::manageQuestionScreen.configure(std::move(config));
    Display::transitionToScreen(&Display::manageQuestionScreen);
    return;
  }
}

void Application::sendClearFault(uint32_t faultId) {
  if (this->manageRequest.id != 0) return;
  Display::manageQuestionScreen.showProgress(Message::RemovingFault);
  this->awaitManageAnswer(this->api.clearResourceFault(this->selectedResourceId, faultId), [this](const API::MaintenanceAnswer &answer) {
    if (answer.success() && answer.remainingFaults > 0) {
      const Text fault = nameText(asPhrase(answer.firstFault));
      this->showManageResult(StatusScreen::warning(
          Message::FaultRemoved, answer.remainingFaults == 1 ? Text::format(Message::OneMoreFault, {fault})
                                                             : Text::format(Message::MoreFaults, {MaintenanceText::number(answer.remainingFaults), fault})));
    } else if (answer.success())
      this->showManageResult(StatusScreen::success(
          Message::FaultRemoved, answer.activeMaintenances > 0 ? Text(Message::StillInMaintenance)
                                                              : Text::format(Message::ResourceFreeAgain, {nameText(this->selectedResourceName())})));
    else if (answer.error == "FAULT_NOT_FOUND")
      this->showManageResult(StatusScreen::warning(Message::AlreadyDone, Message::FaultNoLongerReported));
    else if (!this->manageRefused(answer))
      Display::manageQuestionScreen.showError(Message::TapAgain);
  });
}
#endif
