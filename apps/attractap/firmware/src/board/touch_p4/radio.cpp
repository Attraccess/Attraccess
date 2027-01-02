#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "radio.hpp"

#include <atomic>
#include <cstring>

#include "esp_app_desc.h"
#include "esp_app_format.h"
#include "esp_hosted.h"
#include "esp_hosted_bt_host_stack.h"
#include "esp_hosted_misc.h"
#include "esp_hosted_ota.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"

#include "../../logger/logger.hpp"
#include "../../platform.hpp"
#include "../../../radio-c5/main/build_id.h"
#include "logic/c5_update.hpp"

// radio-c5/, built before the reader and embedded by main/CMakeLists.txt.
extern const uint8_t c5ImageStart[] asm("_binary_attractap_c5_bin_start");
extern const uint8_t c5ImageEnd[] asm("_binary_attractap_c5_bin_end");

namespace
{
    Logger logger("Radio");

    constexpr const char *NVS_NAMESPACE = "c5update";
    constexpr const char *NVS_KEY = "attempts";
    // The C5 accepts at most 1488 bytes per write.
    constexpr size_t OTA_CHUNK = 1400;

    std::atomic<board::radio::State> radioState{board::radio::State::Starting};
    std::function<void(bool)> updateNotice;
    char runningVersion[32] = {};

    TouchP4::C5Attempts loadAttempts()
    {
        TouchP4::C5Attempts attempts{};
        nvs_handle_t nvs;
        if (nvs_open(NVS_NAMESPACE, NVS_READONLY, &nvs) != ESP_OK) return attempts;
        size_t size = sizeof(attempts);
        if (nvs_get_blob(nvs, NVS_KEY, &attempts, &size) != ESP_OK || size != sizeof(attempts)) attempts = {};
        nvs_close(nvs);
        return attempts;
    }

    // nullptr clears the count.
    bool storeAttempts(const TouchP4::C5Attempts *attempts)
    {
        nvs_handle_t nvs;
        if (nvs_open(NVS_NAMESPACE, NVS_READWRITE, &nvs) != ESP_OK) return false;
        esp_err_t err = attempts ? nvs_set_blob(nvs, NVS_KEY, attempts, sizeof(*attempts)) : nvs_erase_key(nvs, NVS_KEY);
        if (err == ESP_ERR_NVS_NOT_FOUND) err = ESP_OK;
        if (err == ESP_OK) err = nvs_commit(nvs);
        nvs_close(nvs);
        return err == ESP_OK;
    }

    SemaphoreHandle_t buildReplied = nullptr;
    char buildReply[sizeof(runningVersion)] = {};

    void onBuildReply(uint32_t, const uint8_t *data, size_t length, void *)
    {
        const size_t copied = length < sizeof(buildReply) - 1 ? length : sizeof(buildReply) - 1;
        std::memcpy(buildReply, data, copied);
        buildReply[copied] = '\0';
        xSemaphoreGive(buildReplied);
    }

    // The C5's own build identity; false for an image that is not ours (it does not answer).
    bool askBuild()
    {
        buildReplied = xSemaphoreCreateBinary();
        if (!buildReplied) return false;
        if (esp_hosted_register_custom_callback(ATTRACTAP_C5_MSG_BUILD_REPLY, onBuildReply, nullptr) != ESP_OK)
            return false;
        const uint8_t request = 0;
        for (int attempt = 0; attempt < 3; attempt++)
        {
            if (esp_hosted_send_custom_data(ATTRACTAP_C5_MSG_BUILD_REQUEST, &request, sizeof(request)) == ESP_OK &&
                xSemaphoreTake(buildReplied, pdMS_TO_TICKS(2000)) == pdTRUE)
                return buildReply[0] != '\0';
        }
        return false;
    }

    // false: the link to the C5 did not come up.
    bool connect()
    {
        if (esp_hosted_init() != 0 || esp_hosted_connect_to_slave() != 0) return false;
        esp_hosted_coprocessor_fwver_t version = {};
        if (esp_hosted_get_coprocessor_fwversion(&version) != ESP_OK) return false;
        if (askBuild())
            strlcpy(runningVersion, buildReply, sizeof(runningVersion));
        else
            // Another image, such as a stock esp-hosted one: its release is all it can tell.
            snprintf(runningVersion, sizeof(runningVersion), "%u.%u.%u", static_cast<unsigned>(version.major1),
                     static_cast<unsigned>(version.minor1), static_cast<unsigned>(version.patch1));
        return true;
    }

