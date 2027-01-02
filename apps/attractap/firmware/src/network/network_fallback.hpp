#pragma once

// Ethernet first, Wi-Fi as fallback: the BLE bridge and the Touch P4. Hardware-free (tests/bridge).

#include <cstdint>

namespace bridge
{
    // Ethernet is preferred. Wi-Fi takes over when Ethernet had no link or no IP address for ETHERNET_GRACE_MS and
    // Wi-Fi credentials exist; it hands back as soon as Ethernet is up again.
    class NetworkFallback
    {
    public:
        static constexpr uint32_t ETHERNET_GRACE_MS = 30000;

        // Whether Wi-Fi should be connected now. `ethernetUp`: link and IP address.
        bool update(bool ethernetUp, bool wifiConfigured, uint32_t now)
        {
            if (!started || ethernetUp)
            {
                started = true;
                ethernetDownSince = now;
            }
            return !ethernetUp && wifiConfigured && now - ethernetDownSince >= ETHERNET_GRACE_MS;
        }

    private:
        bool started = false;
        uint32_t ethernetDownSince = 0;
    };
}
