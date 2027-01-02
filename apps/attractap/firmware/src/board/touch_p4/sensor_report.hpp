#pragma once

// The `board.sensors` serial command of the Touch P4: inputs, sensors, limits and the radio chip. Read only.

#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include <string>

namespace board
{
    std::string sensorReportJson();
}

#endif
