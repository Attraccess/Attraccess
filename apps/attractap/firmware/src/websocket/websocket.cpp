#include "websocket.hpp"
#include <functional>
#include "../platform.hpp"
#include "esp_heap_caps.h"
#include "esp_system.h"
#include "../psram_task.hpp"
#include "../settings/kvstore.hpp"
#include "../network/wifi/wifi.hpp"
#include <cstdlib>
#include <cstring>
#include <string>

// Deliberate-reboot reason handed to the crash reporter across the SW reset (see
// api_diag.cpp). Lives in the same NVS namespace as the boot diagnostics record
// so the API layer can pick it up and attach it to the uploaded crash report.
#define BOOT_DIAG_NAMESPACE "bootdiag"
#define BOOT_DIAG_REBOOT_REASON_KEY "rebootreason"
#define BOOT_DIAG_OUTAGE_REBOOT_KEY "outagereboot"

void Websocket::setup()
{
    logger.info("Websocket setup");
    if (!ws_client_mutex)
    {
        ws_client_mutex = xSemaphoreCreateMutex();
    }
    if (!connect_lifecycle_mutex)
    {
        connect_lifecycle_mutex = xSemaphoreCreateMutex();
    }
    if (!network_quality_mutex)
    {
        network_quality_mutex = xSemaphoreCreateMutex();
        if (!network_quality_mutex)
        {
            logger.error("Websocket setup: network quality mutex allocation failed; quality event tracking disabled");
        }
    }
    if (!tx_queue)
    {
        tx_queue = xQueueCreate(TX_QUEUE_DEPTH, sizeof(TxMessage));
    }
    // Both run on PSRAM stacks (psram_task.hpp): ws_conn reads and writes NVS, neither maps flash.
    if (!tx_task && tx_queue && !createPsramTask(txTaskEntry, "ws_tx", TX_TASK_STACK, this, TX_TASK_PRIORITY, &tx_task))
    {
        tx_task = nullptr;
        logger.error("Websocket setup: could not start the tx task; messages are not sent");
    }
    if (!connect_task &&
        !createPsramTask(connectTaskEntry, "ws_conn", CONNECT_TASK_STACK, this, CONNECT_TASK_PRIORITY, &connect_task))
    {
        connect_task = nullptr;
        logger.error("Websocket setup: could not start the connect task; the reader cannot connect");
    }
    this->_certManager.begin();

    KVStore prefs;
    if (prefs.begin(BOOT_DIAG_NAMESPACE, true))
    {
        this->rebootedInOutage = prefs.getBool(BOOT_DIAG_OUTAGE_REBOOT_KEY, false);
        prefs.end();
    }
    this->connectWatchdog.setRebootedInOutage(this->rebootedInOutage);
    if (this->rebootedInOutage) ConnectionHelp::resumeOutage();
}

void Websocket::connectTaskEntry(void *arg)
{
    static_cast<Websocket *>(arg)->connectTaskLoop();
}

void Websocket::connectTaskLoop()
{
    while (true)
    {
        // Block until loop() requests a (re)connect; multiple requests coalesce.
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        this->connectWebSocket();
    }
}

void Websocket::requestConnect()
{
    if (connect_task)
    {
        xTaskNotifyGive(connect_task);
    }
}

void Websocket::lockWsClient()
{
    if (ws_client_mutex)
    {
        xSemaphoreTake(ws_client_mutex, portMAX_DELAY);
    }
}

void Websocket::unlockWsClient()
{
    if (ws_client_mutex)
    {
        xSemaphoreGive(ws_client_mutex);
    }
}

