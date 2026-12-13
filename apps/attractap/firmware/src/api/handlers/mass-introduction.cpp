// Mass introduction (ATT-1151) wire messages: scan-screen arming and per-card verification
// FEATURE: api-mass-introduction

#include "../api.hpp"
#include "display-name.hpp"
#include <cstring>
#include <string>

namespace
{
std::string stringField(JsonObject payload, const char *key)
{
    return payload[key].is<const char *>() ? payload[key].as<std::string>() : std::string("");
}
}

void API::cancelMassIntroduction(const char *sessionId)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["sessionId"] = sessionId;
    this->sendMessage("MASS_INTRODUCTION_CANCEL", payload);
}

void API::setMassIntroductionStartCallback(std::function<void(const MassIntroductionStartCommand &)> callback)
{
    this->massIntroductionStartCallback = callback;
}

void API::setMassIntroductionResultCallback(std::function<void(const MassIntroductionResult &)> callback)
{
    this->massIntroductionResultCallback = callback;
}

void API::setMassIntroductionEndCallback(std::function<void(const MassIntroductionEnd &)> callback)
{
    this->massIntroductionEndCallback = callback;
}

void API::setMassIntroductionUpdateCallback(std::function<void(const MassIntroductionUpdate &)> callback)
{
    this->massIntroductionUpdateCallback = callback;
}

void API::onMassIntroductionStart(JsonObject data)
{
    if (this->massIntroductionStartCallback == nullptr)
    {
        return;
    }
    JsonObject payload = data["payload"].as<JsonObject>();
    MassIntroductionStartCommand command;
    command.sessionId = stringField(payload, "sessionId");
    command.targetName = stringField(payload, "targetName");
    command.introducerUsername = stringField(payload, "introducerUsername");
    command.introducerDisplayName = displayNameOr(payload["introducerDisplayName"], command.introducerUsername);
    command.remainingMs = payload["remainingMs"].is<uint32_t>() ? payload["remainingMs"].as<uint32_t>() : 0;
    command.startedAtReader = payload["startedAtReader"] | false;
    if (command.startedAtReader)
    {
        command.requestId = payload["requestId"] | 0u;
        command.joinUrl = stringField(payload, "joinUrl");
        command.codeChangesInMs = payload["codeChangesInMs"] | 0u;
        const uint32_t period = payload["codePeriodMs"] | 0u;
        if (period) command.codePeriodMs = period;
        for (JsonVariantConst code : payload["codes"].as<JsonArrayConst>())
            if (code.is<const char *>()) command.codes.emplace_back(code.as<const char *>());
    }
    this->massIntroductionStartCallback(command);
}

void API::onMassIntroductionResult(JsonObject data)
{
    if (this->massIntroductionResultCallback == nullptr)
    {
        return;
    }
    JsonObject payload = data["payload"].as<JsonObject>();
    MassIntroductionResult result;
    result.sessionId = stringField(payload, "sessionId");
    result.error = stringField(payload, "error");
    result.success = result.error.empty() && payload["success"].is<bool>() && payload["success"].as<bool>();
    result.username = stringField(payload, "username");
    result.displayName = displayNameOr(payload["displayName"], result.username);
    result.alreadyIntroduced = payload["alreadyIntroduced"].is<bool>() && payload["alreadyIntroduced"].as<bool>();
    result.participantCount =
        payload["participantCount"].is<uint32_t>() ? payload["participantCount"].as<uint32_t>() : 0;
    this->massIntroductionResultCallback(result);
}

void API::onMassIntroductionEnd(JsonObject data)
{
    if (this->massIntroductionEndCallback == nullptr)
    {
        return;
    }
    JsonObject payload = data["payload"].as<JsonObject>();
    MassIntroductionEnd end;
    end.sessionId = stringField(payload, "sessionId");
    end.reason = stringField(payload, "reason");
    end.hasSummary = payload["participantCount"].is<uint32_t>();
    end.participantCount = payload["participantCount"] | 0u;
    for (JsonObjectConst participant : payload["participants"].as<JsonArrayConst>())
        end.participants.push_back(
            {displayNameOr(participant["displayName"], ""), participant["alreadyIntroduced"] | false});
    this->massIntroductionEndCallback(end);
}

void API::onMassIntroductionUpdate(JsonObject data)
{
    if (this->massIntroductionUpdateCallback == nullptr)
    {
        return;
    }
    JsonObject payload = data["payload"].as<JsonObject>();
    MassIntroductionUpdate update;
    update.sessionId = stringField(payload, "sessionId");
    update.displayName = displayNameOr(payload["displayName"], "");
    update.alreadyIntroduced = payload["alreadyIntroduced"] | false;
    update.participantCount = payload["participantCount"] | 0u;
    this->massIntroductionUpdateCallback(update);
}

void API::dispatchMassIntroduction(const char *eventType, JsonObject data)
{
    if (strcmp(eventType, "MASS_INTRODUCTION_START") == 0) this->onMassIntroductionStart(data);
    else if (strcmp(eventType, "MASS_INTRODUCTION_RESULT") == 0) this->onMassIntroductionResult(data);
    else if (strcmp(eventType, "MASS_INTRODUCTION_UPDATE") == 0) this->onMassIntroductionUpdate(data);
    else if (strcmp(eventType, "MASS_INTRODUCTION_END") == 0) this->onMassIntroductionEnd(data);
    // MASS_INTRODUCTION_CANCEL: the server's answer to this reader's own cancel, nothing left to do.
}
