#pragma once
#include "workflow.hpp"

// A server with capabilities.maintenance (ATT-1567) and one machine, for the journeys through "Manage".
struct ManageFixture
{
    struct Maintenance {
        uint32_t id = 0;
        std::string reason;
        time_t start = 0;
        time_t end = 0; // 0: open
    };
    struct Fault {
        uint32_t id = 0;
        std::string name, reason;
        time_t reportedAt = 0;
        std::string text() const { return name.empty() ? reason : name + ": " + reason; }
    };

    ReaderWorkflow &reader;
    std::string name = "CNC-Fräse", description = "Werkstatt EG · Stepcraft D.840";
    std::vector<Maintenance> maintenances;
    std::vector<Fault> faults;
    bool supported = true; // an older server sends none of it
    bool manager = true, licensed = true;
    uint32_t openReports = 0;
    uint32_t newestReportAgeSeconds = 2 * 3600 + 60;
    bool doorFirst = true;
    // The session running on the machine: the card holder's own, or somebody else's.
    bool ownSession = false;
    std::string otherUser;
    unsigned activeSessions = 1;
    int32_t utcOffsetMinutes = 0;

    // The clock reads 14:32 whenever the test runs, so "today" never ends during it.
    explicit ManageFixture(ReaderWorkflow &workflow) : reader(workflow)
    {
        const time_t now = time(nullptr);
        utcOffsetMinutes = (14 * 60 + 32) - static_cast<int32_t>(now / 60 % 1440);
        // The reader knows offsets of at most 14 hours.
        if (utcOffsetMinutes < -720) utcOffsetMinutes += 1440;
        if (utcOffsetMinutes > 840) utcOffsetMinutes -= 1440;
    }

    void authenticate()
    {
        WallClock::onServerTime(static_cast<int64_t>(time(nullptr)) * 1000, utcOffsetMinutes);
        reader.server.push("READER_AUTHENTICATED", std::string(R"({"name":"Werkstatt EG","language":"de")") +
                           (supported ? R"(,"capabilities":{"maintenance":true}})" : "}"));
        reader.pump();
    }

    // Today at hour:minute on the reader's clock; `days` later.
    time_t at(int hour, int minute, int days = 0) const
    {
        const time_t local = time(nullptr) + utcOffsetMinutes * 60;
        return local / 86400 * 86400 + days * 86400 + hour * 3600 + minute * 60 - utcOffsetMinutes * 60;
    }

    static std::string iso(time_t time)
    {
        char text[32];
        std::strftime(text, sizeof text, "%Y-%m-%dT%H:%M:%SZ", gmtime(&time));
        return text;
    }

    void addListed(JsonObject resource) const
    {
        if (!supported || maintenances.empty()) return;
        auto listed = resource["maintenance"].to<JsonObject>();
        std::string reason;
        time_t start = maintenances.front().start, end = 0;
        bool open = false;
        for (const auto &entry : maintenances) {
            if (!entry.reason.empty()) reason += (reason.empty() ? "" : "\n") + entry.reason;
            start = std::min(start, entry.start);
            end = std::max(end, entry.end);
            open = open || entry.end == 0;
        }
        const bool shortened = reason.size() > 160;
        listed["count"] = maintenances.size();
        listed["reason"] = shortened ? reason.substr(0, 157) + "..." : reason;
        listed["reasonShortened"] = shortened;
        listed["startTime"] = iso(start);
        listed["startTimeUtcOffsetMinutes"] = utcOffsetMinutes;
        if (open) { listed["endTime"] = nullptr; listed["endTimeUtcOffsetMinutes"] = nullptr; }
        else { listed["endTime"] = iso(end); listed["endTimeUtcOffsetMinutes"] = utcOffsetMinutes; }
        listed["overdue"] = !open && end <= time(nullptr);
    }

    // The resource list as the server sends it to the reader of the signed-in person, or signed out.
    void list(bool signedIn = true)
    {
        JsonDocument doc;
        doc["messageId"] = ++reader.listVersion;
        doc["revision"] = reader.listVersion;
        if (reader.server.count("REQUEST_RESOURCE_LIST"))
            doc["requestId"] = reader.server.last("REQUEST_RESOURCE_LIST")["data"]["payload"]["requestId"].as<uint32_t>();
        doc["authenticatedUsername"] = signedIn ? reader.username : "";
        if (signedIn && !reader.displayName.empty()) doc["authenticatedDisplayName"] = reader.displayName;
        auto resources = doc["resources"].to<JsonArray>();
        if (doorFirst) {
            auto door = resources.add<JsonObject>();
            door["id"] = 2; door["name"] = "Werkstatttür"; door["type"] = "door"; door["isHealthy"] = true;
            if (signedIn) door["hasIntroduction"] = true;
        }
        auto r = resources.add<JsonObject>();
        r["id"] = 1; r["name"] = name; r["description"] = description; r["type"] = "machine";
        r["isUnderMaintenance"] = !maintenances.empty();
        r["isHealthy"] = faults.empty();
        std::string health;
        for (const auto &fault : faults) health += (health.empty() ? "" : ", ") + fault.text();
        if (!faults.empty()) r["healthReason"] = health;
        r["introducers"].add("anna"); r["introducers"].add("bernd");
        r["introducerDisplayNames"].add("Anna Beispiel"); r["introducerDisplayNames"].add("Bernd Beispiel");
        addListed(r);
        const bool running = ownSession || !otherUser.empty();
        if (running) {
            auto session = r["activeUsageSession"].to<JsonObject>();
            session["id"] = 99;
            session["user"]["username"] = ownSession ? reader.username : "kim";
            session["user"]["displayName"] = ownSession ? reader.displayName : otherUser;
            session["startTime"] = iso(at(13, 50));
            session["startTimeUtcOffsetMinutes"] = utcOffsetMinutes;
            if (activeSessions > 1) { r["maxParallelSessions"] = 5; r["activeSessionCount"] = activeSessions; }
            if (signedIn && ownSession) r["ownUsageSession"] = session;
        }
        if (signedIn) {
            r["hasIntroduction"] = true; r["requiresSupervisor"] = false;
            r["canManageMaintenance"] = manager;
            r["canRequestMaintenance"] = !manager;
            if (supported && manager) {
                auto management = r["maintenanceManagement"].to<JsonObject>();
                management["licensed"] = licensed;
                management["openReports"] = licensed ? openReports : 0;
                if (licensed && openReports) management["newestReportAgeSeconds"] = newestReportAgeSeconds;
                else management["newestReportAgeSeconds"] = nullptr;
            }
        }
        std::string payload; serializeJson(doc, payload); reader.server.push("RESOURCE_LIST", payload);
        reader.pump();
    }

