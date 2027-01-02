#pragma once

#include <atomic>
#include <mutex>
#include <optional>
#include <string>
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "esp_websocket_client.h"
#include "../settings/settings.hpp"
#include <functional>
#include "../state/state.hpp"
#include "../connection_help/attempt.hpp"
#include "../connection_help/connection_help.hpp"
#include "../logger/logger.hpp"
#include "certManager/AdaptiveCertManager.hpp"
#include "../api/reader_transport.hpp"
#include "connect_watchdog.hpp"

class Websocket : public IReaderTransport
{
public:
    Websocket() : logger("Websocket") {}

    enum ConnectionState
    {
        INIT,
        CONNECTING,
        CONNECTED,
    };
    void setup() override;
    void loop() override;
    bool sendMessage(const std::string &message);
    bool sendMessage(const char *message, size_t length) override;
    bool sendHeartbeat(const char *message, size_t length) override;
    void setMessageCallbackRaw(std::function<void(const char *, size_t)> callback) override;
    void setBinaryDataCallback(std::function<void(esp_websocket_event_data_t)> callback) override;

    void enableConnectionAttempts() override;
    void disableConnectionAttempts() override;

    // Tear down the current connection and reconnect (same mechanism as the
    // inbound-liveness watchdog). Must be called from the main-loop task.
    void forceReconnect(const char *reason) override;
    uint32_t connectionId() const override { return _connectionId.load(); }

    // Clear the locked TLS certificate decision so the next connect sweeps the
    // full CA list again (device settings "reset certificate" button).
    void resetCertificateTrust() override;

    // The user asks for an attempt right now: no back-off, and a fresh certificate search when the certificate was
    // the problem.
    void retryNow() override;
    void attemptNow() override { attemptRequested = true; }

    // Secure reader link (src/api/security/reader_link): subprotocol, binary frames, open/close.
    void setSubprotocol(const std::string &subprotocol) override;
    bool sendBinary(const uint8_t *data, size_t length) override;
    void setRawBinaryCallback(std::function<bool(const uint8_t *, size_t)> callback) override;
    void setConnectionCallback(std::function<void(bool connected)> callback) override;
    void setSendSlotFreedCallback(std::function<void()> callback) override;
    bool sendQueueHasRoom(size_t reserve) const override;

private:
    friend struct WebsocketPongProbeTest;
    friend struct WebsocketNetworkQualityTest;
    std::function<void(const char *, size_t)> messageCallbackRaw;
    std::function<void(esp_websocket_event_data_t)> binaryDataCallback;
    std::function<bool(const uint8_t *, size_t)> rawBinaryCallback;
    std::function<void(bool)> connectionCallback;
    std::function<void()> sendSlotFreedCallback;
    // Requested subprotocol (guarded by ws_client_mutex) and the one the current client uses.
    std::string _subprotocol;
    std::string _clientSubprotocol;

    AdaptiveCertManager _certManager;

    std::atomic<bool> connectionAttemptsEnabled{true};
    // disableConnectionAttempts() asks the connect task to destroy the client.
    std::atomic<bool> teardownRequested{false};
    // The client belongs to an attempt that is over: what it still reports does not count.
    std::atomic<bool> clientRetired{false};

    void updateInfoFromAppState();
    void publishConnectionStatus();
    void publishNetworkQuality();
    void sendPongProbe(uint32_t nowMs);
    void clearPendingPongProbe();
    void recordNetworkQualityEvent(uint32_t *events, uint8_t &nextIndex);
    void recordPongRtt(uint32_t rttMs, uint32_t nowMs);
    uint8_t countRecentNetworkQualityEvents(const uint32_t *events, size_t eventSlots, uint32_t nowMs) const;
    uint32_t averageRecentPongRtt(uint32_t nowMs) const;
    int32_t recentPongRttTrend(uint32_t nowMs) const;
    void connectWebSocket();
    std::mutex clientStartMutex;
    esp_err_t startClient(esp_websocket_client_handle_t client);
    void destroyClient();
    void beginAttempt();

