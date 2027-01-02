#include "workflow.hpp"

// Balance, prices, running cost and top-up (ATT-1570) through the production application. Run by `--billing` on the
// test clock. No payment is ever started: the server is this test.
namespace
{
lv_obj_t *screen() { return lv_screen_active(); }
bool shows(const char *text)
{
    auto *found = label(screen(), text);
    return found && lv_obj_is_visible(found);
}
bool onScreen(IScreen &expected) { return screen() == expected.getScreen(); }

std::string answer(uint32_t requestId, const std::string &fields)
{
    return "{\"requestId\":" + std::to_string(requestId) + "," + fields + "}";
}
std::string balanceOf(const char *amount, bool topUp = true, bool running = false)
{
    return std::string("\"balance\":\"") + amount + "\",\"negative\":" + (amount[0] == '-' ? "true" : "false") +
           ",\"currency\":\"EUR\",\"topUpAvailable\":" + (topUp ? "true" : "false") + ",\"runningSession\":" + (running ? "true" : "false");
}
constexpr char PRICES[] = R"("resourceId":1,"rows":[{"kind":"use","amount":"1,00 EUR"},{"kind":"minute","amount":"0,25 EUR"},{"kind":"meter","name":"Strom","amount":"0,35 EUR"}])";
constexpr char START[] = "START_RESOURCE_USAGE_SESSION";
constexpr char GET_BALANCE[] = "BILLING_GET_BALANCE";
constexpr char TOP_UP[] = "BILLING_TOPUP_START";
}

