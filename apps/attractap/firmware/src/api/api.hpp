#pragma once

#include <string>
#include <vector>
#include <cstdint>
#include <cstddef>
#include "../display/ui/ui_step.hpp"

#include "api_types.hpp"
#include "../ble_proxy/ble_proxy.hpp"

#include <functional>
#include <atomic>
#include <mutex>
#include <ArduinoJson.h>
#include "mass_introduction_types.hpp"
#include "introductions_types.hpp"
#include "documentation_types.hpp"
#include "resource_image_types.hpp"
#include "ui_state.hpp"

struct ApiState : public ApiCards, public ApiMassIntroduction, public ApiIntroductions, public ApiDocumentation, public ApiResourceImages, public ApiUiState
{
protected:
    bool loopIsEnabled = false;
    // READER_FIRMWARE_INFO the transport refused (a full send queue): sent again from loop() while authenticated.
    bool firmwareInfoPending = false;
    uint32_t firmwareInfoRetryAt = 0;
    unsigned long heartbeat_sent_at = 0;
    std::function<void(const ResourceList &)> resourceListUpdateCallback;
    std::function<void(CardAuthenticationDetailsResponse)> cardAuthenticationDetailsResponseCallback;
    std::function<void(SupervisionStartCommand)> supervisionStartCallback;
    std::function<void(SupervisionRequestResult)> supervisionRequestResultCallback;
    std::function<void(SupervisorCardAuthenticationResponse)> supervisorCardAuthenticationResponseCallback;
    std::function<void(SupervisionResolvedResult)> supervisionResolvedCallback;
    std::function<void(const MassIntroductionStartCommand &)> massIntroductionStartCallback;
    std::function<void(const MassIntroductionResult &)> massIntroductionResultCallback;
    std::function<void(const MassIntroductionEnd &)> massIntroductionEndCallback;
    std::function<void(const MassIntroductionUpdate &)> massIntroductionUpdateCallback;
    std::function<void(std::string)> deviceNameCallback;
    std::function<void(uint8_t)> ledBrightnessChangedCallback;
    // Written by the LVGL task's page requests, read when responses arrive.
    // Recursive: the response callback may issue the next request.
    std::recursive_mutex lastRequestedProjectsOfUserMutex;
    uint32_t lastRequestedProjectsOfUserPage = -1;
    uint32_t lastRequestedProjectsOfUserId = 0;
    std::string lastRequestedProjectsOfUserSearch;
    std::function<void(const ProjectsOfUserResponse &)> projectsOfUserResponseCallback;
    static constexpr size_t JSON_INBUF = 4608;
    static constexpr size_t JSON_OUTBUF_SMALL = 256;
    static constexpr size_t JSON_OUTBUF_AUTH = 2048;
    static constexpr uint32_t FIRMWARE_INFO_RETRY_MS = 500;
    uint32_t resourceListMessageCounter = 0;
    uint32_t resourceListRevision = 0;
    uint32_t nextRequestId = 0;
    // READER_AUTHENTICATED capabilities.maintenance (ATT-1567).
    bool serverSupportsMaintenance = false;
    std::function<void(const MaintenanceAnswer &)> maintenanceAnswerCallback;
    std::function<void(uint32_t, const std::string &)> contactManagerAnswerCallback;
    std::atomic<uint32_t> usageStatsRequestId{0};
    std::function<void(const UsageStats &)> usageStatsCallback;
    std::atomic<uint32_t> balanceRequestId{0};
    std::atomic<uint32_t> pricesRequestId{0};
    std::function<void(const BalanceResult &)> balanceCallback;
    std::function<void(const PricesResult &)> pricesCallback;
    std::function<void(const TopUpStartResult &)> topUpStartCallback;
    std::function<void(const TopUpOutcome &)> topUpOutcomeCallback;
    std::atomic<uint32_t> activeActionRequestId{0};
    ResourceList resourceListScratch;
    // In PSRAM: a documentation chapter or a picture piece is far larger than any other message.
    JsonDocument inboundDoc{PsramJsonAllocator::instance()};
    ProjectsOfUserResponse projectsOfUserResponseScratch;
    ResourceUsageFormRequest resourceFormsRequestScratch;
    ResourceUsageFormFieldsPage resourceFormFieldsScratch;
    ResourceUsageFormPageResult resourceFormPageResultScratch;
    std::function<void(const ResourceUsageFormRequest &)> resourceFormsRequestCallback;
    std::function<void(const ResourceUsageFormFieldsPage &)> resourceFormFieldsCallback;
    std::function<void(const ResourceUsageFormPageResult &)> resourceFormPageResultCallback;
    std::function<void(std::string username, std::string displayName)> enrollNewCardGetAvailableKeyNoCallback;
    std::function<void()> enrollNewCardSucceededCallback;
    std::function<void(std::string error)> enrollNewCardErrorCallback;
    std::function<void(std::string username, std::string displayName)> resetNfcCardCallback;
    std::function<void(bool success, std::string error)> resetNfcCardResultCallback;
    std::function<void(uint32_t detectionId, const char *conversationId, uint32_t seq, const uint8_t *apdu,
                       uint8_t length)>
        cardApduCallback;
    std::function<void(uint32_t detectionId, const char *conversationId)> cardConversationEndCallback;
    std::function<uint32_t()> cardConversationStartCallback;
    std::function<bool(uint8_t &sak, uint16_t &atqa)> cardInfoProvider;
    // (event type that carried the error, error code); OTA reports its own labels.
    std::function<void(const char *eventType, const char *code)> errorCallback;
    std::function<void(const ActionResult &)> actionResultCallback;
    std::function<void(bool)> insufficientBalanceCallback;
    std::function<void(int)> firmwareUpdateProgressCallback;
    std::function<bool(std::string availableVersion)> firmwareUpdateMetaCallback;
};

