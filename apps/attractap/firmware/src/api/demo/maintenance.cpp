#ifdef DEMO_MODE
#include "websocket.hpp"
#include "../../state/state.hpp"
#include "fixtures.hpp"
#include "clock.hpp"
#include <ArduinoJson.h>
#include <algorithm>
#include <ctime>
#include <iterator>
#include <string>

// Maintenance and problem reports in the demo (ATT-1567): a demo admin card starts and finishes
// maintenances and handles reports; every other card files them. Demo machines have no faults.

namespace
{
    constexpr size_t REPORTS_PER_PAGE = 4;

    // At most `bytes` of `text`, without cutting a character of several bytes in two.
    std::string shortened(const std::string &text, size_t bytes)
    {
        if (text.size() <= bytes) return text;
        while (bytes > 0 && (static_cast<unsigned char>(text[bytes]) & 0xC0) == 0x80) --bytes;
        return text.substr(0, bytes);
    }

    void newReply(JsonDocument &doc, const std::string &type, JsonObjectConst request)
    {
        doc["event"] = "EVENT";
        doc["data"]["type"] = type;
        doc["data"]["payload"]["requestId"] = request["requestId"] | 0u;
        doc["data"]["payload"]["resourceId"] = request["resourceId"] | 0u;
    }

    void addTime(JsonObject target, const char *key, time_t at)
    {
        const std::string offsetKey = std::string(key) + "UtcOffsetMinutes";
        if (at == 0)
        {
            target[key] = nullptr;
            target[offsetKey] = nullptr;
            return;
        }
        target[key] = toIso8601(at) + "Z";
        target[offsetKey] = DemoClock::utcOffsetMinutes(at);
    }
}

void DemoWebsocket::fileDemoReport(uint32_t resourceId, const std::string &text)
{
    _reports.insert(_reports.begin(), DemoReport{_nextMaintenanceId++, resourceId, text, _currentUser, time(nullptr)});
}

// Shows the feature right after a start: the CNC router has one open report.
void DemoWebsocket::seedDemoReports()
{
    _reports.push_back(DemoReport{_nextMaintenanceId++, CNC_RESOURCE_ID, "Spindle makes grinding noises and stops in the cut.", "Ben",
                                  time(nullptr) - 2 * 3600});
}

void DemoWebsocket::addMaintenance(JsonObject resource, uint32_t resourceId) const
{
    const time_t now = time(nullptr);
    const DemoMaintenance *active = nullptr;
    for (const DemoMaintenance &entry : _maintenances)
        if (entry.resourceId == resourceId)
            active = &entry;
    resource["isUnderMaintenance"] = active != nullptr;
    if (active)
    {
        JsonObject maintenance = resource["maintenance"].to<JsonObject>();
        maintenance["count"] = 1;
        maintenance["reason"] = shortened(active->reason, 160);
        maintenance["reasonShortened"] = active->reason.size() > 160;
        addTime(maintenance, "startTime", active->start);
        addTime(maintenance, "endTime", active->end);
        maintenance["overdue"] = active->end != 0 && active->end <= now;
        resource["status"] = "maintenance";
        if (!_currentCanManage)
            resource["canStart"] = false;
    }
    if (!_currentCanManage)
        return;
    JsonObject management = resource["maintenanceManagement"].to<JsonObject>();
    management["licensed"] = true;
    const auto isHere = [resourceId](const DemoReport &report) { return report.resourceId == resourceId; };
    const auto newest = std::find_if(_reports.begin(), _reports.end(), isHere);
    management["openReports"] = std::count_if(_reports.begin(), _reports.end(), isHere);
    if (newest != _reports.end())
        management["newestReportAgeSeconds"] = static_cast<uint32_t>(std::max<time_t>(0, now - newest->createdAt));
    else
        management["newestReportAgeSeconds"] = nullptr;
}

