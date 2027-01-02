#include "network.hpp"
#ifdef ATTRACTAP_HOST

Logger Network::logger("Network");
bool Network::_sharedComponentsInitialized = false;

void Network::setup()
{
    logger.info("Host network adapter active");
}

void Network::loop() {}
void Network::initSharedComponents() {}

#else
#include "../platform.hpp"
#include "esp_err.h"
#include "esp_log.h"
#include "esp_sntp.h"
#include "../clock/wall_clock.hpp"
#if defined(ATTRACTAP_BLE_BRIDGE) || defined(ATTRACTAP_BOARD_TOUCH_P4)
#include "network_fallback.hpp"
#endif
#ifdef ATTRACTAP_BOARD_TOUCH_P4
#include "../board/touch_p4/board.hpp"
#include "../board/touch_p4/radio.hpp"
#endif
#include <string>
#include <time.h>

// Static member definitions
bool Network::_sharedComponentsInitialized = false;
Logger Network::logger("Network");

// ESP-IDF's weak SNTP hook normally writes UTC before notifying the app.
// Own the write so it shares the lock with the API fallback and cannot be
// overwritten by an API sample that was checked before SNTP synchronized.
extern "C" void sntp_sync_time(struct timeval *sample)
{
    esp_sntp_set_sync_status(WallClock::onSntpTime(*sample)
        ? SNTP_SYNC_STATUS_COMPLETED : SNTP_SYNC_STATUS_RESET);
}

void Network::setup()
{
    logger.info("Initializing");

    // Initialize shared ESP-IDF networking components
    initSharedComponents();

    // Give ESP-IDF networking stack time to fully initialize
    delay(100);

    logger.info("Shared components initialized");

    // Initialize both network interfaces
#ifndef ATTRACTAP_BOARD_TOUCH_P4
    logger.info("Starting WiFi interface");
    Wifi::setup();
#endif

    logger.info("Starting Ethernet interface");
    Ethernet::setup();

    logger.info("Configuring SNTP time server...");
    esp_sntp_setoperatingmode(ESP_SNTP_OPMODE_POLL);
    esp_sntp_setservername(0, "pool.ntp.org");
    esp_sntp_setservername(1, "time.nist.gov");
    esp_sntp_init();

    logger.info("initialization complete");
}

void Network::initSharedComponents()
{
    if (_sharedComponentsInitialized)
    {
        logger.info("Shared components already initialized");
        return;
    }

    logger.info("Initializing shared ESP-IDF networking components");

    // Initialize TCP/IP network interface (should be called only once in application)
    esp_err_t ret = esp_netif_init();
    if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE)
    {
        logger.error((std::string("Failed to initialize netif: ") + esp_err_to_name(ret)).c_str());
        return;
    }

    // Create default event loop
    ret = esp_event_loop_create_default();
    if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE)
    {
        logger.error((std::string("Failed to create event loop: ") + esp_err_to_name(ret)).c_str());
        return;
    }

    _sharedComponentsInitialized = true;
    logger.info("Shared networking components initialized");
}

void Network::loop()
{
#ifdef ATTRACTAP_BOARD_TOUCH_P4
    // Wi-Fi exists once the C5 is reachable (and up to date). Ethernet first; without a PHY Wi-Fi at once.
    static bool wifiStarted = false;
    if (board::radio::state() == board::radio::State::Ready)
    {
        if (!wifiStarted)
        {
            wifiStarted = true;
            Wifi::setup();
        }
        static bridge::NetworkFallback fallback;
        const bool saved = Wifi::hasSavedCredentials();
        Wifi::setStandby(!(board::phyMissing() ? saved : fallback.update(Ethernet::isConnected(), saved, millis())));
    }
#endif
#ifdef ATTRACTAP_BLE_BRIDGE
    // Ethernet first; Wi-Fi only after 30 s without an Ethernet link or IP address (bridge_logic.hpp).
    static bridge::NetworkFallback fallback;
    Wifi::setStandby(!fallback.update(Ethernet::isConnected(), Wifi::hasSavedCredentials(), millis()));
#endif
    Wifi::loop();
    Ethernet::loop();
}
#endif
