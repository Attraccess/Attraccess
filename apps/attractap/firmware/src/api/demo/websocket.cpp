#include "../../demo/demo_localization.hpp"
#ifdef DEMO_MODE

#include "websocket.hpp"
#include "../../state/state.hpp"
#include <ArduinoJson.h>
#include <cctype>
#include <cstring>
#include <cstdio>
#include <ctime>
#include <string>
#include <vector>

#include "fixtures.hpp"
#include "clock.hpp"

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

void DemoWebsocket::setup()
{
    _clockInitialized = DemoClock::initialize();
    // Mark the mock as "connected" so the application state machine can
    // advance past the init screen without any real network.
    esp_ip4_addr_t fakeIp = {0};
    State::setWifiState(true, fakeIp, "Demo");
    State::setWebsocketState(true, "demo-local", 0, false);
    State::setWebsocketPhase(State::WS_CONNECTED);
}

void DemoWebsocket::loop()
{
    // Local demo timezone rules may change at DST boundaries while running.
    // Only publish updates after the demo clock was initialized successfully.
    if (_clockInitialized) DemoClock::refresh();
    if (!_initDone)
    {
        _initDone = true;
        seedDemoReports();
        // The demo reader is "paired" with the local mock: it is signed in as soon as callbacks exist.
        respondAuthenticated();
    }

    while (!_inbound.empty() && _messageCallback)
    {
        std::string msg = std::move(_inbound.front());
        _inbound.pop();
        _messageCallback(msg.c_str(), msg.size());
    }
}

// ---------------------------------------------------------------------------
// Outbound (API → mock)
// ---------------------------------------------------------------------------

bool DemoWebsocket::sendMessage(const std::string &msg)
{
    return sendMessage(msg.c_str(), msg.size());
}

bool DemoWebsocket::sendMessage(const char *data, size_t len)
{
    processOutbound(data, len);
    return true;
}

bool DemoWebsocket::sendHeartbeat(const char *message, size_t length)
{
    return sendMessage(message, length);
}

