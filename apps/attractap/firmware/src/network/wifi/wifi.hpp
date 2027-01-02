#pragma once

#include <string>

#ifdef ATTRACTAP_HOST
#include "esp_netif.h"
using wifi_auth_mode_t = int;
#else
#include "esp_wifi.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "../../settings/settings.hpp"
#include "../../state/state.hpp"
#include "../../logger/logger.hpp"
#include "esp_heap_caps.h"
#endif

class Wifi
{
public:
    #ifdef ATTRACTAP_HOST
    static void loop() {}
    #else
    static void loop();
    #endif
    static const uint8_t MAX_KNOWN_WIFI_NETWORKS = 20;
    struct WifiCredentials
    {
        std::string ssid;
        std::string password;
    };
    enum WifiState
    {
        WIFI_STATE_INIT,
        WIFI_STATE_CONNECTING,
        WIFI_STATE_CONNECTED_WAITING_FOR_IP,
        WIFI_STATE_CONNECTED,
        WIFI_STATE_DISCONNECTED,
        WIFI_STATE_CONNECT_FAILED
    };
    struct WifiNetwork
    {
        std::string ssid;
        int32_t rssi;
        wifi_auth_mode_t encryptionType;
        bool isOpen;
        uint8_t channel;
    };
    struct WifiScanResult
    {
        WifiNetwork networks[MAX_KNOWN_WIFI_NETWORKS];
        uint8_t count;
    };

    #ifdef ATTRACTAP_HOST
    static void setup() {}
    static void connectToNetwork(const std::string &, const std::string &) {}
    static WifiState getState() { return WIFI_STATE_CONNECTED; }
    static esp_ip4_addr_t getIPAddress() { return {}; }
    static void startScan() {}
    static bool isScanning() { return false; }
    static WifiScanResult getKnownWifiNetworks() { return {}; }
    static bool isConnected() { return true; }
    static bool reassociate() { return false; }
    static void setStandby(bool) {}
    static bool hasSavedCredentials() { return true; }
    #else
    static void setup();
    static void connectToNetwork(const std::string &ssid, const std::string &password);
    static WifiState getState();
    static esp_ip4_addr_t getIPAddress();
    static void startScan();
    static bool isScanning();
    static WifiScanResult getKnownWifiNetworks();
    static bool isConnected();
    // Drops and re-establishes the association with the saved network. False when Wi-Fi is not the
    // active link or nothing is saved. For a link that is up but carries no traffic (ATT-1366).
    static bool reassociate();
    // BLE bridge: Wi-Fi stays disconnected while Ethernet is up (Network::loop decides). Off elsewhere.
    static void setStandby(bool standby);
    static bool hasSavedCredentials();
    // setup() ran through: the station exists and may scan and connect.
    static bool isSetup() { return is_setup; }
    #endif

private:
#ifndef ATTRACTAP_HOST
    static WifiState _state;
    static bool is_setup;
    static bool is_scanning;
    static uint8_t current_reconnect_attempts_count;
    static uint32_t last_reconnect_attempt_time_ms;
    static uint32_t waiting_for_ip_since_ms;
    static const uint32_t RECONNECT_INTERVAL_MS;
    static const uint32_t WAITING_FOR_IP_TIMEOUT_MS;
    static void tryAutoConnect();
    static bool standby;
    static WifiNetwork knownWifiNetworks[MAX_KNOWN_WIFI_NETWORKS];
    static uint8_t knownWifiNetworksCount;
    static void handleScanComplete();

    static std::string _lastSSID;

    static void setState(WifiState state);
    static void handleTimeout();
    static void ensureConnection();

    static void wifiEventHandler(void *arg, esp_event_base_t event_base, int32_t event_id, void *event_data);
    static void ipEventHandler(void *arg, esp_event_base_t event_base, int32_t event_id, void *event_data);

    // Helpers for readable logging
    static const char *getStateName(WifiState state);
    static const char *getDisconnectReasonName(uint8_t reasonCode);

    static esp_netif_t *wifi_interface;
    static Logger logger;
#endif
};
