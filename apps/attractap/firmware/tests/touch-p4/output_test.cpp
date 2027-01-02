// The LED output stage (current limits, chain order), the pairing pattern on 16 LEDs and the buzzer gate.
#include <algorithm>
#include <vector>

#include "board/touch_p4/logic/buzzer_gate.hpp"
#include "board/touch_p4/logic/led_output.hpp"
#include "led/led_pattern.hpp"
#include "check.hpp"

using namespace TouchP4;

static uint32_t channelSum(uint32_t c) { return ((c >> 16) & 0xFF) + ((c >> 8) & 0xFF) + (c & 0xFF); }

static uint32_t frameSum(const uint32_t *frame)
{
    uint32_t sum = 0;
    for (size_t i = 0; i < LED_COUNT; i++) sum += channelSum(frame[i]);
    return sum;
}

static void currentLimits()
{
    // Worst-case white, a single colour and a mix: every frame within the sum, every LED within 70 %.
    const uint32_t cases[][3] = {{0xFFFFFF, 0xFFFFFF, 0xFFFFFF}, {0x00FF00, 0x00FF00, 0x00FF00},
                                 {0xFFFFFF, 0xFF0000, 0x000000}};
    for (const auto &colors : cases)
    {
        LedOutput output;
        uint32_t logical[LED_COUNT], wire[LED_COUNT];
        for (size_t i = 0; i < LED_COUNT; i++) logical[i] = colors[i % 3];
        for (uint32_t now = 0; now <= 20000; now += 50)
        {
            output.render(logical, wire, now);
            CHECK(frameSum(wire) <= FRAME_SUM_LIMIT);
            for (size_t i = 0; i < LED_COUNT; i++) CHECK(channelSum(wire[i]) <= PEAK_LED_SUM);
        }
        // Steady light ends up at 30 % of white at most.
        for (size_t i = 0; i < LED_COUNT; i++) CHECK(channelSum(wire[i]) <= STEADY_LED_SUM);
    }

    // A blink keeps its peaks: it is not steady light.
    LedOutput output;
    uint32_t logical[LED_COUNT], wire[LED_COUNT];
    for (uint32_t now = 0; now < 60000; now += 100)
    {
        std::fill(logical, logical + LED_COUNT, (now / 500) % 2 ? 0x000000u : 0x00FF00u);
        output.render(logical, wire, now);
    }
    std::fill(logical, logical + LED_COUNT, 0x00FF00u);
    output.render(logical, wire, 60000);
    CHECK(channelSum(wire[0]) > STEADY_LED_SUM);

    // The board's dimming, and off.
    output.render(logical, wire, 60050, 25);
    CHECK(wire[0] == 0x003F00u);
    output.render(logical, wire, 60100, 0);
    CHECK(frameSum(wire) == 0);
}

static void chainOrder()
{
    // Logical 0 is LED 2 (1-based), then 1, 16, 15, ... 3: clockwise from just right of the top's centre.
    const size_t expected[LED_COUNT] = {2, 1, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3};
    for (size_t i = 0; i < LED_COUNT; i++) CHECK(physicalIndex(i) + 1 == expected[i]);
    LedOutput output;
    uint32_t logical[LED_COUNT] = {0x010000}, wire[LED_COUNT];
    output.render(logical, wire, 0);
    CHECK(wire[1] == 0x010000u);
    CHECK(frameSum(wire) == 1);
}

static void pairingPattern()
{
    // Eight segments of two LEDs: neighbours of one colour stay two.
    const uint8_t same[LedPattern::SEGMENT_COUNT] = {1, 1, 1, 1, 1, 1, 1, 1};
    for (size_t segment = 0; segment < LedPattern::SEGMENT_COUNT; segment++)
    {
        const uint32_t first = LedPattern::pixelColor(same, LED_COUNT, segment * 2, 0);
        const uint32_t second = LedPattern::pixelColor(same, LED_COUNT, segment * 2 + 1, 0);
        CHECK(first == 0x00FF00u);
        CHECK(second != 0 && channelSum(second) < channelSum(first) / 2);
    }
}

static void buzzer()
{
    bool power = true, fieldCanStop = true, fieldOn = true, tone = false;
    BuzzerGate gate({[&] { return power; }, [&] { if (fieldCanStop) fieldOn = false; return fieldCanStop; },
                     [&] { fieldOn = true; }, [&](bool on) { tone = on; CHECK(!on || !fieldOn); }});

    // Never without the field off: a card exchange keeps it.
    fieldCanStop = false;
    CHECK(!gate.acquire());
    gate.on(0);
    CHECK(!tone && fieldOn);

    fieldCanStop = true;
    CHECK(gate.acquire());
    gate.on(100);
    CHECK(tone && !fieldOn);
    // The hard time limit ends it low.
    gate.tick(100 + BuzzerGate::MAX_TONE_MS - 1);
    CHECK(tone);
    gate.tick(100 + BuzzerGate::MAX_TONE_MS);
    CHECK(!tone);
    gate.release();
    CHECK(!tone && fieldOn && !gate.held());

    // Losing the supply ends it too, and it does not start without.
    CHECK(gate.acquire());
    gate.on(0);
    power = false;
    gate.tick(10);
    CHECK(!tone);
    gate.on(20);
    CHECK(!tone);
    gate.release();
    CHECK(!tone && fieldOn);
}

int main()
{
    currentLimits();
    chainOrder();
    pairingPattern();
    buzzer();
    return failures ? 1 : 0;
}
