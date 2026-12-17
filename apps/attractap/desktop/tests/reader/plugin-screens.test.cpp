#include "workflow.hpp"

#include "../controlled-clock.hpp"

// ATT-1572: plugin buttons on the resource page and the screens a plugin shows on a touch reader. The production
// application runs against hand-written server messages; the payloads are the shared fixtures of the firmware.
namespace {
const char *const ID = "scrAAAAAAAAAAAAAAAAAAA";

JsonDocument fixture(const std::string &name) {
    std::ifstream in(std::string(ATTRACTAP_UI_FIXTURES) + "/screens/" + name + ".json");
    JsonDocument doc;
    if (deserializeJson(doc, in, DeserializationOption::NestingLimit(32))) throw std::runtime_error("fixture " + name);
    return doc;
}
std::string payloadOf(const std::string &name, const char *id = ID, unsigned revision = 1, const char *session = "cs-1") {
    JsonDocument doc = fixture(name);
    JsonObject payload = doc["payload"];
    payload["screenId"] = id;
    payload["revision"] = revision;
    payload["cardSessionId"] = session;
    std::string json;
    serializeJson(payload, json);
    return json;
}
std::string closing(const char *id, const char *reason, const char *notice = "") {
    return std::string("{\"screenId\":") + (id ? std::string("\"") + id + "\"" : "null") + ",\"reason\":\"" + reason + "\"" + notice + "}";
}
bool onPluginScreen() { return lv_screen_active() == Display::pluginScreen.getScreen(); }
bool onDetails() { return lv_screen_active() == Display::resourceDetailsScreen.getScreen(); }
bool filled(const char *caption) {
    return lv_color_eq(lv_obj_get_style_bg_color(buttonOf(lv_screen_active(), caption), LV_PART_MAIN), DisplayTheme::primary());
}
} // namespace

