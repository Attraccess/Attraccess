// Resource list parsing plus usage-session, door, flow-button and billing commands
// FEATURE: api-resources

#include "../api.hpp"
#include "resource-introducers.hpp"
#include "resource-introductions.hpp"
#include "../../text/utf8_copy.hpp"
#include "../../platform.hpp"
#include <algorithm>
#include <functional>
#include <memory>
#include <new>
#include <string.h>
#include <string>
#include <string_view>

namespace
{
    // The automatic stop of a session entry; without one the session runs until somebody ends it.
    SessionDeadline parseDeadline(JsonObject session, uint32_t receivedMs)
    {
        SessionDeadline deadline;
        if (!session["autoEndInSeconds"].is<uint32_t>()) return deadline;
        deadline.hasAutoEnd = true;
        deadline.hasMaxSessionTime = session["hasMaxSessionTime"] | false;
        deadline.inSeconds = session["autoEndInSeconds"].as<uint32_t>();
        deadline.extendLimitInSeconds = session["extendLimitInSeconds"] | 0u;
        deadline.receivedMs = receivedMs;
        const char *endIso = session["autoEndAt"].as<const char *>();
        deadline.epoch = endIso ? parseIso8601ToTimeT(endIso) : 0;
        deadline.utcOffsetMinutes = session["autoEndUtcOffsetMinutes"].is<int>() ? (int16_t)session["autoEndUtcOffsetMinutes"].as<int>() : 0;
        return deadline;
    }

    // The card holder's own sessions on machines that are not attached to this reader. Older servers send none.
    void parseSessionsElsewhere(JsonObject elsewhere, API::ResourceList &result)
    {
        const uint32_t receivedMs = millis();
        for (JsonObject session : elsewhere["sessions"].as<JsonArray>())
        {
            if (result.sessionsElsewhere.size() >= API::MAX_SESSIONS_ELSEWHERE) break;
            const char *name = session["resourceName"].as<const char *>();
            if (!session["id"].is<uint32_t>() || !session["resourceId"].is<uint32_t>() || !name) continue;
            API::SessionElsewhere entry;
            entry.id = session["id"].as<uint32_t>();
            entry.resourceId = session["resourceId"].as<uint32_t>();
            copyUtf8(entry.resourceName, name, sizeof(entry.resourceName));
            const char *startIso = session["startTime"].as<const char *>();
            entry.startEpoch = startIso ? parseIso8601ToTimeT(startIso) : 0;
            entry.startUtcOffsetMinutes = session["startTimeUtcOffsetMinutes"].is<int>() ? (int16_t)session["startTimeUtcOffsetMinutes"].as<int>() : 0;
            entry.runningSeconds = session["runningSeconds"] | 0u;
            entry.receivedMs = receivedMs;
            entry.askMaintenanceCheckOnEnd = session["askMaintenanceCheckOnEnd"] | false;
            entry.deadline = parseDeadline(session, receivedMs);
            result.sessionsElsewhere.push_back(entry);
        }
        const uint32_t total = elsewhere["total"] | 0u;
        result.sessionsElsewhereTotal = std::min<uint32_t>(std::max<uint32_t>(total, result.sessionsElsewhere.size()), 999);
    }
}

void API::triggerFlowButton(uint32_t resourceId, const char *buttonId)
{
    this->logger.info("Triggering flow button");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    payload["buttonId"] = buttonId ? buttonId : "";
    this->sendResourceAction("TRIGGER_FLOW_BUTTON", payload);
}

uint32_t API::requestResourceList()
{
    JsonDocument doc;
    auto payload = doc.to<JsonObject>();
    const uint32_t requestId = ++nextRequestId;
    payload["requestId"] = requestId;
    this->sendMessage("REQUEST_RESOURCE_LIST", payload);
    return requestId;
}

void API::sendResourceAction(const char *type, JsonObject payload)
{
    activeActionRequestId = ++nextRequestId;
    payload["requestId"] = activeActionRequestId.load();
    this->sendMessage(type, payload);
}

