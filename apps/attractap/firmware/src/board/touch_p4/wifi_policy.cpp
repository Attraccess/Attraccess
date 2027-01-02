// Rules 22, 24 and 25 on the station: EU country and channels before the radio may connect or scan, the transmit
// power cap and the air-time limit. No setting, serial command or API field reaches these values.
#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "radio.hpp"

#include <cstring>

#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"

#include "../../logger/logger.hpp"
#include "../../platform.hpp"
#include "logic/radio_policy.hpp"

namespace
{
    Logger logger("RadioPolicy");
    TouchP4::AirtimeBudget airtime;
    portMUX_TYPE airtimeLock = portMUX_INITIALIZER_UNLOCKED;

    uint32_t channelMask()
    {
        uint32_t mask = 0;
        for (const uint8_t channel : TouchP4::WIFI_5G_CHANNELS)
        {
            // WIFI_CHANNEL_36 is BIT(1), each following 5 GHz channel the next bit, 149 to 177 after 144.
            const int index = channel <= 64 ? (channel - 36) / 4 : (channel - 100) / 4 + 8;
            mask |= 1u << (index + 1);
        }
        return mask;
    }

    bool booked(uint16_t length)
    {
        portENTER_CRITICAL(&airtimeLock);
        const bool allowed = airtime.allow(length, millis());
        portEXIT_CRITICAL(&airtimeLock);
        return allowed;
    }
}

// Every frame the station sends passes here (-Wl,--wrap in main/CMakeLists.txt). Over the limit it is refused like a
// full queue: TCP sends it again later.
extern "C" int __real_esp_wifi_internal_tx(wifi_interface_t interface, void *buffer, uint16_t length);
extern "C" int __wrap_esp_wifi_internal_tx(wifi_interface_t interface, void *buffer, uint16_t length)
{
    if (!booked(length)) return ESP_ERR_NO_MEM;
    return __real_esp_wifi_internal_tx(interface, buffer, length);
}

namespace board::radio
{
    bool applyWifiPolicy()
    {
        wifi_country_t country = {};
        std::memcpy(country.cc, TouchP4::WIFI_COUNTRY, 2);
        country.schan = TouchP4::WIFI_FIRST_CHANNEL;
        country.nchan = TouchP4::WIFI_CHANNEL_COUNT;
        country.max_tx_power = TouchP4::wifiMaxTxPower(ATTRACTAP_WIFI_MAX_TX_DBM) / 4;
        // Manual: the radio never adopts the country an access point announces (802.11d).
        country.policy = WIFI_COUNTRY_POLICY_MANUAL;
        country.wifi_5g_channel_mask = channelMask();
        const esp_err_t err = esp_wifi_set_country(&country);
        if (err != ESP_OK) logger.errorf("Setting the country failed: %s", esp_err_to_name(err));
        return err == ESP_OK;
    }

    bool applyWifiLimits()
    {
#if !ATTRACTAP_WIFI_11AX
        const esp_err_t protocolErr = esp_wifi_set_protocol(
            WIFI_IF_STA, WIFI_PROTOCOL_11B | WIFI_PROTOCOL_11G | WIFI_PROTOCOL_11N);
        if (protocolErr != ESP_OK) logger.errorf("Turning 802.11ax off failed: %s", esp_err_to_name(protocolErr));
#endif
        const esp_err_t err = esp_wifi_set_max_tx_power(TouchP4::wifiMaxTxPower(ATTRACTAP_WIFI_MAX_TX_DBM));
        if (err != ESP_OK) logger.errorf("Capping the transmit power failed: %s", esp_err_to_name(err));
        return err == ESP_OK;
    }
}

#endif
