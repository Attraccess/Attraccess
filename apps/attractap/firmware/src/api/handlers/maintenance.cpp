// Maintenance, problem reports and faults at the reader (ATT-1567): requests and their answers. Every request has its
// own id, so an answer that comes after the reader gave up on it changes nothing.
// FEATURE: api-maintenance

#include "../api.hpp"
#include "../../platform.hpp"
#include <cstring>

namespace
{
    std::string textOf(JsonVariantConst value)
    {
        const char *text = value.as<const char *>();
        return text ? text : "";
    }

    API::ReaderTime timeOf(JsonObjectConst object, const char *key, const char *offsetKey)
    {
        API::ReaderTime time;
        const char *iso = object[key].as<const char *>();
        if (!iso) return time;
        time.epoch = static_cast<uint32_t>(parseIso8601ToTimeT(iso));
        time.utcOffsetMinutes = object[offsetKey] | 0;
        return time;
    }

    API::MaintenanceReport reportOf(JsonObjectConst object)
    {
        API::MaintenanceReport report;
        report.id = object["id"] | 0u;
        report.text = textOf(object["text"]);
        report.reporter = textOf(object["reporter"]);
        report.createdAt = timeOf(object, "createdAt", "createdAtUtcOffsetMinutes");
        return report;
    }

    bool isMaintenanceEvent(const char *type)
    {
        for (const char *known : {"MAINTENANCE_DETAILS", "START_MAINTENANCE", "FINISH_MAINTENANCE", "MAINTENANCE_REPORTS",
                                  "MAINTENANCE_REPORT", "DISMISS_MAINTENANCE_REPORT", "CLEAR_RESOURCE_FAULT"})
            if (std::strcmp(type, known) == 0) return true;
        return false;
    }
}

void API::readListedMaintenance(JsonObjectConst resource, ResourceBrief &out)
{
    out.maintenanceSupported = this->serverSupportsMaintenance;
    JsonObjectConst listed = resource["maintenance"].as<JsonObjectConst>();
    if (!listed.isNull())
    {
        out.maintenance.count = listed["count"] | 1;
        out.maintenance.reason = textOf(listed["reason"]);
        out.maintenance.reasonShortened = listed["reasonShortened"] | false;
        out.maintenance.start = timeOf(listed, "startTime", "startTimeUtcOffsetMinutes");
        out.maintenance.end = timeOf(listed, "endTime", "endTimeUtcOffsetMinutes");
        out.maintenance.overdue = listed["overdue"] | false;
    }
    JsonObjectConst management = resource["maintenanceManagement"].as<JsonObjectConst>();
    if (management.isNull()) return;
    out.maintenanceManagement.allowed = true;
    out.maintenanceManagement.licensed = management["licensed"] | false;
    out.maintenanceManagement.openReports = management["openReports"] | 0u;
    out.maintenanceManagement.hasNewestReport = management["newestReportAgeSeconds"].is<uint32_t>();
    out.maintenanceManagement.newestReportAgeSeconds = management["newestReportAgeSeconds"] | 0u;
    out.maintenanceManagement.receivedMs = millis();
}

uint32_t API::sendMaintenanceRequest(const char *type, uint32_t resourceId, JsonObject payload)
{
    const uint32_t requestId = ++this->nextRequestId;
    payload["resourceId"] = resourceId;
    payload["requestId"] = requestId;
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession;
    this->sendMessage(type, payload);
    return requestId;
}

uint32_t API::requestMaintenanceDetails(uint32_t resourceId)
{
    JsonDocument doc;
    return this->sendMaintenanceRequest("MAINTENANCE_DETAILS", resourceId, doc.to<JsonObject>());
}

uint32_t API::startMaintenance(uint32_t resourceId, const std::string &reason, uint32_t expectedDurationMinutes, uint32_t reportId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    if (!reason.empty()) payload["reason"] = reason;
    if (expectedDurationMinutes != 0) payload["expectedDurationMinutes"] = expectedDurationMinutes;
    if (reportId != 0) payload["reportId"] = reportId;
    return this->sendMaintenanceRequest("START_MAINTENANCE", resourceId, payload);
}

uint32_t API::finishMaintenance(uint32_t resourceId, uint32_t maintenanceId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["maintenanceId"] = maintenanceId;
    return this->sendMaintenanceRequest("FINISH_MAINTENANCE", resourceId, payload);
}

uint32_t API::requestMaintenanceReports(uint32_t resourceId, uint32_t page)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["page"] = page;
    return this->sendMaintenanceRequest("MAINTENANCE_REPORTS", resourceId, payload);
}

uint32_t API::requestMaintenanceReport(uint32_t resourceId, uint32_t reportId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["reportId"] = reportId;
    return this->sendMaintenanceRequest("MAINTENANCE_REPORT", resourceId, payload);
}

uint32_t API::dismissMaintenanceReport(uint32_t resourceId, uint32_t reportId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["reportId"] = reportId;
    return this->sendMaintenanceRequest("DISMISS_MAINTENANCE_REPORT", resourceId, payload);
}

uint32_t API::clearResourceFault(uint32_t resourceId, uint32_t faultId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["faultId"] = faultId;
    return this->sendMaintenanceRequest("CLEAR_RESOURCE_FAULT", resourceId, payload);
}

bool API::handleMaintenanceEvent(const char *type)
{
    if (!isMaintenanceEvent(type)) return false;
    this->sendAck(type, this->inboundMessageId());
    if (!this->maintenanceAnswerCallback) return true;

    JsonObjectConst payload = inboundDoc["data"]["payload"].as<JsonObjectConst>();
    MaintenanceAnswer answer;
    answer.type = type;
    answer.requestId = payload["requestId"] | 0u;
    answer.resourceId = payload["resourceId"] | 0u;
    answer.error = textOf(payload["error"]);
    if (!answer.success()) this->logger.errorf("%s refused: %s", type, answer.error.c_str());
    for (JsonObjectConst entry : payload["maintenances"].as<JsonArrayConst>())
        answer.maintenances.push_back({entry["id"] | 0u, textOf(entry["reason"]),
                                       timeOf(entry, "startTime", "startTimeUtcOffsetMinutes"),
                                       timeOf(entry, "endTime", "endTimeUtcOffsetMinutes"), entry["overdue"] | false});
    for (JsonObjectConst fault : payload["faults"].as<JsonArrayConst>())
        answer.faults.push_back({fault["id"] | 0u, textOf(fault["text"]), textOf(fault["name"]),
                                 timeOf(fault, "reportedAt", "reportedAtUtcOffsetMinutes")});
    answer.activeMaintenances = payload["activeMaintenances"] | 0u;
    answer.remainingFaults = payload["remainingFaults"] | 0u;
    answer.firstFault = textOf(payload["firstFault"]);
    answer.page = payload["page"] | 1u;
    answer.limit = payload["limit"] | 1u;
    answer.total = payload["total"] | 0u;
    answer.openReports = payload["openReports"] | 0u;
    for (JsonObjectConst report : payload["reports"].as<JsonArrayConst>()) answer.reports.push_back(reportOf(report));
    if (payload["report"].is<JsonObjectConst>()) answer.reports.push_back(reportOf(payload["report"]));
    this->maintenanceAnswerCallback(answer);
    return true;
}
