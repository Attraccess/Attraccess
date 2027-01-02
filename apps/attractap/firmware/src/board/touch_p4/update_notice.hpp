#pragma once

// "Updating the radio chip, do not switch off", over whatever screen is shown.

#ifdef ATTRACTAP_BOARD_TOUCH_P4

namespace board
{
    // Safe from any task.
    void showRadioUpdateNotice(bool visible);
}

#endif
