// The radio chip runs esp-hosted, which starts itself from its component: the application adds NVS, the event loop
// and the answer to "which build is this" (the reader updates the chip when it is not its own, build_id.h).
#include <string.h>

#include "eh_cp_feat_peer_data.h"
#include "esp_app_desc.h"
#include "esp_event.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs_flash.h"

#include "build_id.h"

static TaskHandle_t reply_task;

// Not from the request's callback: that runs on the RPC task, which still has to answer the request itself.
static void reply(void *argument)
{
    const char *version = esp_app_get_description()->version;
    for (;;)
    {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        eh_cp_feat_peer_data_send(ATTRACTAP_C5_MSG_BUILD_REPLY, (const uint8_t *)version, strlen(version));
    }
}

static void on_build_request(uint32_t id, const uint8_t *data, size_t length, void *context)
{
    xTaskNotifyGive(reply_task);
}

void app_main(void)
{
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND)
    {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    ESP_ERROR_CHECK(xTaskCreate(reply, "build_id", 3072, NULL, 5, &reply_task) == pdPASS ? ESP_OK : ESP_ERR_NO_MEM);
    ESP_ERROR_CHECK(eh_cp_feat_peer_data_register_callback(ATTRACTAP_C5_MSG_BUILD_REQUEST, on_build_request, NULL));
}
