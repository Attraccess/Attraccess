#pragma once

#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

#include "../api/api.hpp"

#ifdef HAS_LVGL_DISPLAY
// What belongs to a mass introduction started at this reader (ATT-1568) and is too big for the event queue of
// MassIntroductionFlow: how to join by phone, who took part, and the server's summary. The websocket task puts the
// server's messages in; the main loop takes them out when it handles the event that announced them.
class MassIntroductionHere
{
public:
    using Start = API::MassIntroductionStartCommand;
    using Participant = API::MassIntroductionParticipant;
    // The summary has room for this many names.
    static constexpr size_t MAX_NAMES = 8;

    void offerStart(const Start &command)
    {
        auto copy = std::make_shared<const Start>(command);
        std::lock_guard<std::mutex> lock(mutex);
        offeredStart = std::move(copy);
    }
    void offerEnd(const API::MassIntroductionEnd &end)
    {
        std::lock_guard<std::mutex> lock(mutex);
        offeredEnd = end;
    }

    // The start with this session id; null for a session started on the web.
    std::shared_ptr<const Start> takeStart(const std::string &sessionId)
    {
        std::lock_guard<std::mutex> lock(mutex);
        if (!offeredStart || offeredStart->sessionId != sessionId) return nullptr;
        return std::move(offeredStart);
    }

    void begin()
    {
        names.clear();
        count = 0;
    }
    void add(const std::string &displayName, bool alreadyIntroduced, uint32_t participantCount)
    {
        const bool another = participantCount > count; // the same person again is no further one
        count = participantCount;
        if (another && names.size() < MAX_NAMES) names.push_back({displayName, alreadyIntroduced});
    }
    // The server's summary is complete; without one the reader shows what it saw itself.
    void takeSummary(const std::string &sessionId)
    {
        std::lock_guard<std::mutex> lock(mutex);
        if (offeredEnd.sessionId != sessionId || !offeredEnd.hasSummary) return;
        count = offeredEnd.participantCount;
        names = std::move(offeredEnd.participants);
        offeredEnd = {};
    }

    std::vector<Participant> names;
    uint32_t count = 0;

private:
    std::mutex mutex;
    std::shared_ptr<const Start> offeredStart;
    API::MassIntroductionEnd offeredEnd;
};
#endif