void API::requestBillingTopup(uint32_t amountCents)
{
    this->logger.info("Requesting billing top-up");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["amountCents"] = amountCents;
    this->sendMessage("BILLING_REQUEST_TOPUP", payload);
}

void API::setResourceListUpdateCallback(std::function<void(const ResourceList &)> callback)
{
    this->resourceListUpdateCallback = callback;
}

void API::startResourceUsageSession(uint32_t resourceId, uint32_t projectId, bool forceTakeOver,
                                    const char *stepId, const char *choice, uint32_t estimatedDurationMinutes)
{
    this->logger.info("Starting resource usage session");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    if (projectId != 0)
    {
        payload["projectId"] = projectId;
    }
    if (forceTakeOver)
    {
        payload["forceTakeOver"] = true;
    }
    if (estimatedDurationMinutes != 0) payload["estimatedDurationMinutes"] = estimatedDurationMinutes;
    if (stepId && *stepId)
    {
        payload["stepId"] = stepId;
        if (choice && *choice) payload["choice"] = choice;
    }
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession;
    this->sendResourceAction("START_RESOURCE_USAGE_SESSION", payload);
}

void API::extendResourceUsageSession(uint32_t resourceId, uint32_t usageId, uint32_t extendByMinutes, bool toMax)
{
    this->logger.info("Extending resource usage session");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    if (usageId != 0) payload["usageId"] = usageId;
    if (toMax) payload["toMax"] = true;
    else payload["extendByMinutes"] = extendByMinutes;
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession;
    this->sendResourceAction("EXTEND_RESOURCE_USAGE_SESSION", payload);
}

void API::switchSessionProject(uint32_t resourceId, uint32_t usageId, uint32_t projectId, uint32_t expectedProjectId,
                               ProjectChangeMode mode)
{
    this->logger.info("Switching the project of the running session");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    if (usageId != 0) payload["usageId"] = usageId;
    payload["mode"] = mode == ProjectChangeMode::SPLIT ? "split" : "whole-session";
    // Null books the session, or the rest of it, to no project.
    if (projectId != 0) payload["projectId"] = projectId;
    else payload["projectId"] = nullptr;
    if (expectedProjectId != 0) payload["expectedProjectId"] = expectedProjectId;
    else payload["expectedProjectId"] = nullptr;
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession;
    this->sendResourceAction("SWITCH_SESSION_PROJECT", payload);
}

void API::createMaintenanceRequest(uint32_t resourceId, const char *reason)
{
    this->logger.info("Requesting maintenance");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    payload["reason"] = reason;
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession;
    this->sendResourceAction("CREATE_MAINTENANCE_REQUEST", payload);
}

void API::stopResourceUsageSession(uint32_t resourceId, uint32_t usageId, const char *maintenanceReason, bool force)
{
    this->logger.info("Stopping resource usage session");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    if (usageId != 0)
    {
        payload["usageId"] = usageId;
    }
    if (maintenanceReason && *maintenanceReason) payload["maintenanceRequest"]["reason"] = maintenanceReason;
    if (force) payload["force"] = true;
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession; // keeps the server's card session alive
    this->sendResourceAction("STOP_RESOURCE_USAGE_SESSION", payload);
}

void API::lockDoor(uint32_t resourceId)
{
    this->logger.info("Locking door");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    this->sendResourceAction("LOCK_DOOR", payload);
}

void API::unlockDoor(uint32_t resourceId)
{
    this->logger.info("Unlocking door");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    this->sendResourceAction("UNLOCK_DOOR", payload);
}

void API::unlatchDoor(uint32_t resourceId)
{
    this->logger.info("Unlatching door");
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    this->sendResourceAction("UNLATCH_DOOR", payload);
}

void API::setLedBrightnessChangedCallback(std::function<void(uint8_t)> callback)
{
    this->ledBrightnessChangedCallback = callback;
}

