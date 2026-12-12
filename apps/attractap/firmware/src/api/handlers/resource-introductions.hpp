#pragma once

#include <ArduinoJson.h>
#include <string>
#include "../api_types.hpp"
#include "../../utils.hpp"
#include "display-name.hpp"

// Documentation, asking for an introduction and introducing others (ATT-1568).
inline void parseResourceIntroductionInfo(JsonObjectConst resource, ApiResources::ResourceBrief &dst)
{
    dst.hasDocumentation = resource["hasDocumentation"] | false;

    JsonObjectConst request = resource["introductionRequest"].as<JsonObjectConst>();
    if (!request.isNull())
    {
        using State = IntroductionRequestInfo::State;
        IntroductionRequestInfo &info = dst.introductionRequest;
        const std::string state = request["state"] | "";
        info.state = state == "allowed" ? State::Allowed
                     : state == "nobody" ? State::Nobody
                     : state == "denied" ? State::Denied
                                         : State::Unsupported;
        for (JsonVariantConst receiver : request["receivers"].as<JsonArrayConst>())
            if (info.receivers.size() < ApiResources::MAX_INTRODUCERS)
                info.receivers.push_back(displayNameOr(receiver, ""));
        info.receiverCount = request["receiverCount"] | static_cast<uint16_t>(info.receivers.size());
        const char *requestedAt = request["requestedAt"].as<const char *>();
        info.requestedAt = requestedAt ? parseIso8601ToTimeT(requestedAt) : 0;
        info.requestedAtUtcOffsetMinutes = request["requestedAtUtcOffsetMinutes"] | 0;
    }

    JsonObjectConst management = resource["introductionManagement"].as<JsonObjectConst>();
    dst.introductionManagement.allowed = !management.isNull();
    for (JsonObjectConst group : management["groups"].as<JsonArrayConst>())
        dst.introductionManagement.groups.push_back({group["id"] | 0u, displayNameOr(group["name"], ""),
                                                     group["resourceCount"] | static_cast<uint16_t>(0)});
}