void ReaderWorkflow::testBilling()
{
    const auto reply = [&](const char *type, const std::string &fields) { server.push(type, answer(requestIdOf(type), fields)); pump(); };

    longDescription = "CO2-Laser, Raum 2.14";

    // An older server, or one without the license: nothing new anywhere.
    login();
    assert(!shows("€"));
    click("Lasercutter");
    assert(!shows("€") && !shows(LV_SYMBOL_RIGHT)); // no price, so no card
    click("Abmelden");

    billingCurrency = "EUR";
    prices[0] = R"({"use":"1,00 EUR","min":"0,25 EUR","meter":true,"factor":50})";
    prices[2] = "";
    login();
    assert(shows("€"));
    assert(shows("1,00 EUR\n+ weitere · 50 %"));

    // "My balance" asks when it opens, and only one answer counts: the one to the latest question.
    const auto asked = server.count(GET_BALANCE);
    click("€");
    assert(onScreen(Display::balanceScreen) && server.count(GET_BALANCE) == asked + 1 && shows("Laden ..."));
    assert(!server.last(GET_BALANCE)["data"]["payload"]["userId"].is<uint32_t>());
    server.push(GET_BALANCE, answer(requestIdOf(GET_BALANCE) + 7, balanceOf("99,00 EUR"))); pump();
    assert(shows("Laden ..."));
    reply(GET_BALANCE, balanceOf("24,50 EUR"));
    assert(shows("24,50 EUR") && shows("Guthaben aufladen") && !shows("Laden ..."));
    display.capture(output, "billing-balance");
    // A list refresh in the background leaves the page alone.
    list();
    assert(onScreen(Display::balanceScreen) && shows("24,50 EUR"));
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen) && shows("€"));

    // No answer: "Not available" and a way to ask again.
    click("€");
    pump(10100);
    assert(shows("Nicht verfügbar") && !shows("24,50 EUR"));
    click("Erneut versuchen");
    assert(server.count(GET_BALANCE) == asked + 3);
    reply(GET_BALANCE, R"("error":"BILLING_UNAVAILABLE")");
    assert(shows("Nicht verfügbar"));
    click("Erneut versuchen");
    reply(GET_BALANCE, balanceOf("-3,20 EUR", false, true));
    assert(shows("-3,20 EUR") && !shows("Guthaben aufladen"));
    assert(shows("An diesem Attractap können Sie nicht aufladen. Bitte wenden Sie sich an die Verwaltung."));
    assert(shows("Laufende Sitzungen sind noch nicht abgezogen."));
    click(LV_SYMBOL_LEFT);

    // Prices: the card on the details, the page behind it, and the balance from there and back.
    click("Lasercutter");
    assert(onScreen(Display::resourceDetailsScreen));
    expectTexts({"1,00 EUR + weitere · 50 %"});
    display.capture(output, "billing-details-price");
    openCard();
    assert(onScreen(Display::billingTableScreen) && shows("Laden ..."));
    assert(server.last("BILLING_GET_PRICES")["data"]["payload"]["resourceId"].as<uint32_t>() == 1);
    reply("BILLING_GET_PRICES", std::string(PRICES) + R"(,"factor":50)");
    assert(shows("Pro Nutzung") && shows("Strom, pro Einheit") && shows("Sie zahlen 50 % dieser Preise."));
    display.capture(output, "billing-prices");
    click("€");
    reply(GET_BALANCE, balanceOf("5,00 EUR"));
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::billingTableScreen) && shows("Strom, pro Einheit"));
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceDetailsScreen));
    // The answer comes while the balance, and the top-up behind it, cover the prices.
    for (const bool topUp : {false, true})
    {
        openCard();
        click("€");
        reply(GET_BALANCE, balanceOf("5,00 EUR"));
        if (topUp) click("Guthaben aufladen");
        reply("BILLING_GET_PRICES", PRICES);
        if (topUp)
        {
            click("Abbrechen");
            reply(GET_BALANCE, balanceOf("5,00 EUR"));
        }
        assert(onScreen(Display::balanceScreen) && shows("5,00 EUR"));
        click(LV_SYMBOL_LEFT);
        assert(onScreen(Display::billingTableScreen) && shows("Strom, pro Einheit") && !shows("Laden ..."));
        click(LV_SYMBOL_LEFT);
        assert(onScreen(Display::resourceDetailsScreen));
    }
    openCard();
    reply("BILLING_GET_PRICES", R"("resourceId":1,"rows":[{"kind":"operatingMinute","amount":"0,10 EUR"},{"kind":"item","name":"Absaugung","amount":"2,00 EUR"},{"kind":"later","amount":"9,00 EUR"}],"omitted":4)");
    assert(shows("Pro Betriebsminute") && shows("Absaugung (Zusatzposten)") && shows("und 4 weitere") && !shows("9,00 EUR"));
    click(LV_SYMBOL_LEFT);
    openCard();
    pump(10100);
    assert(shows("Nicht verfügbar"));
    click("Erneut versuchen");
    reply("BILLING_GET_PRICES", PRICES);
    assert(shows("Pro Minute") && !shows("Sie zahlen 50 % dieser Preise."));
    click(LV_SYMBOL_LEFT);
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen));

    // A free machine and a door show no price, and the free machine no card either.
    prices[0] = ""; list();
    assert(!shows("1,00 EUR\n+ weitere · 50 %") && shows("€"));
    click("Lasercutter");
    assert(!shows("€") && shows("Ressource verwenden") && !shows(LV_SYMBOL_RIGHT));
    click(LV_SYMBOL_LEFT);
    prices[0] = R"({"op":"0,10 EUR"})"; list();
    assert(shows("0,10 EUR/Betriebsmin."));
    prices[0] = R"({"items":true})"; list();
    assert(shows("Preis: siehe Details")); // "by extra items" is too long beside the picture
    prices[0] = R"({"use":"1,00 EUR","min":"0,25 EUR"})"; list();
    assert(shows("1,00 EUR\n+ 0,25 EUR/Min."));
    display.capture(output, "billing-list");

    // Signing out on the page: the answer that comes later is nobody's, and the next person sees none of it.
    click("€");
    const auto late = requestIdOf(GET_BALANCE);
    click("Abmelden");
    assert(onScreen(Display::resourceListScreen) && !shows("€") && !shows("1,00 EUR\n+ 0,25 EUR/Min."));
    display.capture(output, "billing-signed-out");
    server.push(GET_BALANCE, answer(late, balanceOf("24,50 EUR"))); pump();
    assert(onScreen(Display::resourceListScreen));
    username = "Kim";
    login();
    click("€");
    server.push(GET_BALANCE, answer(late, balanceOf("24,50 EUR"))); pump();
    assert(shows("Laden ...") && !shows("24,50 EUR"));
    reply(GET_BALANCE, balanceOf("1,00 EUR"));
    assert(shows("1,00 EUR"));

    // The countdown runs on this page and signs out.
    pump(31000);
    assert(!State::getApiState().userAuthenticated && onScreen(Display::resourceListScreen) && !shows("€"));
    username = "Alex";
    std::cout << "PASS balance and prices" << std::endl;
}