#include "../settings/settings.hpp"
#include "../state/state.hpp"
#include "../logger/logger.hpp"
#include "reader_transport.hpp"
#include "diagnostics/coredump-upload.hpp"
#include "../utils.hpp"
#include <memory>
#ifdef ATTRACTAP_HOST
class HostOtaUpdater
{
public:
    template <typename... Args>
    explicit HostOtaUpdater(Args &&...) {}
    void tick() {}
    bool inProgress() const { return false; }
};
#else
#include "ota/ota_updater.hpp"
#endif

class API : public ApiState
{
public:
    explicit API(IReaderTransport &transport);

    void setup();
    void loop();
    void processIncomingMessage(const char *buf, size_t len);

    void setResourceListUpdateCallback(std::function<void(const ResourceList &)> callback);
    uint32_t requestResourceList();

    void requestUsageStats(uint32_t resourceId);
    void setUsageStatsCallback(std::function<void(const UsageStats &)> callback);

    void cancelResourceAction() { activeActionRequestId = 0; }
    bool isCurrentResourceAction(uint32_t requestId) const { return !requestId || requestId == activeActionRequestId.load(); }

    // --- Card relay ---------------------------------------------------------------------------
    // The server runs all card crypto. The reader announces a card and then relays one complete
    // APDU at a time: CARD_APDU in, CARD_APDU_RESPONSE out, until CARD_CONVERSATION_END. CARD_DETECTED
    // carries the card relay's detectionId; the server echoes it in CARD_APDU and CARD_CONVERSATION_END.
    // purpose: "tap", "enroll", "reset", "supervisor", "mass-introduction" or "introduction-grant".
    // detectionId: receives the id of this card, which its result repeats.
    // false: not sent; the conversation opened for this card is closed again.
    bool sendCardDetected(const char *purpose, const uint8_t *uid, uint8_t uidLength, uint32_t resourceId = 0,
                          const char *sessionId = nullptr, const char *cardSessionId = nullptr,
                          uint32_t *detectionId = nullptr);
    void sendCardApduResponse(const char *conversationId, uint32_t seq, const uint8_t *response, uint8_t length);
    void sendCardRemoved(const char *conversationId);
    // The reader's login ended (logout or timeout): the server forgets the verified user.
    void sendReaderSessionEnded();
    void setCardApduCallback(std::function<void(uint32_t detectionId, const char *conversationId, uint32_t seq,
                                                const uint8_t *apdu, uint8_t length)>
                                 callback);
    // Called right before CARD_DETECTED goes out: the card relay opens before the first command can
    // arrive. Returns the detection id for the CARD_DETECTED payload.
    void setCardConversationStartCallback(std::function<uint32_t()> callback);
    // SAK and ATQA of the card being announced; CARD_DETECTED carries them when this returns true. The server needs
    // the SAK to tell UID-only cards (no ISO 14443-4) from secure ones. A reader without them behaves as before.
    void setCardInfoProvider(std::function<bool(uint8_t &sak, uint16_t &atqa)> provider);
    // conversationId is nullptr when the server ends a detection without a conversation (early error).
    void setCardConversationEndCallback(std::function<void(uint32_t detectionId, const char *conversationId)> callback);

