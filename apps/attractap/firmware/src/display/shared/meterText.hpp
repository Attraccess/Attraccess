#pragma once

#include "../../api/api_types.hpp"
#include "../../state/state.hpp"

#include <string>

// Meter readings for display. The server sends "2.4" and keeps the unit in the name of the meter: "Energy (kWh)".
namespace MeterText
{
    inline bool plainNumber(const std::string &value)
    {
        return !value.empty() && value.find_first_not_of("-0123456789.") == std::string::npos;
    }

    // "2,4" in German.
    inline std::string decimal(std::string value)
    {
        const size_t point = value.find('.');
        if (plainNumber(value) && point != std::string::npos && State::getActiveLanguage() == "de") value[point] = ',';
        return value;
    }

    // "2,4 kWh" for the card, which does not name the meter. A short name stands in for a missing unit: "Strom: 2,4".
    inline std::string withUnit(const API::UsageStats::MeterValue &meter)
    {
        constexpr size_t LongestUnit = 8, LongestName = 12;
        const std::string value = decimal(meter.value);
        if (!plainNumber(meter.value)) return value;
        const size_t open = meter.name.rfind('(');
        if (open != std::string::npos && meter.name.back() == ')')
        {
            const std::string unit = meter.name.substr(open + 1, meter.name.size() - open - 2);
            if (!unit.empty() && unit.size() <= LongestUnit) return value + ' ' + unit;
        }
        return meter.name.empty() || meter.name.size() > LongestName ? value : meter.name + ": " + value;
    }
}
