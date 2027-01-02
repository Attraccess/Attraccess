// The reader display pictures of the manual: the production screens with a made-up workshop, in English and German.
// scripts/docs/screenshots/reader.mjs builds this program, runs it once per picture and converts what it writes.
//   attractap-docs-pictures                                      lists the pictures
//   attractap-docs-pictures <name> <en|de> <photos> <output>     writes <output>/<name>.rgba
#include "controlled-clock.hpp"
#include "reader/workflow.hpp"

#include "mbedtls/base64.h"

#include <iterator>

namespace
{
using FirmwareI18n::Message;

constexpr int64_t Now = 1797340320; // Tuesday, 15 December 2026, 14:12 at the reader, like the reservation fixtures
constexpr int UtcOffset = 60;
constexpr uint32_t Laser = 1, Printer = 2, Cnc = 3, Saw = 4, Door = 5, Bench = 6;
constexpr const char *CardSession = "cs-1";

std::string isoAt(int64_t epoch)
{
    char text[32];
    const auto at = static_cast<time_t>(epoch);
    std::strftime(text, sizeof text, "%Y-%m-%dT%H:%M:%SZ", gmtime(&at));
    return text;
}

std::string readFile(const std::filesystem::path &path)
{
    std::ifstream file(path, std::ios::binary);
    if (!file) throw std::runtime_error("Missing file " + path.string());
    return {std::istreambuf_iterator<char>(file), {}};
}

std::string base64(const std::string &bytes)
{
    size_t length = 0;
    std::string text((bytes.size() + 2) / 3 * 4 + 1, '\0');
    mbedtls_base64_encode(reinterpret_cast<unsigned char *>(text.data()), text.size(), &length,
                          reinterpret_cast<const unsigned char *>(bytes.data()), bytes.size());
    text.resize(length);
    return text;
}

struct Session
{
    uint32_t id;
    std::string username, displayName;
    int runningSeconds = 3600;
    int stopsIn = -1; // seconds; negative: no automatic stop
    int room = 4 * 3600; // seconds it may still be extended by
    bool canManage = false;
};

struct Resource
{
    uint32_t id;
    std::string name, description;
    std::string price{}; // JSON
    std::vector<Session> sessions{};
    unsigned limit = 1;
    std::function<void(JsonObject)> more{};
};

class Pictures
{
public:
    Pictures(bool german, std::filesystem::path photos, std::filesystem::path output)
        : german(german), photos(std::move(photos)), reader(output)
    {
        hostFreezeMillis();
        TestClock::set(Now);
        WallClock::onServerTime(Now * 1000, UtcOffset);
        reader.userLocale = german ? "de" : "en";
        reader.cardSessionId = CardSession;
        reader.server.push("READER_AUTHENTICATED", std::string("{\"name\":\"") + t("Workshop", "Werkstatt") + "\",\"language\":\"" +
                                                       reader.userLocale + R"(","capabilities":{"maintenance":true}})");
        reader.pump();
        be("ben.schulz", "Ben Schulz");
        list({laser(), cnc(), door()}, false);
        const auto deadline = millis() + 10000;
        while (!onScreen(Display::resourceListScreen) && static_cast<int32_t>(deadline - millis()) > 0) reader.pump();
        servePhotos();
    }
    ~Pictures() { std::filesystem::remove_all(reader.storage); }

    static const std::vector<std::pair<const char *, void (Pictures::*)()>> &all();

private:
    const bool german;
    const std::filesystem::path photos;
    ReaderWorkflow reader;
    size_t photosServed = 0;

    // ----- Words and people ------------------------------------------------------------------------------------------
    const char *t(const char *english, const char *inGerman) const { return german ? inGerman : english; }
    std::string m(Message message) const { return FirmwareI18n::messageText(message, reader.userLocale); }
    void be(const char *username, const char *displayName) { reader.username = username; reader.displayName = displayName; }

    // ----- The workshop ----------------------------------------------------------------------------------------------
    // Names short enough for a row of the list.
    Resource laser() const { return {Laser, "Epilog Fusion", "610 × 305 mm · 40 W", R"({"use":"1,00 EUR","min":"0,10 EUR"})"}; }
    Resource printer() const { return {Printer, "Prusa MK4 #1", "250 × 210 × 220 mm", R"({"use":"0,50 EUR","min":"0,01 EUR"})"}; }
    Resource cnc() const { return {Cnc, "Shapeoko CNC", "838 × 838 × 95 mm", R"({"use":"2,00 EUR","min":"0,25 EUR","meter":true})"}; }
    Resource saw() const { return {Saw, "Festool Kapex KS 120", "Ø 260 mm · 1600 W"}; }
    Resource door() const
    {
        Resource door{Door, t("Workshop door", "Werkstatttür"), ""};
        door.more = [](JsonObject r) { r["type"] = "door"; };
        return door;
    }
    Session own(int runningSeconds = 1426) const { return {71, reader.username, reader.displayName, runningSeconds}; }

