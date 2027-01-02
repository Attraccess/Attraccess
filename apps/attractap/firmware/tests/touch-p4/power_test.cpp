// USB, DC and PoE limits, heat dimming and the C5 update decision.
#include <cstring>

#include "board/touch_p4/logic/c5_update.hpp"
#include "board/touch_p4/logic/power_limits.hpp"
#include "network/network_fallback.hpp"
#include "check.hpp"

using namespace TouchP4;

static void supply()
{
    PowerSource power;
    const auto limited = [&] {
        const Limits l = limitsFor(power, Thermal::Level::Normal);
        return l.ledPercent == 0 && l.backlightPercent <= 30 && !l.buzzer;
    };
    // Unknown until the first read.
    CHECK(limited());
    power.update(true, true, false);
    CHECK(!limited() && limitsFor(power, Thermal::Level::Normal).backlightPercent == 100);
    power.update(true, false, true);
    CHECK(!limited());
    power.update(true, false, false);
    CHECK(limited());
    power.update(true, true, false);
    // One failed read changes nothing, repeated ones assume USB.
    power.update(false, false, false);
    power.update(false, false, false);
    CHECK(!limited());
    power.update(false, false, false);
    CHECK(limited());
    power.update(true, true, false);
    CHECK(!limited());
    // Polled well within the half second the limits have to follow in.
    CHECK(PowerSource::POLL_MS <= 500);
}

static void heat()
{
    Thermal thermal;
    CHECK(thermal.update(79) == Thermal::Level::Normal);
    CHECK(thermal.update(81) == Thermal::Level::Warm);
    CHECK(thermal.update(77) == Thermal::Level::Warm);
    CHECK(thermal.update(86) == Thermal::Level::Hot);
    CHECK(thermal.update(82) == Thermal::Level::Hot);
    CHECK(thermal.update(79) == Thermal::Level::Warm);
    CHECK(thermal.update(74) == Thermal::Level::Normal);

    PowerSource dc;
    dc.update(true, true, false);
    // The ring first, then the backlight.
    CHECK(limitsFor(dc, Thermal::Level::Warm).ledPercent < 100);
    CHECK(limitsFor(dc, Thermal::Level::Warm).backlightPercent == 100);
    CHECK(limitsFor(dc, Thermal::Level::Hot).ledPercent == 0);
    CHECK(limitsFor(dc, Thermal::Level::Hot).backlightPercent < 100);
}

static void radioChipUpdate()
{
    const char *embedded = "3.1.0-new";
    C5Attempts attempts{};
    CHECK(decideC5Update("3.1.0-new", embedded, attempts) == C5Action::UpToDate);
    CHECK(decideC5Update("3.1.0-old", embedded, attempts) == C5Action::Update);
    CHECK(decideC5Update(nullptr, embedded, attempts) == C5Action::NoAnswer);
    CHECK(decideC5Update("", embedded, attempts) == C5Action::NoAnswer);
    for (uint8_t i = 1; i <= C5_MAX_ATTEMPTS; i++)
    {
        CHECK(decideC5Update("3.1.0-old", embedded, attempts) == C5Action::Update);
        attempts = nextC5Attempt(embedded, attempts);
        CHECK(attempts.count == i);
    }
    CHECK(decideC5Update("3.1.0-old", embedded, attempts) == C5Action::GiveUp);
    // A rolled-back P4 carries another image: its count starts over.
    CHECK(decideC5Update("3.1.0-old", "3.1.0-before", attempts) == C5Action::Update);
    CHECK(nextC5Attempt("3.1.0-before", attempts).count == 1);
}

static void ethernetFallback()
{
    // With a PHY: Wi-Fi after 30 s without Ethernet, and back as soon as it is up.
    bridge::NetworkFallback fallback;
    CHECK(!fallback.update(false, true, 1000));
    CHECK(!fallback.update(false, true, 30999));
    CHECK(fallback.update(false, true, 31000));
    CHECK(!fallback.update(true, true, 32000));
    CHECK(!fallback.update(false, true, 40000));
    CHECK(!fallback.update(false, false, 90000));
    // Without a PHY Network::loop uses the saved credentials directly (network.cpp).
}

int main()
{
    supply();
    heat();
    radioChipUpdate();
    ethernetFallback();
    return failures ? 1 : 0;
}
