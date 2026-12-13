#pragma once

#include <cstdint>
#include <string>
#include <vector>

// Balance, prices, running cost and top-up (ATT-1570). Every amount arrives formatted by the server ("12,50 EUR"):
// the reader composes words around them and never calculates money.
struct ApiBillingTypes
{
// The short price of a resource in the signed-in person's list. Empty amounts: that part costs nothing.
struct ResourcePrice
    {
        bool known = false; // the server sent a price: the resource costs something
        std::string perUse;
        std::string perMinute;
        std::string perOperatingMinute;
        bool hasMeters = false;
        bool hasItems = false;
        uint16_t factorPercent = 100; // the person's billing factor; 100 changes nothing
        bool operator==(const ResourcePrice &) const = default;
    };

struct BalanceResult
    {
        std::string error; // empty when the server answered
        std::string balance;
        bool negative = false;
        bool topUpAvailable = false;
        bool runningSession = false;
    };

struct PriceRow
    {
        enum class Kind : uint8_t { Use, Minute, OperatingMinute, Meter, Item } kind = Kind::Use;
        std::string name; // meters and items
        std::string amount;
    };

struct PricesResult
    {
        std::string error;
        uint32_t resourceId = 0;
        std::vector<PriceRow> rows;
        uint16_t factorPercent = 100;
        uint16_t omitted = 0; // rows that did not fit into the message
    };

struct TopUpStartResult
    {
        std::string error;
        uint32_t requestId = 0;
        uint32_t topUpId = 0;
        std::string amount;
        std::string terminal;
    };

struct TopUpOutcome
    {
        uint32_t topUpId = 0;
        bool paid = false;
        std::string amount;
        std::string balance; // empty when the server could not tell it
    };

struct CostRow
    {
        enum class Kind : uint8_t { Use, Minutes, Meter, Factor } kind = Kind::Use;
        std::string name;     // meters
        std::string quantity; // minutes, meter units, or the factor in percent
        std::string rate;
        std::string amount;
        bool shared = false; // the person's share of a meter several people use
    };

// The running cost of the card holder's own session. `known` is false for free machines, without the billing
// license and with an older server: then nothing is shown.
struct SessionCost
    {
        enum class State : uint8_t { Amount, Waiting, AfterUse, Unavailable } state = State::Unavailable;
        bool known = false;
        std::string total;
        std::vector<CostRow> rows;
        uint16_t omitted = 0;
        // Parts whose price is only known at the end.
        bool missingOperating = false;
        std::vector<std::string> missingItems;
        bool moreMissingItems = false;
        // A shared meter's part can still change until its next reading; the meter's name when there is one.
        bool provisional = false;
        std::string provisionalMeter;
        // The session was split to another project: only the part since then.
        bool split = false;
    };
};
