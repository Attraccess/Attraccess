#include "session-lists.hpp"

// Defined in the desktop beeper; counts the five-minute warnings requested.
extern unsigned hostLastStopWarningBeeps;

namespace
{
constexpr char BALANCE[] = R"("balance":"24,50 EUR","negative":false,"currency":"EUR","topUpAvailable":true,"runningSession":true)";
constexpr char NO_TERMINAL[] = R"("balance":"0,40 EUR","negative":false,"currency":"EUR","topUpAvailable":false,"runningSession":false)";
constexpr char PRICE[] = "1,00 EUR + 0,25 EUR/Min.";
constexpr char LIST_PRICE[] = "1,00 EUR\n+ 0,25 EUR/Min."; // what fits beside the picture of a row
constexpr char ELSEWHERE[] = "Läuft noch: Tischkreissäge · 1 h 48 min";
}

// The balance, prices and payments (ATT-1570) beside the sessions at the reader (ATT-1569).
void ReaderWorkflow::testBillingBesideSessions()
{
    const std::string signedIn = username, currency = billingCurrency;
    username = "Alex";
    billingCurrency = "EUR";
    const auto shown = [](const char *text) {
        auto *found = label(lv_screen_active(), text);
        return found && lv_obj_is_visible(found);
    };
    const auto on = [](IScreen &expected) { return lv_screen_active() == expected.getScreen(); };
    const auto tap = [&](const char *text) {
        auto *target = requireLabel(lv_screen_active(), text);
        while (!lv_obj_has_flag(target, LV_OBJ_FLAG_CLICKABLE)) target = lv_obj_get_parent(target);
        lv_obj_send_event(target, LV_EVENT_CLICKED, nullptr);
        pump();
    };
    const ListedElsewhere saw{41, "Tischkreissäge", 108 * 60};
    const auto machine = [](uint32_t id, const char *name, unsigned limit = 1, std::vector<ListedSession> sessions = {}, bool manages = false) {
        ListedMachine listed{id, name, limit, std::move(sessions), manages};
        listed.price = R"({"use":"1,00 EUR","min":"0,25 EUR"})";
        return listed;
    };
    const auto push = [&](const std::vector<ListedMachine> &machines, const std::vector<ListedElsewhere> &elsewhere) {
        pushSessionList(*this, username, machines, &elsewhere);
    };
    const ListedMachine mill = machine(2, "Drehbank");

    // The list: the line about the session elsewhere, the price in the row and the way to the balance.
    login(false);
    push({machine(1, "Lasercutter"), mill}, {saw});
    assert(shown(ELSEWHERE) && shown("€") && shown(LIST_PRICE));
    display.capture(output, "billing-sessions-list");
    click("€");
    answerAction(*this, "BILLING_GET_BALANCE", BALANCE);
    // The session elsewhere ends behind the balance, which stays; Back leads to the list as it is now.
    push({machine(1, "Lasercutter"), mill}, {});
    assert(on(Display::balanceScreen) && shown("24,50 EUR"));
    click(LV_SYMBOL_LEFT);
    assert(on(Display::resourceListScreen) && !shown(ELSEWHERE) && shown(LIST_PRICE));
    push({machine(1, "Lasercutter"), mill}, {saw});
    tap(ELSEWHERE);
    assert(on(Display::sessionsElsewhereScreen));
    push({machine(1, "Lasercutter"), mill}, {saw});
    click(LV_SYMBOL_LEFT);
    assert(on(Display::resourceListScreen) && shown("€") && shown(LIST_PRICE));

    // Details of a free machine: the price, and no line, because nothing stops soon. A start that is refused without a terminal leads to the
    // balance, and back to this machine.
    click("Lasercutter");
    assert(!shown(ELSEWHERE) && shown(PRICE));
    display.capture(output, "billing-sessions-details");
    click("Ressource verwenden");
    answerAction(*this, "START_RESOURCE_USAGE_SESSION", R"("error":"INSUFFICIENT_BALANCE","sumUpEnabled":false)");
    push({machine(1, "Lasercutter"), mill}, {saw});
    answerAction(*this, "BILLING_GET_BALANCE", NO_TERMINAL);
    assert(on(Display::balanceScreen) && shown("Unzureichendes Guthaben"));
    click(LV_SYMBOL_LEFT);
    assert(on(Display::resourceDetailsScreen) && shown(PRICE));
    click("Abmelden");
    assert(!shown("€") && !shown(ELSEWHERE) && !shown(LIST_PRICE));

    // A shared machine with an own session and somebody else's: the cost on the details, the others under "Manage".
    const auto bench = [&](int stopsIn) {
        return machine(3, "Lötplatz", 3, {{80, "Alex", stopsIn}, {82, "Kim", 2 * 3600, 3600, true}}, true);
    };
    login(false);
    push({bench(3 * 3600), mill}, {});
    click("Lötplatz");
    expectTexts({"Laden ...", LV_SYMBOL_SETTINGS});
    display.capture(output, "billing-sessions-shared");
    click(LV_SYMBOL_SETTINGS);
    click("Andere Sitzungen");
    assert(on(Display::otherSessionsScreen) && shown("Kim") && !shown("Laden ..."));
    click(LV_SYMBOL_LEFT);
    assert(on(Display::manageScreen));
    click(LV_SYMBOL_LEFT);
    openCard();
    assert(on(Display::billingTableScreen));
    click(LV_SYMBOL_LEFT);
    assert(on(Display::resourceDetailsScreen));

    // Five minutes before the own session stops the reader beeps; the open payment keeps the screen. The balance
    // opens from the list: the details have no button for it (ATT-1595).
    click(LV_SYMBOL_LEFT);
    assert(on(Display::resourceListScreen));
    click("€");
    answerAction(*this, "BILLING_GET_BALANCE", BALANCE);
    click("Guthaben aufladen");
    click("20 EUR");
    answerAction(*this, "BILLING_TOPUP_START", R"("topUpId":601,"amount":"20,00 EUR","terminal":"Werkstatt")");
    push({bench(5 * 60 + 20), mill}, {});
    assert(on(Display::paymentWaitScreen));
    const auto beeps = hostLastStopWarningBeeps;
    pump(22000);
    assert(hostLastStopWarningBeeps == beeps + 1 && on(Display::paymentWaitScreen));
    server.push("BILLING_TOPUP_RESULT", R"({"topUpId":601,"status":"paid","amount":"20,00 EUR","balance":"44,50 EUR"})");
    pump();
    assert(on(Display::statusScreen) && shown("Aufgeladen"));
    click("OK");
    assert(on(Display::resourceListScreen));
    click("Abmelden");
    pushSessionList(*this, "", {bench(4 * 60), mill});
    assert(!on(Display::stopWarningScreen));

    // The full-screen warning of a reader nobody is signed in to names the person and no amounts. The card leads to
    // extending; the balance opens from the list, not from the details behind it.
    pushSessionList(*this, "", {mill});
    pushSessionList(*this, "", {bench(5 * 60 + 2), mill});
    pump(3000);
    assert(on(Display::stopWarningScreen) && !shown("€"));
    login(false);
    push({bench(4 * 60 + 50), mill}, {});
    assert(on(Display::extendSessionScreen));
    click("Zurück");
    assert(on(Display::resourceDetailsScreen) && !shown("€") && shown("Sitzung beenden"));
    click(LV_SYMBOL_LEFT);
    assert(on(Display::resourceListScreen) && shown("€"));
    click("€");
    answerAction(*this, "BILLING_GET_BALANCE", BALANCE);
    assert(on(Display::balanceScreen));
    click(LV_SYMBOL_LEFT);
    assert(on(Display::resourceListScreen));
    click("Abmelden");
    billingCurrency = currency;
    username = signedIn;
    list(false);
    std::cout << "PASS billing beside the sessions at the reader" << std::endl;
}