void ReaderWorkflow::testRunningCost()
{
    constexpr char STATS[] = "RESOURCE_USAGE_STATS";
    const auto stats = [&](const std::string &cost) {
        server.push(STATS, "{\"resourceId\":1,\"requestId\":" + std::to_string(requestIdOf(STATS)) + ",\"usage\":{\"id\":" +
                               std::to_string(activeUsageId) + ",\"meters\":[]" + (cost.empty() ? "" : ",\"cost\":" + cost) + "}}");
        pump();
    };
    const auto amount = [](const char *total, const char *more = "") {
        return std::string(R"({"state":"amount","total":")") + total +
               R"(","rows":[{"kind":"use","amount":"1,00 EUR"},{"kind":"minutes","minutes":21,"rate":"0,25 EUR","amount":"5,25 EUR"}])" + more + "}";
    };
    // Somebody is at the reader: every check keeps them signed in.
    const auto touch = [&] {
        display.touch = {240, 460, true}; pump();
        display.touch.pressed = false; pump();
    };

    active = mayReportProblems = true;
    login();
    click("Lasercutter");
    expectTexts({"Sitzung beenden", "Laden ..."});
    // The page can be opened before the first figures are there.
    openCard();
    assert(onScreen(Display::billingTableScreen) && shows("Laden ...") && !shows("Nicht verfügbar"));
    stats(amount("6,00 EUR"));
    assert(shows("ca. 6,00 EUR") && !shows("Laden ..."));
    click(LV_SYMBOL_LEFT);
    stats(amount("6,25 EUR"));
    assert(shows("ca. 6,25 EUR"));
    display.capture(output, "billing-details-cost");
    openCard();
    assert(onScreen(Display::billingTableScreen) && shows("21 Min. × 0,25 EUR") && shows("5,25 EUR") && shows("Geschätzt"));
    display.capture(output, "billing-cost");

    // The page refreshes with the ten-second poll.
    touch();
    const auto polls = server.count(STATS);
    pump(10100);
    assert(server.count(STATS) > polls);
    stats(amount("6,50 EUR", R"(,"missing":{"operating":true,"items":["Absaugung"]})"));
    assert(shows("ca. 6,50 EUR") && shows("Noch nicht enthalten: Betriebszeit, Absaugung (Zusatzposten)."));
    touch();
    stats(R"({"state":"amount","total":"3,50 EUR","rows":[{"kind":"meter","name":"Strom","quantity":"2,4","rate":"0,35 EUR","amount":"0,84 EUR"},)"
          R"({"kind":"meter","name":"Druckluft","quantity":"1,2","rate":"0,35 EUR","amount":"0,42 EUR","shared":true},)"
          R"({"kind":"factor","factor":50,"amount":"-3,50 EUR"}],"omitted":2,"provisional":true,"provisionalMeter":"Druckluft",)"
          R"("missing":{"items":["Absaugung"],"moreItems":3}})");
    assert(shows("Strom: 2,4 × 0,35 EUR") && shows("Druckluft: Ihr Anteil 1,2") && shows("Zahlungsfaktor 50 %") && shows("-3,50 EUR"));
    assert(shows("und 2 weitere") && shows("Ihr Druckluftanteil ist vorläufig, bis zur nächsten Messung."));
    assert(shows("Noch nicht enthalten: Absaugung (Zusatzposten), weitere."));
    touch();
    stats(amount("6,50 EUR"));
    // 25 s without an answer: no old amount, neither on the page nor on the line.
    touch();
    pump(13000); touch(); pump(12500);
    assert(shows("Nicht verfügbar") && !shows("ca. 6,50 EUR"));
    touch();
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceDetailsScreen) && shows("Nicht verfügbar") && !shows("ca. 6,50 EUR"));
    stats(R"({"state":"waiting"})");
    assert(shows("Warte auf Messwert") && !shows("Nicht verfügbar"));
    stats(R"({"state":"afterUse","missing":{"operating":true}})");
    assert(shows("Erst nach der Nutzung"));
    stats(amount("2,50 EUR", R"(,"split":true)"));
    openCard();
    assert(shows("Seit der letzten Aufteilung") && shows("ca. 2,50 EUR") && !shows("Pro Nutzung"));
    // The session ends elsewhere while the page explains it.
    touch();
    active = false; list();
    assert(onScreen(Display::resourceDetailsScreen) && !shows("ca. 2,50 EUR"));
    expectTexts({"1,00 EUR + 0,25 EUR/Min."});

    // Somebody else's session shows what the machine costs; a server that sends no cost: nothing.
    touch();
    active = true; activeUser = "Kim"; list();
    expectTexts({"Belegt von Kim", "1,00 EUR + 0,25 EUR/Min."});
    assert(!shows("ca. 2,50 EUR") && !shows("Laden ..."));
    activeUser.clear(); activeUsageId = 120; list();
    stats("");
    assert(shows("Sitzung beenden") && !shows("Laden ...") && !shows("Nicht verfügbar") && !shows(LV_SYMBOL_RIGHT));
    activeUsageId = 99; active = false;
    click("Abmelden");
    std::cout << "PASS running cost" << std::endl;
}

