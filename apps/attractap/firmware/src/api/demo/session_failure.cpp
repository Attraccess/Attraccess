#ifdef DEMO_MODE
// A device that does not answer when a session ends (ATT-1760). The first try to end a session on the CNC fails, so the
// screen for it can be shown; the next try ends the session, and so does "End anyway".
#include "websocket.hpp"
#include "fixtures.hpp"
#include <ArduinoJson.h>

bool DemoWebsocket::refuseFirstEnd(uint32_t resourceId, DemoSession &session)
{
    if (resourceId != CNC_RESOURCE_ID || session.endRefused) return false;
    session.endRefused = true;
    JsonDocument doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "STOP_RESOURCE_USAGE_SESSION";
    JsonObject payload = doc["data"]["payload"].to<JsonObject>();
    payload["requestId"] = _actionRequestId;
    payload["error"] = "SESSION_END_DEVICE_FAILED";
    JsonObject failure = payload["failure"].to<JsonObject>();
    failure["kind"] = "no-answer";
    failure["deviceName"] = "Shelly CNC";
    failure["reason"]["de"] = "Das Gerät ist nicht erreichbar.";
    failure["reason"]["en"] = "The device cannot be reached.";
    failure["usageId"] = session.id;
    failure["canForceEnd"] = _currentCanManage;
    failure["canContactManager"] = true;
    std::string response;
    serializeJson(doc, response);
    enqueue(response);
    return true;
}

void DemoWebsocket::answerContactManager(JsonObjectConst payload)
{
    JsonDocument doc;
    doc["event"] = "EVENT";
    doc["data"]["type"] = "CONTACT_MACHINE_MANAGER";
    JsonObject answer = doc["data"]["payload"].to<JsonObject>();
    answer["resourceId"] = payload["resourceId"];
    answer["requestId"] = payload["requestId"];
    answer["success"] = true;
    std::string response;
    serializeJson(doc, response);
    enqueue(response);
}

#endif