void API::requestUsageStats(uint32_t resourceId)
{
    JsonDocument doc;
    auto payload = doc.to<JsonObject>();
    usageStatsRequestId = ++nextRequestId;
    payload["requestId"] = usageStatsRequestId.load();
    payload["resourceId"] = resourceId;
    this->sendMessage("RESOURCE_USAGE_STATS", payload);
}

void API::setUsageStatsCallback(std::function<void(const UsageStats &)> callback)
{
    usageStatsCallback = std::move(callback);
}

void API::onUsageStats(JsonObject data)
{
    auto payload = data["payload"].as<JsonObject>();
    if (!usageStatsCallback || (payload["requestId"] | 0u) != usageStatsRequestId.load()) return;
    UsageStats stats;
    stats.resourceId = payload["resourceId"] | 0u;
    auto usage = payload["usage"].as<JsonObject>();
    stats.usageId = usage["id"] | 0u;
    if (usage["operatingDurationMs"].is<int64_t>() && usage["operatingDurationMs"].as<int64_t>() >= 0)
        stats.operatingDurationMs = usage["operatingDurationMs"].as<int64_t>();
    if (usage["isOperating"].is<bool>()) stats.isOperating = usage["isOperating"].as<bool>() ? 1 : 0;
    for (auto meter : usage["meters"].as<JsonArray>()) {
        const char *name = meter["name"].as<const char *>();
        const char *value = meter["value"].as<const char *>();
        if (name) {
            UsageStats::MeterValue reading{};
            reading.name = name;
            reading.value = value ? value : "";
            if (meter["creditsPerUnit"].is<int64_t>() && meter["creditsPerUnit"].as<int64_t>() >= 0)
                reading.creditsPerUnit = meter["creditsPerUnit"].as<int64_t>();
            reading.formattedRate = meter["formattedRate"] | "";
            stats.meters.push_back(std::move(reading));
        }
    }
    readSessionCost(usage["cost"], stats.cost);
    usageStatsCallback(stats);
}

