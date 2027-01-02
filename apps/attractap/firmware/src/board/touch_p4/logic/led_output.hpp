#pragma once

// The Touch P4's LED output stage: everything the ring shows passes through here, after the animations and the
// server's brightness. Hardware-free (tests/touch-p4).
//
// Limits (docs/en/hardware/touch-p4/firmware-port.md, rules 2 and 20):
//   - R + G + B summed over all LEDs is at most FRAME_SUM_LIMIT per frame (192 mA at 12 mA per channel).
//   - One LED never exceeds 70 % of white (PEAK_LED_SUM), and stays above 30 % (STEADY_LED_SUM) only for a few
//     seconds: after that it is held at 30 % until it was dimmer for a while again.

#include <cstddef>
#include <cstdint>

namespace TouchP4
{
    constexpr size_t LED_COUNT = 16;
    constexpr uint32_t FRAME_SUM_LIMIT = 4080;
    constexpr uint32_t PEAK_LED_SUM = 765 * 70 / 100;
    constexpr uint32_t STEADY_LED_SUM = 765 * 30 / 100;
    constexpr uint32_t PEAK_HOLD_MS = 5000;

    // The chain starts at the right end of the top side (LED 1, 1-based) and runs counter-clockwise, 4 per side.
    // The animations count clockwise from the top: logical 0 is LED 2, then 1, 16, 15, ... 3.
    constexpr size_t physicalIndex(size_t logical)
    {
        return (LED_COUNT + 1 - logical % LED_COUNT) % LED_COUNT;
    }

    class LedOutput
    {
    public:
        // `logical`: LED_COUNT colours 0xRRGGBB in animation order. `physical`: what goes on the wire, in chain
        // order. `brightnessPercent` is the board's own dimming (heat); 0 switches the ring off (USB, too hot).
        void render(const uint32_t *logical, uint32_t *physical, uint32_t nowMs, uint8_t brightnessPercent = 100)
        {
            const uint32_t step = _started ? nowMs - _lastMs : 0;
            _started = true;
            _lastMs = nowMs;
            const uint32_t percent = brightnessPercent > 100 ? 100 : brightnessPercent;

            uint32_t channels[LED_COUNT][3];
            uint32_t sum = 0;
            for (size_t i = 0; i < LED_COUNT; i++)
            {
                uint32_t *c = channels[i];
                c[0] = ((logical[i] >> 16) & 0xFF) * percent / 100;
                c[1] = ((logical[i] >> 8) & 0xFF) * percent / 100;
                c[2] = (logical[i] & 0xFF) * percent / 100;
                limitLed(c, i, step);
                sum += c[0] + c[1] + c[2];
            }
            for (size_t i = 0; i < LED_COUNT; i++)
            {
                uint32_t *c = channels[i];
                if (sum > FRAME_SUM_LIMIT)
                {
                    for (int k = 0; k < 3; k++) c[k] = c[k] * FRAME_SUM_LIMIT / sum;
                }
                physical[physicalIndex(i)] = (c[0] << 16) | (c[1] << 8) | c[2];
            }
        }

    private:
        static void scaleTo(uint32_t *c, uint32_t limit)
        {
            const uint32_t total = c[0] + c[1] + c[2];
            if (total <= limit) return;
            for (int k = 0; k < 3; k++) c[k] = c[k] * limit / total;
        }

        // `_brightMs` fills while an LED is above the steady level and drains at half that rate below it, so a
        // blink or a running animation keeps its peaks and continuous light does not.
        void limitLed(uint32_t *c, size_t i, uint32_t step)
        {
            scaleTo(c, PEAK_LED_SUM);
            if (c[0] + c[1] + c[2] > STEADY_LED_SUM)
            {
                _brightMs[i] = _brightMs[i] + step > PEAK_HOLD_MS ? PEAK_HOLD_MS : _brightMs[i] + step;
                if (_brightMs[i] >= PEAK_HOLD_MS) scaleTo(c, STEADY_LED_SUM);
            }
            else
            {
                _brightMs[i] = _brightMs[i] > step / 2 ? _brightMs[i] - step / 2 : 0;
            }
        }

        bool _started = false;
        uint32_t _lastMs = 0;
        uint32_t _brightMs[LED_COUNT] = {};
    };
}
