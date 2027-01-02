#pragma once

#include <cstdint>

#include "cause.hpp"

/**
 * What keeps this reader from its server, for everything that shows or reports it: the error screen, the Lite's LED
 * ring, the serial protocol and the Bluetooth help. Filled by the WebSocket transport, decided by ProblemPolicy.
 * Callable from any task.
 */
class ConnectionHelp
{
public:
    using Cause = connection_help::Cause;

    // Raw numbers of the last failed attempt, for support and the web wizard.
    struct Details
    {
        int httpStatus = 0;
        int transportError = 0;
        int tlsError = 0;
        uint32_t certificateFlags = 0;
        int socketError = 0;
    };

    struct Snapshot
    {
        Cause shown = Cause::None; // certain enough to tell the user
        Cause last = Cause::None;  // the last failed attempt, shown or not
        bool retrying = false;     // "Try again" has no answer yet
        bool connected = false;    // nothing to explain
        Details details;
    };

    static Snapshot snapshot();
    static Cause shown() { return snapshot().shown; }

    // Transport side.
    static void reportFailure(Cause cause, bool searchingCertificate, const Details &details);
    static void serverAnswered();
    static void resumeOutage();

    // "Try again": the transport is told separately (IReaderTransport::retryNow).
    static void retry();

    // Main loop: reads the connection state of State. True when the transport should try to connect at once
    // (IReaderTransport::attemptNow).
    static bool loop();
};
