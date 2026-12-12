#include "session-lists.hpp"

namespace
{
constexpr const char *Stop = "STOP_RESOURCE_USAGE_SESSION";
constexpr const char *Title = "Sitzungen an anderen Maschinen";
}

// ATT-1569: the card holder's own sessions on machines of other readers: the line under the sign-out bar, its page, and
// stopping one of them with the confirmation, the machine check, the end form, the summary and a failure.
void ReaderWorkflow::testSessionsElsewhere()
{
    const std::vector<ListedMachine> here{{1, "Lasercutter"}, {2, "Drehbank"}};
    const auto push = [&](const std::vector<ListedElsewhere> &elsewhere, int total = -1) {
        pushSessionList(*this, username, here, &elsewhere, total);
    };
    const auto shown = [&](const char *text) {
        auto *found = label(lv_screen_active(), text);
        return found && lv_obj_is_visible(found);
    };
    const auto tap = [&](const char *text) {
        auto *target = requireLabel(lv_screen_active(), text);
        while (!lv_obj_has_flag(target, LV_OBJ_FLAG_CLICKABLE)) target = lv_obj_get_parent(target);
        lv_obj_send_event(target, LV_EVENT_CLICKED, nullptr);
        pump();
    };
    const ListedElsewhere saw{41, "Tischkreissäge", 108 * 60};

    login(false);
    // An older server sends nothing about it: no line and no gap. The same without a session elsewhere.
    pushSessionList(*this, username, here);
    const int32_t rowsWithout = areaOf(requireLabel(lv_screen_active(), "Lasercutter")).y1;
    push({});
    assert(areaOf(requireLabel(lv_screen_active(), "Lasercutter")).y1 == rowsWithout);

    push({saw});
    assert(shown("Läuft noch: Tischkreissäge · 1 h 48 min"));
    assert(areaOf(requireLabel(lv_screen_active(), "Lasercutter")).y1 > rowsWithout);
    display.capture(output, "elsewhere-01-list-one");
    hostAdvanceMillis(5000); pump();
    push({saw, {42, "3D-Drucker Prusa XL", 1800}});
    assert(shown("2 Sitzungen an anderen Maschinen"));
    // One of them stops soon: it is named, with the number of the others.
    push({{42, "3D-Drucker Prusa XL", 1800, 11 * 60}, saw});
    assert(shown("3D-Drucker Prusa XL stoppt in 11 min") && shown("+1"));
    display.capture(output, "elsewhere-02-list-stopping");
    push({{42, "Fünfachs-Portalfräsmaschine mit Absaugung und Werkzeugwechsler", 1800, 11 * 60}});
    display.capture(output, "elsewhere-03-long-name");
    push({saw});

    // Also on the details; the page leads back there.
    click("Lasercutter");
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(shown("Läuft noch: Tischkreissäge · 1 h 48 min"));
    display.capture(output, "elsewhere-04-details");
    tap("Läuft noch: Tischkreissäge · 1 h 48 min");
    assert(lv_screen_active() == Display::sessionsElsewhereScreen.getScreen() && shown(Title));
    click(LV_SYMBOL_LEFT);
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    click(LV_SYMBOL_LEFT);
    tap("Läuft noch: Tischkreissäge · 1 h 48 min");
    assert(shown("Seit 11:12 · 1 h 48 min"));
    push({{42, "3D-Drucker Prusa XL", 1800, 11 * 60}, {43, "CNC-Fräse", 600, 3 * 3600}, saw});
    assert(shown("Stoppt automatisch um 13:11") && shown("Stoppt automatisch um 16:00"));
    display.capture(output, "elsewhere-05-page");

    // Ten rows at most, then how many more there are.
    std::vector<ListedElsewhere> many;
    for (uint32_t i = 0; i < 12; ++i) many.push_back({60 + i, "Maschine " + std::to_string(i + 1)});
    push(many, 13);
    assert(label(lv_screen_active(), "Maschine 10") && !label(lv_screen_active(), "Maschine 11"));
    assert(label(lv_screen_active(), "+3 weitere"));

    // Stopping always asks first; cancelling sends nothing.
    push({saw, {42, "CNC-Fräse", 600}});
    const auto stops = server.count(Stop);
    clickInRow("Tischkreissäge", "Stop");
    assert(lv_screen_active() == Display::confirmScreen.getScreen());
    assert(shown("Sitzung an \"Tischkreissäge\" beenden?"));
    display.capture(output, "elsewhere-06-confirm");
    click("Abbrechen");
    assert(lv_screen_active() == Display::sessionsElsewhereScreen.getScreen() && server.count(Stop) == stops);
    const auto stopSaw = [&] { clickInRow("Tischkreissäge", "Stop"); click("Beenden"); };
    stopSaw();
    assert(server.count(Stop) == stops + 1);
    {
        const auto request = server.last(Stop);
        assert(request["data"]["payload"]["resourceId"].as<int>() == 541 && request["data"]["payload"]["usageId"].as<int>() == 41);
    }
    assert(shown("Nutzung wird beendet"));
    display.capture(output, "elsewhere-07-progress");
    // Refused: the reason on the button that was pressed, the row stays, and the button is the retry.
    answerAction(*this, Stop, R"("error":"MachineBusyError")");
    push({saw, {42, "CNC-Fräse", 600}});
    assert(lv_screen_active() == Display::sessionsElsewhereScreen.getScreen());
    assert(showsError(rowButton("Tischkreissäge", "Stop")) && !showsError(rowButton("CNC-Fräse", "Stop")));
    assert(label(lv_screen_active(), warned("Maschine ist beschäftigt").c_str()));
    display.capture(output, "elsewhere-08-failure");
    hostAdvanceMillis(5000); pump();
    assert(!showsError(rowButton("Tischkreissäge", "Stop")));

    // Ended: the summary, then the page again without the row.
    stopSaw();
    answerAction(*this, Stop, R"("success":true,"durationSeconds":6480,"endedOwnSession":true)");
    assert(lv_screen_active() == Display::sessionSummaryScreen.getScreen() && shown("01:48:00"));
    display.touch = {1, 1, true}; pump(); display.touch.pressed = false; pump();
    assert(lv_screen_active() == Display::sessionsElsewhereScreen.getScreen());
    assert(!label(lv_screen_active(), "Tischkreissäge") && label(lv_screen_active(), "CNC-Fräse"));
    assert(label(lv_screen_active(), username.c_str())); // still signed in
    // A session that ended meanwhile: the server refuses with the unattached machine, and the reader says what it means.
    push({saw});
    stopSaw();
    answerAction(*this, Stop, R"("error":"RESOURCE_NOT_ASSOCIATED_WITH_READER")");
    push({});
    assert(shown("Nichts beendet"));
    clearStatus();
    assert(shown("Keine laufenden Sitzungen mehr an anderen Maschinen"));
    display.capture(output, "elsewhere-09-empty");

    // The machine check, where the machine asks for it, names the machine.
    push({{44, "Tischkreissäge", 6480, -1, true}});
    const auto beforeCheck = server.count(Stop);
    stopSaw();
    assert(server.count(Stop) == beforeCheck && shown("Ist die Maschine in Ordnung?") && shown("Tischkreissäge"));
    display.capture(output, "elsewhere-10-machine-check");
    click("Abbrechen");
    assert(lv_screen_active() == Display::sessionsElsewhereScreen.getScreen());

    // An end form of that machine comes up over the page; cancelling it returns there.
    push({saw});
    stopSaw();
    server.push("RESOURCE_USAGE_FORM_REQUEST", "{\"requestId\":" + std::to_string(requestIdOf(Stop)) +
        R"(,"resourceId":541,"resourceName":"Tischkreissäge","action":"end","forms":[{"id":8,"name":"Abnahme","fieldCount":1}]})");
    pump();
    assert(lv_screen_active() == Display::formsScreen.getScreen());
    click("Abbrechen");
    push({saw});
    assert(lv_screen_active() == Display::sessionsElsewhereScreen.getScreen());

    // The page closes with the sign-out, and a signed-out list never shows the line.
    click("Abmelden");
    pushSessionList(*this, "", here);
    assert(lv_screen_active() == Display::resourceListScreen.getScreen());
    assert(!label(lv_screen_active(), "Läuft noch: Tischkreissäge · 1 h 48 min") || !shown("Läuft noch: Tischkreissäge · 1 h 48 min"));
}