    void setCardAuthenticationDetailsResponseCallback(std::function<void(CardAuthenticationDetailsResponse)> callback);

    // --- Two-card supervision (ATT-493) -------------------------------------------------------
    // After a non-introduced user authenticates, the reader asks the server to open a supervision
    // request. The request is broadcast to eligible supervisors over the web (SSE) while the reader
    // simultaneously waits for one of them to tap their card. Either channel resolves the request.

    // Server-pushed arming (ATT-816): the requester started in the web UI and picked this reader,
    // so there is no first card tap. The reader waits for a supervisor card exactly as usual, but
    // must not start the session itself — the server verifies the card through the relay and does the rest.

    // estimatedDurationMinutes (ATT-43): the estimate chosen before asking; 0 sends none.
    void requestSupervision(uint32_t resourceId, uint32_t estimatedDurationMinutes = 0);
    void cancelSupervision();
    void setSupervisionStartCallback(std::function<void(SupervisionStartCommand)> callback);
    void setSupervisionRequestResultCallback(std::function<void(SupervisionRequestResult)> callback);
    void setSupervisorCardAuthenticationResponseCallback(std::function<void(SupervisorCardAuthenticationResponse)> callback);
    void setSupervisionResolvedCallback(std::function<void(SupervisionResolvedResult)> callback);

    // --- Mass introduction (ATT-1151) ----------------------------------------------------------
    // Server-armed like ATT-816 supervision. Every message carries the sessionId so the flow can
    // ignore replies for a session it has already left.
    void cancelMassIntroduction(const char *sessionId);
    void setMassIntroductionStartCallback(std::function<void(const MassIntroductionStartCommand &)> callback);
    void setMassIntroductionResultCallback(std::function<void(const MassIntroductionResult &)> callback);
    void setMassIntroductionEndCallback(std::function<void(const MassIntroductionEnd &)> callback);
    void setMassIntroductionUpdateCallback(std::function<void(const MassIntroductionUpdate &)> callback);
    // Ends a session started at this reader for everybody, also for the phones that joined.
    void finishMassIntroduction(const char *sessionId);