    // Failed attempts (failed_attempt.cpp). The WebSocket task notes one, the connect task judges it.
    void noteAttemptError(const esp_websocket_event_data_t *data);
    void noteFailedAttempt(const esp_websocket_event_data_t *data);
    void noteLostConnection();
    void noteInboundFrame(uint8_t opcode);
    void judgeFailedAttempt();
    void applyRetryRequest();
    void applyAddressChange();
    // The address the back-off belongs to.
    std::string backoffAddress;
    std::mutex failedAttemptMutex;
    std::optional<connection_help::Attempt> failedAttempt;
    // This attempt: the client reported "connected", and the server really spoke WebSocket.
    std::atomic<bool> attemptOpened{false};
    std::atomic<bool> attemptAnswered{false};
    esp_websocket_error_codes_t attemptError = {};
    std::atomic<bool> retryRequested{false};
    std::atomic<bool> attemptRequested{false};
    std::atomic<bool> certificateSearching{false};
    // The last attempt reached something that answered, and when that was.
    std::atomic<bool> networkWorks{false};
    std::atomic<uint32_t> networkWorksSeenMs{0};
    bool shouldReconnect();
    uint32_t lastReconnectAttemptTime = 0;

    // (Re)connects run on a dedicated low-priority task (ATT-554 item 7):
    // esp_websocket_client_stop()/start() block for up to the network timeout,
    // which used to stall the UI-driving main loop on every reconnect attempt.
    // loop() only signals the task via a task notification (coalescing).
    // The stack is in PSRAM; nothing on this task may map flash (OTA, esp_partition_mmap, reads of
    // an encrypted partition): ESP-IDF asserts on a PSRAM stack while it remaps.
#ifdef ATTRACTAP_BLE_BRIDGE
    // QA (ATT-1315) measured 1.9 KB in use on the bridge, across network switches: the high-water mark plus 2 KB.
    static constexpr uint32_t CONNECT_TASK_STACK = 4096;
#else
    static constexpr uint32_t CONNECT_TASK_STACK = 8192;
#endif
    static constexpr UBaseType_t CONNECT_TASK_PRIORITY = 2;
    TaskHandle_t connect_task = nullptr;
    static void connectTaskEntry(void *arg);
    void connectTaskLoop();
    void requestConnect();

    // Between two certificates of a search: 20 of them, with a TLS handshake each, take about two minutes.
    const uint32_t CERT_SEARCH_PAUSE_MS = 1500;
    const uint32_t RECONNECT_BACKOFF_BASE_MS = 10000;
    const uint32_t RECONNECT_BACKOFF_MAX_MS = 60000;
    uint32_t reconnectBackoffMs = 10000;
    uint32_t nextRetryDelayMs = 10000;
    void growReconnectBackoff();
    void resetReconnectBackoff();

    uint32_t lastHeapLogTime = 0;
    const uint32_t HEAP_LOG_INTERVAL_MS = 30000;
    void logHeapStats();

    // Recovery from a fragmented internal heap: once esp_websocket_client_start()
    // can no longer carve out a contiguous block for its ~10 KB task stack it logs
    // "Error create websocket task" and returns ESP_FAIL on every attempt, leaving
    // the device permanently stuck on the connecting screen even after the server
    // returns. Repeated stop/start cycles during an outage are what fragments the
    // heap in the first place, and a reboot is the only reliable way to defragment
    // it. We count consecutive start failures (which only happen when the client
    // truly cannot be created, never during a normal refused connection) and reboot
    // once the threshold is hit to force a clean reconnect.
    uint8_t consecutiveConnectFailures = 0;
    static constexpr uint8_t MAX_CONSECUTIVE_CONNECT_FAILURES = 5;
    void handleConnectFailure(const char *reason);

    // Renews the Wi-Fi association, then reboots, when no connection could be
    // established even though network and server config are present (ATT-714, ATT-1366).
    ConnectWatchdog connectWatchdog;
    // An answer older than this no longer proves that the network works: the attempts themselves hang.
    static constexpr uint32_t NETWORK_WORKS_FOR_MS = 180000;
    // The watchdog restarted the reader in this outage (kept in NVS until a connection comes up).
    bool rebootedInOutage = false;
    void setRebootedInOutage(bool rebooted);
    void checkConnectWatchdog(const AttraccessApiConfig &apiConfig);

