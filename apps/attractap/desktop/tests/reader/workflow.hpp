#pragma once
#include "server-fixtures.hpp"

struct ReaderProfileConfiguration
{
    explicit ReaderProfileConfiguration(ProfileStore &profile)
    {
        KVStore::setHostProfile(&profile);
        Settings::setup();
        Settings::saveAttraccessApiConfig("reader.test", 80, false);
        Settings::setDevicePin("1234");
    }
};

class WorkflowApi : public API
{
public:
    using API::API;
    bool prepareFirmwareUpdate() { return firmwareUpdateMetaCallback("test"); }
    // The reader's generic error callback, as the API raises it for an error without a result callback of its own.
    void reportError(const char *eventType, const char *code) { errorCallback(eventType, code); }
};

struct ReaderWorkflow
{
    std::filesystem::path output;
    std::filesystem::path storage;
    ProfileStore profile;
    ReaderProfileConfiguration configuration{profile};
    Server server;
    WorkflowApi api{server};
    VirtualNfc nfc{profile};
    Application application{nfc, api};
    Framebuffer display;
    unsigned listVersion = 0;
    std::string username = "Alex";
    // The signed-in user's display name; empty: an older server that sends only the username.
    std::string displayName;
    std::string userLocale = "de";
    std::string cardSessionId; // sent with CARD_AUTHENTICATION_DATA when set
    bool userLanguageFallback = false;

