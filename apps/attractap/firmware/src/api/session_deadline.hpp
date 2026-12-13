#pragma once

// When a running session stops by itself, as the server told it with a resource list. Plain data and rules without any
// display or network code, so host tests can run them.

#include "session_duration.hpp"

struct SessionDeadline
{
    bool hasAutoEnd = false;
    bool hasMaxSessionTime = false;
    // Relative to `receivedMs` (millis() when the list arrived), so a countdown needs no wall clock.
    uint32_t inSeconds = 0;
    uint32_t extendLimitInSeconds = 0;
    uint32_t receivedMs = 0;
    // The stop time (0 when unknown) and the server's offset for that instant.
    uint32_t epoch = 0;
    int16_t utcOffsetMinutes = 0;

    // The server warns the owner from this long before the stop on; the reader does the same.
    static constexpr uint32_t WarnSeconds = 15 * 60;
    static constexpr uint32_t LastWarnSeconds = 5 * 60;

    uint32_t remaining(uint32_t nowMs) const { return SessionDuration::remainingSeconds(inSeconds, receivedMs, nowMs); }
    bool isDue(uint32_t nowMs) const { return hasAutoEnd && remaining(nowMs) <= WarnSeconds; }
    // "Stops in N min" never reads 0 while the session still runs.
    uint32_t remainingMinutes(uint32_t nowMs) const { return std::max<uint32_t>(1, SessionDuration::ceilMinutes(remaining(nowMs))); }
    std::string clock() const { return SessionDuration::clockString(epoch, utcOffsetMinutes); }
    // Whether the stop is on another day than now, both local. Counted back from the stop, so it needs no wall clock.
    bool stopsOnAnotherDay(uint32_t nowMs) const
    {
        const int64_t stop = static_cast<int64_t>(epoch) + static_cast<int64_t>(utcOffsetMinutes) * 60;
        return epoch != 0 && stop / 86400 != (stop - remaining(nowMs)) / 86400;
    }
    bool canExtendBy(uint32_t minutes, uint32_t nowMs) const
    {
        return hasAutoEnd && SessionDuration::canExtendBy(inSeconds, extendLimitInSeconds, receivedMs, nowMs, minutes);
    }
    bool canExtendToMax(uint32_t nowMs) const
    {
        return hasAutoEnd && SessionDuration::canExtendToMax(hasMaxSessionTime, inSeconds, extendLimitInSeconds, receivedMs, nowMs);
    }
    // The machine's maximum leaves no room: every step and "to maximum" are refused.
    bool maximumReached(uint32_t nowMs) const { return hasAutoEnd && hasMaxSessionTime && !canExtendToMax(nowMs); }
    // Stops earlier than `other`; a session without an automatic stop comes last.
    bool before(const SessionDeadline &other, uint32_t nowMs) const
    {
        if (hasAutoEnd != other.hasAutoEnd) return hasAutoEnd;
        return hasAutoEnd && remaining(nowMs) < other.remaining(nowMs);
    }
};
