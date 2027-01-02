#pragma once

// The EU radio rules of the Touch P4 (rules 22, 24 and 25). Nothing here is a setting a user, a serial command or
// the API could change. Hardware-free (tests/touch-p4).

#include <cstddef>
#include <cstdint>

namespace TouchP4
{
    constexpr const char *WIFI_COUNTRY = "DE";
    constexpr uint8_t WIFI_FIRST_CHANNEL = 1;
    constexpr uint8_t WIFI_CHANNEL_COUNT = 13;
    // 5 GHz: 36 to 64 and 100 to 140; not 149 to 165.
    constexpr uint8_t WIFI_5G_CHANNELS[] = {36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140};
    // The build setting, never above the limit at 2.4 GHz and in 5250 to 5725 MHz. In steps of 0.25 dBm.
    constexpr int8_t wifiMaxTxPower(int dbm)
    {
        return static_cast<int8_t>((dbm > 20 ? 20 : dbm < 2 ? 2 : dbm) * 4);
    }

    // The C5 sends at most 40 % of the time, averaged over a minute (heat). Air time is estimated from the bytes
    // queued at a low link rate, so a faster link only sends less than the estimate.
    class AirtimeBudget
    {
    public:
        static constexpr uint32_t WINDOW_S = 60;
        static constexpr uint64_t LIMIT_US = WINDOW_S * 1000000ull * 40 / 100;
        static constexpr uint32_t ASSUMED_KBIT_S = 6000;
        static constexpr uint32_t FRAME_OVERHEAD_US = 200;

        static constexpr uint32_t airtimeUs(size_t bytes)
        {
            return FRAME_OVERHEAD_US + static_cast<uint32_t>(bytes * 8ull * 1000 / ASSUMED_KBIT_S);
        }

        // Books a frame and returns true, or returns false when it would pass the limit.
        bool allow(size_t bytes, uint32_t nowMs)
        {
            advance(nowMs / 1000);
            const uint32_t cost = airtimeUs(bytes);
            if (_total + cost > LIMIT_US) return false;
            _bucket[_second % WINDOW_S] += cost;
            _total += cost;
            return true;
        }

    private:
        void advance(uint32_t second)
        {
            uint32_t steps = second - _second;
            if (steps > WINDOW_S) steps = WINDOW_S;
            for (uint32_t i = 1; i <= steps; i++)
            {
                const uint32_t slot = (_second + i) % WINDOW_S;
                _total -= _bucket[slot];
                _bucket[slot] = 0;
            }
            _second = second;
        }

        uint32_t _bucket[WINDOW_S] = {};
        uint64_t _total = 0;
        uint32_t _second = 0;
    };
}
