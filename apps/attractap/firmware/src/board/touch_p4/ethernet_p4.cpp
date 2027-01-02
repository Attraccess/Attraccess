// The Touch P4's Ethernet: the internal EMAC with an IP101 over RMII, clocked by the PHY. The wifi assembly has no
// PHY: the driver install fails then, once, and the reader goes on over Wi-Fi.
#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "../../network/ethernet/ethernet.hpp"

#include "driver/gpio.h"
#include "esp_eth_mac_esp.h"
#include "esp_eth_phy_ip101.h"

#include "../../platform.hpp"
#include "board.hpp"
#include "expander.hpp"

bool Ethernet::configured() { return !board::phyMissing(); }

esp_err_t Ethernet::emac_init(esp_eth_handle_t *handle)
{
    const esp_err_t ret = installDriver(handle);
    // Without the PHY's 50 MHz clock already the EMAC reset fails. No answer once: not there until the next start.
    if (ret != ESP_OK && !board::phyFound()) board::markPhyMissing();
    return ret;
}

esp_err_t Ethernet::installDriver(esp_eth_handle_t *handle)
{
    logger.info("Initializing internal EMAC (RMII, IP101)");

    // Rule 4: the PHY leaves reset with its supply, before its configuration pins are settled. Pulse it here.
    // A dead expander leaves the reset line pulled up, so the PHY may still answer: try the driver either way.
    if (board::expander::set(board::EXP_ETH_RST_N, false))
    {
        delay(10);
        board::expander::set(board::EXP_ETH_RST_N, true);
        delay(20);
    }
    else
        logger.error("IO expander not answering: PHY not reset");

    eth_esp32_emac_config_t emac_config = ETH_ESP32_EMAC_DEFAULT_CONFIG();
    emac_config.smi_gpio.mdc_num = PIN_ETH_MDC;
    emac_config.smi_gpio.mdio_num = PIN_ETH_MDIO;
    emac_config.clock_config.rmii.clock_mode = EMAC_CLK_EXT_IN;
    emac_config.clock_config.rmii.clock_gpio = PIN_ETH_REF_CLK;
    emac_config.emac_dataif_gpio.rmii.tx_en_num = PIN_ETH_TX_EN;
    emac_config.emac_dataif_gpio.rmii.txd0_num = PIN_ETH_TXD0;
    emac_config.emac_dataif_gpio.rmii.txd1_num = PIN_ETH_TXD1;
    emac_config.emac_dataif_gpio.rmii.crs_dv_num = PIN_ETH_CRS_DV;
    emac_config.emac_dataif_gpio.rmii.rxd0_num = PIN_ETH_RXD0;
    emac_config.emac_dataif_gpio.rmii.rxd1_num = PIN_ETH_RXD1;
    eth_mac_config_t mac_config = ETH_MAC_DEFAULT_CONFIG();
    esp_eth_mac_t *mac = esp_eth_mac_new_esp32(&emac_config, &mac_config);
    if (mac == nullptr)
    {
        logger.error("Failed to create EMAC");
        return ESP_FAIL;
    }

    eth_phy_config_t phy_config = ETH_PHY_DEFAULT_CONFIG();
    phy_config.phy_addr = ETH_PHY_ADDR;
    phy_config.reset_gpio_num = -1;
    esp_eth_phy_t *phy = esp_eth_phy_new_ip101(&phy_config);
    if (phy == nullptr)
    {
        mac->del(mac);
        logger.error("Failed to create PHY");
        return ESP_FAIL;
    }

    esp_eth_config_t eth_config = ETH_DEFAULT_CONFIG(mac, phy);
    const esp_err_t ret = esp_eth_driver_install(&eth_config, handle);
    if (ret != ESP_OK)
    {
        phy->del(phy);
        mac->del(mac);
        return ret;
    }
    board::markPhyFound();
    // Rule 8: no series resistors on the transmit lines.
    for (int pin : {PIN_ETH_TX_EN, PIN_ETH_TXD0, PIN_ETH_TXD1})
        gpio_set_drive_capability(static_cast<gpio_num_t>(pin), GPIO_DRIVE_CAP_2);
    return ESP_OK;
}

#endif