void DemoWebsocket::setMessageCallbackRaw(std::function<void(const char *, size_t)> cb)
{
    _messageCallback = cb;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

void DemoWebsocket::enqueue(const std::string &msg)
{
    _inbound.push(msg);
}

void DemoWebsocket::processOutbound(const char *data, size_t len)
{
    StaticJsonDocument<1024> doc;
    if (deserializeJson(doc, data, len) != DeserializationError::Ok)
        return;

    // Ignore heartbeats and ACKs
    const char *topEvent = doc["event"] | "";
    if (strcmp(topEvent, "HEARTBEAT") == 0)
        return;

    const char *type = doc["data"]["type"] | "";
    if (strncmp(type, "ACK_", 4) == 0)
        return;

    _logger.debugf("Demo mock received: %s", type);

    if (strcmp(type, "READER_AUTHENTICATE") == 0)
    {
        respondAuthenticated();
        return;
    }

    if (strcmp(type, "REQUEST_RESOURCE_LIST") == 0)
    {
        respondResourceList(doc["data"]["payload"]["requestId"] | 0u);
        return;
    }

    if (strcmp(type, "CARD_DETECTED") == 0)
    {
        // The demo has no card crypto: it ends the conversation at once and answers like a server that verified the card.
        const uint32_t detectionId = doc["data"]["payload"]["detectionId"] | 0u;
        enqueue(std::string(R"({"event":"EVENT","data":{"type":"CARD_CONVERSATION_END","payload":{"detectionId":)") +
                std::to_string(detectionId) + R"(,"conversationId":"demo"}}})");
        if (strcmp(doc["data"]["payload"]["purpose"] | "", "tap") == 0)
            respondCardAuth(std::string(doc["data"]["payload"]["uid"] | ""), doc["data"]["payload"]["resourceId"] | 0u);
        return;
    }

    if (strcmp(type, "PROJECTS_OF_USER") == 0)
    {
        respondProjects(doc["data"]["payload"]["page"] | 1u, doc["data"]["payload"]["search"] | "");
        return;
    }

    if (strcmp(type, "START_RESOURCE_USAGE_SESSION") == 0 || strcmp(type, "STOP_RESOURCE_USAGE_SESSION") == 0 ||
        strcmp(type, "EXTEND_RESOURCE_USAGE_SESSION") == 0 || strcmp(type, "LOCK_DOOR") == 0 || strcmp(type, "UNLOCK_DOOR") == 0 ||
        strcmp(type, "UNLATCH_DOOR") == 0 || strcmp(type, "TRIGGER_FLOW_BUTTON") == 0 ||
        strcmp(type, "CREATE_MAINTENANCE_REQUEST") == 0 || strcmp(type, "SWITCH_SESSION_PROJECT") == 0)
        _actionRequestId = doc["data"]["payload"]["requestId"] | 0u;

    if (strcmp(type, "START_RESOURCE_USAGE_SESSION") == 0)
    {
        handleStartSession(doc["data"]["payload"]);
        return;
    }

    if (strcmp(type, "SWITCH_SESSION_PROJECT") == 0)
    {
        handleSwitchProject(doc["data"]["payload"]);
        return;
    }

    if (strcmp(type, "EXTEND_RESOURCE_USAGE_SESSION") == 0)
    {
        handleExtendSession(doc["data"]["payload"]);
        return;
    }

    if (strcmp(type, "STOP_RESOURCE_USAGE_SESSION") == 0)
    {
        handleStopSession(doc["data"]["payload"]["resourceId"] | 0u, doc["data"]["payload"]["usageId"] | 0u,
                          doc["data"]["payload"]["maintenanceRequest"].is<JsonObject>(), doc["data"]["payload"]["force"] | false);
        return;
    }

    if (strcmp(type, "CONTACT_MACHINE_MANAGER") == 0)
    {
        answerContactManager(doc["data"]["payload"]);
        return;
    }

    if (handleMaintenance(type, doc["data"]["payload"]))
        return;

    if (strcmp(type, "RESOURCE_USAGE_FORM_GET_FIELDS") == 0)
    {
        respondFormFields(doc["data"]["payload"]["resourceId"] | 0u,
                          doc["data"]["payload"]["action"] | "start",
                          doc["data"]["payload"]["formId"] | 0u,
                          doc["data"]["payload"]["offset"] | 0u);
        return;
    }

    if (strcmp(type, "RESOURCE_USAGE_FORM_SUBMIT_PAGE") == 0)
    {
        respondFormPageResult(doc["data"].as<JsonObjectConst>());
        return;
    }

    // Generic success for the remaining door/button actions
    if (strcmp(type, "LOCK_DOOR") == 0 ||
        strcmp(type, "UNLOCK_DOOR") == 0 ||
        strcmp(type, "UNLATCH_DOOR") == 0 ||
        strcmp(type, "TRIGGER_FLOW_BUTTON") == 0 ||
        strcmp(type, "CREATE_MAINTENANCE_REQUEST") == 0)
    {
        if (strcmp(type, "CREATE_MAINTENANCE_REQUEST") == 0)
            fileDemoReport(doc["data"]["payload"]["resourceId"] | 0u, doc["data"]["payload"]["reason"] | "");
        respondActionSuccess(type);
        return;
    }

    // All other outbound messages are silently ignored in demo mode
}

#endif

#ifdef DEMO_MODE

#include "websocket.hpp"
#include "../../state/state.hpp"
#include <ArduinoJson.h>
#include <cstring>
#include <cstdio>
#include <ctime>
#include <string>
#include <vector>

#include "fixtures.hpp"

void DemoWebsocket::respondAuthenticated()
{
    JsonDocument doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "READER_AUTHENTICATED";
    doc["data"]["payload"]["name"] = DemoLocalization::readerName(true);
    // Keep the standalone demo's unauthenticated screens in English by default.
    doc["data"]["payload"]["language"] = "en";
    // Demo time is the device's own clock in its configured timezone.
    const time_t now = time(nullptr);
    doc["data"]["payload"]["serverTime"]["epochMs"] = static_cast<int64_t>(now) * 1000;
    doc["data"]["payload"]["serverTime"]["utcOffsetMinutes"] = DemoClock::utcOffsetMinutes(now);

    doc["data"]["payload"]["capabilities"]["maintenance"] = true;

    std::string out;
    serializeJson(doc, out);
    enqueue(out);

    // These responses are queued before the API applies the authentication locale.
    respondResourceList(0, "en");
}

void DemoWebsocket::respondResourceList(uint32_t requestId, const char *language)
{
    const bool english = language ? std::string(language) == "en" : State::getActiveLanguage() == "en";
    JsonDocument doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "RESOURCE_LIST";
    doc["data"]["payload"]["messageId"] = ++_resourceListMsgId;
    doc["data"]["payload"]["revision"] = _resourceListMsgId;
    doc["data"]["payload"]["requestId"] = requestId;
    doc["data"]["payload"]["authenticatedUsername"] = _currentUser;
    doc["data"]["payload"]["authenticatedDisplayName"] = _currentUser;
    doc["data"]["payload"]["readerName"] = DemoLocalization::readerName(english);

    // Introducers = enrolled admin cards (they can introduce others). Shown in
    // the "not introduced" panel when a no-permission card taps a resource.
    std::vector<std::string> introducers;
    for (uint8_t i = 0; i < DemoStore::getCardCount(); i++)
    {
        const DemoStore::DemoCard &c = DemoStore::getCard(i);
        if (c.role == DemoStore::UserRole::ADMIN)
            introducers.push_back(DemoStore::displayName(c));
    }
    if (introducers.empty())
        introducers.push_back("Demo Admin");

    if (!_currentUser.empty())
        addSessionsElsewhere(doc["data"]["payload"].as<JsonObject>(), english);

    JsonArray resources = doc["data"]["payload"]["resources"].to<JsonArray>();
    for (uint8_t i = 0; i < DemoStore::getResourceCount(); i++)
    {
        const DemoStore::DemoResource &r = DemoStore::getResource(i);
        JsonObject obj = resources.createNestedObject();
        obj["id"] = r.id;
        // DemoStore's immutable resources are authored examples, not supplied
        // server names. Real reader resource names remain literal in the API.
        obj["name"] = DemoLocalization::resourceName(r.id, english);
        obj["description"] = english ? "Demo resource" : "Demo Ressource";
        obj["type"] = (r.type == 1) ? "door" : "machine";
        if (!_currentUser.empty()) {
            obj["hasIntroduction"] = _currentHasIntroduction;
            obj["canManageResource"] = _currentCanManage;
            obj["isIntroducer"] = _currentCanManage;
            // Mirrors handleStopSession: only managers may end another person's session.
            obj["canEndOtherSessions"] = _currentCanManage;
            obj["canManageSessions"] = _currentCanManage;
            obj["canManageMaintenance"] = _currentCanManage;
            // Like the server: whoever cannot manage maintenance reports problems and is asked before ending.
            obj["canRequestMaintenance"] = !_currentCanManage;
            obj["askMaintenanceCheckOnEnd"] = !_currentCanManage;
            obj["requiresSupervisor"] = false;
        }
        obj["isHealthy"] = true;
        obj["separateUnlockAndUnlatch"] = false;
        // Takeover stays disabled: another user's session blocks non-managers,
        // while admins (canManageResource) can still force-stop it.
        obj["allowTakeOver"] = false;
        addDurationSettings(obj, r.id);
        JsonArray intro = obj["introducers"].to<JsonArray>();
        for (const std::string &name : introducers)
            intro.add(name);

        // Parallel sessions: capacity, per-card start permission and every session.
        const std::vector<DemoSession> &sessions = _sessions[i];
        const uint16_t limit = r.type == 1 ? 1 : maxParallelSessionsFor(r.id);
        const DemoSession *own = nullptr;
        for (const DemoSession &session : sessions)
            if (!_currentUser.empty() && isOwnSession(session))
                own = &session;
        obj["maxParallelSessions"] = limit;
        obj["activeSessionCount"] = sessions.size();
        // The server's one status rule; the demo is always healthy. A maintenance overrides it below.
        obj["status"] = sessions.empty() ? "free" : "in_use";
        obj["canStart"] = sessions.size() < limit && own == nullptr;
        addMaintenance(obj, r.id);
        // The card holder's own session wins; otherwise the newest one (limit 1: the only one).
        const DemoSession *shown = own ? own : (sessions.empty() ? nullptr : &sessions.back());
        if (shown)
            addSessionJson(obj["activeUsageSession"].to<JsonObject>(), *shown);
        if (own)
        {
            addSessionJson(obj["ownUsageSession"].to<JsonObject>(), *own);
            if (r.type != 1)
                addProjectSwitchOffer(obj, *own, english);
        }
        JsonArray all = obj["activeUsageSessions"].to<JsonArray>();
        for (const DemoSession &session : sessions)
            addSessionJson(all.add<JsonObject>(), session);
    }

    std::string out;
    serializeJson(doc, out);
    enqueue(out);
}

void DemoWebsocket::respondCardAuth(const std::string &uidHex, uint32_t resourceId)
{
    StaticJsonDocument<512> doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "CARD_AUTHENTICATION_DATA";

    DemoStore::DemoCard card;
    if (!DemoStore::findCard(uidHex.c_str(), card))
    {
        _logger.infof("Card %s not in demo store", uidHex.c_str());
        doc["data"]["payload"]["error"] = "CARD_NOT_ENROLLED";
        char buf[256];
        size_t n = serializeJson(doc, buf, sizeof(buf));
        if (n > 0)
            enqueue(std::string(buf, n));
        return;
    }

    // Every enrolled card authenticates and unlocks — the real API has no
    // "access denied" card state. A user without an introduction still unlocks;
    // the resource-details screen then shows the standard "not introduced,
    // contact an introducer" panel (driven by hasIntroduction=false).
    // Remember who tapped so START/STOP can be attributed to the current user.
    _currentUser = DemoStore::displayName(card);
    _currentCanManage = (card.role == DemoStore::UserRole::ADMIN);
    _currentHasIntroduction = (card.role != DemoStore::UserRole::NO_PERMISSION);
    rememberElsewhereSession();
    // Demo cardholders use English; publish examples in that locale before the API applies it.
    respondResourceList(0, "en");

    doc["data"]["payload"]["username"] = DemoStore::displayName(card);
    doc["data"]["payload"]["displayName"] = DemoStore::displayName(card);
    // Demo cards represent an English-speaking cardholder so the localized
    // fixture form is reachable in the normal demo card-authentication flow.
    doc["data"]["payload"]["language"] = "en";
    doc["data"]["payload"]["canManageResource"] = (card.role == DemoStore::UserRole::ADMIN);
    doc["data"]["payload"]["hasIntroduction"] = (card.role != DemoStore::UserRole::NO_PERMISSION);
    doc["data"]["payload"]["isIntroducer"] = (card.role == DemoStore::UserRole::ADMIN);
    doc["data"]["payload"]["supervisionMode"] = "none";
    doc["data"]["payload"]["requiresSupervisor"] = false;

    char buf[512];
    size_t n = serializeJson(doc, buf, sizeof(buf));
    if (n > 0)
        enqueue(std::string(buf, n));
}

void DemoWebsocket::respondActionSuccess(const std::string &type)
{
    StaticJsonDocument<256> doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = type;
    doc["data"]["payload"]["success"] = true;
    doc["data"]["payload"]["requestId"] = _actionRequestId;

    char buf[256];
    size_t n = serializeJson(doc, buf, sizeof(buf));
    if (n > 0)
        enqueue(std::string(buf, n));
}

#endif

#ifdef DEMO_MODE

#include "websocket.hpp"
#include "../../state/state.hpp"
#include <ArduinoJson.h>
#include <cstring>
#include <cstdio>
#include <ctime>
#include <string>
#include <vector>

#include "fixtures.hpp"

void DemoWebsocket::respondFormRequest(uint32_t resourceId)
{
    StaticJsonDocument<512> doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "RESOURCE_USAGE_FORM_REQUEST";
    doc["data"]["payload"]["requestId"] = _actionRequestId;
    doc["data"]["payload"]["resourceId"] = resourceId;
    const bool english = State::getActiveLanguage() == "en";
    doc["data"]["payload"]["resourceName"] = english ? "CNC mill" : "CNC Fräse";
    doc["data"]["payload"]["action"] = "start";

    JsonArray forms = doc["data"]["payload"]["forms"].to<JsonArray>();
    JsonObject form = forms.createNestedObject();
    form["id"] = CNC_FORM_ID;
    form["name"] = english ? "CNC setup" : "CNC Einrichtung";
    form["fieldCount"] = CNC_FIELD_COUNT;

    char buf[512];
    size_t n = serializeJson(doc, buf, sizeof(buf));
    if (n > 0)
        enqueue(std::string(buf, n));
}

void DemoWebsocket::respondFormFields(uint32_t resourceId, const char *action, uint32_t formId, uint32_t offset)
{
    StaticJsonDocument<1024> doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "RESOURCE_USAGE_FORM_FIELDS";
    doc["data"]["payload"]["resourceId"] = resourceId;
    doc["data"]["payload"]["action"] = action;
    doc["data"]["payload"]["formId"] = formId;
    doc["data"]["payload"]["offset"] = offset;
    doc["data"]["payload"]["totalFieldCount"] = CNC_FIELD_COUNT;

    JsonArray fields = doc["data"]["payload"]["fields"].to<JsonArray>();
    // The client fetches a one-field window (MAX_FORM_PAGE_FIELDS == 1).
    if (offset < CNC_FIELD_COUNT)
    {
        const bool english = State::getActiveLanguage() == "en";
        const CncField &f = (english ? CNC_FIELDS_EN : CNC_FIELDS_DE)[offset];
        JsonObject obj = fields.createNestedObject();
        obj["id"] = f.id;
        obj["name"] = f.name;
        obj["description"] = f.description;
        obj["type"] = f.type;
        obj["isRequired"] = f.required;

        if (strcmp(f.type, "select") == 0)
        {
            JsonArray options = obj["options"].to<JsonArray>();
            for (const char *material : CNC_MATERIALS)
                options.add(material);
        }
        else if (strcmp(f.type, "number") == 0)
        {
            // Doubles: the client parses these via is<double>().
            obj["options"]["min"] = static_cast<double>(CNC_NUMBER_MIN);
            obj["options"]["max"] = static_cast<double>(CNC_NUMBER_MAX);
            obj["options"]["step"] = 1.0;
        }
        else if (strcmp(f.type, "image") == 0)
            describeImageField(obj);
        else if (strcmp(f.type, "text") == 0)
        {
            obj["options"]["placeholder"] = english ? "e.g. 2024-042" : "z.B. 2024-042";
        }

        auto draft = _cncDraft.find(f.id);
        if (draft != _cncDraft.end() && strcmp(f.type, "image") != 0)
            obj["value"] = draft->second;
    }

    char buf[1024];
    size_t n = serializeJson(doc, buf, sizeof(buf));
    if (n > 0)
        enqueue(std::string(buf, n));
}

void DemoWebsocket::respondFormPageResult(JsonObjectConst data)
{
    JsonObjectConst payload = data["payload"];
    uint32_t resourceId = payload["resourceId"] | 0u;
    const char *action = payload["action"] | "start";
    uint32_t formId = payload["formId"] | 0u;
    uint32_t offset = payload["offset"] | 0u;

    StaticJsonDocument<512> doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "RESOURCE_USAGE_FORM_PAGE_RESULT";
    doc["data"]["payload"]["resourceId"] = resourceId;
    doc["data"]["payload"]["action"] = action;
    doc["data"]["payload"]["formId"] = formId;
    doc["data"]["payload"]["offset"] = offset;
    JsonArray errors = doc["data"]["payload"]["errors"].to<JsonArray>();

    JsonArrayConst answers = payload["answers"];
    for (JsonObjectConst answer : answers)
    {
        uint32_t fieldId = answer["fieldId"] | 0u;

        // Normalize the answer value to a string for the draft / emptiness check.
        std::string value;
        JsonVariantConst v = answer["value"];
        if (v.is<bool>())
            value = v.as<bool>() ? "true" : "false";
        else if (v.is<const char *>())
            value = v.as<const char *>() ? v.as<const char *>() : "";
        else if (v.is<double>())
        {
            char numBuf[32];
            snprintf(numBuf, sizeof(numBuf), "%.0f", v.as<double>());
            value = numBuf;
        }

        // Required fields and the number limits, refused like the real server does.
        bool required = false;
        bool isNumber = false;
        for (uint32_t i = 0; i < CNC_FIELD_COUNT; i++)
        {
            if (CNC_FIELDS_DE[i].id == fieldId)
            {
                required = CNC_FIELDS_DE[i].required;
                isNumber = strcmp(CNC_FIELDS_DE[i].type, "number") == 0;
                break;
            }
        }
        if (required && value.empty())
        {
            JsonObject err = errors.createNestedObject();
            err["fieldId"] = fieldId;
            err["message"] = "Pflichtfeld";
            err["code"] = "REQUIRED_FIELD";
            continue;
        }
        if (isNumber && !value.empty())
        {
            char *end = nullptr;
            const double number = strtod(value.c_str(), &end);
            const bool isValid = end != value.c_str() && *end == '\0';
            if (!isValid || number < CNC_NUMBER_MIN || number > CNC_NUMBER_MAX)
            {
                JsonObject err = errors.createNestedObject();
                err["fieldId"] = fieldId;
                err["message"] = "Number refused";
                err["code"] = "INVALID_NUMBER";
                if (isValid)
                {
                    err["limits"]["min"] = std::to_string(CNC_NUMBER_MIN);
                    err["limits"]["max"] = std::to_string(CNC_NUMBER_MAX);
                }
                continue;
            }
        }
        _cncDraft[fieldId] = value;
    }

    doc["data"]["payload"]["valid"] = (errors.size() == 0);

    char buf[512];
    size_t n = serializeJson(doc, buf, sizeof(buf));
    if (n > 0)
        enqueue(std::string(buf, n));
}

#endif
