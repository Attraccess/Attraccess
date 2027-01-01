#pragma once

#include "../connection_help/attempt.hpp"
#include "../settings/settings.hpp"

/**
 * The follow-up check after a failed WebSocket attempt (ATT-2064): one short request to the same server, so the
 * reader can tell "the proxy does not forward WebSockets" from "this is not Attraccess". Blocks for a few seconds;
 * runs on the connect task, never next to a WebSocket attempt, so there is only ever one TLS connection.
 */
namespace ServerCheck
{
    connection_help::Answer run(connection_help::Check check, const AttraccessApiConfig &config, const char *caPem);
}
