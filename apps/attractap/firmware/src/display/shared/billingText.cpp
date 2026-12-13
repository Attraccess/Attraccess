#include "billingText.hpp"

#include "../fonts/attractap_fonts.hpp"
#include "../theme.hpp"

namespace
{
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;
    using Api = ApiBillingTypes;

    std::vector<Text> priceParts(const Api::ResourcePrice &price)
    {
        std::vector<Text> parts;
        if (!price.perUse.empty()) parts.push_back(BillingText::amount(price.perUse));
        if (!price.perMinute.empty())
            parts.push_back(Text::format(Message::PricePerMinuteShort, {BillingText::amount(price.perMinute)}));
        if (!price.perOperatingMinute.empty())
            parts.push_back(Text::format(Message::PricePerOperatingMinuteShort, {BillingText::amount(price.perOperatingMinute)}));
        return parts;
    }

    Text withFactor(const Text &price, uint16_t percent)
    {
        if (percent == 100) return price;
        return Text::format(Message::PriceWithFactor, {price, BillingText::amount(std::to_string(percent))});
    }

    int32_t widthOf(const Text &text, const lv_font_t *font)
    {
        const std::string shown = text.render(State::getActiveLanguage());
        return lv_text_get_width(shown.c_str(), shown.size(), font, 0);
    }
    bool fits(const Text &text, const lv_font_t *font, int32_t width) { return widthOf(text, font) <= width; }

    // The parts of a row's label one after another, with a new line before a part that has no room. Left to itself,
    // the label breaks after the comma or dot inside a number, and "12340," / "678" reads like another value.
    Text keptWhole(const std::vector<Text> &parts, int32_t width)
    {
        Text joined, line;
        for (const Text &part : parts)
        {
            const Text extended = line.empty() ? part : Text::format(Message::Sentences, {line, part});
            const bool wraps = !line.empty() && !fits(extended, BillingText::rowFont(), width);
            joined = joined.empty() ? part : Text::format(wraps ? Message::Lines : Message::Sentences, {joined, part});
            line = wraps ? part : extended;
        }
        return joined;
    }

    // "Stromanteil" only works with a plain word; other names ("Zähler 1", "kWh/L1") get the general sentence.
    bool isOneWord(const std::string &name)
    {
        for (const unsigned char c : name)
            if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c >= 0x80)) return false;
        return !name.empty();
    }

    Text listed(const std::vector<Text> &entries)
    {
        Text result;
        for (const Text &entry : entries)
            result = result.empty() ? entry : Text::format(Message::ListJoin, {result, entry});
        return result;
    }

    Text costLabel(const Api::CostRow &row)
    {
        const auto name = BillingText::amount(row.name + ":"), quantity = BillingText::amount(row.quantity);
        const Text rate = Text::format(Message::CostRate, {BillingText::amount(row.rate)});
        const int32_t width = BillingText::RowWidth - BillingText::RowGap - widthOf(BillingText::amount(row.amount), BillingText::rowFont());
        switch (row.kind)
        {
        case Api::CostRow::Kind::Minutes: return keptWhole({Text::format(Message::CostMinutes, {quantity}), rate}, width);
        case Api::CostRow::Kind::Meter:
            return row.shared ? keptWhole({name, Text::format(Message::CostMeterShare, {quantity})}, width) : keptWhole({name, quantity, rate}, width);
        case Api::CostRow::Kind::Factor: return Text::format(Message::CostFactor, {quantity});
        default: return Message::PricePerUse;
        }
    }

    Text notIncluded(const Api::SessionCost &cost)
    {
        std::vector<Text> parts;
        if (cost.missingOperating) parts.push_back(Message::CostOperatingTime);
        for (const std::string &item : cost.missingItems) parts.push_back(Text::format(Message::ExtraItem, {BillingText::amount(item)}));
        if (cost.moreMissingItems) parts.push_back(Message::CostMoreParts);
        return parts.empty() ? Text() : Text::format(Message::CostNotIncluded, {listed(parts)});
    }
}

namespace BillingText
{
    const lv_font_t *rowFont() { return &attractap_font_montserrat_latin1_18; }

    Text amount(const std::string &value)
    {
        return Text::literal(value) /* i18n-data: Server-formatted amount, number, or meter and item name; preserve exact contents. */;
    }

