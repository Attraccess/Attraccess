#pragma once

#include <curl/curl.h>

#include <atomic>
#include <string>

// What the simulator makes of a WebSocket attempt that curl could not open: the same causes as the reader (ATT-2064),
// reported to ConnectionHelp. Blocks for a few seconds; runs on the WebSocket worker.
void judgeFailedConnection(CURL *connection, CURLcode result, const std::string &websocketUrl, const std::atomic_bool &stopRequested);
