#pragma once
#include "workflow.hpp"

// A signed-in person's list with one machine the way the server describes introductions and documentation (ATT-1568).
struct IntroductionScenario
{
    const char *name = "CNC Fräse";
    bool introduced = false;
    const char *request = "allowed"; // introductionRequest.state; empty: an older server
    std::vector<std::string> receivers{"Jana Beck", "Sam Okoye", "Ute Lindqvist"};
    unsigned receiverCount = 3;
    const char *requestedAt = nullptr;
    bool documentation = true;
    bool canRequestMaintenance = true;
    bool underMaintenance = false;
    bool ownSession = false;
    bool mayIntroduce = false;
    std::vector<std::pair<int, std::string>> groups;
    int resourceCount = 8; // of every group
};

inline void pushIntroductionList(ReaderWorkflow &reader, const IntroductionScenario &scenario)
{
    JsonDocument doc;
    doc["messageId"] = ++reader.listVersion;
    doc["revision"] = reader.listVersion;
    if (reader.server.count("REQUEST_RESOURCE_LIST")) doc["requestId"] = reader.requestIdOf("REQUEST_RESOURCE_LIST");
    doc["authenticatedUsername"] = reader.username;
    auto resources = doc["resources"].to<JsonArray>();
    auto r = resources.add<JsonObject>();
    r["id"] = 12; r["name"] = scenario.name; r["description"] = "Halle 2 · Holz und Kunststoff"; r["type"] = "machine";
    r["isHealthy"] = true; r["hasIntroduction"] = scenario.introduced; r["requiresSupervisor"] = false;
    r["isUnderMaintenance"] = scenario.underMaintenance;
    r["canRequestMaintenance"] = scenario.canRequestMaintenance;
    r["maxParallelSessions"] = 1; r["canStart"] = !scenario.ownSession; r["activeSessionCount"] = scenario.ownSession ? 1 : 0;
    r["introducers"].add("jana");
    r["introducerDisplayNames"].add("Jana Beck");
    if (scenario.ownSession) {
        auto session = r["ownUsageSession"].to<JsonObject>();
        session["id"] = 9; session["user"]["username"] = reader.username; session["startTime"] = "2026-12-12T13:00:00Z";
        r["activeUsageSession"] = session;
        r["activeUsageSessions"].add(session);
    }
    if (scenario.documentation) r["hasDocumentation"] = true;
    if (!scenario.introduced && scenario.request[0]) {
        auto request = r["introductionRequest"].to<JsonObject>();
        request["state"] = scenario.request;
        auto receivers = request["receivers"].to<JsonArray>();
        for (const auto &name : scenario.receivers) receivers.add(name);
        request["receiverCount"] = scenario.receiverCount;
        if (scenario.requestedAt) { request["requestedAt"] = scenario.requestedAt; request["requestedAtUtcOffsetMinutes"] = 60; }
    }
    if (scenario.mayIntroduce) {
        auto groups = r["introductionManagement"]["groups"].to<JsonArray>();
        for (const auto &group : scenario.groups) {
            auto entry = groups.add<JsonObject>();
            entry["id"] = group.first; entry["name"] = group.second; entry["resourceCount"] = scenario.resourceCount;
        }
    }
    // A second row keeps the reader on its list instead of opening the only resource.
    auto other = resources.add<JsonObject>();
    other["id"] = 2; other["name"] = "Tür"; other["type"] = "door"; other["isHealthy"] = true; other["hasIntroduction"] = true;
    std::string payload; serializeJson(doc, payload); reader.server.push("RESOURCE_LIST", payload);
    reader.pump();
}

inline bool onScreen(IScreen &screen) { return lv_screen_active() == screen.getScreen(); }
inline lv_obj_t *shown(const std::string &text)
{
    auto *found = label(lv_screen_active(), text.c_str());
    return found && lv_obj_is_visible(found) ? found : nullptr;
}
// The visible text (or with `scrolledOut` any) that begins like this, or an empty one.
inline std::string textStarting(const std::string &start, lv_obj_t *root = lv_screen_active(), bool scrolledOut = false)
{
    if (lv_obj_check_type(root, &lv_label_class) && (scrolledOut || lv_obj_is_visible(root)) && !std::string(lv_label_get_text(root)).rfind(start, 0))
        return lv_label_get_text(root);
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
    {
        const std::string found = textStarting(start, lv_obj_get_child(root, i), scrolledOut);
        if (!found.empty()) return found;
    }
    return std::string();
}
inline void answer(ReaderWorkflow &reader, const char *type, const std::string &body)
{
    reader.server.push(type, "{\"requestId\":" + std::to_string(reader.requestIdOf(type)) + "," + body + "}");
    reader.pump();
}
// For a button whose text is also a title on its screen: click() would take the title.
inline void clickButton(ReaderWorkflow &reader, const char *text)
{
    const std::function<lv_obj_t *(lv_obj_t *)> find = [&](lv_obj_t *root) -> lv_obj_t * {
        if (lv_obj_check_type(root, &lv_button_class) && label(root, text)) return root;
        for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
            if (auto *found = find(lv_obj_get_child(root, i))) return found;
        return nullptr;
    };
    lv_obj_t *button = find(lv_screen_active());
    if (!button) throw std::runtime_error(std::string("Missing button: ") + text);
    lv_obj_send_event(button, LV_EVENT_CLICKED, nullptr);
    reader.pump();
}
