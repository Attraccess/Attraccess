#pragma once
#include "workflow.hpp"

// RESOURCE_LIST payloads with running sessions, as the server writes them for a reader that reports the
// `sessionOverview` capability (ATT-1569).
struct ListedSession {
    uint32_t id;
    std::string user;
    int stopsIn = -1; // seconds; negative: no automatic stop
    int room = 4 * 3600; // seconds it may still be extended by; 0: the maximum is reached
    bool canManage = false;
};

struct ListedMachine {
    uint32_t id;
    std::string name;
    unsigned limit = 1;
    std::vector<ListedSession> sessions{};
    bool canManageSessions = false;
    bool oldServer = false; // sends neither canManage nor canManageSessions, only the roles
    bool askOnEnd = false;
    std::string price{}; // JSON, for a reader that shows billing (ATT-1570)
};

struct ListedElsewhere {
    uint32_t id;
    std::string name;
    int runningSeconds = 3600;
    int stopsIn = -1;
    bool askOnEnd = false;
};

constexpr int64_t ListEpoch = 1767268800; // 2026-01-01T12:00:00Z, 13:00 at the reader

inline std::string isoAt(int64_t epoch) {
    char text[32];
    const auto at = static_cast<time_t>(epoch);
    std::strftime(text, sizeof(text), "%Y-%m-%dT%H:%M:%SZ", gmtime(&at));
    return text;
}

inline void addDeadline(JsonObject target, int stopsIn, int room) {
    if (stopsIn < 0) return;
    target["autoEndAt"] = isoAt(ListEpoch + stopsIn);
    target["autoEndUtcOffsetMinutes"] = 60;
    target["autoEndInSeconds"] = stopsIn;
    target["hasMaxSessionTime"] = true;
    target["extendLimitInSeconds"] = stopsIn + room;
}

// `signedInAs` empty: the signed-out list. `elsewhere` null: a server that does not know the field.
inline void pushSessionList(ReaderWorkflow &workflow, const std::string &signedInAs, const std::vector<ListedMachine> &machines,
                            const std::vector<ListedElsewhere> *elsewhere = nullptr, int elsewhereTotal = -1) {
    JsonDocument doc;
    doc["messageId"] = ++workflow.listVersion;
    doc["revision"] = workflow.listVersion;
    if (workflow.server.count("REQUEST_RESOURCE_LIST")) doc["requestId"] = workflow.requestIdOf("REQUEST_RESOURCE_LIST");
    doc["authenticatedUsername"] = signedInAs;
    if (!signedInAs.empty() && !workflow.billingCurrency.empty()) doc["billing"]["currency"] = workflow.billingCurrency;
    if (elsewhere) {
        auto entries = doc["sessionsElsewhere"]["sessions"].to<JsonArray>();
        for (const auto &session : *elsewhere) {
            auto entry = entries.add<JsonObject>();
            entry["id"] = session.id;
            entry["resourceId"] = 500 + session.id;
            entry["resourceName"] = session.name;
            entry["startTime"] = isoAt(ListEpoch - session.runningSeconds);
            entry["startTimeUtcOffsetMinutes"] = 60;
            entry["runningSeconds"] = session.runningSeconds;
            entry["askMaintenanceCheckOnEnd"] = session.askOnEnd;
            addDeadline(entry, session.stopsIn, 3600);
        }
        doc["sessionsElsewhere"]["total"] = elsewhereTotal < 0 ? static_cast<int>(elsewhere->size()) : elsewhereTotal;
    }
    auto resources = doc["resources"].to<JsonArray>();
    for (const auto &machine : machines) {
        auto r = resources.add<JsonObject>();
        r["id"] = machine.id; r["name"] = machine.name; r["description"] = ""; r["type"] = "machine"; r["isHealthy"] = true;
        r["maxParallelSessions"] = machine.limit;
        r["activeSessionCount"] = machine.sessions.size();
        r["canStart"] = machine.sessions.size() < machine.limit;
        if (!signedInAs.empty()) {
            r["hasIntroduction"] = true; r["requiresSupervisor"] = false; r["askMaintenanceCheckOnEnd"] = machine.askOnEnd;
            if (machine.oldServer) r["canEndOtherSessions"] = machine.canManageSessions;
            else r["canManageSessions"] = machine.canManageSessions;
            if (!machine.price.empty()) r["price"] = serialized(machine.price);
        }
        auto all = r["activeUsageSessions"].to<JsonArray>();
        for (const auto &session : machine.sessions) {
            auto entry = all.add<JsonObject>();
            entry["id"] = session.id;
            entry["user"]["username"] = session.user;
            entry["startTime"] = isoAt(ListEpoch - 3600);
            entry["startTimeUtcOffsetMinutes"] = 60;
            if (session.canManage && !machine.oldServer) entry["canManage"] = true;
            addDeadline(entry, session.stopsIn, session.room);
            const bool own = !signedInAs.empty() && session.user == signedInAs;
            if (own) r["ownUsageSession"] = entry;
            if (own || r["activeUsageSession"].isNull()) r["activeUsageSession"] = entry;
        }
    }
    std::string payload;
    serializeJson(doc, payload);
    workflow.server.push("RESOURCE_LIST", payload);
    workflow.pump();
}

// The server's answer to the last request of `type`.
inline void answerAction(ReaderWorkflow &workflow, const char *type, const char *body) {
    workflow.server.push(type, "{\"requestId\":" + std::to_string(workflow.requestIdOf(type)) + "," + body + "}");
    workflow.pump();
}
