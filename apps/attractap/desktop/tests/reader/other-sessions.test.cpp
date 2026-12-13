#include "session-lists.hpp"

namespace
{
constexpr const char *Stop = "STOP_RESOURCE_USAGE_SESSION";
constexpr const char *Extend = "EXTEND_RESOURCE_USAGE_SESSION";
}

// ATT-1569: managing the sessions of other people. A shared machine has a page of its own, opened for the machine on
// screen; a machine for one person keeps its buttons on the details.
void ReaderWorkflow::testOtherSessions()
{
    const std::string signedIn = username;
    username = "Dana";
    const ListedMachine free{2, "Drehbank"};
    const std::vector<ListedElsewhere> none;
    const auto push = [&](const ListedMachine &machine) { pushSessionList(*this, username, {machine, free}, &none); };
    const auto shown = [&](const char *text) {
        auto *found = label(lv_screen_active(), text);
        return found && lv_obj_is_visible(found);
    };
    const auto onPage = [&] { return lv_screen_active() == Display::otherSessionsScreen.getScreen(); };
    const auto onDetails = [&] { return Display::isActive(&Display::resourceDetailsScreen); };
    const auto onManage = [&] { return Display::isActive(&Display::manageScreen); };
    const auto open = [&] {
        if (!onManage()) click(LV_SYMBOL_SETTINGS);
        assert(onManage());
        click("Andere Sitzungen");
        assert(onPage());
    };
    const auto yOf = [&](const char *text) { return areaOf(requireLabel(lv_screen_active(), text)).y1; };
    const auto bench = [](std::vector<ListedSession> sessions, bool all = true) {
        return ListedMachine{1, "Lötplatz", 6, std::move(sessions), all};
    };
    const ListedSession own{80, "Dana", 7200};
    const ListedSession alex{81, "Alex", 11 * 60, 4 * 3600, true}, kim{82, "Kim", 2 * 3600, 4 * 3600, true},
        robin{83, "Robin", -1, 0, true}, sam{84, "Sam", 50 * 60, 0, true};

    // Soonest stop first, sessions without one last, never the own one; each row says what is left for that session.
    login(false);
    const auto full = bench({robin, own, kim, sam, alex});
    push(full);
    click("Lötplatz");
    assert(!label(lv_screen_active(), "Andere Sitzung beenden:"));

    // The tile on "Manage" says how many run, or who stops soon: the name is cut, never the time.
    const auto tileSays = [&](const ListedMachine &machine, const char *text) {
        push(machine);
        if (!onManage()) click(LV_SYMBOL_SETTINGS);
        assert(shown("Andere Sitzungen") && shown(text));
    };
    tileSays(bench({own}), "Keine laufen");
    tileSays(bench({own, kim}), "1 läuft");
    tileSays(bench({own, kim, sam, robin}), "3 laufen");
    display.capture(output, "others-00-tile");
    tileSays(bench({{85, "Maximiliane-Charlotte von Hohenzollern", 11 * 60, 4 * 3600, true}, kim}), "Maximiliane...: noch 11 min");
    tileSays(full, "Alex: noch 11 min");
    display.capture(output, "others-00-tile-soon");
    open();
    assert(shown("Andere Sitzungen") && shown("Lötplatz"));
    assert(!rowButton("Alex", "Dana"));
    assert(yOf("Alex") < yOf("Sam") && yOf("Sam") < yOf("Kim") && yOf("Kim") < yOf("Robin"));
    assert(shown("Stoppt in 11 min (13:11)") && shown("Stoppt 13:50 (Maximum)") && shown("Stoppt um 15:00"));
    assert(label(lv_screen_active(), "Kein automatischer Stopp"));
    assert(lv_obj_has_state(rowButton("Sam", "Verlängern"), LV_STATE_DISABLED) && !rowButton("Robin", "Verlängern"));
    pump(500); // the disabled button has faded
    display.capture(output, "others-01-page");

    // Extending names the session; the row then says until when, and later how long it is again.
    clickInRow("Alex", "Verlängern");
    assert(lv_screen_active() == Display::extendSessionScreen.getScreen() && label(lv_screen_active(), "Alex"));
    display.capture(output, "others-02-extend");
    click("Zurück");
    assert(onPage());
    clickInRow("Alex", "Verlängern");
    click("+2 h");
    {
        const auto request = server.last(Extend);
        assert(request["data"]["payload"]["usageId"].as<int>() == 81 && request["data"]["payload"]["extendByMinutes"].as<int>() == 120);
    }
    assert(onPage() && shown("Sitzung wird verlängert"));
    answerAction(*this, Extend, R"("success":true,"usageId":81)");
    const ListedSession alexLater{81, "Alex", 131 * 60, 2 * 3600, true};
    push(bench({robin, own, kim, sam, alexLater}));
    assert(onPage() && shown("Verlängert bis 15:11"));
    display.capture(output, "others-03-extended");
    hostAdvanceMillis(5500); pump();
    assert(shown("Stoppt um 15:11"));
    // A stop on another day says which one: the clock time alone would be the old one.
    clickInRow("Alex", "Verlängern");
    click("+1 h");
    answerAction(*this, Extend, R"("success":true,"usageId":81)");
    const ListedSession alexTomorrow{81, "Alex", 24 * 3600 + 3600, 2 * 3600, true};
    push(bench({robin, own, kim, sam, alexTomorrow}));
    assert(shown("Verlängert bis 2.1., 14:00"));
    const auto fits = [&](const char *text) {
        auto *line = requireLabel(lv_screen_active(), text);
        lv_point_t size{};
        lv_text_get_size(&size, text, lv_obj_get_style_text_font(line, LV_PART_MAIN), 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
        return size.x <= lv_obj_get_content_width(line);
    };
    assert(fits("Verlängert bis 2.1., 14:00"));
    display.capture(output, "others-03b-other-day");
    hostAdvanceMillis(5500); pump();
    assert(shown("Stoppt 2.1., 14:00"));
    push(bench({robin, own, kim, sam, {81, "Alex", 25 * 3600, 0, true}}));
    assert(shown("Stoppt 2.1. (Maximum)"));
    // The row extended last is in view, however far down its new stop moved it.
    clickInRow("Alex", "Beenden");
    click("Abbrechen");
    std::vector<ListedSession> crowd;
    for (uint32_t i = 0; i < 7; ++i) crowd.push_back({60 + i, "Person " + std::to_string(i + 1), 1800 + static_cast<int>(i) * 60, 4 * 3600, true});
    push(bench(crowd));
    clickInRow("Person 1", "Verlängern");
    click("+2 h");
    answerAction(*this, Extend, R"("success":true,"usageId":60)");
    crowd[0].stopsIn = 9000;
    push(bench(crowd));
    assert(shown("Verlängert bis 15:30"));
    // The same sessions again keep their rows: rebuilding would swallow a tap that has begun.
    auto *const endPerson = rowButton("Person 2", "Beenden");
    push(bench(crowd));
    assert(rowButton("Person 2", "Beenden") == endPerson);
    push(full);
    // A refused extension says why, and the row stays.
    clickInRow("Kim", "Verlängern");
    click("+1 h");
    answerAction(*this, Extend, R"("error":"SESSION_EXTENSION_EXCEEDS_MAXIMUM")");
    push(full);
    assert(onPage() && shown("Das überschreitet die maximale Sitzungsdauer") && rowButton("Kim", "Verlängern"));
    display.capture(output, "others-04-refused");

    // Ending always asks, in the name of the person.
    const auto stops = server.count(Stop);
    clickInRow("Kim", "Beenden");
    assert(shown("Sitzung von Kim beenden?") && server.count(Stop) == stops);
    assert(shown("Sie beenden die laufende Sitzung einer anderen Person an \"Lötplatz\"."));
    display.capture(output, "others-04b-confirm");
    click("Abbrechen");
    assert(onPage() && server.count(Stop) == stops);
    const auto endKim = [&] { clickInRow("Kim", "Beenden"); click("Beenden"); };
    endKim();
    assert(server.count(Stop) == stops + 1 && server.last(Stop)["data"]["payload"]["usageId"].as<int>() == 82);
    answerAction(*this, Stop, R"("success":true,"endedOwnSession":false)");
    push(bench({robin, own, sam, alex}));
    clearStatus();
    assert(onPage() && !label(lv_screen_active(), "Kim"));

    // Replaced while the question is open: the new session is not touched.
    push(full);
    clickInRow("Kim", "Beenden");
    push(bench({robin, own, sam, alex, {92, "Kim", 7200, 4 * 3600, true}}));
    const auto beforeReplaced = server.count(Stop);
    click("Beenden");
    assert(server.count(Stop) == beforeReplaced && shown("Sitzung von Kim ist schon beendet"));
    // An end form: the stop goes out again for the same session.
    push(full);
    endKim();
    server.push("RESOURCE_USAGE_FORM_REQUEST", "{\"requestId\":" + std::to_string(requestIdOf(Stop)) +
        R"(,"resourceId":1,"action":"end","forms":[{"id":8,"name":"Abnahme","fieldCount":1}]})");
    pump();
    server.push("RESOURCE_USAGE_FORM_FIELDS", R"({"resourceId":1,"action":"end","formId":8,"offset":0,"totalFieldCount":1,"fields":[{"id":9,"name":"F","type":"text","isRequired":true,"value":"OK"}]})");
    pump();
    click("Absenden");
    server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", R"({"resourceId":1,"action":"end","formId":8,"offset":0,"valid":true})");
    pump();
    assert(server.count(Stop) == beforeReplaced + 2 && server.last(Stop)["data"]["payload"]["usageId"].as<int>() == 82);
    answerAction(*this, Stop, R"("success":true,"endedOwnSession":false)");
    push(bench({robin, own, sam, alex}));
    clearStatus();
    assert(onPage());

    // It ended already: a notice, and the row is gone.
    push(full);
    endKim();
    answerAction(*this, Stop, R"("error":"SESSION_NOT_ACTIVE")");
    push(bench({robin, own, sam, alex}));
    assert(onPage() && shown("Sitzung von Kim ist schon beendet"));
    display.capture(output, "others-05-already-ended");
    hostAdvanceMillis(7000); pump();
    assert(!shown("Sitzung von Kim ist schon beendet"));

    // "No connection" waits for the progress of the refresh to go: nobody can read it behind that.
    push(full);
    endKim();
    hostAdvanceMillis(61000); pump();
    assert(shown("Status wird geladen"));
    hostAdvanceMillis(20000); pump();
    push(full);
    assert(onPage() && !shown("Status wird geladen") && shown("Keine Verbindung. Bitte erneut versuchen."));
    display.capture(output, "others-05b-no-connection");
    // It is about that attempt, so the next one takes it away.
    clickInRow("Kim", "Beenden");
    click("Abbrechen");
    assert(onPage() && !shown("Keine Verbindung. Bitte erneut versuchen."));

    // The widest clock time at the maximum is complete, and a long name leaves the question its verb.
    push(bench({own, {86, "Maximiliane-Charlotte von Hohenzollern-Sigmaringen", 7 * 3600 + 44 * 60, 0, true}}));
    const auto *line = requireLabel(lv_screen_active(), "Stoppt 20:44 (Maximum)");
    lv_point_t width{};
    lv_text_get_size(&width, "Stoppt 20:44 (Maximum)", lv_obj_get_style_text_font(line, LV_PART_MAIN), 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
    assert(width.x <= lv_obj_get_content_width(line));
    click("Beenden");
    assert(shown("Sitzung von Maximiliane-Charlotte von H... beenden?"));
    display.capture(output, "others-05c-long-name");
    click("Abbrechen");

    push(bench({own}));
    assert(shown("Keine anderen Sitzungen"));
    display.capture(output, "others-06-empty");
    // Back leads to the tiles, and from there to the details.
    click(LV_SYMBOL_LEFT);
    assert(onManage() && shown("Keine laufen"));
    click(LV_SYMBOL_LEFT);
    assert(onDetails());
    open();

    // The last other session ends on a machine whose limit was lowered, or with an older server: the server then no
    // longer says that Dana may manage the sessions. No right was taken away.
    push(full);
    push({1, "Lötplatz", 1, {own}, false});
    assert(onPage() && shown("Keine anderen Sitzungen") && !shown("Nicht mehr möglich"));

    // The right was taken away while the page was open.
    push(full);
    push(bench({{81, "Alex", 11 * 60}, {82, "Kim", 7200}}, false));
    assert(shown("Nicht mehr möglich"));
    display.capture(output, "others-07-forbidden");
    click("OK");
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());

    // Somebody who may manage no session here sees no trace of it.
    assert(!shown(LV_SYMBOL_SETTINGS));

    // A supervisor sees only the session they supervise.
    push(bench({{81, "Alex", 11 * 60}, {82, "Kim", 7200, 4 * 3600, true}}, false));
    open();
    assert(label(lv_screen_active(), "Kim") && !label(lv_screen_active(), "Alex"));
    // ...and the server's refusal closes the page.
    endKim();
    answerAction(*this, Stop, R"("error":"NOT_ALLOWED_TO_END_SESSION")");
    push(bench({{81, "Alex", 11 * 60}, {82, "Kim", 7200}}, false));
    assert(shown("Nicht mehr möglich"));
    click("OK");
    assert(onDetails() && !shown(LV_SYMBOL_SETTINGS));
    click(LV_SYMBOL_LEFT);

    // A machine for one person: a maintainer (who only has canManage) and a supervisor get the direct buttons.
    for (const bool all : {true, false}) {
        push({1, "Tischkreissäge", 1, {{90, "Alex", 3600, 4 * 3600, true}}, all});
        if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Tischkreissäge");
        assert(shown("Verlängern") && shown("Sitzung von Alex beenden") && !shown(LV_SYMBOL_SETTINGS));
        const auto before = server.count(Stop);
        click("Sitzung von Alex beenden");
        assert(shown("Sitzung von Alex beenden?") && server.count(Stop) == before);
        click("Abbrechen");
        assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    }
    // Without the right nothing is offered.
    push({1, "Tischkreissäge", 1, {{90, "Alex", 3600}}});
    assert(!shown("Verlängern") && !shown("Sitzung von Alex beenden"));

    // An older server only names the role: the page and the buttons work with it.
    ListedMachine old = bench({alex, kim});
    old.oldServer = true;
    push(old);
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Lötplatz");
    open();
    assert(rowButton("Alex", "Verlängern") && rowButton("Kim", "Beenden"));
    click("Abmelden");
    username = signedIn;
}