    // --- Introductions and documentation at the reader (ATT-1568) --------------------------------
    // Every request returns its requestId (0: not sent); its one reply repeats it. The callbacks run on the
    // websocket task. Only offered for what RESOURCE_LIST allows, so an older server never sees these messages.
    // `attempt` is 0 for a new request and comes back set; with it the same message is never sent twice.
    uint32_t requestIntroduction(uint32_t resourceId, const std::string &message, uint32_t &attempt);
    // The card of the person to introduce. Returns the detectionId that INTRODUCTION_GRANT_CARD repeats, 0: not sent.
    uint32_t sendIntroductionGrantCard(uint32_t resourceId, const uint8_t *uid, uint8_t uidLength);
    // groupId 0: only this resource.
    uint32_t confirmIntroductionGrant(uint32_t resourceId, uint32_t groupId, const std::string &grantId);
    uint32_t startMassIntroduction(uint32_t resourceId, uint32_t groupId);
    void setIntroductionReplyCallback(std::function<void(const IntroductionReply &)> callback)
    {
        introductionReplyCallback = std::move(callback);
    }
    // page -1: the contents. `version` keeps the pages of one reading together; empty for the first request.
    uint32_t requestDocumentation(uint32_t resourceId, int page, const std::string &version);
    uint32_t requestDocumentationImage(uint32_t resourceId, const std::string &version, uint32_t image, uint32_t offset);
    void setDocumentationCallbacks(std::function<void(std::shared_ptr<const DocumentationReply>)> onReply,
                                   std::function<void(std::shared_ptr<const DocumentationImageChunk>)> onImage)
    {
        documentationReplyCallback = std::move(onReply);
        documentationImageCallback = std::move(onImage);
    }

    // A picture of a resource in pieces (ATT-1574). `variant`: thumb, badge, banner or background; `version` is the
    // resource's imageVersion. Returns the requestId its one reply repeats, 0: not sent. The callback runs on the
    // websocket task.
    uint32_t requestResourceImage(uint32_t resourceId, const char *variant, const std::string &version, uint32_t offset);
    void setResourceImageCallback(std::function<void(std::shared_ptr<const ResourceImageChunk>)> onImage)
    {
        resourceImageCallback = std::move(onImage);
    }

    void setEnrollNewCardGetAvailableKeyNoCallback(std::function<void(std::string username, std::string displayName)> callback);
    void setEnrollNewCardSucceededCallback(std::function<void()> callback);
    void setEnrollNewCardErrorCallback(std::function<void(std::string error)> callback);

    void sendEnrollNewCardCancel();

    // Card reset. RESET_NFC_CARD arms the reader (username only); the server then resets the card
    // through the relay and reports the outcome with a second RESET_NFC_CARD.
    void setResetNfcCardCallback(std::function<void(std::string username, std::string displayName)> callback);
    void setResetNfcCardResultCallback(std::function<void(bool success, std::string error)> callback);
    void sendResetNfcCardCancel();

    // `stepId`/`choice` answer a plugin confirmation (UI_STEP_REQUEST); the server matches them to the step.
    void startResourceUsageSession(uint32_t resourceId, uint32_t projectId = 0, bool forceTakeOver = false,
                                   const char *stepId = nullptr, const char *choice = nullptr,
                                   uint32_t estimatedDurationMinutes = 0);
    // Moves the automatic end of the card holder's own session (usageId 0) later: by a step in minutes, or `toMax`.
    // Changes the project of the card holder's running session, of all of it or from now on; 0 means no project.
    // `expectedProjectId`: the project the card holder saw the session on (0: none); the server refuses the change
    // when the session is on another one by now.
    void switchSessionProject(uint32_t resourceId, uint32_t usageId, uint32_t projectId, uint32_t expectedProjectId,
                              ProjectChangeMode mode);
    void extendResourceUsageSession(uint32_t resourceId, uint32_t usageId, uint32_t extendByMinutes, bool toMax);