void API::onResourceList(JsonObject data)
{
    const uint32_t revision = data["payload"]["revision"] | 0u;
    if (revision && resourceListRevision && static_cast<int32_t>(revision - resourceListRevision) < 0) {
        // A newer broadcast can overtake an explicit refresh. Acknowledge that
        // refresh with the retained newer snapshot, never its obsolete data.
        const uint32_t requestId = data["payload"]["requestId"] | 0u;
        if (requestId && resourceListUpdateCallback) {
            const auto previousRequestId = resourceListScratch.requestId;
            resourceListScratch.requestId = requestId;
            resourceListUpdateCallback(resourceListScratch);
            resourceListScratch.requestId = previousRequestId;
        }
        return;
    }
    if (revision) resourceListRevision = revision;
    uint32_t messageCounter = data["payload"]["messageId"].is<uint32_t>() ? data["payload"]["messageId"].as<uint32_t>() : 0;
    if (messageCounter <= this->resourceListMessageCounter && this->resourceListMessageCounter != 0)
    {
        this->logger.info("Received resource list with older message ID; ignoring");
        return;
    }
    this->resourceListMessageCounter = messageCounter;

    if (data["payload"]["readerName"].is<const char *>())
    {
        this->logger.info("Received updated reader name");
        std::string readerName = data["payload"]["readerName"].as<std::string>();

        if (this->deviceNameCallback != nullptr)
        {
            this->deviceNameCallback(readerName);
        }
    }

    if (data["payload"]["ledBrightness"].is<int>())
    {
        int rawBrightness = data["payload"]["ledBrightness"].as<int>();
        if (rawBrightness < 0) rawBrightness = 0;
        if (rawBrightness > 255) rawBrightness = 255;
        uint8_t brightness = (uint8_t)rawBrightness;
        if (brightness != Settings::getLedBrightness()) {
            Settings::setLedBrightness(brightness);
            if (this->ledBrightnessChangedCallback != nullptr)
            {
                this->ledBrightnessChangedCallback(brightness);
            }
        }
    }

    this->logger.info("Received resource list");
    if (this->resourceListUpdateCallback == nullptr)
    {
        this->logger.error("Resource list update callback is not set");
        return;
    }

    ResourceList &result = this->resourceListScratch;
    // Reset in place: a temporary list (about 10 KB, it has room for ten resources) would take most of the main task's stack.
    std::destroy_at(&result);
    new (&result) ResourceList{};
    result.requestId = data["payload"]["requestId"] | 0u;
    const char *authenticatedUsername = data["payload"]["authenticatedUsername"].as<const char *>();
    strlcpy(result.authenticatedUsername, authenticatedUsername ? authenticatedUsername : "", sizeof(result.authenticatedUsername));
    const char *authenticatedDisplayName = data["payload"]["authenticatedDisplayName"].as<const char *>();
    copyUtf8(result.authenticatedDisplayName, authenticatedDisplayName && authenticatedDisplayName[0] ? authenticatedDisplayName : result.authenticatedUsername, sizeof(result.authenticatedDisplayName));

    parseSessionsElsewhere(data["payload"]["sessionsElsewhere"].as<JsonObject>(), result);

    JsonArray arr = data["payload"]["resources"].as<JsonArray>();
    if (arr.isNull())
    {
        result.count = 0;
        this->resourceListUpdateCallback(result);
        return;
    }

    uint16_t count = 0;
    for (JsonObject resource : arr)
    {
        if (count >= MAX_RESOURCES)
        {
            break;
        }

        ResourceBrief &dst = result.items[count];
        dst.id = resource["id"].is<uint32_t>() ? resource["id"].as<uint32_t>() : 0;
        const char *typeStr = resource["type"].as<const char *>();
        dst.type = (typeStr && strcmp(typeStr, "door") == 0) ? 1 : 0;
        dst.separateUnlockAndUnlatch = resource["separateUnlockAndUnlatch"].is<bool>() ? resource["separateUnlockAndUnlatch"].as<bool>() : false;
        // Older servers do not send it: a regular door.
        dst.accessOnly = dst.type == 1 && (resource["accessOnly"] | false);
        dst.allowTakeOver = resource["allowTakeOver"].is<bool>() ? resource["allowTakeOver"].as<bool>() : false;
        dst.accessKnown = resource["hasIntroduction"].is<bool>();
        dst.canManageMaintenance = resource["canManageMaintenance"] | false;
        dst.hasIntroduction = resource["hasIntroduction"] | false;
        dst.isIntroducer = resource["isIntroducer"] | false;
        dst.canManageResource = resource["canManageResource"] | false;
        dst.canEndOtherSessions = resource["canEndOtherSessions"] | false;
        dst.requiresSupervisor = resource["requiresSupervisor"] | false;
        dst.canRequestMaintenance = resource["canRequestMaintenance"] | false;
        dst.askMaintenanceCheckOnEnd = resource["askMaintenanceCheckOnEnd"] | false;

        const char *name = resource["name"].as<const char *>();
        const char *desc = resource["description"].as<const char *>();
        if (name)
        {
            strlcpy(dst.name, name, sizeof(dst.name));
        }
        else
        {
            dst.name[0] = '\0';
        }
        dst.description = desc ? desc : "";
        dst.imageVersion = resource["imageVersion"] | "";

        dst.isUnderMaintenance = resource["isUnderMaintenance"].is<bool>() ? resource["isUnderMaintenance"].as<bool>() : false;

        this->readListedMaintenance(resource, dst);

        // Health state: default to healthy when the field is absent (backwards compatible)
        dst.isHealthy = resource["isHealthy"].is<bool>() ? resource["isHealthy"].as<bool>() : true;
        const char *healthReason = resource["healthReason"].as<const char *>();
        strlcpy(dst.healthReason, healthReason ? healthReason : "", sizeof(dst.healthReason));
        dst.healthReasonHash = std::hash<std::string_view>{}(healthReason ? healthReason : "");
        parseResourceStatus(resource["status"].as<const char *>(), dst);

        // The card holder's own session wins, so the session panel and ownership always describe it.
        JsonObject own = resource["ownUsageSession"].as<JsonObject>();
        const bool hasOwn = !own.isNull() && own["id"].is<uint32_t>() &&
                            own["user"]["username"].is<const char *>() && own["startTime"].is<const char *>();
        JsonObject aus = hasOwn ? own : resource["activeUsageSession"].as<JsonObject>();
        if (!aus.isNull() && aus["user"]["username"].is<const char *>() && aus["startTime"].is<const char *>())
        {
            dst.hasActiveUsage = true;
            dst.activeUsageId = aus["id"] | 0u;
            const char *username = aus["user"]["username"].as<const char *>();
            strlcpy(dst.activeUser, username ? username : "", sizeof(dst.activeUser));
            const char *displayName = aus["user"]["displayName"].as<const char *>();
            copyUtf8(dst.activeUserDisplayName, displayName && displayName[0] ? displayName : dst.activeUser, sizeof(dst.activeUserDisplayName));
            const char *startIso = aus["startTime"].as<const char *>();
            dst.activeStartEpoch = parseIso8601ToTimeT(startIso);
            // Offset is optional for backwards compatibility; absent -> 0 (render UTC as before)
            dst.activeStartUtcOffsetMinutes = aus["startTimeUtcOffsetMinutes"].is<int>() ? (int16_t)aus["startTimeUtcOffsetMinutes"].as<int>() : 0;
        }
        else
        {
            dst.hasActiveUsage = false;
            dst.activeUsageId = 0;
            dst.activeUser[0] = '\0';
            dst.activeUserDisplayName[0] = '\0';
            dst.activeStartEpoch = 0;
            dst.activeStartUtcOffsetMinutes = 0;
        }

        // Parallel sessions: absent fields describe a classic single-session machine
        const int maxParallel = resource["maxParallelSessions"] | 1;
        dst.maxParallelSessions = maxParallel < 1 ? 1 : (maxParallel > 1000 ? 1000 : maxParallel);
        const int activeCount = resource["activeSessionCount"] | (dst.hasActiveUsage ? 1 : 0);
        dst.activeSessionCount = activeCount < 0 ? 0 : (activeCount > 1000 ? 1000 : activeCount);
        dst.canStart = resource["canStart"] | !dst.isFull();
        dst.hasOwnUsage = hasOwn;
        dst.requireSessionDurationEstimate = dst.type == 0 && (resource["requireSessionDurationEstimate"] | false);
        dst.maxSessionDurationMinutes = dst.type == 0 ? (resource["maxSessionDurationMinutes"] | 0u) : 0u;
        // The deadline of the session shown (the own one, else the active one): its owner extends it, and a manager
        // who may end another person's session extends that one too.
        if (dst.hasActiveUsage)
        {
            const SessionDeadline deadline = parseDeadline(aus, millis());
            dst.hasAutoEnd = deadline.hasAutoEnd;
            dst.hasMaxSessionTime = deadline.hasMaxSessionTime;
            dst.autoEndInSeconds = deadline.inSeconds;
            dst.extendLimitInSeconds = deadline.extendLimitInSeconds;
            dst.autoEndReceivedMs = deadline.receivedMs;
            dst.autoEndEpoch = deadline.epoch;
            dst.autoEndUtcOffsetMinutes = deadline.utcOffsetMinutes;
        }
        dst.ownUsageId = dst.hasOwnUsage ? own["id"].as<uint32_t>() : 0;
        dst.canSwitchProject = dst.type == 0 && dst.hasOwnUsage && (resource["canSwitchProject"] | false);
        dst.ownProjectId = dst.canSwitchProject ? (resource["ownProjectId"] | 0u) : 0u;
        const char *ownProjectName = dst.canSwitchProject ? resource["ownProjectName"].as<const char *>() : nullptr;
        dst.ownProjectName = ownProjectName ? ownProjectName : "";
        dst.ownSessionContinued = dst.canSwitchProject && (resource["ownSessionContinued"] | false);
        // Who may extend and end other people's sessions. An older server does not say it per session: there the known
        // rights cover all of them (it checks every action itself).
        const bool managesPerSession = resource["canManageSessions"].is<bool>();
        dst.canManageSessions = managesPerSession ? resource["canManageSessions"].as<bool>()
                                                  : dst.canEndOtherSessions || dst.isIntroducer || dst.canManageResource;
        dst.activeSessions.clear();
        for (JsonObject session : resource["activeUsageSessions"].as<JsonArray>())
        {
            if (dst.activeSessions.size() >= MAX_LISTED_SESSIONS) break;
            const char *sessionUser = session["user"]["username"].as<const char *>();
            if (!session["id"].is<uint32_t>() || !sessionUser) continue;
            ActiveSession entry;
            entry.id = session["id"].as<uint32_t>();
            strlcpy(entry.username, sessionUser, sizeof(entry.username));
            const char *sessionDisplayName = session["user"]["displayName"].as<const char *>();
            copyUtf8(entry.displayName, sessionDisplayName && sessionDisplayName[0] ? sessionDisplayName : entry.username, sizeof(entry.displayName));
            entry.canManage = entry.id != dst.ownUsageId &&
                              (managesPerSession ? (session["canManage"] | false) : dst.canManageSessions);
            entry.deadline = parseDeadline(session, millis());
            dst.activeSessions.push_back(entry);
        }

        // A server that lists no sessions still names the one that runs on a one-person machine.
        if (dst.activeSessions.empty() && dst.hasActiveUsage && !dst.isMultiSession())
        {
            ActiveSession entry;
            entry.id = dst.activeUsageId;
            strlcpy(entry.username, dst.activeUser, sizeof(entry.username));
            strlcpy(entry.displayName, dst.activeUserDisplayName, sizeof(entry.displayName));
            entry.canManage = !dst.hasOwnUsage && dst.canManageSessions;
            entry.deadline = dst.deadline();
            dst.activeSessions.push_back(entry);
        }

        // Parse introducers: array of strings (usernames)
        dst.introducers = parseResourceIntroducers(resource["introducers"].as<JsonArrayConst>());
        dst.introducerDisplayNames = parseIntroducerDisplayNames(resource["introducers"].as<JsonArrayConst>(),
                                                                 resource["introducerDisplayNames"].as<JsonArrayConst>());

        parseResourceIntroductionInfo(resource, dst);

        // Parse flowButtons: array of { id, label }
        dst.flowButtonCount = 0;
        JsonArray flowButtons = resource["flowButtons"].as<JsonArray>();
        if (!flowButtons.isNull())
        {
            uint8_t fbIdx = 0;
            for (JsonObject btn : flowButtons)
            {
                if (fbIdx >= MAX_FLOW_BUTTONS)
                {
                    break;
                }
                API::FlowButton &fb = dst.flowButtons[fbIdx];
                const char *idStr = btn["id"].as<const char *>();
                if (!idStr)
                {
                    idStr = "";
                }
                strlcpy(fb.id, idStr, sizeof(fb.id));
                const char *lbl = btn["label"].as<const char *>();
                if (!lbl)
                {
                    lbl = "";
                }
                // A longer caption ends in dots.
                if (strlen(lbl) < sizeof(fb.label)) strlcpy(fb.label, lbl, sizeof(fb.label));
                else strlcpy(fb.label, (utf8Prefix(lbl, sizeof(fb.label) - 4) + "...").c_str(), sizeof(fb.label));
                fbIdx++;
            }
            dst.flowButtonCount = fbIdx;
        }

        readResourcePrice(resource["price"], dst.price);
        count++;
    }

    result.billingCurrency = data["payload"]["billing"]["currency"] | "";
    result.count = count;
    this->resourceListUpdateCallback(result);
}