bool DemoWebsocket::handleMaintenance(const std::string &type, JsonObjectConst payload)
{
    static const char *const types[] = {"MAINTENANCE_DETAILS", "START_MAINTENANCE", "FINISH_MAINTENANCE", "MAINTENANCE_REPORTS",
                                        "MAINTENANCE_REPORT", "DISMISS_MAINTENANCE_REPORT"};
    if (std::find(std::begin(types), std::end(types), type) == std::end(types))
        return false;
    JsonDocument doc;
    newReply(doc, type, payload);
    JsonObject answer = doc["data"]["payload"];
    const char *error = type != "MAINTENANCE_DETAILS" && !_currentCanManage ? "MAINTENANCE_NOT_ALLOWED" : answerMaintenance(type, payload, answer);
    if (error)
        answer["error"] = error;
    else
        answer["success"] = true;
    // The current list comes first: the reader reads it when the answer arrives.
    if (!error && (type == "START_MAINTENANCE" || type == "FINISH_MAINTENANCE" || type == "DISMISS_MAINTENANCE_REPORT"))
        respondResourceList();
    std::string out;
    serializeJson(doc, out);
    enqueue(out);
    return true;
}

// Fills in the answer, or returns the error code.
const char *DemoWebsocket::answerMaintenance(const std::string &type, JsonObjectConst payload, JsonObject answer)
{
    const uint32_t resourceId = payload["resourceId"] | 0u;
    const uint32_t reportId = payload["reportId"] | 0u;
    const time_t now = time(nullptr);
    const auto report = std::find_if(_reports.begin(), _reports.end(), [&](const DemoReport &entry) {
        return entry.id == reportId && entry.resourceId == resourceId;
    });
    const auto active = std::find_if(_maintenances.begin(), _maintenances.end(),
                                     [&](const DemoMaintenance &entry) { return entry.resourceId == resourceId; });
    if (reportId != 0 && report == _reports.end())
        return "MAINTENANCE_REPORT_RESOLVED";

    if (type == "MAINTENANCE_DETAILS")
    {
        JsonArray maintenances = answer["maintenances"].to<JsonArray>();
        answer["faults"].to<JsonArray>();
        if (active == _maintenances.end())
            return nullptr;
        JsonObject entry = maintenances.add<JsonObject>();
        entry["id"] = active->id;
        entry["reason"] = active->reason;
        addTime(entry, "startTime", active->start);
        addTime(entry, "endTime", active->end);
        entry["overdue"] = active->end != 0 && active->end <= now;
    }
    else if (type == "START_MAINTENANCE")
    {
        if (active != _maintenances.end())
            return "MAINTENANCE_ALREADY_ACTIVE";
        const uint32_t minutes = payload["expectedDurationMinutes"] | 0u;
        std::string reason = payload["reason"] | "";
        if (reason.empty() && reportId != 0)
            reason = report->text;
        if (reportId != 0)
            _reports.erase(report);
        _maintenances.push_back(DemoMaintenance{_nextMaintenanceId++, resourceId, reason, now, minutes ? now + static_cast<time_t>(minutes) * 60 : 0});
    }
    else if (type == "FINISH_MAINTENANCE")
    {
        if (active == _maintenances.end() || active->id != (payload["maintenanceId"] | 0u))
            return "MAINTENANCE_ALREADY_FINISHED";
        _maintenances.erase(active);
        answer["activeMaintenances"] = 0;
        answer["remainingFaults"] = 0;
    }
    else if (type == "MAINTENANCE_REPORT" || type == "DISMISS_MAINTENANCE_REPORT")
    {
        if (reportId == 0)
            return "INVALID_PARAMS";
        if (type == "MAINTENANCE_REPORT")
            addReport(answer["report"].to<JsonObject>(), *report, 2000);
        else
        {
            _reports.erase(report);
            answer["openReports"] = std::count_if(_reports.begin(), _reports.end(),
                                                  [resourceId](const DemoReport &entry) { return entry.resourceId == resourceId; });
        }
    }
    else
    {
        const size_t page = std::max(1u, payload["page"] | 1u);
        size_t total = 0;
        JsonArray reports = answer["reports"].to<JsonArray>();
        for (const DemoReport &entry : _reports)
        {
            if (entry.resourceId != resourceId)
                continue;
            if (total >= (page - 1) * REPORTS_PER_PAGE && total < page * REPORTS_PER_PAGE)
                addReport(reports.add<JsonObject>(), entry, 80);
            ++total;
        }
        answer["page"] = page;
        answer["limit"] = REPORTS_PER_PAGE;
        answer["total"] = total;
    }
    return nullptr;
}

void DemoWebsocket::addReport(JsonObject target, const DemoReport &report, size_t maxLength) const
{
    target["id"] = report.id;
    target["text"] = shortened(report.text, maxLength);
    target["reporter"] = report.reporter;
    addTime(target, "createdAt", report.createdAt);
}
#endif
