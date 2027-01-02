#pragma once

#ifdef DEMO_MODE

#include <functional>
#include <string>
#include <queue>
#include <vector>
#include <map>
#include <ctime>
#include <ArduinoJson.h>
#include "../../logger/logger.hpp"
#include "../../demo/demo_store.hpp"
#include "../../utils.hpp"
#include "../reader_transport.hpp"

class DemoWebsocket : public IReaderTransport
{
public:
    DemoWebsocket() : _logger("DemoWebsocket") {}

    void setup() override;
    void loop() override;
    bool sendMessage(const std::string &message);
    bool sendMessage(const char *message, size_t length) override;
    bool sendHeartbeat(const char *message, size_t length) override;
    void setMessageCallbackRaw(std::function<void(const char *, size_t)> callback) override;

    void enableConnectionAttempts() override {}
    void disableConnectionAttempts() override {}
    void forceReconnect(const char *) override {}
    void resetCertificateTrust() override {}
    // The local mock stands in for a paired session: no pairing.
    bool authenticatesReader() const override { return true; }
#ifdef ESP_PLATFORM
    void setBinaryDataCallback(std::function<void(esp_websocket_event_data_t)>) override {}
#endif

private:
    Logger _logger;
    std::function<void(const char *, size_t)> _messageCallback;

    bool _initDone = false;
    bool _clockInitialized = false;
    // Messages queued to be delivered to the API on the next loop() call.
    std::queue<std::string> _inbound;

    // ---- In-memory demo "server" state (survives until reboot) ----
    // Several people may use one machine (ATT-1189); the per-resource limit mirrors maxParallelSessions.
    struct DemoSession
    {
        uint32_t id = 0;
        std::string user; // display name of the owner
        time_t startEpoch = 0;
        // Automatic end (ATT-43); 0 when the machine sets none. The cap is start plus the machine's maximum.
        time_t autoEndEpoch = 0;
        time_t maxEndEpoch = 0;
        // The project the session is booked to; 0: none.
        uint32_t projectId = 0;
        // Stopped (only kept for the session elsewhere, which must not start again).
        bool ended = false;
        // Whether this record continues a split.
        bool continuation = false;
        // The records a split continued; a stop naming one of them ends this one (ATT-1450).
        std::vector<uint32_t> earlierIds;
        // The device did not answer the first try to end it (demo/session_failure.cpp).
        bool endRefused = false;
    };
    std::vector<DemoSession> _sessions[DemoStore::RESOURCE_COUNT];
    // Owners of the last ended records (and the records they continued), so a stop naming one of the card holder's
    // own ended sessions gets SESSION_ALREADY_ENDED like from the server.
    std::vector<std::pair<uint32_t, std::string>> _endedSessions;
    void rememberEnded(const DemoSession &session);
    // A running session of every card holder on a machine that is not at this reader (ATT-1569): what the notice line
    // and its page show. It starts with the first sign-in and ends for good when it is stopped here.
    std::vector<DemoSession> _elsewhereSessions;
    void rememberElsewhereSession();
    void addSessionsElsewhere(JsonObject payload, bool english) const;
    void stopElsewhereSession(uint32_t usageId);
    void respondStopped(const DemoSession &session, bool maintenanceRequested, bool forced = false);
    bool isOwnEndedSession(uint32_t usageId) const;
    uint32_t _nextSessionId = 1;
    // Maintenance and problem reports (demo/maintenance.cpp), one maintenance per machine; newest report first.
    struct DemoMaintenance
    {
        uint32_t id = 0;
        uint32_t resourceId = 0;
        std::string reason;
        time_t start = 0;
        time_t end = 0; // expected; 0: open
    };
    struct DemoReport
    {
        uint32_t id = 0;
        uint32_t resourceId = 0;
        std::string text;
        std::string reporter;
        time_t createdAt = 0;
    };
    std::vector<DemoMaintenance> _maintenances;
    std::vector<DemoReport> _reports;
    uint32_t _nextMaintenanceId = 1;
    void seedDemoReports();
    void fileDemoReport(uint32_t resourceId, const std::string &text);
    void addMaintenance(JsonObject resource, uint32_t resourceId) const;
    void addReport(JsonObject target, const DemoReport &report, size_t maxLength) const;
    bool handleMaintenance(const std::string &type, JsonObjectConst payload);
    const char *answerMaintenance(const std::string &type, JsonObjectConst payload, JsonObject answer);
    static uint16_t maxParallelSessionsFor(uint32_t resourceId);
    // The shared 3D printer requires an estimate and has a maximum session time, so demo builds exercise the
    // duration input and the extension screen. 0: no maximum / no estimate.
    static uint32_t maxSessionMinutesFor(uint32_t resourceId);
    static bool requiresEstimateFor(uint32_t resourceId) { return maxSessionMinutesFor(resourceId) != 0; }
    bool isOwnSession(const DemoSession &session) const { return session.user == _currentUser; }
    void addSessionJson(JsonObject target, const DemoSession &session) const;
    void addDeadlineJson(JsonObject target, const DemoSession &session) const;

    // Context of the most recently authenticated card, so START/STOP can be
    // attributed to "the current user".
    std::string _currentUser;
    bool _currentHasIntroduction = false;
    bool _currentCanManage = false;

    // Resource lists are only accepted by the client when messageId strictly
    // increases; bump this on every push.
    uint32_t _resourceListMsgId = 0;
    uint32_t _actionRequestId = 0;

    // Draft answers for the CNC start form (fieldId -> value), like the real
    // server's per-socket form draft. Cleared once the session starts.
    std::map<uint32_t, std::string> _cncDraft;
    // Photos the pretend phone has added to the demo image field; one more on every count poll.
    uint32_t _cncImageCount = 0;

    // The demo image field's QR link and count (demo/form_helpers.cpp).
    void describeImageField(JsonObject field);
    void enqueue(const std::string &msg);
    void processOutbound(const char *data, size_t len);
    void respondAuthenticated();
    void respondResourceList(uint32_t requestId = 0, const char *language = nullptr);
    void respondCardAuth(const std::string &uidHex, uint32_t resourceId);
    void respondActionSuccess(const std::string &type);

    void respondProjects(uint32_t page, const std::string &search);
    // ATT-1421: moves the card holder's running session to another project (demo/projects.cpp).
    void handleSwitchProject(JsonObjectConst payload);
    void addProjectSwitchOffer(JsonObject resource, const DemoSession &own, bool english) const;
    void handleStartSession(JsonObjectConst payload);
    void handleExtendSession(JsonObjectConst payload);
    // The shared 3D printer asks for an estimate and has a maximum session time (ATT-43).
    void addDurationSettings(JsonObject resource, uint32_t resourceId) const;
    void handleStopSession(uint32_t resourceId, uint32_t usageId, bool maintenanceRequested, bool force);
    // Ending a session although its device does not answer (ATT-1760).
    bool refuseFirstEnd(uint32_t resourceId, DemoSession &session);
    void answerContactManager(JsonObjectConst payload);
    void respondActionError(const std::string &type, const char *error);
    void respondFormRequest(uint32_t resourceId);
    void respondFormFields(uint32_t resourceId, const char *action, uint32_t formId, uint32_t offset);
    void respondFormPageResult(JsonObjectConst data);
    int sessionIndexForResource(uint32_t resourceId);
    bool cncFormComplete() const;
};

#endif // DEMO_MODE
