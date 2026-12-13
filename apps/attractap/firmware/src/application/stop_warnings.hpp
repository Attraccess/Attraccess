#pragma once

#include <cstdint>
#include <vector>

#include "../api/api_types.hpp"

// Which sessions on the reader's own machines stop by themselves soon, and when the reader beeps for it: once 15
// minutes and once 5 minutes before the stop. A threshold that was already behind when the session was first seen
// stays silent, as the server's own warnings do; moving the stop later arms both again. No display code: host tests
// run it.
class StopWarnings
{
public:
    enum class Cue : uint8_t
    {
        None,
        FifteenMinutes,
        FiveMinutes,
    };

    struct Due
    {
        const ApiResources::ResourceBrief *resource;
        const ApiResources::ActiveSession *session;
    };

    // Takes over the deadlines of a fresh list.
    void update(const ApiResources::ResourceList &list, uint32_t nowMs);
    // The cue of this moment, for everything that crossed a threshold since the last call (the later one wins).
    Cue tick(uint32_t nowMs);
    // The connection dropped: what the next list shows is seen for the first time again.
    void clear() { tracked.clear(); }

    // The machines with a session that stops within `withinSeconds`, each with its soonest one, soonest first.
    static std::vector<Due> due(const ApiResources::ResourceList &list, uint32_t nowMs, uint32_t withinSeconds);

private:
    struct Tracked
    {
        uint32_t usageId;
        SessionDeadline deadline;
        bool warned15;
        bool warned5;
    };
    std::vector<Tracked> tracked;
};
