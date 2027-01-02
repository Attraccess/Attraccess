#pragma once

#include <cstdint>
#include <string>

// Starts and ends of a session that a device of the machine did not carry out (ATT-1760, ATT-1764).
struct ApiDeviceFailure
{
    struct DeviceFailure
    {
        enum class Kind : uint8_t
        {
            NoAnswer,
            Refused,
            Unconfirmed,
            Failed, // also every kind this firmware does not know
        };
        Kind kind = Kind::Failed;
        std::string deviceName; // empty: not sent. Texts are already limited to the characters of the display fonts.
        std::string reasonDe;
        std::string reasonEn;
        // Only for a refused end: the session that still runs (0: not sent) and what the card holder may do about it.
        uint32_t usageId = 0;
        bool canForceEnd = false;
        bool canContactManager = false;

        const std::string &reason(const std::string &language) const { return language == "de" ? reasonDe : reasonEn; }
    };

    // A session that ended although its device did not confirm it: the machine may still be on, and what was done.
    enum class EndedDespite : uint8_t
    {
        No,
        MaintenanceStarted,
        MaintenanceActive,
        MaintenanceRequested,
        MaintenanceRequestFailed,
        Forced, // also every value this firmware does not know: only "may still be on"
    };
};