    // The amber or red card opens the page with the whole maintenance and every fault.
    void openReason() const
    {
        reader.openCard();
        assert(Display::isActive(&Display::factsScreen));
    }

    // Signs the card in and opens the machine.
    void openMachine()
    {
        reader.login(false);
        list();
        reader.click(name.c_str());
        assert(Display::isActive(&Display::resourceDetailsScreen));
    }

    // Answers the last request of `type` with `body` (the members after success or error).
    void answer(const char *type, const std::string &body)
    {
        reader.server.push(type, "{\"resourceId\":1,\"requestId\":" + std::to_string(reader.requestIdOf(type)) + "," + body + "}");
        reader.pump();
    }
    void refuse(const char *type, const char *code) { answer(type, std::string("\"error\":\"") + code + "\""); }
    JsonDocument sent(const char *type) const { return reader.server.last(type); }
    bool shows(const char *text) const { return label(lv_screen_active(), text) != nullptr; }
    bool visible(const char *text) const { auto *found = label(lv_screen_active(), text); return found && lv_obj_is_visible(found); }
    // A row is tapped through its second line: LVGL writes its dots into a first line that is too long.
    void tapRow(const char *secondLine)
    {
        lv_obj_t *row = requireLabel(lv_screen_active(), secondLine);
        while (row && !lv_obj_has_flag(row, LV_OBJ_FLAG_CLICKABLE)) row = lv_obj_get_parent(row);
        assert(row && row != lv_screen_active());
        lv_obj_send_event(row, LV_EVENT_CLICKED, nullptr);
        reader.pump();
    }
    void capture(const char *picture) { reader.display.capture(reader.output, picture); }

    // The loaded maintenances and faults, as the server answers them.
    void answerDetails()
    {
        JsonDocument doc;
        doc["resourceId"] = 1;
        doc["requestId"] = reader.requestIdOf("MAINTENANCE_DETAILS");
        doc["success"] = true;
        auto active = doc["maintenances"].to<JsonArray>();
        for (const auto &entry : maintenances) {
            auto item = active.add<JsonObject>();
            item["id"] = entry.id; item["reason"] = entry.reason;
            item["startTime"] = iso(entry.start); item["startTimeUtcOffsetMinutes"] = utcOffsetMinutes;
            if (entry.end) { item["endTime"] = iso(entry.end); item["endTimeUtcOffsetMinutes"] = utcOffsetMinutes; }
            item["overdue"] = entry.end != 0 && entry.end <= time(nullptr);
        }
        auto list = doc["faults"].to<JsonArray>();
        for (const auto &fault : faults) {
            auto item = list.add<JsonObject>();
            item["id"] = fault.id; item["text"] = fault.text(); item["name"] = fault.name;
            item["reportedAt"] = iso(fault.reportedAt); item["reportedAtUtcOffsetMinutes"] = utcOffsetMinutes;
        }
        std::string payload; serializeJson(doc, payload);
        reader.server.push("MAINTENANCE_DETAILS", payload);
        reader.pump();
    }

    struct Report { uint32_t id; std::string text, reporter; time_t createdAt; };
    std::string json(const Report &report) const
    {
        JsonDocument doc;
        doc["id"] = report.id; doc["text"] = report.text; doc["reporter"] = report.reporter;
        doc["createdAt"] = iso(report.createdAt); doc["createdAtUtcOffsetMinutes"] = utcOffsetMinutes;
        std::string text; serializeJson(doc, text); return text;
    }
    void answerReports(const std::vector<Report> &reports, uint32_t page = 1, uint32_t total = 0)
    {
        std::string rows;
        for (const auto &report : reports) rows += (rows.empty() ? "" : ",") + json(report);
        answer("MAINTENANCE_REPORTS", "\"success\":true,\"page\":" + std::to_string(page) + ",\"limit\":4,\"total\":" +
                                          std::to_string(total ? total : reports.size()) + ",\"reports\":[" + rows + "]");
    }
    void answerReport(const Report &report) { answer("MAINTENANCE_REPORT", "\"success\":true,\"report\":" + json(report)); }

    // Ends the login and forgets the machine's state, for the next journey.
    void signOut()
    {
        reader.clearStatus();
        reader.click("Abmelden");
        maintenances.clear(); faults.clear(); openReports = 0; manager = licensed = supported = true;
        ownSession = false; otherUser.clear(); activeSessions = 1; doorFirst = true;
        list(false);
    }
};
