// ESP OTA firmware update state machine streaming image chunks over websocket
// FEATURE: firmware-ota

#include "ota_updater.hpp"
#include "ota_events.hpp"
#include "esp_app_format.h"
#include "../../platform.hpp"
#include <algorithm>
#include <string>

void OtaUpdater::begin(JsonObject firmwareMeta)
{
    std::string availableVersion = firmwareMeta["version"].as<std::string>();
    uint32_t offeredSize = firmwareMeta["totalSize"].is<uint32_t>() ? firmwareMeta["totalSize"].as<uint32_t>() : 0;
    // The connection this offer arrived on (flash preparation below takes seconds).
    const uint32_t connection = this->connectionId();

    if (this->ota.inProgress)
    {
        if (this->firmwareUpdateFailedTimeMs != 0)
        {
            return; // update already failed, reboot pending
        }
        // totalSize must match too: the binary can change under the same version
        // string (nightly rebuilds); splicing two different binaries would only
        // fail at esp_ota_end after transferring the whole rest of the image.
        if (availableVersion == this->ota.version && offeredSize == this->ota.totalSize)
        {
            if (connection == this->offerConnectionId)
            {
                // Offered again on the connection the transfer runs on: a request may be in flight.
                return;
            }
            // Server re-offered the same update after a websocket reconnect.
            // Chunk reads are stateless on the server, so resume at bytesWritten
            // instead of aborting and restarting the whole transfer from 0.
            // consecutiveChunkFailures is intentionally NOT reset here - only real
            // chunk data (onChunk) counts as progress, so reconnect cycles that
            // never deliver a byte still hit the abort backstop.
            this->logger.errorf("Resuming OTA update at %u/%u bytes", this->ota.bytesWritten, this->ota.totalSize);
            // The last request was not answered before its timeout or before the connection was lost: a slow link may
            // only manage smaller chunks. onChunk() grows them again when the link is fine.
            this->ota.chunkBytes = std::max(this->ota.chunkBytes / CHUNK_STEP, MIN_CHUNK_BYTES);
            this->ota.fastAnswers = 0;
            this->lastChunkRequestSendFailed = false;
            this->readyForNextFirmwareChunk = true;
            this->offerConnectionId = connection;
            return;
        }
        this->abortFirmwareUpdate("Different firmware offered mid-update");
        return;
    }

    this->logger.info("Starting OTA firmware update");

    // Set inProgress immediately to suppress heartbeats and avoid WebSocket send contention.
    // processIncomingMessage runs in the WebSocket task; the main loop runs in a different task.
    // Without this, sendHeartbeat could run concurrently and fail (esp_websocket_client_send_text
    // returns -1 when called from multiple tasks or during heavy receive processing).
    this->ota.inProgress = true;

    this->ota.totalSize = firmwareMeta["totalSize"].is<uint32_t>() ? firmwareMeta["totalSize"].as<uint32_t>() : 0;
    this->ota.bytesWritten = 0;

    if (this->ota.totalSize == 0)
    {
        this->logger.error("Invalid firmware meta (totalSize)");
        this->ota.inProgress = false;
        return;
    }

    this->ota.updatePartition = esp_ota_get_next_update_partition(NULL);
    if (!this->ota.updatePartition)
    {
        this->logger.error("OTA: no update partition found");
        this->ota.inProgress = false;
        return;
    }
    // Quiesce NFC before flash preparation or the first chunk request. The
    // metadata callback also owns the application's update-screen transition.
    if (!this->metaCallback || !this->metaCallback(availableVersion))
    {
        this->abortFirmwareUpdate("NFC RF shutdown failed");
        return;
    }
    // Erase while writing, not up front. Erasing before the transfer blocks the main task for as long as
    // the flash needs: 9.4 s for a 2.7 MB image over an earlier one, 9.8 s for the whole 6.25 MB
    // partition (OTA_SIZE_UNKNOWN), against a task watchdog of 10 s. A reader that restarted then began
    // the update over, and a restart in the middle of a card reader transaction could leave the I2C bus
    // held. Chunks arrive one after the other, so every write erases only the sectors it is about to
    // fill, which the loop's watchdog feed easily survives. The log line names how long this call takes.
    const uint32_t eraseStartedMs = millis();
    esp_err_t err = esp_ota_begin(this->ota.updatePartition, OTA_WITH_SEQUENTIAL_WRITES, &this->ota.otaHandle);
    this->logger.infof("Prepared the update partition in %u ms", (unsigned)(millis() - eraseStartedMs));
    if (err != ESP_OK)
    {
        this->abortFirmwareUpdate((std::string("esp_ota_begin failed: ") + esp_err_to_name(err)).c_str());
        return;
    }
    this->ota.lastReportedPercent = -1;
    this->ota.version = availableVersion;
    this->consecutiveChunkFailures = 0;
    this->lastChunkRequestSendFailed = false;

    this->ota.chunkBytes = MAX_CHUNK_BYTES;
    this->ota.fastAnswers = 0;
    this->ota.startedMs = millis();
    this->ota.flashMs = 0;

    this->updateFirmwareProgress(0);

    // Arms the response timeout: it also covers a connection lost before the first request.
    this->lastFirmwareChunkRequestTimeMs = millis();
    this->readyForNextFirmwareChunk = true;
    this->offerConnectionId = connection;
}