    // Reader UI (ATT-1187)
    void setUiStepRequestCallback(std::function<void(const ui::StepRequest &)> callback) { uiStepRequestCallback = callback; }
    void setUiStepCancelCallback(std::function<void(const std::string &)> callback) { uiStepCancelCallback = callback; }
    void setUiSlotsChangedCallback(std::function<void()> callback) { uiSlotsChangedCallback = callback; }
    void sendUiStepResult(const char *stepId, const char *action);
    void setUiScreenOpenCallback(std::function<void(ui::ScreenRecord *)> callback) { uiScreenOpenCallback = callback; }
    void setUiScreenCloseCallback(std::function<void(const UiScreenClose &)> callback) { uiScreenCloseCallback = callback; }
    void setUiScreenResetCallback(std::function<void()> callback) { uiScreenResetCallback = callback; }
    bool sendUiAction(const ui::PluginTap &tap); // false when it could not be sent
    void sendUiScreenDismissed(const char *screenId, const char *reason);
    void reportUiSkip(JsonObjectConst payload, const char *reason); // UI_SLOT_UPDATE contribution skipped, paced
    void clearUiSlots(); // drops all plugin slot content (disconnect, reconnect)
    void endCardSession(); // tells the server the card session is over (sign-out or timeout)
#ifdef ATTRACTAP_UI_SELFTEST
    void testInject(const char *json, size_t len); // self-test build: processed by API::loop()
#endif
    // usageId 0 ends the card holder's own session; otherwise force-stops that session. A non-empty
    // `maintenanceReason` ("Is the machine OK?") makes the server file a maintenance request once the session ended.
    // `force` ends it although a device of the machine does not confirm it (ATT-1760).
    void stopResourceUsageSession(uint32_t resourceId, uint32_t usageId = 0, const char *maintenanceReason = nullptr,
                                  bool force = false);
    // Tells the people who manage the machine that this session cannot be ended (handlers/device-failure.cpp). Returns
    // the request id; the answer brings it back with an error code, which is empty when the message was sent.
    uint32_t contactMachineManager(uint32_t resourceId, uint32_t usageId);
    void setContactManagerAnswerCallback(std::function<void(uint32_t, const std::string &)> callback) { contactManagerAnswerCallback = std::move(callback); }
    // "Report a problem"
    void createMaintenanceRequest(uint32_t resourceId, const char *reason);
    // Maintenance, problem reports and faults (ATT-1567), handlers/maintenance.cpp. Each returns its request id; the
    // answer arrives through the callback with the same id.
    uint32_t requestMaintenanceDetails(uint32_t resourceId);
    // An empty reason, a duration of 0 (open end) and a reportId of 0 are left out. With a report and no reason the
    // server takes the full text of the report.
    uint32_t startMaintenance(uint32_t resourceId, const std::string &reason, uint32_t expectedDurationMinutes, uint32_t reportId = 0);
    uint32_t finishMaintenance(uint32_t resourceId, uint32_t maintenanceId);
    uint32_t requestMaintenanceReports(uint32_t resourceId, uint32_t page);
    uint32_t requestMaintenanceReport(uint32_t resourceId, uint32_t reportId);
    uint32_t dismissMaintenanceReport(uint32_t resourceId, uint32_t reportId);
    uint32_t clearResourceFault(uint32_t resourceId, uint32_t faultId);
    void setMaintenanceAnswerCallback(std::function<void(const MaintenanceAnswer &)> callback) { maintenanceAnswerCallback = std::move(callback); }
    void requestFormFields(uint32_t resourceId, ResourceUsageFormActionType action, uint32_t formId, uint32_t offset, uint32_t limit);
    void submitFormPage(uint32_t resourceId, ResourceUsageFormActionType action, const FormPageSubmission &page);
    void cancelForm(uint32_t resourceId, ResourceUsageFormActionType action);
    void lockDoor(uint32_t resourceId);
    void unlockDoor(uint32_t resourceId);
    void unlatchDoor(uint32_t resourceId);
    void triggerFlowButton(uint32_t resourceId, const char *buttonId);

    // Older servers only: they answer with "started" and never report the payment.
    void requestBillingTopup(uint32_t amountCents);