    static void write(JsonObject entry, const Session &session)
    {
        entry["id"] = session.id;
        entry["user"]["username"] = session.username;
        entry["user"]["displayName"] = session.displayName;
        entry["startTime"] = isoAt(Now - session.runningSeconds);
        entry["startTimeUtcOffsetMinutes"] = UtcOffset;
        if (session.canManage) entry["canManage"] = true;
        writeStop(entry, session.stopsIn, session.room);
    }
    static void writeStop(JsonObject entry, int stopsIn, int room)
    {
        if (stopsIn < 0) return;
        entry["autoEndAt"] = isoAt(Now + stopsIn);
        entry["autoEndUtcOffsetMinutes"] = UtcOffset;
        entry["autoEndInSeconds"] = stopsIn;
        entry["hasMaxSessionTime"] = true;
        entry["extendLimitInSeconds"] = stopsIn + room;
    }

    // The resource list as the server writes it; `more` adds to the whole message.
    void list(const std::vector<Resource> &resources, bool signedIn = true, const std::function<void(JsonObject)> &more = {})
    {
        JsonDocument doc;
        doc["messageId"] = ++reader.listVersion;
        doc["revision"] = reader.listVersion;
        if (reader.server.count("REQUEST_RESOURCE_LIST")) doc["requestId"] = reader.requestIdOf("REQUEST_RESOURCE_LIST");
        doc["authenticatedUsername"] = signedIn ? reader.username : "";
        if (signedIn)
        {
            doc["authenticatedDisplayName"] = reader.displayName;
            doc["billing"]["currency"] = "EUR";
        }
        for (const Resource &resource : resources)
        {
            auto r = doc["resources"].add<JsonObject>();
            r["id"] = resource.id;
            r["name"] = resource.name;
            r["description"] = resource.description;
            r["type"] = "machine";
            r["isHealthy"] = true;
            r["maxParallelSessions"] = resource.limit;
            r["activeSessionCount"] = resource.sessions.size();
            r["canStart"] = resource.sessions.size() < resource.limit;
            if (std::filesystem::exists(photos / (std::to_string(resource.id) + "-thumb.jpg"))) r["imageVersion"] = "v1";
            if (signedIn)
            {
                r["hasIntroduction"] = true;
                r["requiresSupervisor"] = false;
                if (!resource.price.empty()) r["price"] = serialized(resource.price);
            }
            for (const Session &session : resource.sessions)
            {
                auto entry = r["activeUsageSessions"].add<JsonObject>();
                write(entry, session);
                const bool isOwn = signedIn && session.username == reader.username;
                if (isOwn) r["ownUsageSession"] = entry;
                if (isOwn || r["activeUsageSession"].isNull()) r["activeUsageSession"] = entry;
            }
            if (resource.more) resource.more(r);
        }
        if (more) more(doc.as<JsonObject>());
        push("RESOURCE_LIST", doc);
        servePhotos();
    }

    // Pictures of the machines, one request after the other, in the pieces the server cuts them into.
    void servePhotos()
    {
        constexpr const char *Type = "GET_RESOURCE_IMAGE";
        for (int quiet = 0; quiet < 2;)
        {
            const size_t requests = reader.server.count(Type);
            if (requests == photosServed)
            {
                reader.pump(200);
                ++quiet;
                continue;
            }
            quiet = 0;
            photosServed = requests;
            const JsonDocument sent = reader.server.last(Type);
            const JsonObjectConst wanted = sent["data"]["payload"];
            const std::string jpeg = readFile(photos / (std::to_string(wanted["resourceId"].as<int>()) + "-" + wanted["variant"].as<std::string>() + ".jpg"));
            const size_t offset = wanted["offset"].as<size_t>();
            answer(Type, "\"offset\":" + std::to_string(offset) + ",\"size\":" + std::to_string(jpeg.size()) + ",\"data\":\"" +
                             base64(jpeg.substr(offset, 12 * 1024)) + "\"");
        }
    }

    // ----- Server, card and finger -------------------------------------------------------------------------------------
    void push(const char *type, const JsonDocument &payload)
    {
        std::string text;
        serializeJson(payload, text);
        push(type, text);
    }
    void push(const char *type, const std::string &payload)
    {
        reader.server.push(type, payload);
        reader.pump();
    }
    // The server's answer to the last request of this type.
    void answer(const char *type, const std::string &body)
    {
        push(type, "{\"requestId\":" + std::to_string(reader.requestIdOf(type)) + "," + body + "}");
    }
    static std::string quoted(const std::string &text)
    {
        JsonDocument doc;
        doc.set(text);
        std::string json;
        serializeJson(doc, json);
        return json;
    }

