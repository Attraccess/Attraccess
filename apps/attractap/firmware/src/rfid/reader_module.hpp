#pragma once

#include <atomic>
#include <cstdint>

// Whether the card reader module (PN532) answers, for the screen, the LED ring and the serial protocol (ATT-2064).
// Written by NFC on the main loop. Devices without a module (BLE bridge, simulator) never report one missing.
namespace ReaderModule
{
    inline std::atomic<bool> isMissing{false};
    inline bool missing() { return isMissing; }

    // "Try again" on the error screen: only a restart brings the module up from scratch.
    void restartReader();
#ifdef ATTRACTAP_TEST_HOOKS
    // Lab builds: treat the module as unplugged, or plug it in again.
    void hideForTest(bool hidden);
#endif

    // What to do after each try to read the module's version.
    enum class Next : uint8_t
    {
        Working,  // it answers
        TrySoon,  // try again in RETRY_MS
        Restart,  // restart the reader once: it frees a bus that hangs
        Missing,  // it is not there: keep everything else running and look again every CHECK_MS
    };

    constexpr uint32_t RETRY_MS = 1000;
    constexpr uint32_t CHECK_MS = 10000;
    // A bus that hangs (not a module that is merely absent) makes each look take seconds, during which the screen
    // stands still: then look less often.
    constexpr uint32_t SLOW_LOOK_MS = 500;
    constexpr uint32_t CHECK_SLOW_BUS_MS = 60000;
    constexpr uint8_t TRIES = 3;

    class Check
    {
    public:
        // `restartedForIt`: the reader already restarted because of this and has not seen the module since.
        Next onTry(bool answered, bool restartedForIt)
        {
            if (answered)
            {
                failures = 0;
                return Next::Working;
            }
            if (failures < TRIES) ++failures;
            if (failures < TRIES) return Next::TrySoon;
            return restartedForIt ? Next::Missing : Next::Restart;
        }
        bool answers() const { return failures == 0; }

        // How long to wait before the next look. `reported`: the module counts as missing already.
        uint32_t interval(bool reported, uint32_t lastLookTookMs) const
        {
            if (failures != 0 && !reported) return RETRY_MS;
            return reported && lastLookTookMs >= SLOW_LOOK_MS ? CHECK_SLOW_BUS_MS : CHECK_MS;
        }

    private:
        uint8_t failures = 0;
    };
}
