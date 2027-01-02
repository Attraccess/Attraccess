#pragma once

// What the Touch P4 may draw: which supply is present (expander P5/P7) and how warm the chip is. Hardware-free
// (tests/touch-p4).

#include <cstdint>

namespace TouchP4
{
    // USB, DC and PoE feed one 5 V rail; only DC and PoE can be detected. With neither the firmware assumes the
    // smallest USB offer (500 mA): LEDs off, no buzzer, backlight at 30 % or less. The same until the first
    // successful read and after repeated read failures.
    class PowerSource
    {
    public:
        static constexpr uint32_t POLL_MS = 250;
        static constexpr uint8_t MAX_FAILED_READS = 3;

        void update(bool readOk, bool dcPresent, bool poePresent)
        {
            if (!readOk)
            {
                if (_failed < MAX_FAILED_READS) _failed++;
                if (_failed >= MAX_FAILED_READS) _known = false;
                return;
            }
            _failed = 0;
            _known = true;
            _dc = dcPresent;
            _poe = poePresent;
        }

        bool known() const { return _known; }
        bool dc() const { return _known && _dc; }
        bool poe() const { return _known && _poe; }
        // Only USB, or nothing known: the limits apply.
        bool usbOnly() const { return !dc() && !poe(); }

    private:
        bool _known = false;
        bool _dc = false;
        bool _poe = false;
        uint8_t _failed = 0;
    };

    // Above about 80 degrees chip temperature: dim the LEDs first (Warm), then also the backlight (Hot).
    class Thermal
    {
    public:
        enum class Level : uint8_t { Normal, Warm, Hot };
        static constexpr float WARM_C = 80.0f;
        static constexpr float HOT_C = 85.0f;
        static constexpr float HYSTERESIS_C = 5.0f;

        Level update(float celsius)
        {
            if (celsius >= HOT_C) _level = Level::Hot;
            else if (celsius >= WARM_C && _level == Level::Normal) _level = Level::Warm;
            if (_level == Level::Hot && celsius < HOT_C - HYSTERESIS_C) _level = Level::Warm;
            if (_level == Level::Warm && celsius < WARM_C - HYSTERESIS_C) _level = Level::Normal;
            return _level;
        }
        Level level() const { return _level; }

    private:
        Level _level = Level::Normal;
    };

    struct Limits
    {
        uint8_t ledPercent;
        uint8_t backlightPercent;
        bool buzzer;
    };

    inline Limits limitsFor(const PowerSource &power, Thermal::Level heat)
    {
        Limits limits{100, 100, true};
        if (heat == Thermal::Level::Warm) limits.ledPercent = 25;
        if (heat == Thermal::Level::Hot) limits = {0, 40, true};
        if (power.usbOnly())
        {
            limits.ledPercent = 0;
            limits.backlightPercent = limits.backlightPercent < 30 ? limits.backlightPercent : 30;
            limits.buzzer = false;
        }
        return limits;
    }
}