    uint32_t lastInboundFrameTime = 0;
    const uint32_t INBOUND_DEGRADED_AFTER_MS = 12000;
    const uint32_t INBOUND_LIVENESS_TIMEOUT_MS = 20000;
    const uint32_t QUALITY_EVENT_WINDOW_MS = 60000;
    static constexpr size_t QUALITY_EVENT_SLOTS = 8;
    static constexpr size_t PONG_PROBE_EVENT_SLOTS = (60000 / 5000) + 1;
    // Event rings are written by the main loop, websocket callback, and TX task.
    SemaphoreHandle_t network_quality_mutex = nullptr;
    uint32_t reconnectEventTimes[QUALITY_EVENT_SLOTS] = {};
    uint32_t txQueueFullEventTimes[QUALITY_EVENT_SLOTS] = {};
    uint32_t sendFailureEventTimes[QUALITY_EVENT_SLOTS] = {};
    uint32_t livenessTimeoutEventTimes[QUALITY_EVENT_SLOTS] = {};
    uint32_t pongTimeoutEventTimes[QUALITY_EVENT_SLOTS] = {};
    uint32_t pongProbeSentEventTimes[PONG_PROBE_EVENT_SLOTS] = {};
    uint32_t pongProbeResponseEventTimes[PONG_PROBE_EVENT_SLOTS] = {};
    uint32_t missedHeartbeatEventTimes[QUALITY_EVENT_SLOTS] = {};
    uint32_t pongRttSampleTimes[QUALITY_EVENT_SLOTS] = {};
    uint32_t pongRttSamples[QUALITY_EVENT_SLOTS] = {};
    uint8_t reconnectEventNextIndex = 0;
    uint8_t txQueueFullEventNextIndex = 0;
    uint8_t sendFailureEventNextIndex = 0;
    uint8_t livenessTimeoutEventNextIndex = 0;
    uint8_t pongTimeoutEventNextIndex = 0;
    uint8_t pongProbeSentEventNextIndex = 0;
    uint8_t pongProbeResponseEventNextIndex = 0;
    uint8_t missedHeartbeatEventNextIndex = 0;
    uint8_t pongRttSampleNextIndex = 0;
    uint32_t lastPongRttMs = 0;
    // Stays set across reconnects: stale samples still age out of the averages.
    bool hasPongRttSample = false;
    uint32_t lastPongProbeTime = 0;
    uint32_t pendingPongProbeTime = 0;
    uint32_t pendingPongProbeToken = 0;
    const uint32_t PONG_PROBE_INTERVAL_MS = 5000;
    const uint32_t PONG_PROBE_TIMEOUT_MS = 10000;
    const uint32_t PONG_RTT_DEGRADED_AFTER_MS = 1000;
    static constexpr uint8_t PONG_PROBE_LOSS_DEGRADED_PERCENT = 30;
    const int PINGPONG_TIMEOUT_SEC = 10;

    bool network_is_connected = false;

    AttraccessApiConfig _lastApiConfig;
    int _clientCertIndex = -1;

    ConnectionState _state = INIT;
    std::atomic<uint32_t> _connectionId{0};
    void setState(ConnectionState state);

    esp_websocket_client_handle_t ws_client = nullptr;
    SemaphoreHandle_t ws_client_mutex = nullptr;
    void lockWsClient();
    void unlockWsClient();

    // Dedicated TX path: all sends are copied onto a queue and drained by a single
    // task so neither the main loopTask nor the WebSocket event task ever blocks on
    // the (up to 5s) socket send under a congested link, and sends never overlap.
    struct TxMessage
    {
        char *data;
        size_t length;
        bool isHeartbeat;
        bool isBinary;
    };
    static constexpr size_t TX_QUEUE_DEPTH = 8;
    // In PSRAM, like CONNECT_TASK_STACK.
    static constexpr uint32_t TX_TASK_STACK = 4096;
    // Below the LVGL render task (prio 4): the tx task must not preempt UI
    // refresh (docs/en/developer/attractap-firmware-performance.md quick win Q3). Was 5 (above render).
    static constexpr UBaseType_t TX_TASK_PRIORITY = 3;
    const TickType_t SEND_TIMEOUT_TICKS = pdMS_TO_TICKS(5000);
    QueueHandle_t tx_queue = nullptr;
    TaskHandle_t tx_task = nullptr;
    static void txTaskEntry(void *arg);
    void txTaskLoop();
    bool enqueueMessage(const char *data, size_t length, bool isHeartbeat = false, bool isBinary = false);
    void drainTxQueue();

    static void websocket_event_handler(void *handler_args, esp_event_base_t base, int32_t event_id, void *event_data);
    void processWebSocketEvent(esp_event_base_t base, int32_t event_id, void *event_data);

    Logger logger;
};
