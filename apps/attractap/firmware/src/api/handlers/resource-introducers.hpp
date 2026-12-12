#pragma once

#include <ArduinoJson.h>
#include <string>
#include <vector>
#include "../api_types.hpp"
#include "../../text/utf8_copy.hpp"
#include "../../utils.hpp"
#include "display-name.hpp"

inline std::vector<std::string> parseResourceIntroducers(JsonArrayConst introducers)
{
    std::vector<std::string> result;
    result.reserve(introducers.size());
    for (JsonVariantConst value : introducers)
    {
        const char *name = value.is<const char *>() ? value.as<const char *>() : nullptr;
        if (name && name[0] != '\0') result.emplace_back(name);
    }
    return result;
}

// The names shown for parseResourceIntroducers(usernames): same order and same entries, so the two
// lists stay aligned. A missing or empty display name shows the username; each name is cut to the
// display-name buffer (whole UTF-8 characters). Empty (show the usernames) when the server sent no
// display names or a list of another length.
inline std::vector<std::string> parseIntroducerDisplayNames(JsonArrayConst usernames, JsonArrayConst displayNames)
{
    std::vector<std::string> result;
    if (displayNames.isNull() || displayNames.size() != usernames.size()) return result;
    result.reserve(usernames.size());
    auto shown = displayNames.begin();
    for (JsonVariantConst value : usernames)
    {
        JsonVariantConst displayName = *shown;
        ++shown;
        const char *username = value.is<const char *>() ? value.as<const char *>() : nullptr;
        if (!username || username[0] == '\0') continue;
        const char *name = displayName.is<const char *>() ? displayName.as<const char *>() : nullptr;
        result.push_back(utf8Prefix(name && name[0] != '\0' ? name : username, ApiResources::MAX_DISPLAY_NAME_LEN - 1));
    }
    return result;
}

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
