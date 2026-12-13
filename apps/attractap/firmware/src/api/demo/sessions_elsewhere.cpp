#ifdef DEMO_MODE
// The card holder's session on a machine that is not at this reader (ATT-1569), as the server adds it to a
// personal resource list.
#include "websocket.hpp"
#include "fixtures.hpp"
#include "clock.hpp"
#include <ArduinoJson.h>
#include <algorithm>
#include <ctime>

void DemoWebsocket::rememberElsewhereSession()
{
    const auto known = [this](const DemoSession &session) { return isOwnSession(session); };
    if (std::any_of(_elsewhereSessions.begin(), _elsewhereSessions.end(), known)) return;
    DemoSession session;
    session.id = _nextSessionId++;
    session.user = _currentUser;
    session.startEpoch = time(nullptr) - 108 * 60;
    _elsewhereSessions.push_back(session);
}

void DemoWebsocket::addSessionsElsewhere(JsonObject payload, bool english) const
{
    JsonObject elsewhere = payload["sessionsElsewhere"].to<JsonObject>();
    JsonArray sessions = elsewhere["sessions"].to<JsonArray>();
    const time_t now = time(nullptr);
    for (const DemoSession &session : _elsewhereSessions)
    {
        if (!isOwnSession(session) || session.ended) continue;
        JsonObject entry = sessions.add<JsonObject>();
        entry["id"] = session.id;
        entry["resourceId"] = ELSEWHERE_RESOURCE_ID;
        entry["resourceName"] = english ? "Table saw" : "Tischkreissäge";
        entry["startTime"] = toIso8601(session.startEpoch);
        entry["startTimeUtcOffsetMinutes"] = DemoClock::utcOffsetMinutes(session.startEpoch);
        entry["runningSeconds"] = static_cast<uint32_t>(now > session.startEpoch ? now - session.startEpoch : 0);
        entry["askMaintenanceCheckOnEnd"] = !_currentCanManage;
        addDeadlineJson(entry, session);
    }
    elsewhere["total"] = sessions.size();
}

void DemoWebsocket::stopElsewhereSession(uint32_t usageId)
{
    const auto target = std::find_if(_elsewhereSessions.begin(), _elsewhereSessions.end(), [&](const DemoSession &session) {
        return session.id == usageId && isOwnSession(session) && !session.ended;
    });
    if (target == _elsewhereSessions.end())
    {
        // Like the server: a machine of another reader is only reachable through an own running session.
        respondActionError("STOP_RESOURCE_USAGE_SESSION", "RESOURCE_NOT_ASSOCIATED_WITH_READER");
        respondResourceList();
        return;
    }
    target->ended = true;
    respondStopped(*target, false);
}

#endif
