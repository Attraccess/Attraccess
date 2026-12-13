#include "stop_warnings.hpp"

#include <algorithm>

namespace
{
    // Two lists describe the same stop with the seconds each took to arrive; an extension moves it by an hour or more.
    constexpr uint32_t SameStopToleranceSeconds = 60;

    bool sameStop(const SessionDeadline &a, const SessionDeadline &b, uint32_t nowMs)
    {
        const uint32_t left = a.remaining(nowMs), right = b.remaining(nowMs);
        return (left > right ? left - right : right - left) <= SameStopToleranceSeconds;
    }
}

void StopWarnings::update(const ApiResources::ResourceList &list, uint32_t nowMs)
{
    std::vector<Tracked> next;
    for (uint16_t i = 0; i < list.count; ++i)
    {
        for (const auto &session : list.items[i].activeSessions)
        {
            if (!session.deadline.hasAutoEnd) continue;
            const auto known = std::find_if(tracked.begin(), tracked.end(),
                                            [&](const Tracked &entry) { return entry.usageId == session.id; });
            if (known != tracked.end() && sameStop(known->deadline, session.deadline, nowMs))
            {
                next.push_back({session.id, session.deadline, known->warned15, known->warned5});
                continue;
            }
            const uint32_t remaining = session.deadline.remaining(nowMs);
            next.push_back({session.id, session.deadline, remaining <= SessionDeadline::WarnSeconds,
                            remaining <= SessionDeadline::LastWarnSeconds});
        }
    }
    tracked = std::move(next);
}

StopWarnings::Cue StopWarnings::tick(uint32_t nowMs)
{
    Cue cue = Cue::None;
    for (auto &entry : tracked)
    {
        const uint32_t remaining = entry.deadline.remaining(nowMs);
        if (!entry.warned5 && remaining <= SessionDeadline::LastWarnSeconds)
        {
            entry.warned5 = entry.warned15 = true;
            cue = Cue::FiveMinutes;
        }
        else if (!entry.warned15 && remaining <= SessionDeadline::WarnSeconds)
        {
            entry.warned15 = true;
            if (cue == Cue::None) cue = Cue::FifteenMinutes;
        }
    }
    return cue;
}

std::vector<StopWarnings::Due> StopWarnings::due(const ApiResources::ResourceList &list, uint32_t nowMs, uint32_t withinSeconds)
{
    std::vector<Due> result;
    for (uint16_t i = 0; i < list.count; ++i)
    {
        const auto *session = list.items[i].soonestStop(nowMs);
        if (session && session->deadline.remaining(nowMs) <= withinSeconds) result.push_back({&list.items[i], session});
    }
    std::stable_sort(result.begin(), result.end(),
                     [nowMs](const Due &a, const Due &b) { return a.session->deadline.before(b.session->deadline, nowMs); });
    return result;
}
