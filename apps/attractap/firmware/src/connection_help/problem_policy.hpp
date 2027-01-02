#pragma once

#include <cstdint>

#include "cause.hpp"

namespace connection_help
{
    /**
     * Decides which cause the reader shows, and when (ATT-2064). A single failed attempt shows nothing, and an outage
     * of a reader that was connected shows nothing for its first minute; what is shown stays until the reader is
     * ready again or another cause is just as certain. What failed early in that minute may be over by its end: then one
     * more attempt has to fail as well.
     */
    class ProblemPolicy
    {
    public:
        static constexpr uint32_t NETWORK_DOWN_AFTER_MS = 60000;
        static constexpr uint32_t OUTAGE_AFTER_MS = 60000;
        // "Try again" ends at the latest after this long: a full certificate search takes about two minutes.
        static constexpr uint32_t RETRY_LIMIT_MS = 180000;
        static constexpr uint32_t RETRY_WITHOUT_NETWORK_MS = 15000;

        // How long the old connection may outlive a change of the settings.
        static constexpr uint32_t LEAVING_MS = 20000;

        struct Status
        {
            bool networkUp = false;
            // Connected and signed in, or connected and showing a pairing code.
            bool ready = false;
            // What the secure session reports, and how often it did so far.
            Cause session = Cause::None;
            uint32_t sessionReports = 0;
        };

        /** @param searching  a certificate search goes on: this failure says nothing yet */
        void onFailure(Cause cause, bool searching)
        {
            if (cause == Cause::None) return;
            stillFailing = true;
            if (searching)
            {
                // A search that found nothing counts until something else is known: the next one runs behind it.
                if (pending == Cause::Certificate) return;
                // Another error does not hold any more once certificates are being tried, twice in a row.
                if (pending != Cause::None) onServerAnswered();
                if (++equalFailures >= 2 && shownCause != Cause::Certificate) shownCause = Cause::None;
                return;
            }
            equalFailures = cause == pending ? equalFailures + 1 : 1;
            pending = cause;
            if (isRetrying) retryAnswered = true;
        }

        /** The server spoke the WebSocket protocol: earlier transport failures are history. */
        void onServerAnswered()
        {
            pending = Cause::None;
            equalFailures = 0;
        }

        void retry(uint32_t nowMs)
        {
            isRetrying = true;
            retryAnswered = false;
            retryStartedMs = nowMs;
            retrySessionReports = lastSessionReports;
            pending = Cause::None;
            equalFailures = 0;
        }

        /** True once per outage, after its quiet minute: the transport should try now instead of at the end of its pause. */
        bool takeAttemptRequest()
        {
            const bool wanted = attemptWanted;
            attemptWanted = false;
            return wanted;
        }

        /**
         * Another address or Wi-Fi: everything starts over. The connection to the old server may still be up for a moment;
         * it does not earn the new one a quiet minute.
         */
        void settingsChanged(uint32_t nowMs)
        {
            const uint32_t reports = lastSessionReports;
            *this = ProblemPolicy();
            lastSessionReports = reports;
            // What the secure session said so far was about the old server.
            oldSessionReports = reports;
            isLeaving = true;
            settingsChangedMs = nowMs;
        }

        /** The watchdog restarted the reader during this outage: show the error again at once. */
        void resumeOutage() { resumed = true; }

        void tick(const Status &status, uint32_t nowMs)
        {
            if (status.sessionReports != lastSessionReports) stillFailing = true;
            lastSessionReports = status.sessionReports;
            if (status.ready)
            {
                if (isLeaving && nowMs - settingsChangedMs < LEAVING_MS) return;
                const uint32_t reports = lastSessionReports;
                *this = ProblemPolicy();
                wasReady = true;
                lastSessionReports = reports;
                return;
            }
            isLeaving = false;
            if (!inOutage)
            {
                inOutage = true;
                outageStartedMs = nowMs;
            }
            if (!status.networkUp)
            {
                if (!networkDown)
                {
                    networkDown = true;
                    networkDownSinceMs = nowMs;
                }
                if (nowMs - networkDownSinceMs >= NETWORK_DOWN_AFTER_MS) shownCause = Cause::Network;
                if (isRetrying && nowMs - retryStartedMs >= RETRY_WITHOUT_NETWORK_MS) isRetrying = false;
                return;
            }
            networkDown = false;
            if (shownCause == Cause::Network) shownCause = Cause::None;

            if (isRetrying && status.sessionReports != retrySessionReports) retryAnswered = true;
            if (!quietMinuteOver && nowMs - outageStartedMs >= OUTAGE_AFTER_MS)
            {
                quietMinuteOver = true;
                stillFailing = false;
                attemptWanted = wasReady;
            }
            const Cause candidate = certain(status);
            if (candidate != Cause::None && (!wasReady || retryAnswered || (quietMinuteOver && stillFailing)))
            {
                shownCause = candidate;
                // Back on the screen: from here on one odd failure changes nothing again.
                resumed = false;
            }
            if (isRetrying && (retryAnswered || nowMs - retryStartedMs >= RETRY_LIMIT_MS))
            {
                isRetrying = false;
                retryAnswered = false;
            }
        }

        Cause shown() const { return shownCause; }
        bool retrying() const { return isRetrying; }
        // The cause of the last failed attempt, shown or not.
        Cause last() const { return pending; }

    private:
        Cause certain(const Status &status) const
        {
            if (pending != Cause::None) return equalFailures >= needed(pending) ? pending : Cause::None;
            if (isRetrying && status.sessionReports == retrySessionReports) return Cause::None;
            return status.sessionReports == oldSessionReports ? Cause::None : status.session;
        }

        uint8_t needed(Cause cause) const
        {
            if (retryAnswered || resumed) return 1;
            switch (cause)
            {
            case Cause::Unreachable: return 3;
            // Reported only after a full search, a wrong name, or a known certificate that failed twice.
            case Cause::Certificate: return 1;
            default: return 2;
            }
        }

        Cause shownCause = Cause::None;
        Cause pending = Cause::None;
        uint32_t equalFailures = 0;
        bool wasReady = false;
        bool resumed = false;
        bool isLeaving = false;
        uint32_t settingsChangedMs = 0;
        bool inOutage = false;
        uint32_t outageStartedMs = 0;
        bool quietMinuteOver = false;
        // A failure since then.
        bool stillFailing = false;
        bool attemptWanted = false;
        bool networkDown = false;
        uint32_t networkDownSinceMs = 0;
        bool isRetrying = false;
        bool retryAnswered = false;
        uint32_t retryStartedMs = 0;
        uint32_t lastSessionReports = 0;
        uint32_t oldSessionReports = 0;
        uint32_t retrySessionReports = 0;
    };
}
