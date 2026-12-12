// API core spine: lifecycle, websocket message dispatch, and outbound messaging
// FEATURE: api-core

#include "api.hpp"
#include "diagnostics/crash-report.hpp"
#include "../state/language.hpp"
#include <functional>
#include "../utils.hpp"
#include "../platform.hpp"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <cstring>
#include <memory>
#include <string>

void API::updateSateInfo()
{
    auto websocketState = State::getWebsocketState();
    auto networkState = State::getNetworkState();
    auto apiState = State::getApiState();

    this->loopIsEnabled = websocketState.connected && (networkState.wifi_connected || networkState.ethernet_connected);

    if (!this->loopIsEnabled)
    {
        this->crashUploader.onDisconnected();
    }

    // BLE sessions belong to the authenticated connection: a closed socket or a channel switch (pairing, secure
    // link: both drop the API state) ends them and disconnects the peripheral.
    const bool bleLinkUp = this->loopIsEnabled && apiState.authenticated;
    if (this->bleLinkUp && !bleLinkUp) this->bleProxy.linkLost();
    this->bleLinkUp = bleLinkUp;

    if (!this->loopIsEnabled && apiState.authenticated)
    {
        // Offline the init screen shows; no plugin content may linger or start anything.
        this->clearUiSlots();
        this->setCardSessionId(nullptr);
        if (this->uiStepCancelCallback) this->uiStepCancelCallback("");
        State::setApiState(false, "");
    }
}

void API::setup()
{
    // A freed send slot wakes the BLE proxy at once when it waits for room (bulk transfers), never otherwise. Set
    // before setup() starts the send task, which reads it unguarded; it does nothing until the proxy is set up.
    this->transport.setSendSlotFreedCallback([this]() { this->bleProxy.sendSlotFreed(); });
    this->transport.setup();
    this->transport.setMessageCallbackRaw([this](const char *buf, size_t len)
                                          { this->processIncomingMessage(buf, len); });
    BleProxy::Hooks bleHooks;
    // Answers keep two queue slots free, notifications four: heartbeats and UI traffic always fit.
    bleHooks.send = [this](const char *message, size_t length)
    {
        return this->transport.sendQueueHasRoom(IReaderTransport::BULK_ANSWER_RESERVE) &&
               this->transport.sendMessage(message, length);
    };
    bleHooks.canSendNotification = [this]()
    { return this->transport.sendQueueHasRoom(IReaderTransport::BULK_NOTIFICATION_RESERVE); };
    bleHooks.otaActive = [this]() { return this->firmware.inProgress(); };
    this->bleProxy.setup(std::move(bleHooks));
#ifdef ESP_PLATFORM
    this->transport.setBinaryDataCallback([this](esp_websocket_event_data_t data)
                                          { this->firmware.onChunk(data); });
#endif
}
void API::setFirmwareUpdateProgressCallback(std::function<void(int)> callback)
{
    this->firmwareUpdateProgressCallback = callback;
}

void API::setFirmwareUpdateMetaCallback(std::function<bool(std::string availableVersion)> callback)
{
    this->firmwareUpdateMetaCallback = callback;
}

#ifdef ATTRACTAP_UI_SELFTEST
void API::testInject(const char *json, size_t len)
{
    std::lock_guard<std::mutex> guard(testInjectMutex);
    testInjectQueue.emplace_back(json, len);
}
#endif

void API::loop()
{
    this->transport.loop();
#ifdef ATTRACTAP_UI_SELFTEST
    for (;;)
    {
        std::string next;
        {
            std::lock_guard<std::mutex> guard(testInjectMutex);
            if (testInjectQueue.empty()) break;
            next = std::move(testInjectQueue.front());
            testInjectQueue.pop_front();
        }
        this->processIncomingMessage(next.c_str(), next.size());
    }
#endif
    DeferredUiAck ack;
    UiRenderReport report;
    const int due = this->takeDueUiReply(ack, report);
    if (due == 1) this->sendAck(ack.type, ack.messageId, false);
    else if (due == 2) this->sendUiRenderReport(report);
    this->updateSateInfo();

    // Only send heartbeat when connection is usable
    if (this->loopIsEnabled)
    {
        this->sendHeartbeat();
        this->crashUploader.tick(millis());
        if (this->firmwareInfoPending && static_cast<int32_t>(millis() - this->firmwareInfoRetryAt) >= 0 &&
            State::getApiState().authenticated)
            this->sendFirmwareInfo();
    }

    this->firmware.tick();
}

