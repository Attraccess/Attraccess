// The EU radio rules: channels, power cap, air time.
#include "board/touch_p4/logic/radio_policy.hpp"
#include "check.hpp"

using namespace TouchP4;

int main()
{
    CHECK(WIFI_FIRST_CHANNEL == 1 && WIFI_CHANNEL_COUNT == 13);
    for (const uint8_t channel : WIFI_5G_CHANNELS)
        CHECK((channel >= 36 && channel <= 64) || (channel >= 100 && channel <= 140));
    CHECK(sizeof(WIFI_5G_CHANNELS) == 19);
    CHECK(wifiMaxTxPower(17) == 68);
    CHECK(wifiMaxTxPower(30) == 80);

    // 40 % of a minute, then refused until old seconds leave the window.
    AirtimeBudget budget;
    const size_t frame = 1500;
    uint64_t sent = 0;
    uint32_t now = 0;
    for (int i = 0; i < 100000; i++)
        if (budget.allow(frame, now)) sent += AirtimeBudget::airtimeUs(frame);
    CHECK(sent <= AirtimeBudget::LIMIT_US);
    CHECK(sent > AirtimeBudget::LIMIT_US - AirtimeBudget::airtimeUs(frame));
    CHECK(!budget.allow(frame, 59000));
    CHECK(budget.allow(frame, 60000));

    // Any minute of continuous sending stays within the limit (plus nothing).
    AirtimeBudget steady;
    uint32_t perSecond[180] = {};
    for (now = 0; now < 180000; now += 2)
        if (steady.allow(frame, now)) perSecond[now / 1000] += AirtimeBudget::airtimeUs(frame);
    for (int start = 0; start + 60 <= 180; start++)
    {
        uint64_t window = 0;
        for (int s = start; s < start + 60; s++) window += perSecond[s];
        CHECK(window <= AirtimeBudget::LIMIT_US);
    }
    return failures ? 1 : 0;
}