void OtaUpdater::tick()
{
    if (this->firmwareUpdateFailedTimeMs != 0)
    {
        if (millis() - this->firmwareUpdateFailedTimeMs > 3000)
        {
            esp_restart();
        }
        return;
    }

    // After a reconnect the server offers the update again and begin() resumes; until then nothing is requested
    // and the response timeout below runs.
    const bool onOfferConnection = this->connectionId() == this->offerConnectionId;
    if (this->readyForNextFirmwareChunk && onOfferConnection)
    {
        // consecutiveChunkFailures is NOT reset here: onChunk() already clears it
        // per fragment, and the resume-accepted path must keep counting so reconnect
        // cycles that never deliver a byte still hit the abort backstop.
        this->requestFirmwareChunk(this->ota.bytesWritten);
        return;
    }

    if (this->lastFirmwareChunkRequestTimeMs != 0)
    {
        const bool retrySend = this->lastChunkRequestSendFailed && onOfferConnection;
        const uint32_t waitMs = retrySend           ? this->FIRMWARE_CHUNK_SEND_RETRY_DELAY_MS
                                : onOfferConnection ? this->FIRMWARE_CHUNK_REQUEST_RESPONSE_TIMEOUT_MS
                                                    : this->REOFFER_TIMEOUT_MS;
        if (millis() - this->lastFirmwareChunkRequestTimeMs > waitMs)
        {
            if (this->consecutiveChunkFailures >= MAX_CONSECUTIVE_CHUNK_FAILURES)
            {
                this->abortFirmwareUpdate("Firmware chunk request timeout");
                return;
            }
            this->consecutiveChunkFailures++;
            if (retrySend)
            {
                // TX failed (queue full/alloc): re-request on the same socket
                this->logger.errorf("Firmware chunk send failed at offset %u, retry %u/%u",
                                    (unsigned)this->ota.bytesWritten,
                                    (unsigned)this->consecutiveChunkFailures,
                                    (unsigned)MAX_CONSECUTIVE_CHUNK_FAILURES);
                this->requestFirmwareChunk(this->ota.bytesWritten);
            }
            else
            {
                // Response timeout, or no new offer after a reconnect: force a fresh
                // socket so any stale in-flight response from the previous request
                // cannot arrive and be written out-of-sequence. begin() resumes from
                // bytesWritten after re-auth.
                this->logger.errorf("Firmware chunk timeout at offset %u, reconnecting (retry %u/%u)",
                                    (unsigned)this->ota.bytesWritten,
                                    (unsigned)this->consecutiveChunkFailures,
                                    (unsigned)MAX_CONSECUTIVE_CHUNK_FAILURES);
                this->lastFirmwareChunkRequestTimeMs = millis(); // give reconnect time to complete
                this->forceReconnect("OTA chunk timeout");
            }
        }
    }
}

void OtaUpdater::abortFirmwareUpdate(const char *reason)
{
    this->logger.error((std::string("OTA aborted: ") + reason).c_str());
    if (this->ota.otaHandle)
    {
        esp_ota_abort(this->ota.otaHandle);
    }

    if (this->errorCallback)
    {
        this->errorCallback(OTA_FAILED_EVENT, reason);
    }

    this->firmwareUpdateFailedTimeMs = millis();
}

void OtaUpdater::updateFirmwareProgress(int percent)
{
    if (this->progressCallback)
    {
        this->logger.debugf("calling firmware update progress handler %d", percent);
        this->progressCallback(percent);
    }
    else
    {
        this->logger.error("firmware update progress callback not set");
    }
}

void OtaUpdater::requestFirmwareChunk(uint32_t offset)
{
    this->readyForNextFirmwareChunk = false;
    const uint32_t remaining = (this->ota.totalSize > offset) ? (this->ota.totalSize - offset) : 0;
    if (remaining == 0)
    {
        return;
    }
    // The server may answer with less (older ones send at most 4096 bytes): the next request starts where the
    // answer ended, whatever its length.
    const uint32_t len = std::min(remaining, this->ota.chunkBytes);
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["offset"] = offset;
    payload["length"] = len;

    this->lastFirmwareChunkRequestTimeMs = millis();
    this->lastChunkRequestSendFailed = !this->send("FIRMWARE_REQUEST_CHUNK", payload);
    if (this->lastChunkRequestSendFailed)
    {
        // Request never left the device (tx queue full / alloc failure); tick()
        // retries after a short delay instead of waiting out the response timeout.
        this->logger.error("Failed to enqueue firmware chunk request, will retry");
    }
}

