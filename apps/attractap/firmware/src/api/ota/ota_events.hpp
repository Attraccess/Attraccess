// Names shared by the firmware update and the screen that reports it; free of ESP-IDF headers
// FEATURE: firmware-ota

#pragma once

// Event name of the API's error callback when an update is aborted; the reader restarts 3 s later.
inline constexpr const char *OTA_FAILED_EVENT = "Firmware update failed";