void ReaderWorkflow::testTopUp()
{
    const auto reply = [&](const char *type, const std::string &fields) { server.push(type, answer(requestIdOf(type), fields)); pump(); };
    const auto result = [&](uint32_t id, const char *status, const char *rest = "") {
        server.push("BILLING_TOPUP_RESULT", "{\"topUpId\":" + std::to_string(id) + ",\"status\":\"" + status + "\",\"amount\":\"20,00 EUR\"" + rest + "}");
        pump();
    };
    const auto started = [](uint32_t id) { return "\"topUpId\":" + std::to_string(id) + R"(,"amount":"20,00 EUR","terminal":"Werkstatt")"; };
    const auto amounts = [&] {
        // The balance button is on the list only (ATT-1595).
        if (onScreen(Display::resourceDetailsScreen)) click(LV_SYMBOL_LEFT);
        click("€");
        reply(GET_BALANCE, balanceOf("24,50 EUR"));
        click("Guthaben aufladen");
        assert(onScreen(Display::topUpAmountsScreen) && shows("Guthaben: 24,50 EUR"));
    };
    const auto signedIn = [] { return State::getApiState().userAuthenticated; };

    cardSessionId = "q3Jk_0a9ZtLw81Xe";
    login();
    amounts();
    display.capture(output, "billing-topup-amounts");
    click("Abbrechen");
    assert(onScreen(Display::balanceScreen));
    reply(GET_BALANCE, balanceOf("24,50 EUR"));
    click("Guthaben aufladen");

    // One tap starts one top-up, however often it is tapped; everything else is locked.
    const auto starts = server.count(TOP_UP);
    auto *twenty = buttonOf(screen(), "20 EUR");
    auto *fifty = buttonOf(screen(), "50 EUR");
    for (auto *button : {twenty, twenty, fifty}) lv_obj_send_event(button, LV_EVENT_CLICKED, nullptr);
    pump();
    assert(server.count(TOP_UP) == starts + 1);
    assert(server.last(TOP_UP)["data"]["payload"]["amount"].as<uint32_t>() == 20);
    assert(server.last(TOP_UP)["data"]["payload"]["cardSessionId"].as<std::string>() == cardSessionId);
    assert(shows("Bitte warten …") && lv_obj_has_state(fifty, LV_STATE_DISABLED));
    assert(lv_obj_has_state(buttonOf(screen(), "Abbrechen"), LV_STATE_DISABLED));
    // Refused: the reason stays on the tapped button through a list refresh, and a tap there tries again.
    reply(TOP_UP, R"("error":"SUMUP_TOPUP_FAILED")");
    list();
    assert(onScreen(Display::topUpAmountsScreen) && showsError(twenty) && !showsError(fifty));
    lv_obj_send_event(twenty, LV_EVENT_CLICKED, nullptr); pump();
    assert(server.count(TOP_UP) == starts + 2 && !showsError(twenty));
    // Waiting for the payment: the sign-out countdown stands still.
    reply(TOP_UP, started(501));
    assert(onScreen(Display::paymentWaitScreen) && shows("Bitte am Terminal bezahlen"));
    display.capture(output, "billing-topup-waiting");
    pump(60000);
    assert(onScreen(Display::paymentWaitScreen) && signedIn());
    result(999, "paid"); // somebody else's
    assert(onScreen(Display::paymentWaitScreen));
    result(501, "paid", R"(,"balance":"44,50 EUR")");
    assert(onScreen(Display::statusScreen) && shows("Aufgeladen"));
    display.capture(output, "billing-topup-paid");
    result(501, "paid", R"(,"balance":"64,50 EUR")"); // told twice
    assert(onScreen(Display::statusScreen) && !label(screen(), "20,00 EUR sind auf Ihrem Konto.\nNeues Guthaben: 64,50 EUR"));
    pump(8200);
    assert(onScreen(Display::resourceListScreen) && signedIn());
    pump(31000);
    assert(!signedIn()); // the countdown runs again

    // Typed amount: refused in place, and the amount stays.
    login();
    click("Lasercutter");
    amounts();
    click("Anderer Betrag");
    assert(onScreen(Display::topUpScreen));
    click("3"); click("5");
    click("Aufladen");
    assert(server.last(TOP_UP)["data"]["payload"]["amount"].as<uint32_t>() == 35);
    assert(lv_obj_has_state(buttonOf(screen(), "Abbrechen"), LV_STATE_DISABLED));
    reply(TOP_UP, R"("error":"NO_SUMUP_TERMINALS_AVAILABLE")");
    assert(onScreen(Display::topUpScreen) && shows("35 EUR"));
    click("Abbrechen");
    assert(onScreen(Display::topUpAmountsScreen));
    click("20 EUR");
    reply(TOP_UP, started(502));
    // Declined: nothing changed, and "Again" leads back to the amounts.
    result(502, "failed");
    assert(shows("Nicht bezahlt") && !shows("Aufgeladen"));
    display.capture(output, "billing-topup-not-paid");
    click("Nochmal");
    assert(onScreen(Display::topUpAmountsScreen));
    click("20 EUR");
    reply(TOP_UP, started(503));
    result(503, "failed");
    click("OK");
    assert(onScreen(Display::resourceListScreen));

    // Leaving the page leaves the payment alone: the result does not interrupt, but refreshes an open balance.
    amounts();
    click("20 EUR");
    reply(TOP_UP, started(504));
    click("Zurück");
    assert(onScreen(Display::resourceListScreen));
    click("€");
    reply(GET_BALANCE, balanceOf("24,50 EUR"));
    const auto asked = server.count(GET_BALANCE);
    result(504, "paid", R"(,"balance":"44,50 EUR")");
    assert(onScreen(Display::balanceScreen) && server.count(GET_BALANCE) == asked + 1);
    reply(GET_BALANCE, balanceOf("44,50 EUR"));
    assert(shows("44,50 EUR"));
    pump(31000);
    assert(!signedIn());

    // Two minutes without a result: told once, then signed out unless somebody taps OK.
    login();
    amounts();
    click("20 EUR");
    reply(TOP_UP, started(505));
    pump(119000);
    assert(onScreen(Display::paymentWaitScreen) && signedIn());
    pump(1200);
    assert(shows("Zahlung noch offen") && signedIn());
    display.capture(output, "billing-topup-open");
    pump(8200);
    assert(!signedIn() && onScreen(Display::resourceListScreen));

    // The result comes after all while the reader says that the payment is still open.
    login();
    amounts();
    click("20 EUR");
    reply(TOP_UP, started(515));
    pump(120200);
    assert(shows("Zahlung noch offen"));
    result(515, "paid", R"(,"balance":"44,50 EUR")");
    assert(shows("Aufgeladen") && !shows("Zahlung noch offen"));
    click("OK");
    click("Abmelden");

    // Signing out while waiting: the result finds nobody, and not the next person either.
    login();
    amounts();
    click("20 EUR");
    reply(TOP_UP, started(506));
    click("Abmelden");
    assert(!signedIn());
    username = "Kim";
    login();
    result(506, "paid", R"(,"balance":"44,50 EUR")");
    assert(onScreen(Display::resourceListScreen) && signedIn());

    // The connection drops while the start is under way and while a payment is: signed out, and the answers that were
    // still coming change nothing for the next person.
    amounts();
    click("20 EUR");
    const auto oldStart = requestIdOf(TOP_UP);
    const auto reconnect = [&] {
        State::setWebsocketState(false, "reader.test", 80, false); pump();
        assert(!signedIn());
        State::setWebsocketState(true, "reader.test", 80, false);
        State::setApiState(true, "Test reader", "de"); pump();
        list(false);
        pump(500);
        assert(onScreen(Display::resourceListScreen) && !shows("€"));
    };
    reconnect();
    username = "Alex";
    login();
    server.push(TOP_UP, answer(oldStart, started(507))); pump();
    assert(onScreen(Display::resourceListScreen));
    amounts();
    server.push(TOP_UP, answer(oldStart, started(507))); pump();
    assert(onScreen(Display::topUpAmountsScreen));
    click("20 EUR");
    reply(TOP_UP, started(508));
    reconnect();
    pump(31000);
    assert(!signedIn());
    std::cout << "PASS voluntary top-up" << std::endl;

    // A start refused for want of balance opens the amounts by itself, with the balance once it is known. Cancelling
    // leads back to the machine, and a paid top-up does not repeat the start.
    const auto refuse = [&](bool sumUp = true) {
        server.push(START, answer(requestIdOf(START), std::string(R"("error":"INSUFFICIENT_BALANCE","sumUpEnabled":)") + (sumUp ? "true" : "false")));
        pump(); list();
    };
    login();
    click("Lasercutter");
    click("Ressource verwenden");
    refuse();
    assert(onScreen(Display::topUpAmountsScreen) && shows("Unzureichendes Guthaben") && shows("Laden Sie auf, um die Aktion auszuführen."));
    assert(server.count("BILLING_REQUEST_TOPUP") == 0);
    reply(GET_BALANCE, balanceOf("0,40 EUR"));
    assert(shows("Guthaben: 0,40 EUR"));
    display.capture(output, "billing-topup-refused-start");
    click("Abbrechen");
    assert(onScreen(Display::resourceDetailsScreen));
    click("Ressource verwenden");
    refuse();
    const auto uses = server.count(START);
    click("20 EUR");
    reply(TOP_UP, started(509));
    result(509, "paid", R"(,"balance":"20,40 EUR")");
    click("OK");
    assert(onScreen(Display::resourceDetailsScreen) && server.count(START) == uses);
    click(LV_SYMBOL_LEFT);
    // From the list, and without a terminal to pay at: the balance page says who helps.
    click("Start");
    refuse();
    assert(onScreen(Display::topUpAmountsScreen));
    reply(GET_BALANCE, balanceOf("0,40 EUR", false));
    const char *noTerminal = "An diesem Attractap können Sie nicht aufladen. Bitte wenden Sie sich an die Verwaltung.";
    assert(onScreen(Display::balanceScreen) && shows(noTerminal));
    // The title says why the start failed. Who opens the page without a refusal sees its own title, also right after.
    assert(shows("Unzureichendes Guthaben") && !shows("Mein Guthaben"));
    display.capture(output, "billing-refused-no-terminal");
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen) && signedIn());
    click("€");
    assert(onScreen(Display::balanceScreen) && shows("Mein Guthaben") && !shows("Unzureichendes Guthaben"));
    reply(GET_BALANCE, balanceOf("0,40 EUR", false));
    assert(shows(noTerminal) && shows("Mein Guthaben") && !shows("Unzureichendes Guthaben"));
    click(LV_SYMBOL_LEFT);
    // Card payments not set up at all: the same page at once, without offering amounts first.
    for (const bool details : {true, false}) {
        if (details) click("Lasercutter");
        click(details ? "Ressource verwenden" : "Start");
        refuse(false);
        assert(onScreen(Display::balanceScreen) && shows("Unzureichendes Guthaben"));
        reply(GET_BALANCE, balanceOf("0,40 EUR", false));
        assert(shows(noTerminal) && shows("Unzureichendes Guthaben") && !shows("Mein Guthaben"));
        click(LV_SYMBOL_LEFT);
        assert(details ? onScreen(Display::resourceDetailsScreen) : onScreen(Display::resourceListScreen));
        if (details) click(LV_SYMBOL_LEFT);
    }
    click("€");
    assert(shows("Mein Guthaben") && !shows("Unzureichendes Guthaben"));
    click(LV_SYMBOL_LEFT);
    // A sign-out on the page forgets the reason as well.
    click("Start");
    refuse();
    reply(GET_BALANCE, balanceOf("0,40 EUR", false));
    assert(shows("Unzureichendes Guthaben"));
    click("Abmelden");
    login();
    click("€");
    assert(shows("Mein Guthaben") && !shows("Unzureichendes Guthaben"));
    click(LV_SYMBOL_LEFT);
    // The start stays unanswered: after 25 s the button offers it again, and a late payment is still followed.
    amounts();
    click("20 EUR");
    const auto slow = requestIdOf(TOP_UP);
    pump(25200);
    assert(onScreen(Display::topUpAmountsScreen) && showsError(buttonOf(screen(), "20 EUR")));
    server.push(TOP_UP, answer(slow, started(510))); pump();
    assert(onScreen(Display::paymentWaitScreen));
    click("Abmelden");
    // The same when the person has tapped again meanwhile: the answer to the first tap counts as well.
    login();
    amounts();
    click("20 EUR");
    const auto first = requestIdOf(TOP_UP);
    pump(25200);
    click("50 EUR");
    assert(requestIdOf(TOP_UP) != first);
    server.push(TOP_UP, answer(first, started(511))); pump();
    assert(onScreen(Display::paymentWaitScreen));
    result(511, "paid", R"(,"balance":"44,50 EUR")");
    assert(shows("Aufgeladen"));
    click("OK");
    click("Abmelden");
    cardSessionId.clear();
    billingCurrency.clear();
    prices = {};
    std::cout << "PASS top-up after a refused start" << std::endl;
}

// Runs last: the update keeps the reader.
void ReaderWorkflow::testTopUpDuringFirmwareUpdate()
{
    billingCurrency = "EUR";
    login();
    click("€");
    server.push(GET_BALANCE, answer(requestIdOf(GET_BALANCE), balanceOf("24,50 EUR"))); pump();
    click("Guthaben aufladen");
    click("20 EUR");
    server.push(TOP_UP, answer(requestIdOf(TOP_UP), R"("topUpId":601,"amount":"20,00 EUR","terminal":"Werkstatt")")); pump();
    assert(onScreen(Display::paymentWaitScreen));
    assert(api.prepareFirmwareUpdate());
    pump(400);
    assert(onScreen(Display::firmwareUpdateScreen));
    server.push("BILLING_TOPUP_RESULT", R"({"topUpId":601,"status":"paid","amount":"20,00 EUR","balance":"44,50 EUR"})"); pump(400);
    assert(onScreen(Display::firmwareUpdateScreen));
    std::cout << "PASS a payment result leaves the firmware update on screen" << std::endl;
}