void API::setErrorCallback(std::function<void(const char *eventType, const char *code)> callback)
{
    this->errorCallback = callback;
}

void API::setActionResultCallback(std::function<void(const ActionResult &)> callback)
{
    this->actionResultCallback = callback;
}

void API::setInsufficientBalanceCallback(std::function<void(bool sumUpEnabled)> callback)
{
    this->insufficientBalanceCallback = callback;
}

void API::sendAck(const char *type, uint32_t messageId, bool paced)
{
    if (paced && strncmp(type, "UI_", 3) == 0 && this->deferUiReply(type, messageId, nullptr)) return;
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    // UI_* acks echo the server's messageId so it can match them per contribution.
    this->sendMessage(("ACK_" + std::string(type)).c_str(), payload, messageId);
}

void API::sendMessage(const char *type)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    this->sendMessage(type, payload);
}

bool API::sendMessage(const char *type, JsonObject payload, uint32_t messageId)
{
    JsonDocument event;
    event["event"] = "EVENT";
    event["data"]["type"] = type;
    if (messageId != 0) event["data"]["messageId"] = messageId;

    // Create a copy of the payload in the destination document
    JsonObject eventPayload = event["data"]["payload"].to<JsonObject>();
    for (JsonPair p : payload)
    {
        eventPayload[p.key()] = p.value();
    }

    const size_t requiredBytes = measureJson(event) + 1; // include terminator
    if (requiredBytes <= JSON_OUTBUF_SMALL)
    {
        char json[JSON_OUTBUF_SMALL];
        size_t n = serializeJson(event, json, sizeof(json));
        if (n == 0)
        {
            this->logger.error("Failed to serialize event to buffer (small)");
            return false;
        }
        this->logSendingEvent(type);
        return this->transport.sendMessage(json, n);
    }

    std::unique_ptr<char[]> json(new (std::nothrow) char[requiredBytes]);
    if (!json)
    {
        this->logger.error("Failed to allocate buffer for outgoing event");
        return false;
    }
    size_t n = serializeJson(event, json.get(), requiredBytes);
    if (n == 0)
    {
        this->logger.error("Failed to serialize event to dynamically allocated buffer");
        return false;
    }
    this->logSendingEvent(type);
    return this->transport.sendMessage(json.get(), n);
}

void API::logSendingEvent(const char *type)
{
    // A tap relays 6 to 32 card answers; an INFO line each would hold up the main loop on the
    // USB serial in the middle of the card conversation.
    if (strcmp(type, "CARD_APDU_RESPONSE") == 0)
    {
        this->logger.debugf("Sending reader event: %s", type);
        return;
    }
    this->logger.info((std::string("Sending reader event: ") + type).c_str());
}

void API::disableConnectionAttempts()
{
    this->transport.disableConnectionAttempts();
    this->loopIsEnabled = false;
}

void API::enableConnectionAttempts()
{
    this->transport.enableConnectionAttempts();
}

void API::resetCertificateTrust()
{
    this->transport.resetCertificateTrust();
}

API::API(IReaderTransport &transport) : logger("API"),
             transport(transport),
            firmware(
                logger,
                [this](const char *type, JsonObject payload)
                { return this->sendMessage(type, payload); },
                [this](const char *reason)
                { this->transport.forceReconnect(reason); },
                [this]()
                { return this->transport.connectionId(); },
                firmwareUpdateProgressCallback,
                firmwareUpdateMetaCallback,
                errorCallback),
            crashUploadPorts(makeCrashUploadPorts(
                [this](const char *json, size_t length)
                { return this->transport.sendMessage(json, length); },
                [this]()
                { return this->firmware.inProgress(); })),
            crashUploader(*crashUploadPorts, logger) {}