void Websocket::loop()
{
    uint32_t nowMs = millis();
    if (nowMs - this->lastHeapLogTime >= this->HEAP_LOG_INTERVAL_MS)
    {
        this->lastHeapLogTime = nowMs;
        this->logHeapStats();
    }

    if (!connectionAttemptsEnabled)
    {
        this->connectWatchdog.pause();
        return;
    }

    this->updateInfoFromAppState();
    this->publishConnectionStatus();
    this->publishNetworkQuality();

    if (!network_is_connected)
    {
        this->connectWatchdog.pause();
        return;
    }

    AttraccessApiConfig apiConfig = Settings::getAttraccessApiConfig();
    this->checkConnectWatchdog(apiConfig);
    bool apiConfigChanged = _lastApiConfig.hostname != apiConfig.hostname || _lastApiConfig.port != apiConfig.port || _lastApiConfig.useSSL != apiConfig.useSSL;
    if (apiConfigChanged)
    {
        requestConnect();
        return;
    }

    switch (_state)
    {
    case INIT:
        requestConnect();
        break;
    case CONNECTING:
        break;
    case CONNECTED:
        if (this->rebootedInOutage && this->attemptAnswered) this->setRebootedInOutage(false);
        sendPongProbe(nowMs);
        // The websocket task writes lastInboundFrameTime unlocked, possibly after the clock was read here.
        // A frame arriving in between carries a later time; as an unsigned difference that wrapped into
        // a timeout in the middle of a busy stream and interrupted firmware updates. Read it first and
        // compare signed, as publishNetworkQuality() does.
        const uint32_t lastInbound = this->lastInboundFrameTime;
        if ((int32_t)(millis() - lastInbound) > (int32_t)this->INBOUND_LIVENESS_TIMEOUT_MS)
        {
            logger.error("No inbound frames within liveness timeout, forcing reconnect");
            recordNetworkQualityEvent(this->livenessTimeoutEventTimes, this->livenessTimeoutEventNextIndex);
            setState(INIT);
        }
        break;
    }
}

void Websocket::forceReconnect(const char *reason)
{
    logger.errorf("Forcing websocket reconnect: %s", reason);
    setState(INIT); // loop() initiates a fresh connection from INIT
}

// Deliberate-reboot reason handed to the crash reporter across the SW reset (see
// api_diag.cpp). Lives in the same NVS namespace as the boot diagnostics record
// so the API layer can pick it up and attach it to the uploaded crash report.

void Websocket::setState(ConnectionState state)
{
    const bool wasConnected = this->_state == CONNECTED;
    if (wasConnected && state != CONNECTED)
    {
        // A PONG from the old socket must not time out after a new socket connects.
        clearPendingPongProbe();
    }
    _state = state;
    if (wasConnected != (state == CONNECTED))
    {
        _connectionId++;
        if (this->connectionCallback) this->connectionCallback(state == CONNECTED);
    }

    State::WebsocketPhase phase = State::WS_INIT;
    switch (state)
    {
    case CONNECTING:
        phase = State::WS_CONNECTING;
        break;
    case CONNECTED:
        phase = State::WS_CONNECTED;
        break;
    case INIT:
    default:
        phase = State::WS_INIT;
        break;
    }
    State::setWebsocketPhase(phase);

    State::setWebsocketState(state == CONNECTED, this->_lastApiConfig.hostname, this->_lastApiConfig.port, this->_lastApiConfig.useSSL);
}

void Websocket::setMessageCallbackRaw(std::function<void(const char *, size_t)> callback)
{
    this->messageCallbackRaw = callback;
}

void Websocket::setBinaryDataCallback(std::function<void(esp_websocket_event_data_t)> callback)
{
    this->binaryDataCallback = callback;
}

void Websocket::setRawBinaryCallback(std::function<bool(const uint8_t *, size_t)> callback)
{
    this->rawBinaryCallback = callback;
}

bool Websocket::sendQueueHasRoom(size_t reserve) const
{
    return tx_queue && uxQueueSpacesAvailable(tx_queue) > reserve;
}

void Websocket::setConnectionCallback(std::function<void(bool connected)> callback)
{
    this->connectionCallback = callback;
}

void Websocket::setSendSlotFreedCallback(std::function<void()> callback)
{
    this->sendSlotFreedCallback = callback;
}

void Websocket::setSubprotocol(const std::string &subprotocol)
{
    lockWsClient();
    this->_subprotocol = subprotocol;
    unlockWsClient();
    // A channel switch is not a failure: reconnect without waiting out the back-off.
    resetReconnectBackoff();
    this->lastReconnectAttemptTime = millis() - this->nextRetryDelayMs;
}

bool Websocket::sendBinary(const uint8_t *data, size_t length)
{
    return enqueueMessage(reinterpret_cast<const char *>(data), length, false, true);
}

void Websocket::enableConnectionAttempts()
{
    this->connectionAttemptsEnabled = true;
}

void Websocket::disableConnectionAttempts()
{
    this->connectionAttemptsEnabled = false;

    // Wait for any in-flight connect attempt on the ws_conn task to finish
    // before tearing the client down (it re-checks connectionAttemptsEnabled
    // under this mutex, so no new attempt can start).
    if (connect_lifecycle_mutex)
    {
        xSemaphoreTake(connect_lifecycle_mutex, portMAX_DELAY);
    }

    destroyClient();

    if (connect_lifecycle_mutex)
    {
        xSemaphoreGive(connect_lifecycle_mutex);
    }

    drainTxQueue();

    setState(INIT);
}

