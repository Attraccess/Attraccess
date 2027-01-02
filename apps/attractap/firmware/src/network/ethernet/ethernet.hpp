#pragma once

#include "esp_eth.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "driver/spi_master.h"
#include "driver/gpio.h"
#include "../../state/state.hpp"
#include "../../logger/logger.hpp"
#include "../../settings/settings.hpp"

class Ethernet
{
public:
    enum EthernetState
    {
        ETHERNET_STATE_INIT,
        ETHERNET_STATE_CONNECTING,
        ETHERNET_STATE_CONNECTED_WAITING_FOR_IP,
        ETHERNET_STATE_CONNECTED,
        ETHERNET_STATE_DISCONNECTED,
        ETHERNET_STATE_CONNECT_FAILED
    };

    static void setup();
    static void loop();
    static esp_err_t initializeNetwork();

    static void deinit();

    // Link up and an IP address.
    static bool isConnected() { return _state == ETHERNET_STATE_CONNECTED; }

private:
    static esp_ip4_addr_t getIPAddress();

    static void eth_event_handler(void *arg, esp_event_base_t event_base, int32_t event_id, void *event_data);
    static void got_ip_event_handler(void *arg, esp_event_base_t event_base, int32_t event_id, void *event_data);
    static esp_err_t initSPI();
    static esp_err_t ethernet_init(esp_eth_handle_t *eth_handles, uint8_t *eth_port_cnt);
#ifdef ETH_RMII_EMAC
    static esp_err_t emac_init(esp_eth_handle_t *eth_handle);
#ifdef ATTRACTAP_BOARD_TOUCH_P4
    static esp_err_t installDriver(esp_eth_handle_t *eth_handle);
#endif
    // Stops the driver and frees it with its netif, glue, MAC and PHY, in the order the driver needs.
    static void emac_release();
#endif
    // W5500 on SPI (PIN_ETH_SPI_CS), or the internal EMAC (ETH_RMII_EMAC, BLE bridge).
#ifdef ATTRACTAP_BOARD_TOUCH_P4
    // The wifi assembly has no PHY: found out at the first driver install.
    static bool configured();
#else
    static constexpr bool configured()
    {
#ifdef ETH_RMII_EMAC
        return true;
#else
        return PIN_ETH_SPI_CS >= 0;
#endif
    }
#endif
    static esp_err_t w5500_read_version_register(spi_device_handle_t spi_device, uint8_t *version);
    static void cleanupPartialInit();

    static EthernetState _state;
    static void setState(EthernetState state);

    static esp_netif_t *eth_netif;
    static esp_eth_handle_t eth_handle;
    static esp_eth_netif_glue_handle_t eth_netif_glue;
    static spi_host_device_t spi_host;
    static spi_device_interface_config_t spi_devcfg;
    static bool spi_ready;
    static uint32_t retry_count;
    static uint32_t last_retry_time;
    static uint32_t dhcp_start_time;
    static bool initialization_in_progress;
    static const uint32_t MAX_RETRY_COUNT;
    static const uint32_t BASE_RETRY_DELAY_MS;
    static const uint32_t DHCP_TIMEOUT_MS;
    static Logger logger;
};
