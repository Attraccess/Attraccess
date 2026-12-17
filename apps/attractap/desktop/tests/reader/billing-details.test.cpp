#include "introduction-fixtures.hpp"

namespace
{
struct Person
{
    bool introduced = true;
    bool manager = false; // of the maintenance and the introductions; a maintenance is running
    bool ownSession = false;
};

// One machine with everything a server offers: price (ATT-1570), maintenance (ATT-1567), documentation and
// introductions (ATT-1568).
void pushMachine(ReaderWorkflow &reader, const Person &person)
{
    JsonDocument doc;
    doc["messageId"] = ++reader.listVersion;
    doc["revision"] = reader.listVersion;
    if (reader.server.count("REQUEST_RESOURCE_LIST")) doc["requestId"] = reader.requestIdOf("REQUEST_RESOURCE_LIST");
    doc["authenticatedUsername"] = reader.username;
    doc["billing"]["currency"] = "EUR";
    auto resources = doc["resources"].to<JsonArray>();
    auto r = resources.add<JsonObject>();
    r["id"] = 12; r["name"] = "CNC Fräse"; r["description"] = "Halle 2 · Holz und Kunststoff"; r["type"] = "machine";
    r["isHealthy"] = true; r["hasIntroduction"] = person.introduced; r["requiresSupervisor"] = false;
    r["canManageMaintenance"] = person.manager; r["canRequestMaintenance"] = !person.manager;
    r["maxParallelSessions"] = 1; r["canStart"] = !person.ownSession; r["activeSessionCount"] = person.ownSession ? 1 : 0;
    r["introducers"].add("jana"); r["introducerDisplayNames"].add("Jana Beck");
    r["hasDocumentation"] = true;
    r["price"]["use"] = "1,00 EUR"; r["price"]["min"] = "0,25 EUR";
    if (!person.introduced)
    {
        auto request = r["introductionRequest"].to<JsonObject>();
        request["state"] = "allowed"; request["receivers"].add("Jana Beck"); request["receiverCount"] = 1;
    }
    if (person.manager)
    {
        r["isUnderMaintenance"] = true;
        auto maintenance = r["maintenance"].to<JsonObject>();
        maintenance["count"] = 1; maintenance["reason"] = "Spindellager defekt"; maintenance["overdue"] = false;
        maintenance["startTime"] = "2026-12-12T12:10:00Z"; maintenance["startTimeUtcOffsetMinutes"] = 60;
        auto management = r["maintenanceManagement"].to<JsonObject>();
        management["licensed"] = true; management["openReports"] = 2; management["newestReportAgeSeconds"] = 7200;
        r["introductionManagement"]["groups"].to<JsonArray>();
    }
    if (person.ownSession)
    {
        auto session = r["ownUsageSession"].to<JsonObject>();
        session["id"] = 9; session["user"]["username"] = reader.username; session["startTime"] = "2026-12-12T13:00:00Z";
        r["activeUsageSession"] = session;
        r["activeUsageSessions"].add(session);
    }
    auto door = resources.add<JsonObject>(); // keeps the reader on its list
    door["id"] = 2; door["name"] = "Tür"; door["type"] = "door"; door["isHealthy"] = true; door["hasIntroduction"] = true;
    std::string payload; serializeJson(doc, payload); reader.server.push("RESOURCE_LIST", payload);
    reader.pump();
}

// Where the widget with this text is, also below the visible part.
int32_t top(const char *text) { return areaOf(requireLabel(lv_screen_active(), text)).y1; }
constexpr char PRICE[] = "1,00 EUR + 0,25 EUR/Min.";
constexpr char BALANCE[] = R"("balance":"24,50 EUR","negative":false,"currency":"EUR","topUpAvailable":true,"runningSession":false)";
}

