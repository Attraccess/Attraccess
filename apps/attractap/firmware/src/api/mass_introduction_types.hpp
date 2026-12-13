#pragma once

#include <cstdint>
#include <string>
#include <vector>

// Mass introduction (ATT-1151). An introducer arms this reader from the web UI; every cardholder
// who taps here is introduced to the session's resource or group. The server verifies each card
// through the relay before it introduces the owner.
struct ApiMassIntroduction
{
    // MASS_INTRODUCTION_START: shows the scan screen until END, cancel or local expiry.
    struct MassIntroductionStartCommand
    {
        std::string sessionId;
        std::string targetName;
        std::string introducerUsername;
        std::string introducerDisplayName;
        uint32_t remainingMs = 0;
        // Started by the person signed in here (ATT-1568): the reader also shows a QR code and a changing number, and
        // ending it here ends it for everybody. `requestId` repeats the request that asked for it.
        static constexpr uint32_t DefaultCodePeriodMs = 15000;
        bool startedAtReader = false;
        uint32_t requestId = 0;
        std::string joinUrl; // empty: cards only
        // Every six-digit number of the session in order; the first one changes after `codeChangesInMs`, the others
        // after `codePeriodMs` each.
        std::vector<std::string> codes;
        uint32_t codeChangesInMs = 0;
        uint32_t codePeriodMs = DefaultCodePeriodMs;
    };

    // MASS_INTRODUCTION_UPDATE: somebody joined with the phone.
    struct MassIntroductionUpdate
    {
        std::string sessionId;
        std::string displayName;
        bool alreadyIntroduced = false;
        uint32_t participantCount = 0;
    };

    struct MassIntroductionParticipant
    {
        std::string displayName;
        bool alreadyIntroduced = false;
    };

    // MASS_INTRODUCTION_RESULT: outcome for the card confirmed last.
    struct MassIntroductionResult
    {
        std::string sessionId;
        bool success = false;
        std::string username;
        std::string displayName;
        bool alreadyIntroduced = false;
        uint32_t participantCount = 0;
        std::string error;
    };

    // MASS_INTRODUCTION_END: reason is 'expired', 'cancelled' or 'revoked'.
    struct MassIntroductionEnd
    {
        std::string sessionId;
        std::string reason;
        // For the summary of a session started here: everybody who took part, and the first few by name.
        bool hasSummary = false;
        uint32_t participantCount = 0;
        std::vector<MassIntroductionParticipant> participants;
    };
};
