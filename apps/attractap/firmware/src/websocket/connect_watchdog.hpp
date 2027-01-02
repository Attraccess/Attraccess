#pragma once

#include <cstdint>

/**
 * Decides what a reader that cannot reach its server does about it (ATT-714, ATT-1366).
 *
 * After a Wi-Fi rejoin the Touch V1 can end up with an association that sends ARP requests but never
 * receives the replies, so no TCP connect leaves the reader until it reboots. Renewing the association
 * once, after RENEW_LINK_AFTER_MS, heals that without a reboot (which would cost the display and the
 * serial console their state); the reboot after REBOOT_AFTER_MS stays the last resort.
 *
 * Neither helps while the server's network answers (an HTTP error, a certificate error): the reader then keeps
 * trying without a restart (ATT-2064). And one reboot per outage is enough to heal the reader; if it did not help,
 * the next one waits for REBOOT_AGAIN_AFTER_MS of uptime.
 */
class ConnectWatchdog
{
public:
    enum class Action
    {
        None,
        RenewLink,
        Reboot,
    };

    static constexpr uint32_t RENEW_LINK_AFTER_MS = 30000;
    static constexpr uint32_t REBOOT_AFTER_MS = 90000;
    static constexpr uint32_t REBOOT_AGAIN_AFTER_MS = 60 * 60 * 1000;

    /** This boot is the watchdog's own restart, and no connection came up since. */
    void setRebootedInOutage(bool rebooted) { rebootedInOutage = rebooted; }

    /**
     * @param waiting        network and server config are present but the websocket is not connected
     * @param networkWorks   the last attempt got an answer from the server's network: that re-arms the watchdog
     */
    Action poll(bool waiting, uint32_t nowMs, bool networkWorks)
    {
        if (!waiting)
        {
            reset();
            return Action::None;
        }
        // The association carries traffic (again): should that stop, it may be renewed once more.
        if (networkWorks) linkRenewed = false;
        if (startMs == 0 || networkWorks)
        {
            startMs = nowMs ? nowMs : 1;
            return Action::None;
        }
        const uint32_t elapsed = nowMs - startMs;
        if (elapsed >= REBOOT_AFTER_MS && (!rebootedInOutage || nowMs >= REBOOT_AGAIN_AFTER_MS))
        {
            return Action::Reboot;
        }
        if (!linkRenewed && elapsed >= RENEW_LINK_AFTER_MS)
        {
            linkRenewed = true;
            return Action::RenewLink;
        }
        return Action::None;
    }

    /** Nothing to wait for (connected, or no server configured): the next wait starts from scratch. */
    void reset()
    {
        startMs = 0;
        linkRenewed = false;
    }

    /**
     * The network link is down (or connection attempts are off, or somebody is fixing the reader over Bluetooth): stop the clock, but remember a renewal.
     * Renewing the link drops it, so forgetting the renewal here would renew it every 30 s forever and
     * never reach the reboot. Only an answer from the server's side clears the renewal.
     */
    void pause()
    {
        startMs = 0;
    }

private:
    uint32_t startMs = 0; // 0 = not waiting
    bool linkRenewed = false;
    bool rebootedInOutage = false;
};
