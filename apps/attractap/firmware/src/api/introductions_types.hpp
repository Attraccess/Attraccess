#pragma once

#include <atomic>
#include <cstdint>
#include <ctime>
#include <functional>
#include <string>
#include <vector>

// Asking for an introduction: what the server says about the signed-in person and one resource (RESOURCE_LIST).
struct IntroductionRequestInfo
{
    enum class State : uint8_t
    {
        Unsupported, // an older server, or the person is introduced already
        Denied,      // the server does not show this person the resource: no request, no documentation
        Nobody,      // the resource has no introducer
        Allowed,
    };
    State state = State::Unsupported;
    // Display names, at most eight; `receiverCount` is the real number.
    std::vector<std::string> receivers;
    uint16_t receiverCount = 0;
    // When this person last asked; 0: never.
    time_t requestedAt = 0;
    int16_t requestedAtUtcOffsetMinutes = 0;
};

// What the signed-in person may introduce others to from this resource. Absent: they may not introduce here.
struct IntroductionManagementInfo
{
    struct Group
    {
        uint32_t id = 0;
        std::string name;
        uint16_t resourceCount = 0;
    };
    bool allowed = false;
    std::vector<Group> groups;
};

struct ApiIntroductions
{
    // One answer to a request of the introduction screens. `requestId` is the one the request returned; a card result
    // carries the `detectionId` of its card instead.
    struct IntroductionReply
    {
        enum class Kind : uint8_t
        {
            Request,      // REQUEST_INTRODUCTION
            GrantCard,    // INTRODUCTION_GRANT_CARD
            GrantConfirm, // CONFIRM_INTRODUCTION_GRANT
            MassStart,    // START_MASS_INTRODUCTION
        };
        Kind kind = Kind::Request;
        uint32_t requestId = 0;
        uint32_t detectionId = 0;
        bool success = false;
        std::string error; // the server's code; empty on success
        std::string grantId;
        std::string displayName;
        bool alreadyIntroduced = false;
    };

protected:
    std::function<void(const IntroductionReply &)> introductionReplyCallback;
};