    // Balance, prices and top-up of the signed-in person (handlers/billing.cpp). The server knows who that is.
    // An answer reaches its callback only while it belongs to the latest request (cancelBillingRequests forgets them).
    void requestBalance();
    void requestPrices(uint32_t resourceId);
    // `amount` in whole units of the currency. Returns the request id its answer carries.
    uint32_t startTopUp(uint32_t amount);
    void cancelBillingRequests();
    void setBalanceCallback(std::function<void(const BalanceResult &)> callback) { balanceCallback = std::move(callback); }
    void setPricesCallback(std::function<void(const PricesResult &)> callback) { pricesCallback = std::move(callback); }
    void setTopUpStartCallback(std::function<void(const TopUpStartResult &)> callback) { topUpStartCallback = std::move(callback); }
    void setTopUpOutcomeCallback(std::function<void(const TopUpOutcome &)> callback) { topUpOutcomeCallback = std::move(callback); }

    void onDeviceName(std::function<void(std::string)> callback);
    uint32_t authenticationGeneration() const { return authenticationCount; }
    void setLedBrightnessChangedCallback(std::function<void(uint8_t)> callback);

    void disableConnectionAttempts();
    void enableConnectionAttempts();

    // Clear the locked TLS certificate decision (device settings button).
    void resetCertificateTrust();
    void retryConnection() { transport.retryNow(); }
    void attemptConnection() { transport.attemptNow(); }

    // Error callback for server responses carrying an error field.
    // For server errors, message is the raw code; the application localizes it.
    void setErrorCallback(std::function<void(const char *eventType, const char *code)> callback);
    // Generic action result callback for async operations (start/stop sessions, door controls, flow buttons)
    void setActionResultCallback(std::function<void(const ActionResult &)> callback);

    // Special-case callback for insufficient balance with server-provided SumUp flag
    void setInsufficientBalanceCallback(std::function<void(bool sumUpEnabled)> callback);

    bool requestProjectsOfUser(uint32_t page, const std::string &search = "");
    void setProjectsOfUserResponseCallback(std::function<void(const ProjectsOfUserResponse &)> callback);
    void setResourceFormsRequestCallback(std::function<void(const ResourceUsageFormRequest &)> callback);
    void setResourceFormFieldsCallback(std::function<void(const ResourceUsageFormFieldsPage &)> callback);
    void setResourceFormPageResultCallback(std::function<void(const ResourceUsageFormPageResult &)> callback);
    // Get references to the form scratch buffers for deferred copy
    const ResourceUsageFormRequest &getFormRequestScratch() const { return resourceFormsRequestScratch; }
    const ResourceUsageFormFieldsPage &getFormFieldsScratch() const { return resourceFormFieldsScratch; }
    const ResourceUsageFormPageResult &getFormPageResultScratch() const { return resourceFormPageResultScratch; }
    // What the plugin BLE proxy does (the BLE bridge's BT LED). Any task.
    BleProxy::Activity bleActivity() const { return bleProxy.activity(); }

private:
    Logger logger;
    IReaderTransport &transport;
    // Plugin BLE proxy (ATT-1033): BLE_* requests skip the ACK path like CARD_APDU.
    BleProxy bleProxy;
    // The authenticated connection BLE work is bound to; when it goes, BLE work ends.
    bool bleLinkUp = false;

    void dispatchIncomingEvent(const char *eventType, uint32_t requestId);
    void updateSateInfo();


    void onSupervisionStart(JsonObject data);

    void onSupervisionRequestResult(JsonObject data);
    void onSupervisorCardAuthenticationData(JsonObject data);
    void onSupervisionResolved(JsonObject data);

    void onMassIntroductionStart(JsonObject data);
    void onMassIntroductionResult(JsonObject data);
    void onMassIntroductionEnd(JsonObject data);
    void onMassIntroductionUpdate(JsonObject data);
    void dispatchMassIntroduction(const char *eventType, JsonObject data);

    uint32_t sendFlowRequest(const char *type, JsonObject payload);
    static bool isFlowReply(const char *eventType);
    void onFlowReply(const char *eventType, JsonObjectConst payload);
    void onDocumentation(JsonObjectConst payload);
    void onDocumentationImage(JsonObjectConst payload);
    void onResourceImage(JsonObjectConst payload);

    uint32_t authenticationCount = 0;

