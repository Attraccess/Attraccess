#pragma once

#include <cstdint>
#include <string>
#include <vector>

// Maintenance, problem reports and faults at the reader (ATT-1567). The server sends and takes them only when both
// sides announce capabilities.maintenance.
struct ApiMaintenance
{
    // An instant in the server's time zone: the offset belongs to that instant, so it needs no time zone data here.
    struct ReaderTime
    {
        uint32_t epoch = 0; // 0: none
        int16_t utcOffsetMinutes = 0;
        bool known() const { return epoch != 0; }
        bool operator==(const ReaderTime &other) const
        {
            return epoch == other.epoch && utcOffsetMinutes == other.utcOffsetMinutes;
        }
    };

    // The active maintenances of a resource as one: every reason, the earliest start and the latest end. Everybody
    // sees it, also signed out.
    struct ListedMaintenance
    {
        uint16_t count = 0; // 0: none, or an older server
        std::string reason; // empty: none was given
        bool reasonShortened = false;
        ReaderTime start;
        ReaderTime end; // unknown: open
        bool overdue = false;
        bool operator==(const ListedMaintenance &other) const
        {
            return count == other.count && reason == other.reason && reasonShortened == other.reasonShortened &&
                   start == other.start && end == other.end && overdue == other.overdue;
        }
    };

    // Only for a signed-in person who may manage the maintenance of the resource.
    struct MaintenanceManagement
    {
        bool allowed = false;
        // Without the license only faults can be removed.
        bool licensed = false;
        uint32_t openReports = 0;
        bool hasNewestReport = false;
        uint32_t newestReportAgeSeconds = 0; // when the list arrived (receivedMs)
        uint32_t receivedMs = 0;
        bool operator==(const MaintenanceManagement &other) const
        {
            return allowed == other.allowed && licensed == other.licensed && openReports == other.openReports;
        }
    };

    struct ActiveMaintenance
    {
        uint32_t id = 0;
        std::string reason;
        ReaderTime start;
        ReaderTime end;
        bool overdue = false;
    };

    struct ResourceFault
    {
        uint32_t id = 0;
        std::string text; // "name: reason"
        std::string name;
        ReaderTime reportedAt;
    };

    struct MaintenanceReport
    {
        uint32_t id = 0;
        std::string text;
        std::string reporter;
        ReaderTime createdAt;
    };

    // The answer to any of the maintenance requests; only the fields of its type are set.
    struct MaintenanceAnswer
    {
        std::string type;
        uint32_t requestId = 0;
        uint32_t resourceId = 0;
        std::string error; // empty: success
        bool success() const { return error.empty(); }
        // MAINTENANCE_DETAILS
        std::vector<ActiveMaintenance> maintenances;
        std::vector<ResourceFault> faults;
        // FINISH_MAINTENANCE, CLEAR_RESOURCE_FAULT: what still blocks the resource
        uint32_t activeMaintenances = 0;
        uint32_t remainingFaults = 0;
        std::string firstFault;
        // MAINTENANCE_REPORTS; MAINTENANCE_REPORT has exactly one, with its full text
        uint32_t page = 1;
        uint32_t limit = 1;
        uint32_t total = 0;
        std::vector<MaintenanceReport> reports;
        // DISMISS_MAINTENANCE_REPORT
        uint32_t openReports = 0;
    };
};