// Deliberate-reboot reason handed to the crash reporter across the SW reset (see
// api_diag.cpp). Lives in the same NVS namespace as the boot diagnostics record
// so the API layer can pick it up and attach it to the uploaded crash report.

// A failed (re)connect that gets this far means the websocket client could not be
// created/started at all -- almost always because the internal heap is too
// fragmented to allocate the client task's stack ("Error create websocket task" /
// ESP_FAIL from the IDF). That state does not heal on its own: every subsequent
// attempt fails the same way and the device sits forever on the connecting screen.
// Reboot after a few consecutive failures so the heap is defragmented and the
// device reconnects cleanly once the server is reachable again.
void Websocket::handleConnectFailure(const char *reason)
{
    this->consecutiveConnectFailures++;
    this->logger.errorf("Failed to start WebSocket client (%s); consecutive=%u heap_free=%u heap_largest=%u",
                        reason,
                        (unsigned)this->consecutiveConnectFailures,
                        (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL),
                        (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL));
    setState(INIT);

    if (this->consecutiveConnectFailures >= MAX_CONSECUTIVE_CONNECT_FAILURES)
    {
        this->logger.error("WebSocket client could not be started repeatedly (heap likely fragmented); rebooting to recover");

        // Record why we are rebooting so the next boot's crash report carries the
        // real cause instead of a bare "SW" reset reason. The API layer reads and
        // clears this key once the report is acknowledged (see api_diag.cpp).
        KVStore prefs;
        if (prefs.begin(BOOT_DIAG_NAMESPACE, false))
        {
            prefs.putString(BOOT_DIAG_REBOOT_REASON_KEY, "WEBSOCKET_RECONNECT_HEAP_EXHAUSTION");
            prefs.end();
        }

        delay(200);
        esp_restart();
    }
}

// Last line of defense against any connect-loop the device cannot escape on its
// own (wedged TLS stack, exhausted socket state, ...): if network and server
// config are present but no connection could be established for a whole
// watchdog period, reboot into a clean slate. Any answer from the server's side
// (an HTTP error, a certificate that does not verify) re-arms it: the network
// works, so a restart cannot help, and it would throw away the certificate search
// and the error on the screen. Only one restart per outage (ATT-2064).
void Websocket::checkConnectWatchdog(const AttraccessApiConfig &apiConfig)
{
    bool waitingForConnection = _state != CONNECTED && !apiConfig.hostname.empty() && apiConfig.port != 0;
    const uint32_t nowMs = millis();
    const bool answering = this->networkWorks && nowMs - this->networkWorksSeenMs < NETWORK_WORKS_FOR_MS;

    switch (this->connectWatchdog.poll(waitingForConnection, nowMs, answering))
    {
    case ConnectWatchdog::Action::None:
        return;
    case ConnectWatchdog::Action::RenewLink:
        if (Wifi::reassociate())
        {
            this->logger.warnf("No connection for %u ms; renewed the Wi-Fi association",
                               (unsigned)ConnectWatchdog::RENEW_LINK_AFTER_MS);
        }
        return;
    case ConnectWatchdog::Action::Reboot:
        break;
    }

    this->logger.errorf("No connection for %u ms despite network and config; rebooting to recover",
                        (unsigned)ConnectWatchdog::REBOOT_AFTER_MS);

    // Same mechanism as handleConnectFailure: leave the reboot cause for the
    // next boot's crash report (read and cleared by api_diag.cpp).
    KVStore prefs;
    if (prefs.begin(BOOT_DIAG_NAMESPACE, false))
    {
        prefs.putString(BOOT_DIAG_REBOOT_REASON_KEY, "WEBSOCKET_CONNECT_TIMEOUT");
        prefs.end();
    }
    this->setRebootedInOutage(true);

    delay(200);
    esp_restart();
}

void Websocket::setRebootedInOutage(bool rebooted)
{
    this->rebootedInOutage = rebooted;
    this->connectWatchdog.setRebootedInOutage(rebooted);
    KVStore prefs;
    if (!prefs.begin(BOOT_DIAG_NAMESPACE, false)) return;
    prefs.putBool(BOOT_DIAG_OUTAGE_REBOOT_KEY, rebooted);
    prefs.end();
}

void Websocket::resetCertificateTrust()
{
    this->_certManager.reset();
}