    static bool onScreen(IScreen &screen) { return lv_screen_active() == screen.getScreen(); }
    static lv_obj_t *visibleLabel(lv_obj_t *root, const std::string &start)
    {
        if (lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) return nullptr;
        if (lv_obj_check_type(root, &lv_label_class) && !std::string(lv_label_get_text(root)).rfind(start, 0)) return root;
        for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
            if (auto *found = visibleLabel(lv_obj_get_child(root, i), start)) return found;
        return nullptr;
    }
    // Taps the button, tile or row whose text begins like this. A title with the same text is no button.
    void tap(const std::string &start, lv_obj_t *root = lv_screen_active())
    {
        const std::function<lv_obj_t *(lv_obj_t *)> find = [&](lv_obj_t *object) -> lv_obj_t * {
            if (lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN)) return nullptr;
            for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i)
                if (auto *found = find(lv_obj_get_child(object, i))) return found;
            const bool button = object != root && lv_obj_has_flag(object, LV_OBJ_FLAG_CLICKABLE) && !lv_obj_has_flag(object, LV_OBJ_FLAG_SCROLLABLE);
            return button && visibleLabel(object, start) ? object : nullptr;
        };
        lv_obj_t *target = find(root);
        if (!target) throw std::runtime_error("Nothing to tap: " + start + "; on screen:" + visibleTexts(root));
        for (const auto event : {LV_EVENT_PRESSED, LV_EVENT_RELEASED, LV_EVENT_CLICKED}) lv_obj_send_event(target, event, nullptr);
        reader.pump();
    }
    void tap(Message message) { tap(m(message)); }

    void signIn(const std::vector<Resource> &resources, const std::function<void(JsonObject)> &more = {})
    {
        reader.login(false);
        list(resources, true, more);
    }
    // Signs in and opens the first machine.
    void open(const Resource &resource, const std::function<void(JsonObject)> &more = {})
    {
        signIn({resource, door()}, more);
        reader.openResource(resource.name.c_str());
        servePhotos();
    }

    // What the picture must say, so a changed screen fails here instead of ending up in the manual.
    void take(const char *name, IScreen &screen, std::initializer_list<std::string> texts)
    {
        // The countdown of the sign-in starts again with every touch; colours and fades have settled.
        reader.pump(600);
        lv_obj_send_event(lv_screen_active(), LV_EVENT_PRESSED, nullptr);
        reader.pump();
        TestClock::set(Now);
        if (!onScreen(screen)) throw std::runtime_error("Another screen than expected:" + visibleTexts(lv_screen_active()));
        for (const std::string &text : texts)
            if (!visibleLabel(lv_screen_active(), text)) throw std::runtime_error("Not shown: " + text + "; on screen:" + visibleTexts(lv_screen_active()));
        reader.display.capture(reader.output, name);
    }

    // ----- What the reservations and printers plugins add ----------------------------------------------------------------
    void slot(const char *place, const char *key, const JsonDocument &tree, const char *owner = "reservations", int resource = Laser)
    {
        static uint32_t revision = 0;
        JsonDocument doc;
        doc["resourceId"] = resource;
        doc["slot"] = place;
        doc["revision"] = ++revision;
        doc["owner"] = owner;
        doc["key"] = key;
        doc["serverNowMs"] = Now * 1000;
        doc["tree"] = tree;
        push("UI_SLOT_UPDATE", doc);
    }
    void reservationTile(const char *caption)
    {
        JsonDocument tile;
        tile["t"] = "button";
        tile["id"] = "bookings";
        tile["text"] = t("Reserve", "Reservieren");
        tile["caption"] = caption;
        slot("resource.details.actions", "actions", tile);
    }
    void slotText(const char *place, const char *text)
    {
        JsonDocument node;
        node["t"] = "text";
        node["text"] = text;
        slot(place, "text", node);
    }
    // A screen from the fixtures the plugins' screens are checked with, for our machine.
    void pluginScreen(const char *name, const char *fixture, int resource, const std::string &title, std::initializer_list<const char *> fixtureNames)
    {
        std::string text = readFile(std::filesystem::path(ATTRACTAP_UI_FIXTURES) / "screens" / (std::string(fixture) + "-" + reader.userLocale + ".json"));
        for (const std::string machine : fixtureNames)
            for (size_t at; (at = text.find(machine)) != std::string::npos;) text.replace(at, machine.size(), title);
        JsonDocument doc;
        if (deserializeJson(doc, text, DeserializationOption::NestingLimit(32))) throw std::runtime_error("Unreadable fixture");
        doc["payload"]["cardSessionId"] = CardSession;
        doc["payload"]["resourceId"] = resource;
        JsonDocument payload;
        payload.set(doc["payload"]);
        push("UI_SCREEN_OPEN", payload);
        take(name, Display::pluginScreen, {});
    }
    void reservation(const char *name, const char *fixture)
    {
        open(laser());
        reservationTile(t("2 bookings of yours", "2 eigene Buchungen"));
        tap(t("Reserve", "Reservieren"));
        pluginScreen(name, fixture, Laser, laser().name, {"Laser cutter", "Lasercutter"});
    }
    void printerPage(const char *name, const char *fixture)
    {
        const Resource bambu{Printer, "Bambu Lab H2S", "340 × 320 × 340 mm"};
        open(bambu);
        JsonDocument tile;
        tile["t"] = "button";
        tile["id"] = "printer";
        tile["text"] = t("3D printer", "3D-Drucker");
        slot("resource.details.actions", "tile", tile, "printers", Printer);
        tap(t("3D printer", "3D-Drucker"));
        pluginScreen(name, fixture, Printer, bambu.name, {"H2S Workshop"});
    }

    // ----- Signing in, starting and stopping --------------------------------------------------------------------------
    void lock()
    {
        tap(laser().name);
        servePhotos();
        take("lock", Display::lockscreen, {laser().name, "14:12"});
    }
    void resourceList()
    {
        Resource untrained = cnc();
        untrained.more = [](JsonObject r) { r["hasIntroduction"] = false; };
        signIn({laser(), untrained, door()});
        take("resource-list", Display::resourceListScreen, {laser().name, m(Message::Open)});
    }
    void usageStarted()
    {
        signIn({laser(), cnc(), door()});
        tap(Message::Start);
        servePhotos();
        answer("START_RESOURCE_USAGE_SESSION", R"("success":true)");
        Resource running = laser();
        running.sessions = {own(0)};
        list({running, cnc(), door()});
        take("usage-started", Display::statusScreen, {laser().name});
    }
    void resourcePage()
    {
        Resource machine = laser();
        machine.more = [](JsonObject r) { r["hasDocumentation"] = r["canRequestMaintenance"] = true; };
        open(machine);
        slotText("resource.details.status", t("free until 15:00", "frei bis 15:00"));
        slotText("resource.details.card", t("Then reserved by Anna until 16:00", "Dann reserviert von Anna bis 16:00"));
        reservationTile(t("2 bookings of yours", "2 eigene Buchungen"));
        take("resource-page", Display::resourceDetailsScreen, {m(Message::UseResource)});
    }
    Resource ownSession()
    {
        Resource machine = laser();
        machine.sessions = {own()};
        machine.sessions[0].stopsIn = 2 * 3600;
        machine.more = [](JsonObject r) {
            r["hasDocumentation"] = r["canSwitchProject"] = true;
            r["ownProjectId"] = 4;
            r["ownProjectName"] = "Robotik AG";
        };
        return machine;
    }
    void openOwnSession()
    {
        open(ownSession());
        push("RESOURCE_USAGE_STATS",
             "{\"resourceId\":1,\"requestId\":" + std::to_string(reader.requestIdOf("RESOURCE_USAGE_STATS")) +
                 R"(,"usage":{"id":71,"meters":[{"name":")" + t("Power (kWh)", "Strom (kWh)") +
                 R"(","value":"0.4"}],"operatingDurationMs":1200000,"isOperating":true,"cost":{"state":"amount","total":"3,40 EUR",)"
                 R"("rows":[{"kind":"use","amount":"1,00 EUR"},{"kind":"minutes","minutes":24,"rate":"0,10 EUR","amount":"2,40 EUR"}]}}})");
    }
    void usageDetails()
    {
        openOwnSession();
        take("usage-details", Display::resourceDetailsScreen, {m(Message::EndSession)});
    }
    void runningCost()
    {
        openOwnSession();
        reader.openCard();
        take("running-cost", Display::billingTableScreen, {"1,00 EUR", "2,40 EUR"});
    }
    void sessionSummary()
    {
        openOwnSession();
        tap(Message::EndSession);
        answer("STOP_RESOURCE_USAGE_SESSION", R"("success":true,"durationSeconds":1426,"endedOwnSession":true,"billingSummary":{"amount":340,"total":"3,40 EUR"})");
        take("session-summary", Display::sessionSummaryScreen, {"00:23:46", "3,40 EUR"});
    }
    void sessionNotEnded()
    {
        openOwnSession();
        tap(Message::EndSession);
        answer("STOP_RESOURCE_USAGE_SESSION", std::string(R"("success":false,"error":"SESSION_END_DEVICE_FAILED","failure":{"kind":"no-answer","deviceName":")") +
            t("Laser plug", "Laser-Steckdose") + R"(","usageId":71,"canForceEnd":true,"canContactManager":true})");
        take("session-not-ended", Display::sessionEndFailureScreen, {t("Device: Laser plug", "Gerät: Laser-Steckdose")});
    }
    void usageEndForm()
    {
        openOwnSession();
        tap(Message::EndSession);
        push("RESOURCE_USAGE_FORM_REQUEST", std::string(R"({"resourceId":1,"action":"end","forms":[{"id":8,"name":")") + t("Clean-up", "Aufräumen") + R"(","fieldCount":2}]})");
        push("RESOURCE_USAGE_FORM_FIELDS",
             std::string(R"({"resourceId":1,"action":"end","formId":8,"offset":0,"totalFieldCount":2,"fields":[{"id":9,"name":")") +
                 t("Which material?", "Welches Material?") + R"(","type":"select","isRequired":true,"options":{"options":["MDF","PMMA",)" +
                 t("\"Leather\",\"Paper\"", "\"Leder\",\"Papier\"") + R"(]}},{"id":10,"name":")" + t("Leftovers cleared away", "Reste entsorgt") +
                 R"(","type":"boolean","isRequired":false}]})");
        take("usage-end-form", Display::formsScreen, {});
    }
    void sessionsElsewhere()
    {
        struct Running { uint32_t id; std::string name; int runningSeconds, stopsIn; };
        const std::vector<Running> sessions = {{41, printer().name, 5400, 11 * 60}, {42, cnc().name, 1800, 3 * 3600}, {43, saw().name, 48 * 60, -1}};
        signIn({laser(), door()}, [&](JsonObject doc) {
            for (const Running &session : sessions)
            {
                auto entry = doc["sessionsElsewhere"]["sessions"].add<JsonObject>();
                entry["id"] = session.id;
                entry["resourceId"] = 500 + session.id;
                entry["resourceName"] = session.name;
                entry["startTime"] = isoAt(Now - session.runningSeconds);
                entry["startTimeUtcOffsetMinutes"] = UtcOffset;
                entry["runningSeconds"] = session.runningSeconds;
                writeStop(entry, session.stopsIn, 3600);
            }
            doc["sessionsElsewhere"]["total"] = sessions.size();
        });
        tap(printer().name);
        take("sessions-elsewhere", Display::sessionsElsewhereScreen, {printer().name, saw().name});
    }
    void stopWarning()
    {
        Resource machine = saw();
        machine.sessions = {{71, "ben.schulz", "Ben Schulz", 3600, 305}};
        list({machine, cnc(), door()}, false);
        hostAdvanceMillis(6000);
        reader.pump();
        take("stop-warning", Display::stopWarningScreen, {machine.name});
    }

    // ----- When something goes wrong ------------------------------------------------------------------------------------
    void signInFailed()
    {
        reader.tapCard();
        push("CARD_AUTHENTICATION_DATA", R"({"error":"CARD_NOT_FOUND"})");
        take("sign-in-failed", Display::statusScreen, {});
    }
    void buttonError()
    {
        signIn({laser(), cnc(), door()});
        tap(Message::Start);
        reader.failAction("START_RESOURCE_USAGE_SESSION", "RESOURCE_LOCKED");
        list({laser(), cnc(), door()});
        take("button-error", Display::resourceListScreen, {LV_SYMBOL_WARNING});
    }
    void genericError()
    {
        const char *light = t("Light", "Licht");
        Resource machine = ownSession();
        const auto fields = machine.more;
        machine.more = [&](JsonObject r) {
            fields(r);
            auto button = r["flowButtons"].add<JsonObject>();
            button["id"] = "light";
            button["label"] = light;
        };
        open(machine);
        tap(light);
        list({ownSession(), door()});
        reader.failAction("TRIGGER_FLOW_BUTTON", "RESOURCE_LOCKED");
        take("generic-error", Display::statusScreen, {});
    }

    // ----- Money -------------------------------------------------------------------------------------------------------
    void openBalance()
    {
        signIn({laser(), cnc(), door()});
        tap("€");
        answer("BILLING_GET_BALANCE", R"("balance":"24,90 EUR","negative":false,"currency":"EUR","topUpAvailable":true,"runningSession":false)");
    }
    void balance()
    {
        openBalance();
        take("balance", Display::balanceScreen, {"24,90 EUR", m(Message::TopUpBalance)});
    }
    void topUp()
    {
        openBalance();
        tap(Message::TopUpBalance);
        take("top-up", Display::topUpAmountsScreen, {"20 EUR"});
    }
    void prices()
    {
        open(cnc());
        reader.openCard();
        answer("BILLING_GET_PRICES", R"("resourceId":3,"factor":50,"rows":[{"kind":"use","amount":"2,00 EUR"},{"kind":"minute","amount":"0,25 EUR"},{"kind":"meter","name":")" +
                                         std::string(t("Power", "Strom")) + R"(","amount":"0,35 EUR"}])");
        take("prices", Display::billingTableScreen, {"2,00 EUR", "0,25 EUR"});
    }

    // ----- Introductions, documentation and supervision ------------------------------------------------------------------
    void introductionRequest()
    {
        Resource machine = cnc();
        machine.price.clear();
        machine.more = [](JsonObject r) {
            r["hasIntroduction"] = false;
            r["hasDocumentation"] = r["canRequestMaintenance"] = true;
            r["introducers"].add("clara.vogt");
            r["introducerDisplayNames"].add("Clara Vogt");
            auto request = r["introductionRequest"].to<JsonObject>();
            request["state"] = "allowed";
            for (const char *name : {"Clara Vogt", "David Kern"}) request["receivers"].add(name);
            request["receiverCount"] = 2;
        };
        open(machine);
        take("introduction-request", Display::resourceDetailsScreen, {m(Message::RequestIntroduction)});
    }
    void documentationChapter()
    {
        Resource machine = laser();
        machine.more = [](JsonObject r) { r["hasDocumentation"] = true; };
        open(machine);
        tap(Message::Documentation);
        const std::vector<const char *> titles = {t("Safety", "Sicherheit"), t("Before you start", "Vor dem Start"), t("Materials", "Materialien")};
        const auto respond = [&](bool chapter) {
            JsonDocument body;
            body["requestId"] = reader.requestIdOf("GET_DOCUMENTATION");
            body["kind"] = "markdown";
            body["version"] = "v1";
            body["truncated"] = false;
            body["webUrl"] = "https://workshop.example.org/resources/1/documentation";
            if (!chapter)
                for (size_t i = 0; i < titles.size(); ++i)
                {
                    auto page = body["pages"].add<JsonObject>();
                    page["title"] = titles[i];
                    page["chapter"] = i + 1;
                    page["part"] = 1;
                }
            else
            {
                body["page"] = 0;
                body["links"].to<JsonArray>();
                const auto block = [&](const char *kind) {
                    auto added = body["blocks"].add<JsonObject>();
                    added["t"] = kind;
                    return added;
                };
                block("q")["r"].add(t("Never leave the running laser alone. Emergency stop: the red button at the front right.",
                                      "Den laufenden Laser nie allein lassen. Not-Aus: der rote Knopf vorne rechts."));
                block("h")["x"] = t("Every time", "Bei jeder Nutzung");
                for (const char *text : {t("Extraction on, lid closed", "Absaugung an, Deckel zu"), t("Fire blanket within reach", "Löschdecke in Reichweite"),
                                         t("Only materials from the list", "Nur Materialien aus der Liste")})
                {
                    auto item = block("li");
                    item["d"] = 0;
                    item["m"] = "";
                    item["r"].add(text);
                }
            }
            push("GET_DOCUMENTATION", body);
        };
        respond(false);
        tap(titles[0]);
        respond(true);
        take("documentation-chapter", Display::documentationScreen, {});
    }
    void supervisionRequest()
    {
        Resource machine = cnc();
        machine.more = [](JsonObject r) { r["hasIntroduction"] = false; r["requiresSupervisor"] = true; };
        signIn({machine, door()});
        tap(Message::Supervision);
        take("supervision-request", Display::supervisionScreen, {"Ben Schulz"});
    }
    // Clara Vogt gives introductions for the CNC and looks after it.
    Resource managedCnc() const
    {
        Resource machine = cnc();
        machine.more = [this](JsonObject r) {
            r["canManageMaintenance"] = true;
            r["canRequestMaintenance"] = false;
            auto maintenance = r["maintenanceManagement"].to<JsonObject>();
            maintenance["licensed"] = true;
            maintenance["openReports"] = 2;
            maintenance["newestReportAgeSeconds"] = 2 * 3600 + 60;
            auto group = r["introductionManagement"]["groups"].add<JsonObject>();
            group["id"] = 4;
            group["name"] = t("Wood", "Holz");
            group["resourceCount"] = 3;
        };
        return machine;
    }
    void openManage()
    {
        be("clara.vogt", "Clara Vogt");
        open(managedCnc());
        tap(LV_SYMBOL_SETTINGS);
    }
    void manage()
    {
        openManage();
        take("manage", Display::manageScreen, {m(Message::GrantIntroduction), m(Message::MassIntroduction), m(Message::ManageStartMaintenance)});
    }
    void introductionGive()
    {
        openManage();
        tap(Message::GrantIntroduction);
        reader.nfc.setPresent(1, true); reader.pump();
        reader.nfc.setPresent(1, false); reader.pump();
        push("INTRODUCTION_GRANT_CARD", "{\"resourceId\":3,\"detectionId\":" + std::to_string(reader.server.last("CARD_DETECTED")["data"]["payload"]["detectionId"].as<uint32_t>()) +
                                            R"(,"grantId":"grant-1","displayName":"Elif Aydin"})");
        take("introduction-give", Display::introductionTargetScreen, {"Elif Aydin"});
    }
    void massIntroduction()
    {
        openManage();
        tap(Message::MassIntroduction);
        tap(Message::StartMassIntroduction);
        JsonDocument doc;
        doc["requestId"] = reader.requestIdOf("START_MASS_INTRODUCTION");
        doc["sessionId"] = "one";
        doc["targetName"] = cnc().name;
        doc["introducerUsername"] = reader.username;
        doc["introducerDisplayName"] = reader.displayName;
        doc["remainingMs"] = 900000;
        doc["startedAtReader"] = true;
        doc["codeChangesInMs"] = 10000;
        doc["codePeriodMs"] = 10000;
        doc["joinUrl"] = "https://workshop.example.org/mass-introduction/3f1c2b7e-7a51-4f0e-9d1c-2f6f3a1b9c55";
        for (const char *code : {"482913", "207655", "731048"}) doc["codes"].add(code);
        push("MASS_INTRODUCTION_START", doc);
        answer("START_MASS_INTRODUCTION", R"("success":true)");
        take("mass-introduction", Display::massIntroductionScreen, {"482 913"});
    }

    // ----- Maintenance and other people's sessions -----------------------------------------------------------------------
    void maintenanceCard()
    {
        be("clara.vogt", "Clara Vogt");
        Resource machine = managedCnc();
        const auto fields = machine.more;
        machine.price.clear();
        machine.more = [&](JsonObject r) {
            fields(r);
            r["maintenanceManagement"]["openReports"] = 0;
            r["maintenanceManagement"]["newestReportAgeSeconds"] = nullptr;
            r["isUnderMaintenance"] = r["hasDocumentation"] = true;
            auto listed = r["maintenance"].to<JsonObject>();
            listed["count"] = 1;
            listed["reason"] = t("Spindle bearing broken, spare part ordered.", "Spindellager defekt, Ersatzteil ist bestellt.");
            listed["reasonShortened"] = false;
            listed["startTime"] = isoAt(Now - 3600);
            listed["startTimeUtcOffsetMinutes"] = UtcOffset;
            listed["endTime"] = isoAt(Now + 108 * 60); // 16:00
            listed["endTimeUtcOffsetMinutes"] = UtcOffset;
            listed["overdue"] = false;
        };
        open(machine);
        take("maintenance-card", Display::resourceDetailsScreen, {machine.name});
    }
    void maintenanceStart()
    {
        openManage();
        tap(Message::ManageStartMaintenance);
        tap(LV_SYMBOL_KEYBOARD);
        Display::maintenanceReasonScreen.setText(t("Spindle bearing broken", "Spindellager defekt"));
        tap(Message::ApplyText);
        tap("4 ");
        take("maintenance-start", Display::maintenanceStartScreen, {});
    }
    void maintenanceReport()
    {
        openManage();
        tap(Message::ReportedProblems);
        const auto report = [&](int id, const std::string &text, const char *reporter, int64_t at) {
            return "{\"id\":" + std::to_string(id) + ",\"text\":" + quoted(text) + ",\"reporter\":\"" + reporter + "\",\"createdAt\":\"" + isoAt(at) +
                   "\",\"createdAtUtcOffsetMinutes\":60}";
        };
        const std::string first = report(41, t("The spindle grinds and stops in the middle of a cut, mostly with aluminium above 8000 rpm. I stopped the job, the workpiece is still on the table.",
                                               "Die Spindel schleift und bleibt mitten im Schnitt stehen, vor allem bei Alu ab 8000 U/min. Ich habe den Auftrag abgebrochen, das Werkstück liegt noch auf dem Tisch."),
                                         "David Kern", Now - 2 * 3600);
        answer("MAINTENANCE_REPORTS", R"("resourceId":3,"success":true,"page":1,"limit":4,"total":2,"reports":[)" + first + "," +
                                          report(42, t("The dust hose has a tear", "Der Absaugschlauch hat einen Riss"), "Ben Schulz", Now - 26 * 3600) + "]");
        tap("David Kern");
        answer("MAINTENANCE_REPORT", R"("resourceId":3,"success":true,"report":)" + first);
        take("maintenance-report", Display::manageTextScreen, {m(Message::ManageStartMaintenance)});
    }
    void otherSessions()
    {
        be("clara.vogt", "Clara Vogt");
        Resource bench{Bench, t("Soldering bench", "Lötplatz"), ""};
        bench.limit = 6;
        bench.sessions = {{81, "anna.berger", "Anna Berger", 3600, 11 * 60, 4 * 3600, true},
                          {82, "ben.schulz", "Ben Schulz", 3000, 48 * 60, 0, true},
                          {83, "david.kern", "David Kern", 1800, 108 * 60, 4 * 3600, true}};
        bench.more = [](JsonObject r) { r["canManageSessions"] = true; };
        open(bench);
        tap(LV_SYMBOL_SETTINGS);
        tap(Message::OtherSessionsTitle);
        take("other-sessions", Display::otherSessionsScreen, {"Anna Berger", "David Kern"});
    }
    void rebootConfirm()
    {
        reader.openDrawer();
        tap(m(Message::Reboot), lv_layer_top());
        take("reboot-confirm", Display::confirmScreen, {});
    }

    void reserveSuggestions() { reservation("reserve-suggestions", "suggestions"); }
    void reserveTime() { reservation("reserve-time", "time"); }
    void reserveOwnBookings() { reservation("reserve-own-bookings", "own-bookings"); }
    void reserveBooking() { reservation("reserve-booking", "booking"); }
    void printerPrint() { printerPage("printer-print", "printer-printing"); }
    void printerFilament() { printerPage("printer-filament", "printer-filament"); }
};

