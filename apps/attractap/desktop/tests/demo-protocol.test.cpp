#include "api/demo/websocket.hpp"
#include "display/fixtures.hpp"
#include "profile_store.hpp"
#include "state/state.hpp"
#include "display/demoFormOptions.hpp"

#include <cassert>
#include <filesystem>
#include <string>
#include <unistd.h>

int main(int argc, char **argv)
{
    const std::filesystem::path screenshots = argc > 1 ? argv[1] : "";
    if (!screenshots.empty()) std::filesystem::create_directories(screenshots);
    const auto root = std::filesystem::temp_directory_path() /
                      ("attractap-demo-protocol-" + std::to_string(getpid()));
    ProfileStore profile("https://demo-protocol.test", 1, root);
    KVStore::setHostProfile(&profile);
    DemoStore::setup();
    State::setUserLanguage(false);
    State::setDefaultLanguage("de");
    Display::setDemoDeviceName();
    SdlDisplay display;
    Display::setup(display);
    assert(findLabel(lv_layer_top(), "Demo Gerät"));
    int windowCount = 0;
    SDL_Window **windows = SDL_GetWindows(&windowCount);
    assert(windows && windowCount == 1);
    window = windows[0];
    SDL_free(windows);
    renderer = SDL_GetRenderer(window);
    DemoWebsocket transport;
    JsonDocument received;
    JsonDocument authenticated;
    JsonDocument resourceList;
    JsonDocument startReply;
    JsonDocument stopReply;
    JsonDocument extendReply;
    JsonDocument switchReply;
    transport.setMessageCallbackRaw([&](const char *message, size_t length) {
        assert(deserializeJson(received, message, length) == DeserializationError::Ok);
        if (received["data"]["type"] == "RESOURCE_LIST") resourceList.set(received);
        if (received["data"]["type"] == "START_RESOURCE_USAGE_SESSION") startReply.set(received);
        if (received["data"]["type"] == "STOP_RESOURCE_USAGE_SESSION") stopReply.set(received);
        if (received["data"]["type"] == "EXTEND_RESOURCE_USAGE_SESSION") extendReply.set(received);
        if (received["data"]["type"] == "SWITCH_SESSION_PROJECT") switchReply.set(received);
        if (received["data"]["type"] == "READER_AUTHENTICATED") {
            authenticated.set(received);
            State::setDefaultLanguage(received["data"]["payload"]["language"].as<std::string>());
            Display::setDemoDeviceName();
        }
    });
    transport.loop(); // Consume the initial authentication request before form traffic.
    auto exchange = [&](const char *message) {
        transport.sendMessage(std::string(message));
        transport.loop();
    };
    exchange(R"({"data":{"type":"READER_AUTHENTICATE","payload":{}}})");
    assert(received["data"]["payload"]["readerName"] == "Demo Device");
    assert(received["data"]["payload"]["resources"][0]["name"] == "CNC Router");
    assert(authenticated["data"]["payload"]["language"] == "en");
    assert(authenticated["data"]["payload"]["name"] == "Demo Device");
    Display::loop(); lv_timer_handler();
    assert(findLabel(lv_layer_top(), "Demo Device"));
    // Refresh the existing overlay without a new response or name setter.
    State::setDefaultLanguage("de");
    Display::loop(); lv_timer_handler();
    assert(findLabel(lv_layer_top(), "Demo Gerät"));
    lv_obj_update_layout(lv_layer_top());
    lv_refr_now(nullptr);
    screenshot(screenshots, "demo-name-de.png");
    State::setDefaultLanguage("en");
    Display::loop(); lv_timer_handler();
    assert(findLabel(lv_layer_top(), "Demo Device"));
    lv_refr_now(nullptr);
    screenshot(screenshots, "demo-name-en.png");
    State::setUserLanguage(true, "de");
    Display::loop(); lv_timer_handler();
    assert(findLabel(lv_layer_top(), "Demo Gerät"));
    State::setUserLanguage(false);
    Display::loop(); lv_timer_handler();
    assert(findLabel(lv_layer_top(), "Demo Device"));
    for (const char *language : {"de", "en"}) {
        State::setDefaultLanguage(language);
        exchange(R"({"data":{"type":"REQUEST_RESOURCE_LIST","payload":{}}})");
        const char *expectedName = std::string(language) == "en" ? "Demo Device" : "Demo Gerät";
        assert(received["data"]["payload"]["readerName"] == expectedName);
        Display::setDemoDeviceName();
        Display::loop(); lv_timer_handler();
        assert(findLabel(lv_layer_top(), expectedName));
    }
    State::setDefaultLanguage("de");
    constexpr const char *getFields = R"({"data":{"type":"RESOURCE_USAGE_FORM_GET_FIELDS","payload":{"resourceId":1,"action":"start","formId":10,"offset":0}}})";
    constexpr const char *submit = R"({"data":{"type":"RESOURCE_USAGE_FORM_SUBMIT_PAGE","payload":{"resourceId":1,"action":"start","formId":10,"offset":0,"answers":[{"fieldId":101,"value":"Holz"}]}}})";

    exchange(getFields);
    assert(received["data"]["type"] == "RESOURCE_USAGE_FORM_FIELDS");
    auto field = received["data"]["payload"]["fields"][0];
    std::string initialOptions;
    serializeJson(field["options"], initialOptions);
    assert(field["options"][1] == "Holz");
    exchange(submit);
    assert(received["data"]["payload"]["valid"] == true);

    // Re-fetching an edited form after a locale change must retain a valid,
    // identical wire value, even though authored field captions translate.
    State::setDefaultLanguage("en");
    exchange(getFields);
    auto refreshedField = received["data"]["payload"]["fields"][0];
    std::string refreshedOptions;
    serializeJson(refreshedField["options"], refreshedOptions);
    assert(refreshedOptions == initialOptions);
    assert(refreshedField["value"] == "Holz");
    assert(refreshedField["description"] == "Workpiece material");
    const char *captions[] = {"Aluminium", "Wood", "Plastic", "Brass", "Steel"};
    assert(refreshedField["options"].size() == 5);
    for (uint8_t i = 0; i < 5; ++i) {
        const auto caption = FirmwareI18n::demoMaterialCaption(
            received["data"]["payload"]["resourceId"].as<uint32_t>(),
            received["data"]["payload"]["formId"].as<uint32_t>(),
            refreshedField["id"].as<uint32_t>(), refreshedField["options"][i].as<std::string>());
        assert(caption && FirmwareI18n::Text(*caption).render("en") == captions[i]);
    }
    exchange(submit);
    assert(received["data"]["payload"]["valid"] == true);
    exchange(getFields);
    assert(received["data"]["payload"]["fields"][0]["value"] == "Holz");

    // The demo refuses a number outside its limits like the real server: with the limits, unless it is no number.
    const auto submitNumber = [&](const char *value) {
        exchange((std::string(R"({"data":{"type":"RESOURCE_USAGE_FORM_SUBMIT_PAGE","payload":{"resourceId":1,"action":"start","formId":10,"offset":2,"answers":[{"fieldId":103,"value":")") + value + R"("}]}}})").c_str());
        return received["data"]["payload"];
    };
    for (const char *outside : {"0", "481", "-3"}) {
        const auto refused = submitNumber(outside);
        assert(refused["valid"] == false && refused["errors"][0]["code"] == "INVALID_NUMBER");
        assert(refused["errors"][0]["limits"]["min"] == "1" && refused["errors"][0]["limits"]["max"] == "480");
    }
    assert(submitNumber("-")["errors"][0]["code"] == "INVALID_NUMBER" && submitNumber("-")["errors"][0]["limits"].isNull());
    assert(submitNumber("1")["valid"] == true && submitNumber("480")["valid"] == true);

    // The first card response is queued while the previous default is still active.
    State::setDefaultLanguage("de");
    assert(DemoStore::addCard("11223344", DemoStore::UserRole::INTRODUCED, "Literal Müller"));
    exchange(R"({"data":{"type":"CARD_DETECTED","payload":{"purpose":"tap","uid":"11223344","resourceId":1}}})");
    assert(received["data"]["payload"]["language"] == "en");
    assert(resourceList["data"]["payload"]["readerName"] == "Demo Device");
    assert(resourceList["data"]["payload"]["resources"][0]["name"] == "CNC Router");
    assert(resourceList["data"]["payload"]["authenticatedUsername"] == "Literal Müller");

    // ATT-1189: the demo printer allows three people at once, the CNC stays single-session.
    assert(DemoStore::addCard("A1A1A1A1", DemoStore::UserRole::INTRODUCED, "Ann"));
    assert(DemoStore::addCard("B2B2B2B2", DemoStore::UserRole::INTRODUCED, "Ben"));
    assert(DemoStore::addCard("C3C3C3C3", DemoStore::UserRole::INTRODUCED, "Cid"));
    assert(DemoStore::addCard("D4D4D4D4", DemoStore::UserRole::ADMIN, "Dee"));
    const auto tap = [&](const char *uid) {
        exchange((std::string(R"({"data":{"type":"CARD_DETECTED","payload":{"purpose":"tap","detectionId":1,"uid":")") + uid + R"(","resourceId":2}}})").c_str());
    };
    const auto printer = [&]() { return resourceList["data"]["payload"]["resources"][1]; };
    const auto startPrinter = [&]() {
        startReply.clear();
        exchange(R"({"data":{"type":"START_RESOURCE_USAGE_SESSION","payload":{"resourceId":2,"requestId":5}}})");
    };
    const auto startError = [&]() { return std::string(startReply["data"]["payload"]["error"] | ""); };
    const auto stopPrinter = [&](uint32_t usageId) {
        stopReply.clear();
        std::string payload = R"({"resourceId":2)";
        if (usageId) payload += ",\"usageId\":" + std::to_string(usageId);
        exchange((R"({"data":{"type":"STOP_RESOURCE_USAGE_SESSION","payload":)" + payload + "}}}").c_str());
    };
    const auto stopError = [&]() { return std::string(stopReply["data"]["payload"]["error"] | ""); };
    assert(resourceList["data"]["payload"]["resources"][0]["maxParallelSessions"] == 1);
    assert(printer()["maxParallelSessions"] == 3);
    tap("A1A1A1A1"); startPrinter();
    assert(startReply["data"]["payload"]["success"] == true);
    assert(printer()["activeSessionCount"] == 1 && printer()["canStart"] == false);
    assert(printer()["ownUsageSession"]["user"]["username"] == "Ann");
    assert(printer()["canEndOtherSessions"] == false);
    // ATT-43: the printer requires an estimate and has a maximum of 8 h. A start without an estimate (a reader that
    // cannot ask) gets the maximum as its deadline, so there is nothing left to extend.
    assert(printer()["requireSessionDurationEstimate"] == true && printer()["maxSessionDurationMinutes"] == 480);
    assert(resourceList["data"]["payload"]["resources"][0]["requireSessionDurationEstimate"] == false);
    const auto ownEnd = printer()["ownUsageSession"];
    assert(ownEnd["hasMaxSessionTime"] == true && ownEnd["autoEndInSeconds"].as<uint32_t>() > 28000);
    assert(ownEnd["extendLimitInSeconds"].as<uint32_t>() == ownEnd["autoEndInSeconds"].as<uint32_t>());
    const auto extend = [&](const char *body) {
        extendReply.clear();
        exchange((std::string(R"({"data":{"type":"EXTEND_RESOURCE_USAGE_SESSION","payload":{"resourceId":2,"requestId":7,)") + body + "}}}").c_str());
    };
    extend(R"("extendByMinutes":60)");
    assert(extendReply["data"]["payload"]["error"] == "SESSION_EXTENSION_EXCEEDS_MAXIMUM");
    extend(R"("extendByMinutes":45)");
    assert(extendReply["data"]["payload"]["error"] == "SESSION_EXTENSION_INVALID");
    startPrinter(); // already has one
    assert(startError() == "AlreadyHasActiveSessionError");
    assert(printer()["activeSessionCount"] == 1);
    // ATT-1421: the running session is split between projects: it continues as a new usage record.
    const auto changeProject = [&](const char *mode, uint32_t usageId, const char *projectId) {
        switchReply.clear();
        exchange((R"({"data":{"type":"SWITCH_SESSION_PROJECT","payload":{"resourceId":2,"requestId":9,"usageId":)" +
                  std::to_string(usageId) + ",\"projectId\":" + projectId + ",\"mode\":" + mode + "}}}").c_str());
    };
    const auto switchProject = [&](uint32_t usageId, const char *projectId) { changeProject("\"split\"", usageId, projectId); };
    assert(printer()["canSwitchProject"] == true && printer()["ownProjectId"] == 0 && printer()["ownProjectName"].isNull());
    const auto unbookedId = printer()["ownUsageSession"]["id"].as<uint32_t>();
    const std::string startedAt = printer()["ownUsageSession"]["startTime"].as<std::string>();
    switchProject(unbookedId, "1");
    assert(switchReply["data"]["payload"]["success"] == true && switchReply["data"]["payload"]["requestId"] == 9);
    assert(!switchReply["data"]["payload"]["projectName"].isNull());
    assert(printer()["ownProjectId"] == 1 && printer()["ownProjectName"] == switchReply["data"]["payload"]["projectName"]);
    assert(printer()["ownUsageSession"]["id"].as<uint32_t>() != unbookedId);
    assert(printer()["ownUsageSession"]["startTime"].as<std::string>() == startedAt);
    switchProject(unbookedId, "2"); // the replaced record is no longer running, but the session runs on
    assert(switchReply["data"]["payload"]["error"] == "PROJECT_SWITCH_SESSION_CHANGED");
    switchProject(printer()["ownUsageSession"]["id"].as<uint32_t>(), "1"); // already booked there
    assert(switchReply["data"]["payload"]["error"] == "The session already belongs to this project");
    assert(printer()["ownProjectId"] == 1);
    switchProject(printer()["ownUsageSession"]["id"].as<uint32_t>(), "null");
    assert(switchReply["data"]["payload"]["success"] == true && switchReply["data"]["payload"]["projectName"].isNull());
    assert(printer()["ownProjectId"] == 0 && printer()["activeSessionCount"] == 1);
    assert(printer()["ownSessionContinued"] == true);
    // Moving the whole session keeps its record; a request without a known mode changes nothing.
    const auto runningId = printer()["ownUsageSession"]["id"].as<uint32_t>();
    changeProject("\"whole-session\"", runningId, "2");
    assert(switchReply["data"]["payload"]["success"] == true && switchReply["data"]["payload"]["usageId"] == runningId);
    assert(printer()["ownProjectId"] == 2 && printer()["ownUsageSession"]["id"].as<uint32_t>() == runningId);
    for (const char *mode : {"\"whole\"", "null"}) {
        changeProject(mode, runningId, "1");
        assert(switchReply["data"]["payload"]["error"] == "INVALID_PROJECT_CHANGE_MODE");
        assert(printer()["ownProjectId"] == 2);
    }
    // The reader names the project the card holder saw (null: none). A session moved meanwhile is refused in both
    // modes, also when it is on the picked project by now.
    const auto changeExpecting = [&](const char *mode, const char *projectId, const char *expected) {
        changeProject(mode, runningId, (std::string(projectId) + ",\"expectedProjectId\":" + expected).c_str());
    };
    for (const char *mode : {"\"whole-session\"", "\"split\""}) {
        for (const auto &[projectId, expected] : {std::pair{"1", "3"}, std::pair{"1", "null"}, std::pair{"2", "1"}}) {
            changeExpecting(mode, projectId, expected);
            assert(switchReply["data"]["payload"]["error"] == "PROJECT_SWITCH_SESSION_CHANGED");
            assert(printer()["ownProjectId"] == 2 && printer()["ownUsageSession"]["id"].as<uint32_t>() == runningId);
        }
    }
    changeExpecting("\"whole-session\"", "null", "2");
    assert(switchReply["data"]["payload"]["success"] == true && printer()["ownProjectId"] == 0);
    changeExpecting("\"whole-session\"", "2", "null");
    assert(switchReply["data"]["payload"]["success"] == true && printer()["ownProjectId"] == 2);
    const auto annId = printer()["ownUsageSession"]["id"].as<uint32_t>();
    tap("B2B2B2B2"); startPrinter();
    assert(printer()["activeSessionCount"] == 2 && printer()["canStart"] == false);
    assert(printer()["activeUsageSession"]["user"]["username"] == "Ben");
    tap("C3C3C3C3"); assert(printer()["canStart"] == true && printer()["ownUsageSession"].isNull());
    switchProject(annId, "1"); // nothing of this card holder runs here
    assert(switchReply["data"]["payload"]["error"] == "NoOwnActiveSessionError");
    startPrinter();
    assert(printer()["activeUsageSessions"].size() == 3);
    tap("D4D4D4D4");
    assert(printer()["canStart"] == false && printer()["activeSessionCount"] == 3);
    assert(printer()["canEndOtherSessions"] == true);
    startPrinter(); // full: refused, list pushed again
    assert(startError() == "ResourceFullError");
    assert(resourceList["data"]["type"] == "RESOURCE_LIST" && printer()["activeSessionCount"] == 3);
    // On a shared machine a stop without usageId never ends someone else's session.
    stopPrinter(0);
    assert(stopError() == "NoOwnActiveSessionError" && printer()["activeSessionCount"] == 3);
    // Non-managers cannot end someone else's session; managers end exactly the chosen one.
    tap("B2B2B2B2");
    assert(printer()["canEndOtherSessions"] == false);
    stopPrinter(annId);
    assert(!stopError().empty() && printer()["activeSessionCount"] == 3);
    tap("D4D4D4D4");
    stopPrinter(annId);
    assert(stopReply["data"]["payload"]["success"] == true && stopReply["data"]["payload"]["endedOwnSession"] == false);
    assert(printer()["activeSessionCount"] == 2 && printer()["canStart"] == true);
    for (auto session : printer()["activeUsageSessions"].as<JsonArray>()) assert(session["id"].as<uint32_t>() != annId);
    // Without usageId a person ends only their own session.
    tap("C3C3C3C3");
    stopPrinter(0);
    assert(stopReply["data"]["payload"]["endedOwnSession"] == true);
    assert(printer()["activeSessionCount"] == 1);
    assert(printer()["activeUsageSession"]["user"]["username"] == "Ben");
    // ATT-1450: a stop that names the card holder's own session ends it or the continuation of its split, never a
    // newer session; one that is gone gets SESSION_ALREADY_ENDED.
    startPrinter();
    const auto cidFirst = printer()["ownUsageSession"]["id"].as<uint32_t>();
    switchProject(cidFirst, "1");
    const auto cidContinued = printer()["ownUsageSession"]["id"].as<uint32_t>();
    assert(cidContinued != cidFirst);
    stopPrinter(cidFirst);
    assert(stopReply["data"]["payload"]["success"] == true && stopReply["data"]["payload"]["endedOwnSession"] == true);
    assert(printer()["ownUsageSession"].isNull() && printer()["activeSessionCount"] == 1);
    startPrinter();
    const auto cidNewer = printer()["ownUsageSession"]["id"].as<uint32_t>();
    for (uint32_t gone : {cidFirst, cidContinued}) {
        stopPrinter(gone);
        assert(stopError() == "SESSION_ALREADY_ENDED");
        assert(printer()["ownUsageSession"]["id"].as<uint32_t>() == cidNewer && printer()["activeSessionCount"] == 2);
    }
    // Somebody else's ended session is no longer running: a code, never a sentence (ATT-1459).
    stopPrinter(annId);
    assert(stopError() == "SESSION_NOT_ACTIVE");
    stopPrinter(cidNewer);
    assert(stopReply["data"]["payload"]["success"] == true);
    // ATT-1569: a manager extends and ends the session of the person they name; nobody else may.
    startReply.clear();
    exchange(R"({"data":{"type":"START_RESOURCE_USAGE_SESSION","payload":{"resourceId":2,"requestId":5,"estimatedDurationMinutes":60}}})");
    const auto cidHour = printer()["ownUsageSession"]["id"].as<uint32_t>();
    const auto listed = [&](uint32_t usageId) {
        for (auto session : printer()["activeUsageSessions"].as<JsonArray>())
            if (session["id"].as<uint32_t>() == usageId) return session;
        return JsonVariant();
    };
    const std::string named = "\"extendByMinutes\":60,\"usageId\":" + std::to_string(cidHour);
    tap("B2B2B2B2");
    assert(printer()["canManageSessions"] == false && listed(cidHour)["canManage"].isNull());
    extend(named.c_str());
    assert(extendReply["data"]["payload"]["error"] == "NOT_ALLOWED_TO_END_SESSION");
    tap("D4D4D4D4");
    assert(printer()["canManageSessions"] == true && listed(cidHour)["canManage"] == true);
    extend(named.c_str());
    assert(extendReply["data"]["payload"]["success"] == true);
    assert(listed(cidHour)["autoEndInSeconds"].as<uint32_t>() > 7000);
    stopPrinter(cidHour);
    assert(stopReply["data"]["payload"]["endedOwnSession"] == false);
    extend(named.c_str());
    assert(extendReply["data"]["payload"]["error"] == "SESSION_NOT_ACTIVE");
    // Every card holder has one session on a machine of another reader, and only they can stop it.
    const auto elsewhere = [&]() { return resourceList["data"]["payload"]["sessionsElsewhere"]; };
    assert(elsewhere()["total"] == 1 && elsewhere()["sessions"][0]["resourceId"] == 900);
    const auto elsewhereId = elsewhere()["sessions"][0]["id"].as<uint32_t>();
    const auto stopElsewhere = [&](uint32_t usageId) {
        stopReply.clear();
        exchange((R"({"data":{"type":"STOP_RESOURCE_USAGE_SESSION","payload":{"resourceId":900,"usageId":)" + std::to_string(usageId) + "}}}").c_str());
    };
    tap("B2B2B2B2");
    assert(elsewhere()["sessions"][0]["id"].as<uint32_t>() != elsewhereId);
    stopElsewhere(elsewhereId);
    assert(stopError() == "RESOURCE_NOT_ASSOCIATED_WITH_READER");
    tap("D4D4D4D4");
    stopElsewhere(elsewhereId);
    assert(stopReply["data"]["payload"]["endedOwnSession"] == true && stopReply["data"]["payload"]["durationSeconds"].as<uint32_t>() >= 6480);
    assert(elsewhere()["total"] == 0);
    // ATT-1567: maintenance and problem reports. Only a demo admin manages them; everybody sees the reason and the end.
    assert(authenticated["data"]["payload"]["capabilities"]["maintenance"] == true);
    const auto cnc = [&]() { return resourceList["data"]["payload"]["resources"][0]; };
    // The answer comes after the list that shows its effect.
    const auto maintain = [&](const char *type, const std::string &body) {
        exchange((std::string(R"({"data":{"type":")") + type + R"(","payload":{"resourceId":1,"requestId":77)" + body + "}}}").c_str());
        assert(received["data"]["type"] == type && received["data"]["payload"]["requestId"] == 77);
        return received["data"]["payload"].as<JsonObjectConst>();
    };
    tap("A1A1A1A1");
    assert(cnc()["maintenanceManagement"].isNull());
    assert(maintain("MAINTENANCE_REPORTS", "")["error"] == "MAINTENANCE_NOT_ALLOWED");
    maintain("CREATE_MAINTENANCE_REQUEST", R"(,"reason":"Emergency stop is stuck")");
    tap("D4D4D4D4");
    assert(cnc()["maintenanceManagement"]["openReports"] == 2);
    assert(maintain("MAINTENANCE_REPORTS", R"(,"page":1)")["reports"][0]["text"] == "Emergency stop is stuck");
    const auto newestReport = std::to_string(received["data"]["payload"]["reports"][0]["id"].as<uint32_t>());
    const auto olderReport = std::to_string(received["data"]["payload"]["reports"][1]["id"].as<uint32_t>());
    assert(maintain("DISMISS_MAINTENANCE_REPORT", ",\"reportId\":" + olderReport)["openReports"] == 1);
    assert(maintain("MAINTENANCE_REPORT", ",\"reportId\":" + olderReport)["error"] == "MAINTENANCE_REPORT_RESOLVED");
    assert(maintain("START_MAINTENANCE", R"(,"expectedDurationMinutes":60,"reportId":)" + newestReport)["success"] == true);
    assert(maintain("START_MAINTENANCE", "")["error"] == "MAINTENANCE_ALREADY_ACTIVE");
    assert(cnc()["maintenance"]["reason"] == "Emergency stop is stuck" && cnc()["maintenanceManagement"]["openReports"] == 0);
    tap("A1A1A1A1");
    assert(cnc()["status"] == "maintenance" && cnc()["canStart"] == false && cnc()["maintenance"]["count"] == 1);
    tap("D4D4D4D4");
    const auto maintenanceId = std::to_string(maintain("MAINTENANCE_DETAILS", "")["maintenances"][0]["id"].as<uint32_t>());
    assert(maintain("FINISH_MAINTENANCE", ",\"maintenanceId\":" + maintenanceId)["success"] == true);
    assert(maintain("FINISH_MAINTENANCE", ",\"maintenanceId\":" + maintenanceId)["error"] == "MAINTENANCE_ALREADY_FINISHED");
    assert(cnc()["isUnderMaintenance"] == false && cnc()["status"] == "free");
    // ATT-1760: the first end of a session on the CNC fails, the next try ends it, and so does a forced one at once.
    const auto startCnc = [&]() {
        // Its start form first: only the required fields.
        exchange(R"({"data":{"type":"RESOURCE_USAGE_FORM_SUBMIT_PAGE","payload":{"resourceId":1,"action":"start","formId":10,"offset":0,"answers":[{"fieldId":101,"value":"Holz"},{"fieldId":102,"value":"10"},{"fieldId":104,"value":true}]}}})");
        startReply.clear();
        exchange(R"({"data":{"type":"START_RESOURCE_USAGE_SESSION","payload":{"resourceId":1,"requestId":5}}})");
        return cnc()["ownUsageSession"]["id"].as<uint32_t>();
    };
    const auto stopCnc = [&](uint32_t usageId, const char *more = "") {
        stopReply.clear();
        exchange((R"({"data":{"type":"STOP_RESOURCE_USAGE_SESSION","payload":{"resourceId":1,"requestId":6,"usageId":)" +
                  std::to_string(usageId) + more + "}}}").c_str());
    };
    for (const char *next : {"", ",\"force\":true"}) {
        const uint32_t cncSession = startCnc();
        assert(cncSession != 0);
        stopCnc(cncSession);
        assert(stopError() == "SESSION_END_DEVICE_FAILED" && stopReply["data"]["payload"]["requestId"] == 6);
        const auto failure = stopReply["data"]["payload"]["failure"];
        assert(failure["kind"] == "no-answer" && failure["usageId"].as<uint32_t>() == cncSession);
        assert(failure["canForceEnd"] == true && failure["canContactManager"] == true);
        assert(cnc()["ownUsageSession"]["id"].as<uint32_t>() == cncSession);
        exchange((R"({"data":{"type":"CONTACT_MACHINE_MANAGER","payload":{"resourceId":1,"requestId":8,"usageId":)" +
                  std::to_string(cncSession) + "}}}").c_str());
        assert(received["data"]["type"] == "CONTACT_MACHINE_MANAGER" && received["data"]["payload"]["requestId"] == 8);
        assert(received["data"]["payload"]["success"] == true);
        stopCnc(cncSession, next);
        assert(stopReply["data"]["payload"]["success"] == true);
        assert((stopReply["data"]["payload"]["endedDespite"] == "forced") == (*next != 0));
    }
    State::setDefaultLanguage("de");
    Display::setDeviceName("Operator Gerät");
    State::setDefaultLanguage("de"); Display::loop(); lv_timer_handler();
    State::setDefaultLanguage("en"); Display::loop(); lv_timer_handler();
    assert(findLabel(lv_layer_top(), "Operator Gerät"));
    // Even identical operator-supplied words must never imply demo ownership.
    for (const char *name : {"Demo Device", "Demo Gerät"}) {
        Display::setDeviceName(name);
        for (const char *language : {"de", "en"}) {
            State::setDefaultLanguage(language); Display::loop(); lv_timer_handler();
            assert(findLabel(lv_layer_top(), name));
        }
    }
    KVStore::setHostProfile(nullptr);
    std::filesystem::remove_all(root);
}