// The billing parts among those of maintenance, documentation and introductions, on the list and the details.
void ReaderWorkflow::testBillingBesideOtherOffers()
{
    username = "Alex";
    server.push("READER_AUTHENTICATED", R"({"name":"Werkstatt","language":"de","capabilities":{"maintenance":true}})"); pump();
    const auto onDetails = [] { return onScreen(Display::resourceDetailsScreen); };
    const auto signedIn = [] { return State::getApiState().userAuthenticated; };

    // Who may use the machine: the price, documentation and report, and the start below all of it.
    login(false);
    pushMachine(*this, {});
    assert(shown("1,00 EUR\n+ 0,25 EUR/Min.") && shown("€"));
    click("CNC Fräse");
    assert(onDetails() && shown(PRICE) && shown("Anleitung") && shown("Problem melden") && !shown(LV_SYMBOL_SETTINGS));
    assert(top(PRICE) < top("Anleitung") && top("Anleitung") < top("Ressource verwenden"));
    display.capture(output, "billing-beside-worker");
    // Reading has more time than the rest. The balance opened afterwards signs out after the usual 30 seconds.
    click("Anleitung");
    assert(onScreen(Display::documentationScreen));
    answer(*this, "GET_DOCUMENTATION",
           R"("kind":"markdown","version":"v1","truncated":false,"webUrl":null,"pages":[{"title":"Sicherheit","chapter":1,"part":1},{"title":"Start","chapter":2,"part":1}])");
    pump(40000);
    assert(onScreen(Display::documentationScreen));
    click(LV_SYMBOL_LEFT);
    // The balance button belongs to the list: the details have none (ATT-1595).
    assert(onDetails() && shown(PRICE) && !shown("€"));
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen) && shown("€"));
    click("€");
    answer(*this, "BILLING_GET_BALANCE", BALANCE);
    assert(onScreen(Display::balanceScreen) && shown("24,50 EUR"));
    pump(28000);
    assert(signedIn() && onScreen(Display::balanceScreen));
    pump(3000);
    assert(!signedIn());

    // Own session: the cost takes the place of the price.
    login(false);
    pushMachine(*this, {.ownSession = true});
    click("CNC Fräse");
    display.capture(output, "billing-beside-own-session");
    expectTexts({"Laden ..."});
    assert(!shown(PRICE));
    assert(top("Laden ...") < top("Anleitung") && top("Anleitung") < top("Sitzung beenden"));
    click("Abmelden");

    // A manager during a maintenance: name with the gear, the maintenance on the card, the price as a tile, the action.
    login(false);
    pushMachine(*this, {.manager = true});
    display.capture(output, "billing-beside-list");
    click("CNC Fräse");
    display.capture(output, "billing-beside-manager");
    assert(shown(LV_SYMBOL_SETTINGS) && shown("Spindellager defekt") && shown("Preis"));
    assert(top(LV_SYMBOL_SETTINGS) < top("Spindellager defekt") && top("Spindellager defekt") < top("Preis"));
    assert(top("Preis") < top("Trotz Wartung verwenden"));
    click(LV_SYMBOL_SETTINGS);
    assert(onScreen(Display::manageScreen));
    click(LV_SYMBOL_LEFT);
    assert(onDetails());
    click("Preis");
    assert(onScreen(Display::billingTableScreen));
    click(LV_SYMBOL_LEFT);
    assert(onDetails() && shown(LV_SYMBOL_SETTINGS) && !shown("€"));
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen));
    click("€");
    answer(*this, "BILLING_GET_BALANCE", BALANCE);
    // The list changes behind the balance, which stays; Back leads to the list.
    pushMachine(*this, {});
    assert(onScreen(Display::balanceScreen) && shown("24,50 EUR"));
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen));
    click("CNC Fräse");
    assert(onDetails() && !shown(LV_SYMBOL_SETTINGS) && !shown("Spindellager defekt") && !shown("Preis") && shown(PRICE));
    click("Abmelden");

    // Nothing to start without an introduction: the way to one, and the balance, but no price on the details.
    login(false);
    pushMachine(*this, {.introduced = false});
    click("CNC Fräse");
    assert(shown("Einweisung anfragen") && shown("Anleitung") && !shown("€") && !shown("Preis") && !shown(PRICE));
    display.capture(output, "billing-beside-not-introduced");
    click("Abmelden");
    assert(!shown("€") && !shown(PRICE) && !shown("1,00 EUR\n+ 0,25 EUR/Min."));
    list(false);
    std::cout << "PASS billing beside maintenance, documentation and introductions" << std::endl;
}