void OtaUpdater::onChunk(esp_websocket_event_data_t data)
{
    if (!this->ota.inProgress || this->firmwareUpdateFailedTimeMs != 0)
    {
        return; // unexpected, or requested before the update failed
    }

    const uint32_t answerMs = millis() - this->lastFirmwareChunkRequestTimeMs;

    // Fragment arrival is real progress: re-arm the response watchdog so a
    // slowly trickling chunk is never interrupted mid-delivery, and clear the
    // failure streak.
    this->lastFirmwareChunkRequestTimeMs = millis();
    this->consecutiveChunkFailures = 0;

    // The ESP websocket client may deliver a single server send across multiple callbacks
    // Use payload_len (total message size) and payload_offset (offset within message) to write contiguously
    const uint8_t *fragmentPtr = (const uint8_t *)data.data_ptr;
    const size_t fragmentLen = (size_t)data.data_len;
    const size_t messageTotal = (size_t)data.payload_len;     // entire WS message length
    const size_t messageOffset = (size_t)data.payload_offset; // offset within current WS message

    // First fragment of this binary message: validate image header if it's the first file bytes
    if (this->ota.bytesWritten == 0 && messageOffset == 0 && fragmentLen >= sizeof(esp_image_header_t))
    {
        const esp_image_header_t *hdr = (const esp_image_header_t *)fragmentPtr;
        if (hdr->magic != ESP_IMAGE_HEADER_MAGIC)
        {
            this->abortFirmwareUpdate("Invalid firmware image header magic");
            return;
        }
    }

    // Request the chunk after this one before the write, which takes a few hundred milliseconds for a full chunk.
    // At most one request is in flight: this one's answer has arrived.
    const uint32_t nextOffset = this->ota.bytesWritten + (uint32_t)fragmentLen;
    this->ota.fastAnswers = answerMs < FAST_CHUNK_MS ? this->ota.fastAnswers + 1 : 0;
    // Only at a multiple of the larger size, so that its chunks still match the erase blocks.
    if (this->ota.chunkBytes < MAX_CHUNK_BYTES && this->ota.fastAnswers >= FAST_ANSWERS_TO_GROW &&
        nextOffset % (this->ota.chunkBytes * CHUNK_STEP) == 0)
    {
        this->ota.chunkBytes *= CHUNK_STEP;
        this->ota.fastAnswers = 0;
    }
    bool requestedAhead = false;
    if (REQUEST_AHEAD && messageOffset == 0 && fragmentLen > 0 && fragmentLen == messageTotal &&
        nextOffset < this->ota.totalSize && this->connectionId() == this->offerConnectionId)
    {
        this->requestFirmwareChunk(nextOffset);
        requestedAhead = true;
    }

    // Write this fragment to OTA
    if (fragmentLen > 0)
    {
        const uint32_t writeStartedMs = millis();
        esp_err_t werr = esp_ota_write(this->ota.otaHandle, fragmentPtr, fragmentLen);
        this->ota.flashMs += millis() - writeStartedMs;
        if (werr != ESP_OK)
        {
            this->abortFirmwareUpdate((std::string("esp_ota_write failed: ") + esp_err_to_name(werr)).c_str());
            return;
        }
        this->ota.bytesWritten += (uint32_t)fragmentLen;
        this->currentChunkReceivedBytes += (uint32_t)fragmentLen;
    }

    if (this->ota.totalSize > 0)
    {
        int pct = (int)(((float)this->ota.bytesWritten / (float)this->ota.totalSize) * 100.0f);
        if (pct < 0)
            pct = 0;
        if (pct > 100)
            pct = 100;

        if (pct == 100 || this->ota.lastReportedPercent < 0 || pct - this->ota.lastReportedPercent >= 5)
        {
            this->ota.lastReportedPercent = pct;
            this->updateFirmwareProgress(pct);
        }
    }
    else
    {
        this->logger.error("For some reason, ota.totalsize is 0");
    }

    // When a full WS message (one requested chunk) is finished, request next chunk
    if (messageOffset + fragmentLen < messageTotal)
    {
        // still more fragments for this WS message; wait for next callback
        return;
    }
    // Full message completed
    this->currentChunkReceivedBytes = 0;
    this->currentChunkExpectedBytes = 0;

    if (this->ota.bytesWritten < this->ota.totalSize)
    {
        // A request that failed to send is retried by tick(), from bytesWritten: the same offset.
        this->readyForNextFirmwareChunk = !requestedAhead;
        return;
    }

    const uint32_t verifyStartedMs = millis();
    esp_err_t endErr = esp_ota_end(this->ota.otaHandle);
    if (endErr != ESP_OK)
    {
        this->abortFirmwareUpdate((std::string("esp_ota_end failed: ") + esp_err_to_name(endErr)).c_str());
        return;
    }
    esp_err_t setBootErr = esp_ota_set_boot_partition(this->ota.updatePartition);
    if (setBootErr != ESP_OK)
    {
        this->abortFirmwareUpdate((std::string("esp_ota_set_boot_partition failed: ") + esp_err_to_name(setBootErr)).c_str());
        return;
    }

    this->updateFirmwareProgress(100);
    this->logger.infof("OTA timing: %u bytes in %u ms, %u ms of it writing flash; verified in %u ms",
                       (unsigned)this->ota.totalSize, (unsigned)(verifyStartedMs - this->ota.startedMs),
                       (unsigned)this->ota.flashMs, (unsigned)(millis() - verifyStartedMs));
    this->logger.info("Firmware update complete, restarting...");
    delay(250);
    esp_restart();
}
