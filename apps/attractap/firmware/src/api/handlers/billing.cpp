// Balance, prices, running cost and top-up of the signed-in person
// FEATURE: api-billing

#include "../api.hpp"
#include <cstring>
#include <string>

namespace
{
    std::string text(JsonVariantConst value)
    {
        const char *chars = value.as<const char *>();
        return chars ? chars : "";
    }

    // Counts and percentages may arrive as a number or already formatted.
    std::string numberText(JsonVariantConst value)
    {
        if (value.is<const char *>()) return text(value);
        return value.is<uint32_t>() ? std::to_string(value.as<uint32_t>()) : std::string();
    }
}

void API::requestBalance()
{
    JsonDocument doc;
    auto payload = doc.to<JsonObject>();
    balanceRequestId = ++nextRequestId;
    payload["requestId"] = balanceRequestId.load();
    this->sendMessage("BILLING_GET_BALANCE", payload);
}

void API::requestPrices(uint32_t resourceId)
{
    JsonDocument doc;
    auto payload = doc.to<JsonObject>();
    pricesRequestId = ++nextRequestId;
    payload["requestId"] = pricesRequestId.load();
    payload["resourceId"] = resourceId;
    this->sendMessage("BILLING_GET_PRICES", payload);
}

uint32_t API::startTopUp(uint32_t amount)
{
    this->logger.info("Requesting a top-up");
    JsonDocument doc;
    auto payload = doc.to<JsonObject>();
    const uint32_t requestId = ++nextRequestId;
    payload["requestId"] = requestId;
    payload["amount"] = amount;
    CardSessionIdBuf cardSession;
    if (copyCardSessionId(cardSession)) payload["cardSessionId"] = cardSession;
    this->sendMessage("BILLING_TOPUP_START", payload);
    return requestId;
}

void API::cancelBillingRequests()
{
    balanceRequestId = 0;
    pricesRequestId = 0;
}

bool API::onBillingEvent(const char *eventType, JsonObjectConst payload)
{
    const bool isBalance = strcmp(eventType, "BILLING_GET_BALANCE") == 0;
    const bool isPrices = strcmp(eventType, "BILLING_GET_PRICES") == 0;
    const bool isStart = strcmp(eventType, "BILLING_TOPUP_START") == 0;
    if (!isBalance && !isPrices && !isStart && strcmp(eventType, "BILLING_TOPUP_RESULT") != 0) return false;
    this->sendAck(eventType, this->inboundMessageId());

    const uint32_t requestId = payload["requestId"] | 0u;
    const std::string error = text(payload["error"]);
    if (!error.empty()) this->logger.errorf("%s refused: %s", eventType, error.c_str());

    if (isBalance)
    {
        // 0: nobody waits for it any more (signed out, or the page was closed).
        if (!balanceCallback || !requestId || requestId != balanceRequestId.load()) return true;
        BalanceResult result;
        result.error = error;
        result.balance = text(payload["balance"]);
        result.negative = payload["negative"] | false;
        result.topUpAvailable = payload["topUpAvailable"] | false;
        result.runningSession = payload["runningSession"] | false;
        balanceCallback(result);
    }
    else if (isPrices)
    {
        if (!pricesCallback || !requestId || requestId != pricesRequestId.load()) return true;
        PricesResult result;
        result.error = error;
        result.resourceId = payload["resourceId"] | 0u;
        result.factorPercent = payload["factor"] | 100;
        result.omitted = payload["omitted"] | 0;
        for (JsonObjectConst row : payload["rows"].as<JsonArrayConst>())
        {
            PriceRow entry;
            const std::string kind = text(row["kind"]);
            if (kind == "use") entry.kind = PriceRow::Kind::Use;
            else if (kind == "minute") entry.kind = PriceRow::Kind::Minute;
            else if (kind == "operatingMinute") entry.kind = PriceRow::Kind::OperatingMinute;
            else if (kind == "meter") entry.kind = PriceRow::Kind::Meter;
            else if (kind == "item") entry.kind = PriceRow::Kind::Item;
            else continue; // a newer server's row this firmware has no words for
            entry.name = text(row["name"]);
            entry.amount = text(row["amount"]);
            result.rows.push_back(std::move(entry));
        }
        pricesCallback(result);
    }
    else if (isStart)
    {
        if (!topUpStartCallback) return true;
        TopUpStartResult result;
        result.error = error;
        result.requestId = requestId;
        result.topUpId = payload["topUpId"] | 0u;
        result.amount = text(payload["amount"]);
        result.terminal = text(payload["terminal"]);
        topUpStartCallback(result);
    }
    else if (topUpOutcomeCallback)
    {
        TopUpOutcome outcome;
        outcome.topUpId = payload["topUpId"] | 0u;
        outcome.paid = text(payload["status"]) == "paid";
        outcome.amount = text(payload["amount"]);
        outcome.balance = text(payload["balance"]);
        topUpOutcomeCallback(outcome);
    }
    return true;
}

void API::readResourcePrice(JsonVariantConst price, ResourcePrice &out)
{
    out = ResourcePrice{};
    if (!price.is<JsonObjectConst>()) return;
    out.known = true;
    out.perUse = text(price["use"]);
    out.perMinute = text(price["min"]);
    out.perOperatingMinute = text(price["op"]);
    out.hasMeters = price["meter"] | false;
    out.hasItems = price["items"] | false;
    out.factorPercent = price["factor"] | 100;
}

void API::readSessionCost(JsonVariantConst cost, SessionCost &out)
{
    out = SessionCost{};
    if (!cost.is<JsonObjectConst>()) return;
    out.known = true;
    const std::string state = text(cost["state"]);
    out.state = state == "amount"     ? SessionCost::State::Amount
                : state == "waiting"  ? SessionCost::State::Waiting
                : state == "afterUse" ? SessionCost::State::AfterUse
                                      : SessionCost::State::Unavailable;
    out.total = text(cost["total"]);
    if (out.state == SessionCost::State::Amount && out.total.empty()) out.state = SessionCost::State::Unavailable;
    for (JsonObjectConst row : cost["rows"].as<JsonArrayConst>())
    {
        CostRow entry;
        const std::string kind = text(row["kind"]);
        if (kind == "use") entry.kind = CostRow::Kind::Use;
        else if (kind == "minutes") { entry.kind = CostRow::Kind::Minutes; entry.quantity = numberText(row["minutes"]); }
        else if (kind == "meter") { entry.kind = CostRow::Kind::Meter; entry.quantity = numberText(row["quantity"]); }
        else if (kind == "factor") { entry.kind = CostRow::Kind::Factor; entry.quantity = numberText(row["factor"]); }
        else continue;
        entry.name = text(row["name"]);
        entry.rate = text(row["rate"]);
        entry.amount = text(row["amount"]);
        entry.shared = row["shared"] | false;
        out.rows.push_back(std::move(entry));
    }
    out.omitted = cost["omitted"] | 0;
    const JsonObjectConst missing = cost["missing"].as<JsonObjectConst>();
    out.missingOperating = missing["operating"] | false;
    for (JsonVariantConst item : missing["items"].as<JsonArrayConst>()) out.missingItems.push_back(text(item));
    out.moreMissingItems = (missing["moreItems"] | 0) > 0;
    out.provisional = cost["provisional"] | false;
    out.provisionalMeter = text(cost["provisionalMeter"]);
    out.split = cost["split"] | false;
}