void ReaderWorkflow::testPluginScreens()
{
    hostFreezeMillis();
    cardSessionId = "cs-1";
    boot();
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"de"})"); pump();
    const auto dismissed = [&](const char *id, const char *reason) {
        const auto doc = server.last("UI_SCREEN_DISMISSED");
        return doc["data"]["payload"]["screenId"] == id && doc["data"]["payload"]["reason"] == reason;
    };
    const auto slot = [&](const std::string &name, unsigned revision = 1) {
        JsonDocument doc = fixture(name);
        doc["payload"]["revision"] = revision;
        std::string json;
        serializeJson(doc["payload"], json);
        server.push("UI_SLOT_UPDATE", json, 900 + revision);
        pump();
    };
    const auto openDetails = [&](const char *language) {
        if (State::getApiState().userAuthenticated) { click(userLocale == "de" ? "Abmelden" : "Sign out"); list(false); pump(300); }
        active = false; activeUser.clear();
        userLocale = language;
        login();
        slot(std::string("slot-actions-") + language);
        if (!onDetails()) click("Lasercutter");
        assert(onDetails());
    };
    unsigned shown = 0;
    const auto open = [&](const std::string &name) {
        static std::string id;
        id = ID; id[21] = static_cast<char>('A' + ++shown % 26); id[20] = static_cast<char>('A' + shown / 26);
        touchCentre(buttonOf(lv_screen_active(), userLocale == "de" ? "Reservieren" : "Reserve"));
        server.push("UI_SCREEN_OPEN", payloadOf(name, id.c_str()), 70 + shown);
        pump(300);
        if (!onPluginScreen()) throw std::runtime_error("did not open: " + name);
        assert(server.last("ACK_UI_SCREEN_OPEN")["data"]["messageId"].as<uint32_t>() == 70 + shown);
        return id.c_str();
    };
    const auto close = [&](const char *id) { server.push("UI_SCREEN_CLOSE", closing(id, "done")); pump(300); assert(onDetails()); };

    assert(server.last("READER_FIRMWARE_INFO")["data"]["payload"]["capabilities"]["ui"]["screens"]["version"] == 1);

    // --- Every screen in both languages, with the layout check of each capture ----------------------------------
    for (const char *language : {"en", "de"}) {
        openDetails(language);
        display.capture(output, (std::string("plugin-00-details-") + language).c_str());
        int number = 0;
        for (const char *name : {"suggestions", "time", "time-change", "time-taken", "calendar", "calendar-today", "calendar-six-weeks",
                                 "calendar-today-selected", "months", "result", "result-waiting", "booking", "cancel", "limit",
                                 "own-bookings", "own-bookings-many"}) {
            const char *id = open(std::string(name) + "-" + language);
            char file[64];
            std::snprintf(file, sizeof file, "plugin-%02d-%s-%s", ++number, name, language);
            display.capture(output, file);
            close(id);
        }
        // In use by somebody else the page offers nothing of its own: the plugin's button is a tile all the same.
        assert(!filled(language[0] == 'd' ? "Reservieren" : "Reserve"));
        active = true; activeUser = "anna"; list();
        assert(!filled(language[0] == 'd' ? "Reservieren" : "Reserve"));
        display.capture(output, (std::string("plugin-00-details-in-use-") + language).c_str());
        active = false; activeUser.clear(); list();
        assert(!filled(language[0] == 'd' ? "Reservieren" : "Reserve"));
    }
    std::cout << "PASS plugin screens draw in English and German" << std::endl;

    // --- Taps -----------------------------------------------------------------------------------------------------
    openDetails("de");
    // A text in the body slot scrolls with the page above the tiles; neither squeezes the other.
    server.push("UI_SLOT_UPDATE", R"({"resourceId":1,"slot":"resource.details.body","revision":1,"owner":"reservations","key":"res",)"
        R"("serverNowMs":1000000,"tree":{"t":"col","c":[{"t":"text","text":"Frei bis 18:00,"},{"t":"text","text":"dann reserviert bis 19:00"}]}})", 69);
    pump(300);
    {
        display.capture(output, "plugin-00-details-with-text-de");
        lv_obj_t *row = buttonOf(lv_screen_active(), "Do 17. Dez., 14:00-15:00");
        lv_obj_scroll_to_view_recursive(row, LV_ANIM_OFF); pump();
        lv_area_t whole, shown, text;
        lv_obj_get_coords(row, &whole);
        shown = whole;
        assert(lv_obj_area_is_visible(row, &shown) && lv_area_get_height(&shown) == lv_area_get_height(&whole));
        lv_obj_get_coords(label(lv_screen_active(), "Frei bis 18:00,"), &text);
        assert(text.y2 < whole.y1 && lv_area_get_height(&whole) == 60);
        assert(whole.y2 < areaOf(buttonOf(lv_screen_active(), "Ressource verwenden")).y1);
    }
    auto taps = server.count("UI_ACTION");
    touchCentre(buttonOf(lv_screen_active(), "Fr 18. Dez., 15:00-17:00"));
    assert(server.count("UI_ACTION") == taps + 1);
    auto sent = server.last("UI_ACTION");
    JsonVariantConst tap = sent["data"]["payload"];
    const auto seq = tap["seq"].as<uint32_t>();
    assert(tap["cardSessionId"] == "cs-1" && tap["actionId"] == "booking" && tap["value"] == 42 && tap["screenId"].isNull());
    assert(tap["slot"]["resourceId"] == 1 && tap["slot"]["slot"] == "resource.details.actions" && tap["slot"]["key"] == "actions" &&
           tap["slot"]["owner"] == "reservations" && tap["slot"]["revision"] == 1);
    display.capture(output, "plugin-20-slot-button-busy");
    // Locked until the answer: neither another plugin button nor Start sends anything.
    const auto starts = server.count("START_RESOURCE_USAGE_SESSION");
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    touchCentre(buttonOf(lv_screen_active(), "Ressource verwenden"));
    assert(server.count("UI_ACTION") == taps + 1 && server.count("START_RESOURCE_USAGE_SESSION") == starts);
    // A screen for another card session never shows.
    server.push("UI_SCREEN_OPEN", payloadOf("booking-de", ID, 1, "cs-0"), 5); pump(300);
    assert(onDetails() && server.last("ACK_UI_SCREEN_OPEN")["data"]["messageId"] == 5);
    server.push("UI_SCREEN_OPEN", payloadOf("suggestions-de"), 6); pump(300);
    assert(onPluginScreen() && label(lv_screen_active(), "Lasercutter reservieren"));

    // The tapped button is busy, everything else is locked, and the next number is higher.
    touchCentre(buttonOf(lv_screen_active(), "2 Std."));
    touchCentre(buttonOf(lv_screen_active(), "4 Std."));
    assert(server.count("UI_ACTION") == taps + 2);
    sent = server.last("UI_ACTION"); tap = sent["data"]["payload"];
    assert(tap["seq"].as<uint32_t>() == seq + 1 && tap["actionId"] == "d120" && tap["screenId"] == ID && tap["revision"] == 1 && tap["slot"].isNull() && tap["value"].isNull());
    display.capture(output, "plugin-21-screen-button-busy");
    // An old revision is acked and changes nothing; a new one replaces the content in place and unlocks.
    server.push("UI_SCREEN_OPEN", payloadOf("time-de"), 7); pump(300);
    assert(server.last("ACK_UI_SCREEN_OPEN")["data"]["messageId"] == 7 && label(lv_screen_active(), "2 Std."));
    server.push("UI_SCREEN_OPEN", payloadOf("time-de", ID, 2), 8); pump(300);
    assert(onPluginScreen() && label(lv_screen_active(), "18:00"));

    // The timeline sends the minute, the calendar the day; a day that cannot be chosen sends nothing.
    const auto touchAt = [&](int x, int y) {
        display.touch = {static_cast<int16_t>(x), static_cast<int16_t>(y), true}; pump();
        display.touch.pressed = false; pump();
    };
    const auto bar = areaOf(Display::pluginScreen.timeline());
    touchAt(bar.x1 + 330, bar.y1 + 3);
    sent = server.last("UI_ACTION"); tap = sent["data"]["payload"];
    assert(tap["actionId"] == "bar" && tap["value"] == 540 && tap["revision"] == 2);
    display.capture(output, "plugin-22-timeline-busy");
    server.push("UI_SCREEN_OPEN", payloadOf("calendar-today-de", ID, 3)); pump(300);
    taps = server.count("UI_ACTION");
    const auto month = areaOf(Display::pluginScreen.calendar());
    touchAt(month.x1 + 90, month.y1 + 40); // the 1st has passed
    assert(server.count("UI_ACTION") == taps);
    touchAt(month.x1 + 90, month.y1 + 22 + 3 * 55 + 10); // 22 December
    sent = server.last("UI_ACTION"); tap = sent["data"]["payload"];
    assert(server.count("UI_ACTION") == taps + 1 && tap["actionId"] == "day" && tap["value"] == 22);
    display.capture(output, "plugin-23-calendar-busy");

    // Back asks the plugin for its previous screen; while that answer is awaited it closes.
    const auto back = [&] { touchAt(43, 43); };
    server.push("UI_SCREEN_OPEN", payloadOf("calendar-today-de", ID, 4)); pump(300);
    back();
    sent = server.last("UI_ACTION");
    assert(sent["data"]["payload"]["actionId"] == "_back" && onPluginScreen());
    display.capture(output, "plugin-24-back-waiting");
    back(); pump(300);
    assert(onDetails() && dismissed(ID, "back"));
    // The late answer must not open it again.
    server.push("UI_SCREEN_OPEN", payloadOf("suggestions-de", ID, 5)); pump(300);
    assert(onDetails() && dismissed(ID, "no-answer"));
    // "close": Back closes at once.
    taps = server.count("UI_ACTION");
    const char *id = open("suggestions-de");
    back(); pump(300);
    assert(onDetails() && dismissed(id, "back") && server.count("UI_ACTION") == taps + 1);
    std::cout << "PASS plugin taps, busy states, revisions and Back" << std::endl;

    // --- Beside balance and prices (ATT-1570) ----------------------------------------------------------------------
    billingCurrency = "EUR";
    prices[0] = R"({"use":"1,00 EUR","min":"0,25 EUR"})";
    openDetails("de");
    // The price stands above the tiles, the plugin's among them, and the reader's main action below all.
    const auto top = [&](const char *caption) { return areaOf(buttonOf(lv_screen_active(), caption)).y1; };
    const auto price = areaOf(label(lv_screen_active(), "1,00 EUR + 0,25 EUR/Min."));
    assert(price.y2 < top("Reservieren"));
    expectTexts({"Ressource verwenden"});
    display.capture(output, "plugin-25-details-with-price");
    // Whoever opens the balance while the plugin still answers stays there: the late screen is sent back.
    // The details have no balance button (ATT-1595): it is reached through the prices.
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    click("1,00 EUR + 0,25 EUR/Min.");
    click("€");
    const auto onBalance = [] { return lv_screen_active() == Display::balanceScreen.getScreen(); };
    assert(onBalance());
    server.push("UI_SCREEN_OPEN", payloadOf("suggestions-de", "scrBBBBBBBBBBBBBBBBBBB")); pump(300);
    assert(onBalance() && dismissed("scrBBBBBBBBBBBBBBBBBBB", "replaced"));
    const auto balanceRequest = requestIdOf("BILLING_GET_BALANCE");
    back(); pump(300);
    assert(lv_screen_active() == Display::billingTableScreen.getScreen());
    back(); pump(300);
    assert(onDetails());
    // A balance that arrives over a plugin screen leaves it alone; it has no button of its own to the balance.
    id = open("suggestions-de");
    assert(!label(lv_screen_active(), "€"));
    server.push("BILLING_GET_BALANCE", "{\"requestId\":" + std::to_string(balanceRequest) +
                R"(,"balance":"24,50 EUR","negative":false,"currency":"EUR","topUpAvailable":false,"runningSession":false})"); pump(300);
    assert(onPluginScreen());
    // The countdown ends on the plugin screen too, and nothing of the account stays.
    pump(30500);
    assert(!onPluginScreen() && !State::getApiState().userAuthenticated && dismissed(id, "timeout") && !label(lv_screen_active(), "€"));
    billingCurrency.clear();
    prices[0].clear();
    openDetails("de");
    std::cout << "PASS plugin buttons and screens beside balance and prices" << std::endl;

    // --- Answers without a screen -----------------------------------------------------------------------------------
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    server.push("UI_SCREEN_CLOSE", closing(nullptr, "done"), 9); pump(300);
    assert(onDetails() && server.last("ACK_UI_SCREEN_CLOSE")["data"]["messageId"] == 9);
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    server.push("UI_SCREEN_CLOSE", closing(nullptr, "error")); pump(300);
    assert(label(lv_screen_active(), "Das hat nicht geklappt"));
    display.capture(output, "plugin-25-error");
    clearStatus(); pump(300);
    assert(onDetails());
    id = open("cancel-de");
    touchCentre(buttonOf(lv_screen_active(), "Stornieren"));
    server.push("UI_SCREEN_CLOSE", closing(id, "done", R"(,"notice":{"text":"Buchung storniert","tone":"success"})")); pump(300);
    assert(label(lv_screen_active(), "Buchung storniert"));
    display.capture(output, "plugin-26-notice");
    hostAdvanceMillis(3000); pump(300);
    assert(onDetails());
    id = open("cancel-de");
    server.push("UI_SCREEN_CLOSE", closing(id, "plugin-off", R"(,"notice":{"text":"Diese Buchung hat eine verantwortliche Person gerade geändert. Bitte öffne sie noch einmal.","tone":"warning"})")); pump(300);
    display.capture(output, "plugin-27-long-notice");
    clearStatus(); pump(300);
    assert(onDetails());
    std::cout << "PASS plugin answers without a screen" << std::endl;

    // --- No answer ----------------------------------------------------------------------------------------------------
    id = open("suggestions-de");
    touchCentre(buttonOf(lv_screen_active(), "2 Std."));
    hostAdvanceMillis(5500); pump(60);
    assert(onPluginScreen());
    hostAdvanceMillis(600); pump(300);
    assert(dismissed(id, "no-answer") && label(lv_screen_active(), "Keine Antwort"));
    display.capture(output, "plugin-28-no-answer");
    clearStatus(); pump(300);
    assert(onDetails());
    taps = server.count("UI_ACTION");
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    hostAdvanceMillis(6100); pump(300);
    assert(label(lv_screen_active(), "Keine Antwort"));
    clearStatus(); pump(300);
    // A tap that cannot be sent leaves the page usable.
    server.failSends = true;
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    server.failSends = false;
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    assert(server.count("UI_ACTION") == taps + 2);
    server.push("UI_SCREEN_CLOSE", closing(nullptr, "done")); pump();

    // --- A page that cannot be drawn ------------------------------------------------------------------------------------
    touchCentre(buttonOf(lv_screen_active(), "Reservieren"));
    server.push("UI_SCREEN_OPEN", payloadOf("err-unknown-component")); pump(300);
    assert(dismissed(ID, "unrenderable") && !onPluginScreen());
    display.capture(output, "plugin-29-unrenderable");
    clearStatus(); pump(300);
    assert(onDetails());
    id = open("suggestions-de");
    {
        JsonDocument bad; deserializeJson(bad, payloadOf("err-calendar-bad-mark", id, 2));
        std::string json; serializeJson(bad, json);
        server.push("UI_SCREEN_OPEN", json); pump(300);
    }
    assert(dismissed(id, "unrenderable") && !onPluginScreen());
    clearStatus(); pump(300);
    assert(onDetails());
    std::cout << "PASS plugin screens without an answer and broken ones" << std::endl;

    // --- The core wins ----------------------------------------------------------------------------------------------------
    id = open("suggestions-de");
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"de"})"); pump(300);
    assert(!onPluginScreen());
    list(); slot("slot-actions-de"); if (!onDetails()) click("Lasercutter");
    assert(onDetails());
    open("suggestions-de");
    assert(server.last("UI_ACTION")["data"]["payload"]["seq"] == 1); // a new connection counts from 1
    State::setWebsocketState(false, "reader.test", 80, false); State::setApiState(false, "Test reader", "de"); pump(500);
    assert(!onPluginScreen());
    State::setWebsocketState(true, "reader.test", 80, false); State::setApiState(true, "Test reader", "de"); pump(500);
    assert(!onPluginScreen());
    list(false); pump(300);
    openDetails("de");

    // --- The sign-in ends ---------------------------------------------------------------------------------------------------
    id = open("suggestions-de");
    hostAdvanceMillis(20000); pump();
    touchAt(240, 440); // any touch keeps the sign-in
    hostAdvanceMillis(20000); pump();
    assert(onPluginScreen());
    hostAdvanceMillis(11000); pump(500);
    assert(dismissed(id, "timeout") && !onPluginScreen() && !State::getApiState().userAuthenticated);
    // Signed out: the buttons of the last user are gone.
    list(false); click("Lasercutter"); pump(300);
    assert(!label(lv_screen_active(), "Reservieren") && !label(lv_screen_active(), "Deine Buchungen"));
    std::cout << "PASS plugin screens end with the connection and the sign-in" << std::endl;

    // --- A core screen takes the reader ----------------------------------------------------------------------------------------
    click(LV_SYMBOL_LEFT);
    openDetails("de");
    id = open("suggestions-de");
    api.prepareFirmwareUpdate(); pump(300);
    assert(dismissed(id, "replaced") && !onPluginScreen());
    std::cout << "PASS core screens replace a plugin screen" << std::endl;
}
