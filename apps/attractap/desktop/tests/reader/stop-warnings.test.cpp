#include "session-lists.hpp"

// Defined in the desktop beeper; count the warnings requested.
extern unsigned hostStopWarningBeeps, hostLastStopWarningBeeps;

// ATT-1569: the warnings 15 and 5 minutes before a session stops by itself: the beeps, the yellow row, the full screen
// of a reader nobody is signed in to, the lock screen, and where a card held against a warning leads.
void ReaderWorkflow::testStopWarnings()
{
    const std::string signedIn = username;
    const auto shown = [&](const char *text) {
        auto *found = label(lv_screen_active(), text);
        return found && lv_obj_is_visible(found);
    };
    const auto onWarning = [&] { return lv_screen_active() == Display::stopWarningScreen.getScreen(); };
    const auto wait = [&](uint32_t seconds) { hostAdvanceMillis(seconds * 1000); pump(); };
    const auto out = [&](const std::vector<ListedMachine> &machines) { pushSessionList(*this, "", machines); };
    const auto beeps = [] { return std::pair{hostStopWarningBeeps, hostLastStopWarningBeeps}; };
    const auto expectBeeps = [&](std::pair<unsigned, unsigned> before, unsigned fifteen, unsigned five) {
        assert(hostStopWarningBeeps == before.first + fifteen && hostLastStopWarningBeeps == before.second + five);
    };
    const auto signIn = [&](const std::string &who, const std::vector<ListedMachine> &machines) {
        username = who;
        login(false);
        const std::vector<ListedElsewhere> none;
        pushSessionList(*this, who, machines, &none);
    };
    const auto signOut = [&](const std::vector<ListedMachine> &machines) {
        click("Abmelden");
        out(machines);
    };
    const auto saw = [](int stopsIn, int room = 4 * 3600, bool managed = false) {
        return ListedMachine{1, "Tischkreissäge", 1, {{71, "Alex", stopsIn, room, managed}}, managed};
    };
    const ListedMachine free{2, "Drehbank"};

    // 15 minutes before: two long beeps once and the yellow row, which stays.
    auto before = beeps();
    out({saw(15 * 60 + 20), free});
    assert(shown("In Verwendung: Alex"));
    wait(21);
    expectBeeps(before, 1, 0);
    assert(shown("Stoppt in 15 min · Alex"));
    display.capture(output, "warning-01-list-fifteen");
    wait(60);
    out({saw(14 * 60 - 1), free});
    expectBeeps(before, 1, 0);

    // 5 minutes before: three long beeps and the full screen with its countdown.
    wait(9 * 60);
    expectBeeps(before, 1, 1);
    assert(onWarning() && shown("Tischkreissäge") && shown("stoppt automatisch in") && shown("um 13:13 · Alex"));
    assert(shown("NFC-Karte auflegen zum Verlängern"));
    display.capture(output, "warning-02-full-screen");
    click("Ausblenden");
    assert(lv_screen_active() == Display::resourceListScreen.getScreen() && shown("Stoppt in 5 min · Alex"));
    wait(5);
    assert(!onWarning());
    expectBeeps(before, 1, 1);

    // An extension clears the row and arms both marks again. The warning closes by itself after a minute.
    out({saw(65 * 60), free});
    assert(shown("In Verwendung: Alex"));
    wait(50 * 60 + 1);
    expectBeeps(before, 2, 1);
    wait(10 * 60);
    expectBeeps(before, 2, 2);
    assert(onWarning());
    wait(61);
    assert(!onWarning() && lv_screen_active() == Display::resourceListScreen.getScreen());

    // A mark that was behind when the session is first seen stays silent, also after a lost connection.
    out({free});
    before = beeps();
    out({saw(14 * 60), free});
    wait(2);
    expectBeeps(before, 0, 0);
    assert(shown("Stoppt in 14 min · Alex"));
    State::setWebsocketState(false, "reader.test", 80, false); pump();
    State::setWebsocketState(true, "reader.test", 80, false); State::setApiState(true, "Test reader", "de"); pump();
    out({saw(4 * 60), free});
    wait(2);
    expectBeeps(before, 0, 0);
    assert(!onWarning());

    // Extended or ended somewhere else while the warning is up: it closes.
    const auto raise = [&](const std::vector<ListedMachine> &machines) {
        out({free});
        out(machines);
        wait(6);
        assert(onWarning());
    };
    raise({saw(305), free});
    out({saw(3 * 3600), free});
    assert(!onWarning());
    raise({saw(305), free});
    out({free});
    assert(!onWarning());

    // Several machines: one line each, soonest first, one sound. A shared machine names the person.
    const ListedMachine bench{3, "Lötplatz", 3, {{73, "Kim", 301}, {74, "Robin", 8000}}};
    before = beeps();
    raise({saw(304), bench, free});
    expectBeeps(before, 0, 1);
    assert(shown("Stoppen automatisch") && shown("Lötplatz: Kim") && shown("Tischkreissäge") && shown("um 13:05 · Alex"));
    assert(areaOf(label(lv_screen_active(), "Lötplatz: Kim")).y1 < areaOf(label(lv_screen_active(), "Tischkreissäge")).y1);
    display.capture(output, "warning-03-several");
    click("Ausblenden");
    assert(shown("Kim: stoppt in 5 min · 2/3"));
    // With a long machine name the person moves to the second line instead of being cut off.
    const ListedMachine mill{4, "CNC-Portalfräsmaschine mit Absaugung und Werkzeugwechsler", 3, {{76, "Kim", 301}}};
    raise({mill, free});
    assert(shown("um 13:05 · Kim"));
    raise({saw(304), mill, free});
    assert(shown("um 13:05 · Kim") && shown("um 13:05 · Alex"));
    display.capture(output, "warning-03b-long-name");
    click("Ausblenden");

    // The maximum is reached: no invitation to extend.
    raise({saw(305, 0), free});
    assert(shown("Verlängern nicht möglich: maximale Sitzungsdauer erreicht") && !shown("NFC-Karte auflegen zum Verlängern"));
    display.capture(output, "warning-04-maximum");

    // The owner's card goes straight to extending.
    raise({saw(305), free});
    signIn("Alex", {saw(298), free});
    assert(lv_screen_active() == Display::extendSessionScreen.getScreen() && shown("+1 h"));
    display.capture(output, "warning-05-owner-extends");
    click("+1 h");
    assert(server.last("EXTEND_RESOURCE_USAGE_SESSION")["data"]["payload"]["resourceId"].as<int>() == 1);
    assert(server.last("EXTEND_RESOURCE_USAGE_SESSION")["data"]["payload"]["usageId"].isNull());
    answerAction(*this, "EXTEND_RESOURCE_USAGE_SESSION", R"("success":true,"usageId":71)");
    const std::vector<ListedElsewhere> none;
    pushSessionList(*this, "Alex", {saw(4200), free}, &none);
    clearStatus();
    signOut({saw(4200), free});

    // Somebody who may manage the session: the details with both buttons. Everybody else: the normal list.
    raise({saw(305), free});
    signIn("Dana", {saw(298, 3600, true), free});
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(shown("Verlängern") && shown("Fremde Sitzung beenden"));
    signOut({saw(290), free});
    raise({saw(305), free});
    signIn("Uli", {saw(298), free});
    assert(lv_screen_active() == Display::resourceListScreen.getScreen() && shown("Stoppt in 5 min · Alex"));

    // Somebody is signed in: the sound and the yellow row, never a full screen.
    before = beeps();
    pushSessionList(*this, "Uli", {free, saw(5 * 60 + 2)}, &none);
    pushSessionList(*this, "Uli", {free, {1, "Tischkreissäge", 1, {{75, "Alex", 5 * 60 + 2}}}}, &none);
    wait(3);
    expectBeeps(before, 0, 1);
    assert(!onWarning() && shown("Stoppt in 5 min · Alex"));
    // The owner signed in reads "You" instead of the name.
    signOut({free});
    signIn("Alex", {saw(14 * 60), free});
    assert(shown("Stoppt in 14 min · Du"));
    signOut({saw(14 * 60), free});

    // The lock screen of the machine: the panel in place of the clock. A card that may do nothing here: the details.
    click("Tischkreissäge");
    assert(lv_screen_active() == Display::lockscreen.getScreen());
    assert(shown("Stoppt automatisch in") && shown("um 13:14") && shown("NFC-Karte auflegen zum Verlängern"));
    display.capture(output, "warning-06-lock-screen");
    signIn("Uli", {saw(14 * 60), free});
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    click(LV_SYMBOL_LEFT);
    signOut({saw(14 * 60), free});
    click("Tischkreissäge");
    signIn("Alex", {saw(14 * 60), free});
    assert(lv_screen_active() == Display::extendSessionScreen.getScreen());
    click("Zurück");
    signOut({free});
    username = signedIn;
}
