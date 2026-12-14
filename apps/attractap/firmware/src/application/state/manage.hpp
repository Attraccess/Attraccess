#pragma once
#include "forms.hpp"

// "Manage" at the reader (ATT-1567): its requests and what they are about.
struct ApplicationManageState : protected ApplicationFormsState
{
protected:
#if defined(HAS_LVGL_DISPLAY)
// Without an answer for this long a request counts as failed. Repeating it is safe: the server answers a repetition of
// the same person's finished action with success, and a repeated clearing of a fault with FAULT_NOT_FOUND.
static constexpr uint32_t MANAGE_REQUEST_TIMEOUT_MS = 20000;

// The one request a screen waits for; id 0: none. `onAnswer` gets an answer with the error REQUEST_FAILED on a timeout.
struct ManageRequest
{
    uint32_t id = 0;
    uint32_t sentAt = 0;
    std::function<void(const API::MaintenanceAnswer &)> onAnswer;
};
ManageRequest manageRequest;

// Maintenances and faults of the selected resource one by one; the list only has them as one text. Loaded in the
// background for a signed-in person.
struct ManageDetails
{
    uint32_t resourceId = 0;
    std::string basis; // the list entry they belong to
    bool loaded = false;
    uint32_t requestId = 0; // 0: none is running
    uint32_t requestedAt = 0;
    std::vector<API::ActiveMaintenance> maintenances;
    std::vector<API::ResourceFault> faults;
};
ManageDetails manageDetails;

// The problem report on screen, also while a maintenance is started from it; id 0: none.
API::MaintenanceReport manageReport;
std::function<void()> manageReportBack;
bool manageReportInMaintenance = false;

// The page of problem reports on screen (0: none), and how many were open when it was loaded.
uint32_t manageReportsPage = 0;
uint32_t manageReportsOpen = 0;

// "Manage" was opened by somebody who may manage the maintenance here.
bool manageOpenedAsMaintainer = false;

// The tiles show ages, which change without a new list.
uint32_t manageTilesRefreshedAt = 0;

// What the page of facts behind the resource page is about (ATT-1581).
enum class FactsPage : uint8_t { Blocked, Consumption };
FactsPage factsPage = FactsPage::Blocked;
uint32_t factsRefreshedAt = 0;
#endif
};