    bool active = false, supervised = false;
    // The Lasercutter's health and parallel sessions (limit 1: one session at a time).
    bool healthy = true;
    // The `status` the server sends for the first resource; empty sends none (an older server).
    std::string serverStatus;
    // resource id -> imageVersion of its picture (ATT-1574); none: the resource has no picture.
    std::map<int, std::string> imageVersions;
    unsigned parallelLimit = 1, parallelActive = 0;
    uint32_t activeUsageId = 99;
    // Who holds the Lasercutter's active session (empty: the signed-in user), whether others may
    // take it over, and its flow buttons ({id, label}).
    std::string activeUser;
    std::string activeUserDisplayName; // sent with activeUser when not empty
    // The CNC Fräse's introducers and their display names (each sent when not empty).
    std::vector<std::string> introducers, introducerDisplayNames;
    bool allowTakeOver = false;
    std::vector<std::pair<std::string, std::string>> flowButtons;
    // A server with billing (ATT-1570): its currency, and the short price (JSON) of resources 1 to 3 in the signed-in
    // list. Empty: an older server, or one without the license.
    std::string billingCurrency;
    std::array<std::string, 3> prices;
    bool mayReportProblems = false; // of the Lasercutter
    std::string longDescription;
    lv_obj_t *drawerSettingsBeforeLogin = nullptr;
    lv_obj_t *networkBadge = nullptr;
    explicit ReaderWorkflow(const std::filesystem::path &output)
      : output(output),
        storage(std::filesystem::temp_directory_path() / ("att-880-reader-test-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()))),
        profile("http://reader.test", 880, storage)
    {
    Display::setup(display);
    application.setup();
    State::setWifiState(true, {}, "Test");
    State::setWebsocketState(true, "reader.test", 80, false);
    State::setApiState(true, "Test reader", "de");
    longDescription =
        "RFI 5-2 · Angstrom Engineering · Åmod · evaporation tool with a long description that must remain readable in details. ";
    while (longDescription.size() < 600)
        longDescription += "Operating notes, preparation, ventilation, and cleaning instructions remain available to the reader. ";
    longDescription += "Final inspection and shutdown steps.";
      setQuality(State::NETWORK_QUALITY_GOOD);
    }
    static void setQuality(State::NetworkQuality quality) {
        State::NetworkQualityState state;
        state.quality = quality;
        state.lastPongRttMs = 20;
        state.averagePongRttMs = 20;
        State::setNetworkQualityState(state);
    }
    void pump(uint32_t duration = 60) {
        const auto end = millis() + duration;
        unsigned iterations = 0;
        // Display refresh precedes API processing in the application loop.
        // Always allow the following tick to render received state, even if
        // a loaded host consumed the entire wall-clock interval in one tick.
        do {
            application.loop(); lv_timer_handler();
            if (hostMillisFrozen()) hostAdvanceMillis(5); // test clock: no real waits
            else std::this_thread::sleep_for(std::chrono::milliseconds(5));
            ++iterations;
        } while (iterations < 4 || static_cast<int32_t>(end - millis()) > 0);
    }
    void click(const char *text, bool inDrawer = false) {
        auto *found = label(inDrawer ? lv_layer_top() : lv_screen_active(), text);
        if (!found) throw std::runtime_error(std::string("Missing button: ") + text + "; on screen:" + visibleTexts(lv_screen_active()));
        // Screen transitions can leave controls disabled until their animation finishes.
        const auto readyDeadline = millis() + 2000;
        while (lv_obj_has_state(lv_obj_get_parent(found), LV_STATE_DISABLED) &&
               static_cast<int32_t>(readyDeadline - millis()) > 0) {
            pump();
            found = label(inDrawer ? lv_layer_top() : lv_screen_active(), text);
            if (!found) throw std::runtime_error(std::string("Button disappeared: ") + text);
        }
        if (lv_obj_has_state(lv_obj_get_parent(found), LV_STATE_DISABLED))
            throw std::runtime_error(std::string("Button stayed disabled: ") + text);
        lv_obj_send_event(lv_obj_get_parent(found), LV_EVENT_PRESSED, nullptr);
        lv_obj_send_event(lv_obj_get_parent(found), LV_EVENT_RELEASED, nullptr);
        lv_obj_send_event(lv_obj_get_parent(found), LV_EVENT_CLICKED, nullptr);
        pump();
    }
    // Opens a resource from the list, when the reader is not on its page anyway.
    void openResource(const char *name) {
        if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click(name);
    }
    // Opens what is behind the card of the resource page.
    void openCard() {
        const std::function<lv_obj_t *(lv_obj_t *)> arrow = [&](lv_obj_t *root) -> lv_obj_t * {
            if (lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) return nullptr;
            if (lv_obj_check_type(root, &lv_label_class) && !std::strcmp(lv_label_get_text(root), LV_SYMBOL_RIGHT)) return root;
            for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
                if (auto *found = arrow(lv_obj_get_child(root, i))) return found;
            return nullptr;
        };
        auto *found = arrow(Display::resourceDetailsScreen.getScreen());
        if (!found) throw std::runtime_error("The card opens nothing; on screen:" + visibleTexts(lv_screen_active()));
        lv_obj_send_event(lv_obj_get_parent(found), LV_EVENT_CLICKED, nullptr);
        pump();
    }
    // A button in the row of a session page that starts with `row`.
    lv_obj_t *rowButton(const char *row, const char *text) {
        auto *name = requireLabel(lv_screen_active(), row);
        return buttonOf(lv_obj_get_parent(lv_obj_get_parent(name)), text);
    }
    void clickInRow(const char *row, const char *text) {
        auto *button = rowButton(row, text);
        if (!button || lv_obj_has_state(button, LV_STATE_DISABLED))
            throw std::runtime_error(std::string("No enabled button ") + text + " for " + row);
        lv_obj_send_event(button, LV_EVENT_CLICKED, nullptr);
        pump();
    }
    // Leaves a status screen the way a user does: its OK button, or the tap that ends the success screen.
    void clearStatus() {
        if (!Display::isActive(&Display::statusScreen)) return;
        if (label(lv_screen_active(), "OK")) click("OK");
        else { lv_obj_send_event(lv_screen_active(), LV_EVENT_CLICKED, nullptr); pump(); }
    }
    void list(bool signedIn = true, bool onlyOne = false, bool correlate = true) {
        JsonDocument doc;
        doc["messageId"] = ++listVersion;
        doc["revision"] = listVersion;
        if (correlate && server.count("REQUEST_RESOURCE_LIST"))
            doc["requestId"] = server.last("REQUEST_RESOURCE_LIST")["data"]["payload"]["requestId"].as<uint32_t>();
        doc["authenticatedUsername"] = signedIn ? username : "";
        if (signedIn && !displayName.empty()) doc["authenticatedDisplayName"] = displayName;
        if (signedIn && !billingCurrency.empty()) doc["billing"]["currency"] = billingCurrency;
        auto resources = doc["resources"].to<JsonArray>();
        for (int id = 1; id <= (onlyOne ? 1 : 3); ++id) {
            auto r = resources.add<JsonObject>();
            r["id"] = id;
            r["name"] = id == 1 ? "Lasercutter" : id == 2 ? "CNC Fräse" : "Werkstatttür";
            if (id == 1) r["description"] = longDescription;
            r["type"] = id == 3 ? "door" : "machine";
            r["isHealthy"] = id != 1 || healthy;
            if (id == 1 && !serverStatus.empty()) r["status"] = serverStatus;
            if (const auto picture = imageVersions.find(id); picture != imageVersions.end()) r["imageVersion"] = picture->second;
            if (id == 1 && parallelLimit > 1) { r["maxParallelSessions"] = parallelLimit; r["activeSessionCount"] = parallelActive; }
            if (signedIn) { r["hasIntroduction"] = id != 2; r["requiresSupervisor"] = id == 1 && supervised; }
            if (signedIn && !prices[id - 1].empty()) r["price"] = serialized(prices[id - 1]);
            if (signedIn && id == 1 && mayReportProblems) r["canRequestMaintenance"] = true;
            if (id == 1) r["allowTakeOver"] = allowTakeOver;
            if (id == 2 && !introducers.empty()) for (const auto &name : introducers) r["introducers"].add(name);
            if (id == 2 && !introducerDisplayNames.empty())
                for (const auto &name : introducerDisplayNames) r["introducerDisplayNames"].add(name);
            if (id == 1 && active) {
                r["activeUsageSession"]["id"] = activeUsageId;
                r["activeUsageSession"]["user"]["username"] = activeUser.empty() ? username : activeUser;
                const std::string &shownUser = activeUser.empty() ? displayName : activeUserDisplayName;
                if (!shownUser.empty()) r["activeUsageSession"]["user"]["displayName"] = shownUser;
                auto buttons = r["flowButtons"].to<JsonArray>();
                for (const auto &flow : flowButtons) {
                    auto button = buttons.add<JsonObject>();
                    button["id"] = flow.first;
                    button["label"] = flow.second;
                }
                char startTime[32];
                const auto start = time(nullptr) - 1426;
                std::strftime(startTime, sizeof(startTime), "%Y-%m-%dT%H:%M:%SZ", gmtime(&start));
                r["activeUsageSession"]["startTime"] = startTime;
                // The session belongs to the signed-in card, so a personalised list names it as theirs.
                if (signedIn && (activeUser.empty() || activeUser == username)) r["ownUsageSession"] = r["activeUsageSession"];
            }
        }
        std::string payload; serializeJson(doc, payload); server.push("RESOURCE_LIST", payload);
        pump();
    }
    // Past the boot screen onto the signed-out list.
    void boot() {
        list(false);
        const auto deadline = millis() + 10000;
        while (lv_screen_active() != Display::resourceListScreen.getScreen() && static_cast<int32_t>(deadline - millis()) > 0)
            pump();
        assert(lv_screen_active() == Display::resourceListScreen.getScreen());
    }
    void login(bool refresh = true) {
        nfc.setPresent(0, false); pump(); nfc.setPresent(0, true); pump();
        if (drawerSettingsBeforeLogin) {
            assert(!lv_obj_is_visible(requireLabel(lv_layer_top(), FirmwareI18n::messageText(FirmwareI18n::Message::Maintenance, State::getActiveLanguage()))));
            lv_obj_send_event(drawerSettingsBeforeLogin, LV_EVENT_CLICKED, nullptr);
            pump();
            assert(lv_screen_active() == Display::resourceListScreen.getScreen());
            drawerSettingsBeforeLogin = nullptr;
        }
        server.push("CARD_AUTHENTICATION_DATA", "{\"username\":\"" + username + "\"" + (displayName.empty() ? "" : ",\"displayName\":\"" + displayName + "\"") + ",\"language\":\"" + userLocale + "\",\"languageFallback\":" + (userLanguageFallback ? "true" : "false") + (cardSessionId.empty() ? "" : ",\"cardSessionId\":\"" + cardSessionId + "\"") + R"(,"hasIntroduction":true,"requiresSupervisor":)" + (supervised ? "true}" : "false}"));
        pump(250); nfc.setPresent(0, false);
        if (refresh) list();
        server.push("PROJECTS_OF_USER", R"({"page":1,"limit":10,"total":1,"projects":[{"id":42,"name":"Werkstattprojekt"}]})");
        pump();
    }
    // A real tap through the touch driver at the centre of `object`.
    void touchCentre(lv_obj_t *object) {
        lv_obj_scroll_to_view_recursive(object, LV_ANIM_OFF); // like a finger that scrolls there first
        const lv_area_t area = areaOf(object);
        display.touch = {static_cast<int16_t>((area.x1 + area.x2) / 2), static_cast<int16_t>((area.y1 + area.y2) / 2), true};
        pump();
        display.touch.pressed = false;
        pump();
    }
    // A finger that starts at the centre of `object` and moves `dy` pixels.
    void swipe(lv_obj_t *object, int dy) {
        const lv_area_t area = areaOf(object);
        const int16_t x = (area.x1 + area.x2) / 2, y = (area.y1 + area.y2) / 2;
        for (int step = 0; step <= 8; ++step) { display.touch = {x, static_cast<int16_t>(y + dy * step / 8), true}; pump(40); }
        display.touch.pressed = false;
        pump();
    }
    uint32_t requestIdOf(const char *type) const { return server.last(type)["data"]["payload"]["requestId"].as<uint32_t>(); }
    // The server's answer to a refused action: the request id and the error code.
    void failAction(const char *type, const std::string &code) {
        server.push(type, "{\"requestId\":" + std::to_string(requestIdOf(type)) + ",\"error\":\"" + code + "\"}");
        pump();
    }
    // The pull-down gesture from the top edge.
    void openDrawer() {
        display.touch = {240, 10, true}; pump();
        display.touch = {240, 150, true}; pump();
        display.touch.pressed = false; pump();
    }
    bool drawerOpen() { return lv_obj_is_visible(requireLabel(lv_layer_top(), FirmwareI18n::messageText(FirmwareI18n::Message::Maintenance, State::getActiveLanguage()))); }
    void tapCard() { nfc.setPresent(0, false); pump(); nfc.setPresent(0, true); pump(); }
    void testLocalization();
    void testNetworkStatus();
    void testButtonErrors();
    void testFormErrors();
    void testFormNumberLimits();
    void testFormImageField();
    void testTransientRouting();
    void testRefusedCardSuppression();
    void testRefusedCardVariants();
    void testListAndAuthentication();
    void testSessionStart();
    void testUsageStats();
    void testProjectSearch();
    void testFormsAndLogout();
    void testSupervisionAndCorrelation();
    void testMassIntroduction();
    void testCardRelay();
    void testIdentityAndPendingAuthentication();
    void testSessionSummary();
    void testScreenOwnedUi();
    void testParallelSessions();
    void testSessionDuration();
    void testSessionsElsewhere();
    void testStopWarnings();
    void testOtherSessions();
    void testSessionEndFailure();
    void testMaintenance();
    void testManage();
    void testMaintenanceCard();
    void testMaintenanceStart();
    void testMaintenanceFinish();
    void testReports();
    void testFaults();
    void testManageSessions();
    void testProjectSwitch();
    void testWallClock();
    void testTimeouts();
    void testUiPlugins();
    void testFooterClockAndLockscreenStatus();
    void testFirmwareUpdate(bool reset);
    void testDisplayNames();
    void testPluginScreens();
    void testAckMessageIds();
    // Introductions and documentation (ATT-1568).
    void testIntroductionRequest();
    void testDocumentation();
    void testResourcePictures();
    void testResourcePictureFailures();
    void testThumbnailTaps();
    void testBillingBesidePictures();
    void testIntroductionGrant();
    void testReaderMassIntroduction();
    void testBilling();
    void testRunningCost();
    void testTopUp();
    void testBillingBesideOtherOffers();
    void testBillingBesideSessions();
    void testTopUpDuringFirmwareUpdate();
};

// Parses each display-name field with the production API (ATT-1385): display-names.test.cpp.
void testDisplayNameParsing();
