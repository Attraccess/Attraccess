#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "../../api/billing_types.hpp"
#include "../i18n.hpp"

// The words around the server's formatted amounts (ATT-1570). Nothing here calculates money.
namespace BillingText
{
    // An amount, name or number from the server, shown as it is.
    FirmwareI18n::Text amount(const std::string &value);

    // The short price of a resource with as many parts as fit into `width` px of `font`, e.g.
    // "1,00 EUR + 0,25 EUR/Min. + weitere · 50 %". Parts that are left out are always announced; a price is never cut.
    // `twoLines`: the parts may go on in a second line.
    FirmwareI18n::Text shortPrice(const ApiBillingTypes::ResourcePrice &price, const lv_font_t *font, int32_t width, bool twoLines = false);

    // What the line "Cost so far" says. `fresh`: the answer is recent enough; an old amount is never shown.
    FirmwareI18n::Text costSummary(const ApiBillingTypes::SessionCost &cost, bool fresh);
    lv_color_t costColor(const ApiBillingTypes::SessionCost &cost, bool fresh);

    // The rows of a table: their font, and the room the label and the value share.
    const lv_font_t *rowFont();
    constexpr int32_t RowWidth = 412;
    constexpr int32_t RowGap = 10;

    struct Row
    {
        FirmwareI18n::Text label;
        FirmwareI18n::Text value;
    };

    struct Note
    {
        FirmwareI18n::Text text;
        bool attention = false;
    };

    // The content of a price or cost page.
    struct Table
    {
        FirmwareI18n::Text title;
        std::string resourceName;
        std::vector<Row> rows;
        // Below the rows, larger; empty without a total.
        Row total;
        lv_color_t totalColor{};
        FirmwareI18n::Text highlight; // boxed note under the table
        std::vector<Note> notes;
        // Instead of the table: the page is loading, or its answer failed and can be asked for again.
        FirmwareI18n::Text placeholder;
        bool retry = false;
    };

    Table priceTable(const std::string &resourceName, const ApiBillingTypes::PricesResult &prices);
    // `pending`: the first answer for this session is still out.
    Table costTable(const std::string &resourceName, const ApiBillingTypes::SessionCost &cost, bool fresh, bool pending = false);
}
