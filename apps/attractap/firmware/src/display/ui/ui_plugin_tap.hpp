#pragma once

#include <cstdint>
#include <string>

namespace ui
{
    // One tap on a plugin button, a day or a timeline, as UI_ACTION reports it.
    struct PluginTap
    {
        uint32_t seq = 0;
        std::string actionId;
        bool hasValue = false;
        int32_t value = 0;
        uint32_t revision = 0; // of the screen or of the slot contribution
        std::string screenId;  // empty: a button in the actions slot of `resourceId`, contributed as `owner`/`key`
        uint32_t resourceId = 0;
        std::string owner;
        std::string key;
    };
}
