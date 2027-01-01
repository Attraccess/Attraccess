#pragma once

// The Attractap Lite's ring while something is wrong (ATT-2064): it blinks red, pauses and repeats; how often it blinks
// says what (connection_help::blinkCount). Hardware-free so it can be tested on the host, see tests/bt-setup.
//
// While the Bluetooth setup window is open too, two blue pulses follow each round, so neither hides the other.

#include <cstdint>

namespace LedProblem
{
    enum class Light : uint8_t
    {
        Off,
        Red,
        Blue,
    };

    // Slow enough to count.
    constexpr uint32_t BLINK_MS = 300;
    constexpr uint32_t GAP_MS = 300;
    constexpr uint32_t PAUSE_MS = 1500;
    constexpr uint32_t PULSE_MS = 150;
    constexpr uint32_t PULSE_GAP_MS = 100;
    constexpr uint32_t PULSES_MS = 2 * PULSE_MS + PULSE_GAP_MS;

    constexpr uint32_t roundMs(uint8_t blinks, bool setupOpen)
    {
        return blinks * (BLINK_MS + GAP_MS) + PAUSE_MS + (setupOpen ? PULSES_MS + PAUSE_MS : 0);
    }

    inline Light light(uint32_t sinceMs, uint8_t blinks, bool setupOpen)
    {
        uint32_t t = sinceMs % roundMs(blinks, setupOpen);
        const uint32_t redMs = blinks * (BLINK_MS + GAP_MS);
        if (t < redMs) return t % (BLINK_MS + GAP_MS) < BLINK_MS ? Light::Red : Light::Off;
        t -= redMs;
        if (!setupOpen || t < PAUSE_MS) return Light::Off;
        t -= PAUSE_MS;
        return t < PULSE_MS || (t >= PULSE_MS + PULSE_GAP_MS && t < PULSES_MS) ? Light::Blue : Light::Off;
    }
}
