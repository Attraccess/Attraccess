#pragma once

// Parser of canvas and tabs for ui_screen_record.cpp. Not for other code.

#include <ArduinoJson.h>

#include "ui_canvas_record.hpp"

namespace ui::parse
{
    Verdict fillCanvas(SlotRecord &rec, JsonObjectConst o, CanvasSpec &out);
    // `tabs`, `status` and `headerButton` of a screen; all are optional.
    Verdict fillTabs(SlotRecord &rec, JsonObjectConst payload, TabsSpec &out);
}