void API::dispatchIncomingEvent(const char *eventType, uint32_t requestId)
{
    if (strcmp(eventType, "READER_AUTHENTICATED") == 0)
    {
        this->onReaderAuthenticated(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "READER_LANGUAGE") == 0)
    {
        const char *language = inboundDoc["data"]["payload"]["language"].as<const char *>();
        State::setDefaultLanguage(language ? language : "en");
        if (language) Settings::saveDefaultLanguage(language);
    }
    else if (strcmp(eventType, "RESOURCE_USAGE_STATS") == 0)
    {
        this->onUsageStats(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "RESOURCE_LIST") == 0)
    {
        this->onResourceList(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "CARD_AUTHENTICATION_DATA") == 0)
    {
        this->onCardAuthenticationDetailsResponse(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "SUPERVISION_REQUEST") == 0)
    {
        this->onSupervisionRequestResult(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "SUPERVISION_START") == 0)
    {
        this->onSupervisionStart(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "SUPERVISOR_CARD_AUTHENTICATION_DATA") == 0)
    {
        this->onSupervisorCardAuthenticationData(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "SUPERVISION_RESOLVED") == 0)
    {
        this->onSupervisionResolved(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "MASS_INTRODUCTION_START") == 0)
    {
        this->onMassIntroductionStart(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "MASS_INTRODUCTION_RESULT") == 0)
    {
        this->onMassIntroductionResult(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "MASS_INTRODUCTION_END") == 0)
    {
        this->onMassIntroductionEnd(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO") == 0)
    {
        this->onEnrollNewCardGetAvailableKeyNo(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "ENROLL_NEW_CARD") == 0)
    {
        this->onEnrollNewCard(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "RESET_NFC_CARD") == 0)
    {
        this->onResetNfcCard(inboundDoc["data"].as<JsonObject>());
    }
    else if (
        strcmp(eventType, "START_RESOURCE_USAGE_SESSION") == 0 ||
        strcmp(eventType, "STOP_RESOURCE_USAGE_SESSION") == 0 ||
        strcmp(eventType, "EXTEND_RESOURCE_USAGE_SESSION") == 0 ||
        strcmp(eventType, "SWITCH_SESSION_PROJECT") == 0 ||
        strcmp(eventType, "LOCK_DOOR") == 0 ||
        strcmp(eventType, "UNLOCK_DOOR") == 0 ||
        strcmp(eventType, "UNLATCH_DOOR") == 0 ||
        strcmp(eventType, "TRIGGER_FLOW_BUTTON") == 0 || strcmp(eventType, "CREATE_MAINTENANCE_REQUEST") == 0)
    {
        // Generic action result handling
        bool success = false;
        if (inboundDoc["data"]["payload"].is<JsonObject>())
        {
            JsonObject payload = inboundDoc["data"]["payload"].as<JsonObject>();
            if (payload["success"].is<bool>())
            {
                success = payload["success"].as<bool>();
            }
        }
        if (this->actionResultCallback)
        {
            ActionResult result{eventType, success, requestId, {}, false};
            JsonObject summary = inboundDoc["data"]["payload"]["billingSummary"].as<JsonObject>();
            if (success && strcmp(eventType, "STOP_RESOURCE_USAGE_SESSION") == 0 &&
                summary["amount"].is<int64_t>() && summary["amount"].as<int64_t>() != 0 &&
                summary["total"].is<const char *>())
                result.billingTotal = summary["total"].as<std::string>();
            JsonObject payload = inboundDoc["data"]["payload"].as<JsonObject>();
            result.hasDuration = payload["durationSeconds"].is<uint32_t>();
            if (result.hasDuration) result.durationSeconds = payload["durationSeconds"].as<uint32_t>();
            result.warning = payload["warning"] | false;
            if (payload["maintenanceRequestFiled"].is<bool>()) result.maintenanceRequestFiled = payload["maintenanceRequestFiled"].as<bool>();
            result.hasOwnership = payload["endedOwnSession"].is<bool>();
            if (result.hasOwnership) result.endedOwnSession = payload["endedOwnSession"].as<bool>();
            const char *projectName = payload["projectName"].as<const char *>();
            if (projectName) result.projectName = projectName;
            this->actionResultCallback(result);
        }
    }
    else if (strcmp(eventType, "READER_FIRMWARE_UPDATE_REQUIRED") == 0)
    {
#ifdef ATTRACTAP_HOST
        // The simulator deliberately cannot alter firmware, flash, or boot state.
        logger.error("Firmware updates are unsupported by the desktop simulator");
        if (this->errorCallback)
            this->errorCallback("Firmware update", "Firmware updates are not available in the desktop simulator.");
#else
        // Initialize OTA from metadata and request first chunk
        JsonObject fw = inboundDoc["data"]["payload"]["available"].as<JsonObject>();
        if (fw.isNull())
        {
            logger.error("Firmware update required event missing available firmware payload");
            return;
        }
        // No BLE work during an OTA: the session ends now, new requests get READER_BUSY until the reboot.
        this->bleProxy.otaStarted();
        this->firmware.begin(fw);
#endif
    }
    else if (strcmp(eventType, "PROJECTS_OF_USER") == 0)
    {
        this->onProjectsOfUserResponse(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "READER_CRASH_REPORT") == 0)
    {
        this->crashUploader.onResponse(eventType, inboundDoc["data"]["payload"].as<JsonObjectConst>(), millis());
    }
    else if (strcmp(eventType, "RESOURCE_USAGE_FORM_REQUEST") == 0)
    {
        this->onResourceUsageFormRequest(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "RESOURCE_USAGE_FORM_FIELDS") == 0)
    {
        this->onResourceUsageFormFields(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "RESOURCE_USAGE_FORM_PAGE_RESULT") == 0)
    {
        this->onResourceUsageFormPageResult(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "UI_SLOT_UPDATE") == 0)
    {
        this->onUiSlotUpdate(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "UI_STEP_REQUEST") == 0)
    {
        this->onUiStepRequest(inboundDoc["data"].as<JsonObject>());
    }
    else if (strcmp(eventType, "UI_STEP_CANCEL") == 0)
    {
        this->onUiStepCancel(inboundDoc["data"].as<JsonObject>());
    }
    else if (strncmp(eventType, "UI_", 3) == 0)
    {
        // Reserved phase 7 types (custom screens) and anything newer: acked, otherwise ignored.
        logger.debug("Ignoring unsupported UI event");
    }
    else
    {
        logger.error((std::string("Unknown event type: ") + eventType).c_str());
    }
}

void API::processIncomingMessage(const char *buf, size_t len)
{
    // Parse into persistent inboundDoc to avoid deep stack usage in websocket task (no filter; server sends only needed fields)
    inboundDoc.clear();
    // A depth-5 UI tree sits ~12 levels deep inside the event envelope (object + array per level).
    auto err = deserializeJson(inboundDoc, buf, len, DeserializationOption::NestingLimit(16));
    if (err)
    {
        logger.error((std::string("JSON parse error: ") + err.c_str()).c_str());
        return;
    }

    const char *topLevelEvent = inboundDoc["event"].as<const char *>();
    if (topLevelEvent && strcmp(topLevelEvent, "HEARTBEAT") == 0)
    {
        this->onServerTime(inboundDoc["serverTime"]);
        return;
    }

    const char *eventType = inboundDoc["data"]["type"].as<const char *>();
    if (!eventType)
    {
        logger.errorf("Missing event type in %u byte message", static_cast<unsigned>(len));
        return;
    }

    // Card APDUs are the latency-critical path of a tap: handled before anything else, never ACKed.
    if (strcmp(eventType, "CARD_APDU") == 0)
    {
        this->onCardApdu(inboundDoc["data"].as<JsonObject>());
        return;
    }
    if (strcmp(eventType, "CARD_CONVERSATION_END") == 0)
    {
        this->onCardConversationEnd(inboundDoc["data"].as<JsonObject>());
        return;
    }
    // BLE proxy requests carry their own requestId and answers; never ACKed (ATT-1033). Only the server that
    // authenticated this reader on the paired session channel (mutual TLS) may drive its radio: not the
    // pairing channel, and not before READER_AUTHENTICATED. Others get READER_UNSUPPORTED.
    if (strncmp(eventType, "BLE_", 4) == 0)
    {
        const bool trusted = this->transport.authenticatesReader() && State::getApiState().authenticated;
        if (this->bleProxy.handleMessage(eventType, inboundDoc["data"]["payload"].as<JsonObjectConst>(), trusted))
            return;
    }
    // Coredump upload replies (ATT-1144) pace the upload themselves (one chunk in flight, retried on a
    // timeout), so the server sends them without waiting for an ACK. Their errors are upload steps.
    if (strncmp(eventType, "READER_COREDUMP_", 16) == 0)
    {
        this->crashUploader.onResponse(eventType, inboundDoc["data"]["payload"].as<JsonObjectConst>(), millis());
        return;
    }

    // Balance, prices and top-up (ATT-1570) carry their own errors.
    if (this->onBillingEvent(eventType, inboundDoc["data"]["payload"].as<JsonObjectConst>())) return;

    const bool isActionResponse = strcmp(eventType, "START_RESOURCE_USAGE_SESSION") == 0 ||
        strcmp(eventType, "STOP_RESOURCE_USAGE_SESSION") == 0 || strcmp(eventType, "EXTEND_RESOURCE_USAGE_SESSION") == 0 ||
        strcmp(eventType, "SWITCH_SESSION_PROJECT") == 0 || strcmp(eventType, "LOCK_DOOR") == 0 ||
        strcmp(eventType, "UNLOCK_DOOR") == 0 || strcmp(eventType, "UNLATCH_DOOR") == 0 ||
        strcmp(eventType, "TRIGGER_FLOW_BUTTON") == 0 || strcmp(eventType, "CREATE_MAINTENANCE_REQUEST") == 0;
    // UI_* types carry the server's messageId back in their ACK; every path below that acks uses it.
    const bool isUiEvent = strncmp(eventType, "UI_", 3) == 0;
    const uint32_t ackMessageId = isUiEvent ? (inboundDoc["data"]["messageId"] | 0u) : 0u;
    // A step answers one START; a stale step must not open over a newer action. requestId 0 (post-stop) passes.
    const bool isActionFormRequest = strcmp(eventType, "RESOURCE_USAGE_FORM_REQUEST") == 0 ||
        strcmp(eventType, "UI_STEP_REQUEST") == 0;
    const uint32_t requestId = inboundDoc["data"]["payload"]["requestId"] | 0u;
    // A cancelled/timed-out request must not complete a later action, even on
    // the same resource. Untagged replies remain compatible with older APIs.
    if ((isActionResponse || isActionFormRequest) && !isCurrentResourceAction(requestId)) {
        this->sendAck(eventType, ackMessageId);
        return;
    }

    // Crash-report responses carry their own error codes (e.g. INVALID_CRASH_REPORT)
    // that must not surface as a user-facing error dialog; route them to the handler.
    bool isCrashReportEvent = strcmp(eventType, "READER_CRASH_REPORT") == 0;

    // Enrollment and reset errors (e.g. CARD_ALREADY_ENROLLED, WRONG_CARD) must reach their
    // handlers so they can show the in-screen message and re-arm card detection. The generic
    // interceptor would otherwise pop a generic dialog and return before recovery runs, wedging
    // the reader with detection off until the flow times out (ATT-503).
    bool isEnrollKeyRequestEvent = strcmp(eventType, "ENROLL_NEW_CARD") == 0 || strcmp(eventType, "RESET_NFC_CARD") == 0;

    // A rejected tap (CARD_NOT_FOUND, CARD_AUTHENTICATION_FAILED, BUSY, ...) belongs to the pending
    // sign-in: its handler ends the "checking card" state and says why the sign-in failed.
    bool isCardAuthenticationEvent = strcmp(eventType, "CARD_AUTHENTICATION_DATA") == 0;

    // Two-card supervision errors (e.g. SUPERVISOR_NOT_AUTHORIZED, NO_SUPERVISORS_AVAILABLE) are
    // recoverable in-flow: the supervision screen surfaces them and either keeps waiting or aborts
    // cleanly. Route them to the dedicated handlers instead of the generic error dialog (ATT-493).
    bool isSupervisionEvent = strcmp(eventType, "SUPERVISION_REQUEST") == 0 ||
                              strcmp(eventType, "SUPERVISION_START") == 0 ||
                              strcmp(eventType, "SUPERVISOR_CARD_AUTHENTICATION_DATA") == 0 ||
                              strcmp(eventType, "SUPERVISION_RESOLVED") == 0;

    // Mass introduction errors (e.g. CARD_NOT_FOUND, CARD_MISMATCH) concern one tapped card; the
    // scan screen shows them and keeps waiting for the next card (ATT-1151).
    bool isMassIntroductionEvent = strcmp(eventType, "MASS_INTRODUCTION_START") == 0 ||
                                   strcmp(eventType, "MASS_INTRODUCTION_RESULT") == 0 ||
                                   strcmp(eventType, "MASS_INTRODUCTION_END") == 0;

    // Early error handling: if payload.error is present and non-empty, raise error callback and stop
    // Background stats failures must not interrupt start/stop controls with an error.
    const bool isUsageStatsEvent = strcmp(eventType, "RESOURCE_USAGE_STATS") == 0;
    if (!isUsageStatsEvent && !isUiEvent && !isCrashReportEvent && !isEnrollKeyRequestEvent && !isCardAuthenticationEvent &&
        !isSupervisionEvent && !isMassIntroductionEvent && inboundDoc["data"]["payload"].is<JsonObject>())
    {
        JsonObject payload = inboundDoc["data"]["payload"].as<JsonObject>();
        if (payload["error"].is<const char *>())
        {
            std::string err = payload["error"].as<std::string>();
            if (err.length() > 0)
            {
                if (isActionResponse && this->actionResultCallback) {
                    // Keep the server's original error available in logs; the
                    // UI may replace it with a safe English fallback below.
                    this->logger.error((std::string("Reader action reported error: ") + err).c_str());
                    ActionResult failed{eventType, false, requestId, err, payload["sumUpEnabled"] | false};
                    if (err == "START_BLOCKED") this->readBlockReason(payload["reason"], failed);
                    this->actionResultCallback(failed);
                    this->sendAck(eventType);
                    return;
                }
                // Special-case insufficient balance: propagate sumUpEnabled flag if present
                if (err == "INSUFFICIENT_BALANCE")
                {
                    bool sumUpEnabled = payload["sumUpEnabled"].is<bool>() ? payload["sumUpEnabled"].as<bool>() : false;
                    if (this->insufficientBalanceCallback)
                    {
                        this->insufficientBalanceCallback(sumUpEnabled);
                    }
                }
                else
                {
                    // Preserve the raw server value for diagnostics even when
                    // no UI error callback is currently registered.
                    this->logger.error((std::string("Reader reported error: ") + err).c_str());
                    if (this->errorCallback)
                    {
                        // The application owns localization; keep the code intact.
                        this->errorCallback(eventType, err.c_str());
                    }
                }
                // Do not process further
                this->sendAck(eventType);
                return;
            }
        }
    }

    this->sendAck(eventType, ackMessageId);

    dispatchIncomingEvent(eventType, requestId);
}

void API::sendHeartbeat()
{
    // send every 5 seconds
    if (this->firmware.inProgress())
    {
        // Suppress heartbeats during OTA to avoid websocket contention
        return;
    }
    if (this->heartbeat_sent_at != 0 && millis() - this->heartbeat_sent_at < (1000 * 5))
    {
        return;
    }

    JsonDocument event;
    event["event"] = "HEARTBEAT";

    char json[JSON_OUTBUF_SMALL];
    size_t n = serializeJson(event, json, sizeof(json));
    if (n == 0)
    {
        this->logger.error("Failed to serialize heartbeat");
        return;
    }
    this->logger.info("Sending reader heartbeat");
    this->transport.sendHeartbeat(json, n);

    this->heartbeat_sent_at = millis();
}