    Text shortPrice(const Api::ResourcePrice &price, const lv_font_t *font, int32_t width, bool twoLines)
    {
        if (!price.known) return Text();
        std::vector<Text> parts = priceParts(price);
        bool extras = price.hasMeters || price.hasItems;
        if (parts.empty())
        {
            parts.push_back(price.hasMeters ? Message::PriceByMeter : Message::PriceByExtraItems);
            extras = price.hasMeters && price.hasItems;
        }
        for (size_t shown = parts.size(); shown > 0; --shown)
        {
            std::vector<Text> pieces = {parts[0]};
            for (size_t i = 1; i < shown; ++i) pieces.push_back(Text::format(Message::PricePlus, {parts[i]}));
            if (shown < parts.size() || extras) pieces.push_back(Message::PricePlusMore);
            const auto line = [&](size_t from, size_t to) {
                Text joined = pieces[from];
                for (size_t i = from + 1; i < to; ++i) joined = Text::format(Message::Sentences, {joined, pieces[i]});
                return to == pieces.size() ? withFactor(joined, price.factorPercent) : joined;
            };
            const Text whole = line(0, pieces.size());
            if (fits(whole, font, width)) return whole;
            // The break is always before a "+", never inside an amount.
            for (size_t at = pieces.size() - 1; twoLines && at > 0; --at)
                if (fits(line(0, at), font, width) && fits(line(at, pieces.size()), font, width))
                    return Text::format(Message::Lines, {line(0, at), line(at, pieces.size())});
        }
        // The long unit of the operating time goes below its amount: "0,50 EUR" and "/Betriebsmin.".
        if (twoLines && parts.size() == 1 && !extras && !price.perOperatingMinute.empty())
        {
            const Text amountLine = BillingText::amount(price.perOperatingMinute);
            const Text unitLine = withFactor(Text::format(Message::PricePerOperatingMinuteShort, {BillingText::amount("")}), price.factorPercent);
            if (fits(amountLine, font, width) && fits(unitLine, font, width)) return Text::format(Message::Lines, {amountLine, unitLine});
        }
        // Not even the first amount fits: no cut amount, but a pointer to the page that has room for it and the factor.
        return Message::PriceSeeDetails;
    }

    Text costSummary(const Api::SessionCost &cost, bool fresh)
    {
        if (!fresh) return Message::NotAvailable;
        switch (cost.state)
        {
        case Api::SessionCost::State::Amount: return Text::format(Message::CostAbout, {amount(cost.total)});
        case Api::SessionCost::State::Waiting: return Message::WaitForReading;
        case Api::SessionCost::State::AfterUse: return Message::CostAfterUse;
        default: return Message::NotAvailable;
        }
    }

    lv_color_t costColor(const Api::SessionCost &cost, bool fresh)
    {
        if (!fresh || cost.state == Api::SessionCost::State::Unavailable) return DisplayTheme::warning();
        return cost.state == Api::SessionCost::State::Amount ? DisplayTheme::text() : DisplayTheme::muted();
    }

    Table priceTable(const std::string &resourceName, const Api::PricesResult &prices)
    {
        Table table;
        table.title = Message::Prices;
        table.resourceName = resourceName;
        bool minutes = false, later = false;
        for (const Api::PriceRow &row : prices.rows)
        {
            Text label = Message::PricePerUse;
            switch (row.kind)
            {
            case Api::PriceRow::Kind::Minute: label = Message::PricePerMinute; minutes = true; break;
            case Api::PriceRow::Kind::OperatingMinute: label = Message::PricePerOperatingMinute; minutes = later = true; break;
            case Api::PriceRow::Kind::Meter: label = Text::format(Message::PricePerMeterUnit, {amount(row.name)}); later = true; break;
            case Api::PriceRow::Kind::Item: label = Text::format(Message::ExtraItem, {amount(row.name)}); break;
            default: break;
            }
            table.rows.push_back({label, amount(row.amount)});
        }
        if (prices.omitted) table.rows.push_back({Text::format(Message::MoreRows, {amount(std::to_string(prices.omitted))}), Text()});
        if (prices.factorPercent != 100)
            table.highlight = Text::format(Message::FactorOnPrices, {amount(std::to_string(prices.factorPercent))});
        Text note;
        if (minutes) note = Message::StartedMinutesCountInFull;
        if (later) note = note.empty() ? Text(Message::KnownDuringUseOnly) : Text::format(Message::Sentences, {note, Message::KnownDuringUseOnly});
        if (!note.empty()) table.notes.push_back({note, false});
        return table;
    }

    Table costTable(const std::string &resourceName, const Api::SessionCost &cost, bool fresh, bool pending)
    {
        Table table;
        table.title = Message::CostSoFar;
        table.resourceName = resourceName;
        if (pending)
        {
            table.placeholder = Message::LoadingAlt;
            return table;
        }
        const bool hasAmount = fresh && cost.state == Api::SessionCost::State::Amount;
        // After a split the earlier parts are charged already: the page shows the one amount since then.
        if (hasAmount && !cost.split)
        {
            for (const Api::CostRow &row : cost.rows) table.rows.push_back({costLabel(row), amount(row.amount)});
            if (cost.omitted) table.rows.push_back({Text::format(Message::MoreRows, {amount(std::to_string(cost.omitted))}), Text()});
        }
        table.total = {cost.split ? Message::CostSinceSplit : Message::CostEstimated, costSummary(cost, fresh)};
        table.totalColor = costColor(cost, fresh);
        if (fresh)
        {
            const Text missing = notIncluded(cost);
            if (!missing.empty()) table.notes.push_back({missing, true});
            if (hasAmount && cost.provisional)
                table.notes.push_back({isOneWord(cost.provisionalMeter)
                                           ? Text::format(Message::CostNamedShareProvisional, {amount(cost.provisionalMeter)})
                                           : Text(Message::CostShareProvisional),
                                       true});
        }
        table.notes.push_back({cost.split ? Text::format(Message::Sentences, {Message::CostEarlierPartsCharged, Message::CostIsAnEstimate})
                                          : Text(Message::CostIsAnEstimate),
                               false});
        return table;
    }
}