    // Every ACK echoes the messageId of the message it acknowledges (2.29.4); UI_* acks are paced (ApiUiState).
    void sendAck(const char *type, uint32_t messageId, bool paced = true);
    uint32_t inboundMessageId();
    void sendUiRenderReport(const UiRenderReport &report);
    void sendMessage(const char *type);
    bool sendMessage(const char *type, JsonObject payload, uint32_t messageId = 0);
    void logSendingEvent(const char *type);
    void readBlockReason(JsonVariantConst reason, ActionResult &out);
    // What a refused action says beyond its code: the plugin's reason, or what a device did (handlers/device-failure.cpp).
    void readFailureDetails(JsonObjectConst payload, ActionResult &out);
    static EndedDespite readEndedDespite(JsonVariantConst value);
    static DeviceFailure::Kind readFailureKind(JsonVariantConst value);
    // Acknowledges and handles the answer to contactMachineManager(); false for any other event.
    bool handleContactManagerAnswer(const char *type);
    void onUiSlotUpdate(JsonObject data);
    void onUiStepRequest(JsonObject data);
    void onUiStepCancel(JsonObject data);
    void onUiScreenEvent(const char *type, JsonObjectConst payload);

    void onUsageStats(JsonObject data);
    // Acknowledges and handles the billing events, their errors included; false for every other event.
    bool onBillingEvent(const char *eventType, JsonObjectConst payload);
    static void readResourcePrice(JsonVariantConst price, ResourcePrice &out);
    static void readSessionCost(JsonVariantConst cost, SessionCost &out);

    void sendResourceAction(const char *type, JsonObject payload);

    void sendHeartbeat();

    void onReaderAuthenticated(JsonObject data);
    void onServerTime(JsonVariantConst serverTime);
    void sendFirmwareInfo();

    // Acknowledges and handles the answers of handlers/maintenance.cpp; false for any other event.
    bool handleMaintenanceEvent(const char *type);
    uint32_t sendResourceRequest(const char *type, uint32_t resourceId, JsonObject payload);
    void readListedMaintenance(JsonObjectConst resource, ResourceBrief &out);

    void onResourceList(JsonObject data);
    void onProjectsOfUserResponse(JsonObject data);
    void onCardAuthenticationDetailsResponse(JsonObject data);
    void onResourceUsageFormRequest(JsonObject data);
    void onResourceUsageFormFields(JsonObject data);
    void onResourceUsageFormPageResult(JsonObject data);
    ResourceUsageFormActionType parseFormAction(const char *action);

    static const char *formActionToString(ResourceUsageFormActionType action);
    ResourceUsageFormFieldType parseFormFieldType(const char *type);
    void parseFormFieldOptions(ResourceUsageFormField &field, JsonVariantConst options);
    void resetResourceUsageFormField(ResourceUsageFormField &field);
    void serializeFormPageSubmission(JsonObject payload, const FormPageSubmission &page);

    void onEnrollNewCardGetAvailableKeyNo(JsonObject data);
    void onEnrollNewCard(JsonObject data);
    void onCardApdu(JsonObject data);
    void onCardConversationEnd(JsonObject data);

    void onResetNfcCard(JsonObject data);

    // Firmware update progress callback with status enum
public:
    void setFirmwareUpdateProgressCallback(std::function<void(int)> callback);
    // Return false to abort preparation before erasing flash (e.g. RF shutdown failed).
    void setFirmwareUpdateMetaCallback(std::function<bool(std::string availableVersion)> callback);

private:

#ifdef ATTRACTAP_HOST
    HostOtaUpdater firmware;
#else
    OtaUpdater firmware;
#endif

    // Persisted crash/boot diagnostics upload (ATT-474, ATT-1144). After each
    // sign-in the stored NVS record goes up, then its coredump in chunks, one per
    // loop iteration; both are cleared only once the server stored them.
    std::unique_ptr<crashupload::Ports> crashUploadPorts;
    crashupload::Uploader crashUploader;
};
