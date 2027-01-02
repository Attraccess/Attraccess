#pragma once

// Whether the reader updates its ESP32-C5 radio chip with the image it carries. Hardware-free (tests/touch-p4).
//
// The builds are compared by the version string the C5 reports (radio-c5/CMakeLists.txt puts a hash of the sources
// into it), so a P4 rolled back by OTA also brings its older C5 image back.

#include <cstdint>
#include <cstring>

namespace TouchP4
{
    constexpr uint8_t C5_MAX_ATTEMPTS = 3;

    enum class C5Action : uint8_t
    {
        UpToDate,
        Update,
        // The C5 did not answer (blank or dead): it cannot be updated over SDIO.
        NoAnswer,
        // This image failed C5_MAX_ATTEMPTS times: run with what the C5 has.
        GiveUp,
    };

    struct C5Attempts
    {
        // The embedded image the count belongs to; another one starts at zero.
        char version[32];
        uint8_t count;
    };

    // `running`: the C5's version, nullptr or empty when it did not answer.
    inline C5Action decideC5Update(const char *running, const char *embedded, const C5Attempts &attempts)
    {
        if (running == nullptr || running[0] == '\0') return C5Action::NoAnswer;
        if (std::strncmp(running, embedded, sizeof(attempts.version)) == 0) return C5Action::UpToDate;
        const bool sameImage = std::strncmp(attempts.version, embedded, sizeof(attempts.version)) == 0;
        return sameImage && attempts.count >= C5_MAX_ATTEMPTS ? C5Action::GiveUp : C5Action::Update;
    }

    // The count to store before an attempt starts, so that a reset in the middle of one counts.
    inline C5Attempts nextC5Attempt(const char *embedded, const C5Attempts &attempts)
    {
        C5Attempts next{};
        std::memcpy(next.version, embedded, strnlen(embedded, sizeof(next.version) - 1));
        const bool sameImage = std::strncmp(attempts.version, embedded, sizeof(attempts.version)) == 0;
        next.count = static_cast<uint8_t>(sameImage ? attempts.count + 1 : 1);
        return next;
    }
}