bool Websocket::shouldReconnect()
{
    return millis() - this->lastReconnectAttemptTime >= this->nextRetryDelayMs;
}

void Websocket::growReconnectBackoff()
{
    uint32_t next = this->reconnectBackoffMs * 2;
    this->reconnectBackoffMs = (next > this->RECONNECT_BACKOFF_MAX_MS) ? this->RECONNECT_BACKOFF_MAX_MS : next;
}

void Websocket::resetReconnectBackoff()
{
    this->reconnectBackoffMs = this->RECONNECT_BACKOFF_BASE_MS;
    this->nextRetryDelayMs = this->RECONNECT_BACKOFF_BASE_MS;
}

void Websocket::logHeapStats()
{
    // min = lowest free internal heap since boot (the budget the lab checks).
    this->logger.infof("Heap internal: free=%u largest=%u min=%u",
                       (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL),
                       (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL),
                       (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL));
    this->logger.infof("Heap PSRAM: free=%u largest=%u",
                       (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
                       (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM));
}

// Deliberate-reboot reason handed to the crash reporter across the SW reset (see
// api_diag.cpp). Lives in the same NVS namespace as the boot diagnostics record
// so the API layer can pick it up and attach it to the uploaded crash report.

bool Websocket::sendMessage(const std::string &message)
{
    // Messages carry tokens and card data; log the size only.
    this->logger.debugf("sendMessage: %u bytes", static_cast<unsigned>(message.length()));
    return enqueueMessage(message.c_str(), message.length());
}

bool Websocket::sendMessage(const char *message, size_t length)
{
    return enqueueMessage(message, length);
}

bool Websocket::sendHeartbeat(const char *message, size_t length)
{
    return enqueueMessage(message, length, true);
}

bool Websocket::enqueueMessage(const char *data, size_t length, bool isHeartbeat, bool isBinary)
{
    if (!tx_queue)
    {
        logger.error("enqueueMessage: tx_queue not initialized");
        return false;
    }

    char *copy = (char *)malloc(length);
    if (!copy)
    {
        logger.error("enqueueMessage: allocation failed");
        return false;
    }
    memcpy(copy, data, length);

    TxMessage msg{copy, length, isHeartbeat, isBinary};
    if (xQueueSend(tx_queue, &msg, 0) != pdTRUE)
    {
        logger.error("enqueueMessage: tx queue full, dropping message");
        recordNetworkQualityEvent(this->txQueueFullEventTimes, this->txQueueFullEventNextIndex);
        if (isHeartbeat)
        {
            recordNetworkQualityEvent(this->missedHeartbeatEventTimes, this->missedHeartbeatEventNextIndex);
        }
        free(copy);
        return false;
    }
    return true;
}

void Websocket::txTaskEntry(void *arg)
{
    static_cast<Websocket *>(arg)->txTaskLoop();
}

void Websocket::txTaskLoop()
{
    TxMessage msg;
    while (true)
    {
        if (xQueueReceive(tx_queue, &msg, portMAX_DELAY) != pdTRUE)
        {
            continue;
        }
        if (this->sendSlotFreedCallback)
        {
            this->sendSlotFreedCallback();
        }

        lockWsClient();
        if (!ws_client)
        {
            unlockWsClient();
            logger.error("ws tx: ws_client not initialized, dropping message");
            if (msg.isHeartbeat)
            {
                recordNetworkQualityEvent(this->missedHeartbeatEventTimes, this->missedHeartbeatEventNextIndex);
            }
            free(msg.data);
            continue;
        }
        int ret = msg.isBinary
                      ? esp_websocket_client_send_bin(ws_client, msg.data, static_cast<int>(msg.length), SEND_TIMEOUT_TICKS)
                      : esp_websocket_client_send_text(ws_client, msg.data, static_cast<int>(msg.length), SEND_TIMEOUT_TICKS);
        unlockWsClient();

        if (ret == -1)
        {
            logger.error("ws tx: send failed");
            recordNetworkQualityEvent(this->sendFailureEventTimes, this->sendFailureEventNextIndex);
            if (msg.isHeartbeat)
            {
                recordNetworkQualityEvent(this->missedHeartbeatEventTimes, this->missedHeartbeatEventNextIndex);
            }
        }
        free(msg.data);
    }
}

void Websocket::drainTxQueue()
{
    if (!tx_queue)
    {
        return;
    }
    TxMessage msg;
    while (xQueueReceive(tx_queue, &msg, 0) == pdTRUE)
    {
        free(msg.data);
    }
}