const std::vector<std::pair<const char *, void (Pictures::*)()>> &Pictures::all()
{
    static const std::vector<std::pair<const char *, void (Pictures::*)()>> pictures = {
        {"lock", &Pictures::lock},
        {"resource-list", &Pictures::resourceList},
        {"usage-started", &Pictures::usageStarted},
        {"resource-page", &Pictures::resourcePage},
        {"usage-details", &Pictures::usageDetails},
        {"session-summary", &Pictures::sessionSummary},
        {"sessions-elsewhere", &Pictures::sessionsElsewhere},
        {"session-not-ended", &Pictures::sessionNotEnded},
        {"sign-in-failed", &Pictures::signInFailed},
        {"button-error", &Pictures::buttonError},
        {"generic-error", &Pictures::genericError},
        {"balance", &Pictures::balance},
        {"prices", &Pictures::prices},
        {"running-cost", &Pictures::runningCost},
        {"top-up", &Pictures::topUp},
        {"stop-warning", &Pictures::stopWarning},
        {"introduction-request", &Pictures::introductionRequest},
        {"documentation-chapter", &Pictures::documentationChapter},
        {"reserve-suggestions", &Pictures::reserveSuggestions},
        {"reserve-time", &Pictures::reserveTime},
        {"reserve-own-bookings", &Pictures::reserveOwnBookings},
        {"reserve-booking", &Pictures::reserveBooking},
        {"printer-print", &Pictures::printerPrint},
        {"printer-filament", &Pictures::printerFilament},
        {"usage-end-form", &Pictures::usageEndForm},
        {"supervision-request", &Pictures::supervisionRequest},
        {"manage", &Pictures::manage},
        {"introduction-give", &Pictures::introductionGive},
        {"mass-introduction", &Pictures::massIntroduction},
        {"maintenance-card", &Pictures::maintenanceCard},
        {"maintenance-start", &Pictures::maintenanceStart},
        {"maintenance-report", &Pictures::maintenanceReport},
        {"other-sessions", &Pictures::otherSessions},
        {"reboot-confirm", &Pictures::rebootConfirm},
    };
    return pictures;
}
} // namespace

int main(int argc, char **argv)
{
    if (argc == 1)
    {
        for (const auto &[name, take] : Pictures::all()) std::cout << name << '\n';
        return 0;
    }
    if (argc != 5) return 2;
    for (const auto &[name, take] : Pictures::all())
    {
        if (std::string(name) != argv[1]) continue;
        try
        {
            Pictures pictures(std::string(argv[2]) == "de", argv[3], argv[4]);
            (pictures.*take)();
            return 0;
        }
        catch (const std::exception &error)
        {
            std::cerr << error.what() << std::endl;
            return 1;
        }
    }
    std::cerr << "No picture " << argv[1] << std::endl;
    return 2;
}