    bool writeImage()
    {
        esp_err_t err = esp_hosted_slave_ota_begin();
        const size_t total = static_cast<size_t>(c5ImageEnd - c5ImageStart);
        static uint8_t chunk[OTA_CHUNK];
        for (size_t offset = 0; err == ESP_OK && offset < total; offset += OTA_CHUNK)
        {
            const size_t length = total - offset < OTA_CHUNK ? total - offset : OTA_CHUNK;
            std::memcpy(chunk, c5ImageStart + offset, length);
            err = esp_hosted_slave_ota_write(chunk, length);
        }
        if (err == ESP_OK) err = esp_hosted_slave_ota_end();
        if (err == ESP_OK) err = esp_hosted_slave_ota_activate();
        if (err != ESP_OK) logger.errorf("C5 update failed: %s", esp_err_to_name(err));
        return err == ESP_OK;
    }

    // The state to keep running with: a link that stopped answering must not be handed to Wi-Fi and Bluetooth,
    // whose calls would wait for it.
    board::radio::State usableState()
    {
        esp_hosted_coprocessor_fwver_t version = {};
        return esp_hosted_get_coprocessor_fwversion(&version) == ESP_OK ? board::radio::State::Ready
                                                                        : board::radio::State::Failed;
    }

    // Returns the state to continue with; a successful update restarts the reader, which resets the C5 and checks
    // its version again.
    board::radio::State bringUp()
    {
        const bool answered = connect();
        const TouchP4::C5Attempts attempts = loadAttempts();
        const char *embedded = board::radio::embeddedVersion();
        switch (TouchP4::decideC5Update(answered ? runningVersion : nullptr, embedded, attempts))
        {
        case TouchP4::C5Action::NoAnswer:
            logger.error("ESP32-C5 not answering (blank?): flash it once over its test points. Ethernet works.");
            return board::radio::State::Failed;
        case TouchP4::C5Action::UpToDate:
            logger.infof("ESP32-C5 runs %s", runningVersion);
            if (attempts.count > 0) storeAttempts(nullptr);
            return board::radio::State::Ready;
        case TouchP4::C5Action::GiveUp:
            logger.errorf("ESP32-C5 stays on %s: %u updates to %s failed", runningVersion,
                          static_cast<unsigned>(attempts.count), embedded);
            return usableState();
        case TouchP4::C5Action::Update:
            break;
        }

        const TouchP4::C5Attempts next = TouchP4::nextC5Attempt(embedded, attempts);
        // Without a stored count a failing update would repeat for ever.
        if (!storeAttempts(&next))
        {
            logger.error("Cannot store the C5 update attempt: not updating");
            return usableState();
        }
        logger.errorf("Updating the ESP32-C5 from %s to %s (attempt %u)", runningVersion, embedded,
                      static_cast<unsigned>(next.count));
        if (updateNotice) updateNotice(true);
        const bool written = writeImage();
        if (written || next.count < TouchP4::C5_MAX_ATTEMPTS)
        {
            delay(written ? 2000 : 5000);
            esp_restart();
        }
        if (updateNotice) updateNotice(false);
        return usableState();
    }

    void radioTask(void *)
    {
        radioState = bringUp();
        vTaskDelete(nullptr);
    }
}

namespace board::radio
{
    void start(std::function<void(bool)> updating)
    {
        updateNotice = std::move(updating);
        // Internal RAM stack: the task writes NVS.
        if (xTaskCreate(radioTask, "Radio", 6144, nullptr, 2, nullptr) != pdPASS)
        {
            logger.error("Could not start the radio task");
            radioState = State::Failed;
        }
    }

    State state() { return radioState; }
    const char *c5Version() { return runningVersion; }

    const char *embeddedVersion()
    {
        const auto *desc = reinterpret_cast<const esp_app_desc_t *>(
            c5ImageStart + sizeof(esp_image_header_t) + sizeof(esp_image_segment_header_t));
        return desc->version;
    }

    esp_err_t bluetoothUp()
    {
        if (state() != State::Ready) return ESP_ERR_INVALID_STATE;
        // ESP_HOSTED_BT_HOST_STACK_CONFIG_DEFAULT() leaves members out, which this build refuses.
        esp_hosted_bt_host_stack_cfg_t config = {};
        config.stack = ESP_HOSTED_BT_HOST_STACK_NIMBLE;
        config.bring_up_controller = true;
        config.controller_ready_timeout_ms = EH_BT_CTRL_DEFAULT_READY_TIMEOUT_MS;
        return esp_hosted_bt_host_stack_setup(&config);
    }

    void bluetoothDown()
    {
        const esp_err_t err = esp_hosted_bt_host_stack_teardown();
        if (err != ESP_OK) logger.errorf("Bluetooth teardown failed: %s", esp_err_to_name(err));
    }
}

#endif
