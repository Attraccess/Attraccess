// ESP OTA firmware update state machine streaming image chunks over websocket
// FEATURE: firmware-ota

#pragma once

#include <atomic>
#include <string>

#include <ArduinoJson.h>
#include <functional>
#include "esp_websocket_client.h"
#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "../../logger/logger.hpp"
#ifdef ESP_PLATFORM
#include "sdkconfig.h"
#endif

class OtaUpdater
{
public:
    OtaUpdater(Logger &logger,
               std::function<bool(const char *, JsonObject)> send,
               std::function<void(const char *)> forceReconnect,
               std::function<uint32_t()> connectionId,
               std::function<void(int)> &progressCallback,
               std::function<bool(std::string)> &metaCallback,
               std::function<void(const char *, const char *)> &errorCallback)
        : logger(logger), send(send), forceReconnect(forceReconnect), connectionId(connectionId), progressCallback(progressCallback), metaCallback(metaCallback), errorCallback(errorCallback) {}

    void begin(JsonObject firmwareMeta);
    void onChunk(esp_websocket_event_data_t data);
    void tick();
    bool inProgress() const { return this->ota.inProgress; }

#if defined(ESP_PLATFORM) && !defined(CONFIG_SPIRAM)
    // No PSRAM (the BLE bridge): a chunk and its copies come from the internal RAM that Wi-Fi and TLS share.
    static constexpr uint32_t MAX_CHUNK_BYTES = 4096;
    static constexpr bool REQUEST_AHEAD = false;
#else
    // One flash erase block: esp_ota_write() then erases the block in one go instead of 16 sectors one by one,
    // which takes several times as long. Also the largest message of the session (SessionFraming).
    static constexpr uint32_t MAX_CHUNK_BYTES = 64 * 1024;
    // The next chunk downloads while the current one is written.
    static constexpr bool REQUEST_AHEAD = true;
#endif
    // Chunks shrink to this on a link too slow to deliver larger ones in time. Older servers never send more.
    static constexpr uint32_t MIN_CHUNK_BYTES = 4096;
    // Each resume shrinks the chunks by this factor, FAST_ANSWERS_TO_GROW answers in a row faster than FAST_CHUNK_MS
    // grow them again. One that much larger then still arrives well within the response timeout. A single answer is
    // not enough: where only small chunks get through at all, each larger try costs a reconnect.
    static constexpr uint32_t CHUNK_STEP = 4;
    static constexpr uint32_t FAST_CHUNK_MS = 1500;
    static constexpr uint32_t FAST_ANSWERS_TO_GROW = 16;

private:
    struct OtaState
    {
        bool inProgress = false;
        uint32_t totalSize = 0;
        esp_ota_handle_t otaHandle = 0;
        const esp_partition_t *updatePartition = nullptr;
        int lastReportedPercent = -1;
        uint32_t bytesWritten = 0;
        uint32_t chunkBytes = MAX_CHUNK_BYTES;
        uint32_t fastAnswers = 0;
        uint32_t startedMs = 0;
        uint32_t flashMs = 0;
        std::string version;
    } ota;

    Logger &logger;
    std::function<bool(const char *, JsonObject)> send;
    std::function<void(const char *)> forceReconnect;
    // IReaderTransport::connectionId()
    std::function<uint32_t()> connectionId;
    std::function<void(int)> &progressCallback;
    std::function<bool(std::string)> &metaCallback;
    std::function<void(const char *, const char *)> &errorCallback;

    // The connection the server offered the update on; chunks are requested on this one only. A chunk answer
    // carries no offset, so two requests for one chunk on the same connection get it written twice. After a
    // reconnect nothing is requested until the server offers the update again. begin() (websocket task) writes
    // it last, tick() (main loop) reads it first.
    std::atomic<uint32_t> offerConnectionId{0};
    bool readyForNextFirmwareChunk = false;
    uint32_t lastFirmwareChunkRequestTimeMs = 0;
    const uint32_t FIRMWARE_CHUNK_REQUEST_RESPONSE_TIMEOUT_MS = 10000;
    // After a lost connection: time for the websocket to reconnect (it waits 10 s before its first attempt,
    // RECONNECT_BACKOFF_BASE_MS) and for the server to offer the update again. With the response timeout above,
    // this dropped every new connection right after it opened, until the update gave up.
    const uint32_t REOFFER_TIMEOUT_MS = 45000;
    // Fast retry when the request never left the device (tx queue full / alloc failure)
    const uint32_t FIRMWARE_CHUNK_SEND_RETRY_DELAY_MS = 1000;
    // A lost chunk is re-requested at the current offset (server chunk reads are
    // stateless); abort + reboot only after this many consecutive failures.
    static constexpr uint8_t MAX_CONSECUTIVE_CHUNK_FAILURES = 5;
    uint8_t consecutiveChunkFailures = 0;
    bool lastChunkRequestSendFailed = false;
    uint32_t firmwareUpdateFailedTimeMs = 0;
    uint32_t currentChunkExpectedBytes = 0;
    uint32_t currentChunkReceivedBytes = 0;

    void requestFirmwareChunk(uint32_t offset);
    void abortFirmwareUpdate(const char *reason);
    void updateFirmwareProgress(int percent);
};
