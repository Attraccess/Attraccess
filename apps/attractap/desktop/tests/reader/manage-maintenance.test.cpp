#include "manage-fixture.hpp"
#include "../controlled-clock.hpp"

// The reason and expected end of a maintenance, starting and finishing one at the reader (ATT-1567).

void ReaderWorkflow::testMaintenanceCard()
{
    ManageFixture machine(*this);
    machine.authenticate();
    machine.manager = false;
    machine.maintenances = {{7, "Spindellager defekt, Ersatzteil ist bestellt.", machine.at(13, 10), machine.at(16, 0)}};

    // Signed out: the list and the lock screen of the machine.
    machine.list(false);
    assert(machine.shows("In Wartung bis 16:00"));
    display.capture(output, "card-01-list-signed-out");
    click("CNC-Fräse");
    assert(Display::isActive(&Display::lockscreen));
    assert(machine.shows("In Wartung bis 16:00") && machine.shows("In Wartung") && machine.shows("16:00 Uhr"));
    display.capture(output, "card-02-lock-screen");
    // A card on the lock screen leaves with the maintenance.
    const auto maintenance = machine.maintenances;
    machine.maintenances.clear(); machine.list(false);
    assert(!machine.shows("In Wartung"));
    machine.maintenances = maintenance; machine.list(false);
    assert(machine.shows("In Wartung"));
    // An end on another day fits the header line: without weekday and time, which the card has.
    machine.maintenances[0].end = machine.at(18, 0, 1); machine.list(false);
    const time_t tomorrow = machine.at(18, 0, 1) + machine.utcOffsetMinutes * 60;
    const tm *day = gmtime(&tomorrow);
    const std::string untilTomorrow = std::string("In Wartung bis ") + std::to_string(day->tm_mday) + "." + std::to_string(day->tm_mon + 1) + ".";
    assert(machine.shows(untilTomorrow.c_str()));
    display.capture(output, "card-02b-lock-screen-other-day");
    server.push("READER_LANGUAGE", R"({"language":"en"})"); pump();
    static constexpr const char *months[] = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
    const std::string english = "Maintenance until " + std::to_string(day->tm_mday) + " " + months[day->tm_mon];
    lv_obj_t *header = requireLabel(lv_screen_active(), english.c_str());
    lv_point_t size;
    lv_text_get_size(&size, english.c_str(), lv_obj_get_style_text_font(header, LV_PART_MAIN), 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
    assert(size.x <= lv_obj_get_content_width(header));
    display.capture(output, "card-02c-lock-screen-english");
    server.push("READER_LANGUAGE", R"({"language":"de"})"); pump();
    machine.maintenances = maintenance; machine.list(false);
    click(LV_SYMBOL_LEFT);

    // A worker: the card, who maintains the machine, and "Report a problem".
    login(false); machine.list();
    assert(machine.shows("In Wartung bis 16:00") && machine.shows("Gesperrt"));
    display.capture(output, "card-03-list-worker");
    click("CNC-Fräse");
    expectTexts({"In Wartung · bis 16:00", "Spindellager defekt, Ersatzteil ist", "bestellt.", "Problem melden"});
    assert(!machine.visible("Ressource verwenden") && !machine.visible("Trotz Wartung verwenden"));
    display.capture(output, "card-04-worker");
    machine.answerDetails();
    // The rest is behind the card.
    machine.openReason();
    expectTexts({"Wartung", "Spindellager defekt, Ersatzteil ist bestellt.", "Seit", "Heute, 13:10", "Voraussichtlich bis", "16:00 Uhr",
                 "Wartungsteam: Anna Beispiel, Bernd Beispiel"});
    display.capture(output, "card-04b-worker-reason");
    click(LV_SYMBOL_LEFT);

    // Somebody who maintains it keeps the buttons to use it and needs no names.
    machine.manager = true; machine.list();
    expectTexts({"Trotz Wartung verwenden"});
    display.capture(output, "card-05-maintainer");
    machine.openReason();
    assert(!machine.shows("Wartungsteam: Anna Beispiel, Bernd Beispiel"));
    click(LV_SYMBOL_LEFT);
    machine.manager = false;

    // It becomes overdue while the machine is on screen, without a new list.
    machine.maintenances[0].end = machine.at(14, 34); machine.list();
    expectTexts({"In Wartung · bis 14:34"});
    const time_t realTime = time(nullptr);
    TestClock::set(machine.at(14, 35)); hostAdvanceMillis(1100); pump();
    expectTexts({"In Wartung · überfällig"});
    // Also on the open page behind the card.
    TestClock::set(realTime); hostAdvanceMillis(1100); pump();
    machine.openReason();
    expectTexts({"14:34 Uhr"});
    assert(!machine.visible("In Wartung · überfällig"));
    TestClock::set(machine.at(14, 35)); hostAdvanceMillis(1100); pump();
    expectTexts({"In Wartung · überfällig"});
    click(LV_SYMBOL_LEFT);
    TestClock::set(realTime);

    // It never ends on its own: past the expected end it is overdue.
    machine.maintenances = {{8, "Spindellager defekt, Ersatzteil ist bestellt.", machine.at(9, 0, -2), machine.at(18, 0, -1)}};
    machine.list();
    expectTexts({"In Wartung · überfällig"});
    display.capture(output, "card-06-overdue");
    machine.answerDetails();

    machine.maintenances = {{9, "", machine.at(13, 10), 0}};
    machine.list();
    expectTexts({"In Wartung · noch offen", "Kein Grund angegeben", "Seit heute, 13:10"});
    // An end within the next six days names its weekday.
    const auto start = machine.maintenances;
    machine.maintenances.front().end = machine.at(18, 0, 2);
    {
        const time_t local = machine.maintenances.front().end + machine.utcOffsetMinutes * 60;
        static constexpr const char *weekdays[] = {"So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"};
        const std::string until = std::string("In Wartung · bis ") + weekdays[gmtime(&local)->tm_wday] + " 18:00";
        machine.list(); machine.answerDetails();
        expectTexts({until.c_str()});
    }
    machine.maintenances = start;
    machine.list(); machine.answerDetails();
    display.capture(output, "card-07-nothing-given");
    machine.answerDetails();

    const std::string full = "Spindellager defekt: starkes Schleifgeräusch ab 8.000 U/min, Werkstück löst sich. Ersatzteil ist bestellt "
                             "und kommt voraussichtlich am Dienstag. Bitte die Maschine nicht einschalten und die Haube geschlossen "
                             "lassen. Fragen gerne an Anna.";
    machine.maintenances = {{10, full, machine.at(13, 10), machine.at(12, 0, 3)}};
    machine.list();
    display.capture(output, "card-08-long-reason");
    // The details are still loading: the full text follows.
    machine.openReason();
    expectTexts({"Bitte warten"});
    assert(!machine.shows(full.c_str()));
    machine.refuse("MAINTENANCE_DETAILS", "REQUEST_FAILED");
    hostAdvanceMillis(600); pump();
    expectTexts({"Konnte nicht geladen werden."});
    click("Erneut versuchen");
    expectTexts({"Bitte warten"});
    machine.answerDetails();
    hostAdvanceMillis(600); pump();
    expectTexts({"Wartung", full.c_str()});
    assert(!machine.visible("Bitte warten") && !machine.visible("Erneut versuchen"));
    display.capture(output, "card-09-full-reason");
    click(LV_SYMBOL_LEFT);
    assert(Display::isActive(&Display::resourceDetailsScreen));

    // Two maintenances and a fault: one card, and a page with each of them.
    machine.maintenances = {{11, "Spindellager defekt", machine.at(13, 10), machine.at(16, 0)}, {12, "Filterwechsel", machine.at(8, 0), machine.at(18, 0)}};
    machine.faults = {{5, "Absaugung", "Kein Signal seit 12:40", machine.at(12, 40)}};
    machine.list();
    expectTexts({"In Wartung · bis 18:00", "Spindellager defekt Filterwechsel", "Auch gestört: Absaugung: Kein Signal seit 12:40"});
    display.capture(output, "card-10-two-and-a-fault");
    machine.answerDetails();
    machine.openReason();
    expectTexts({"Wartung und Störungen", "Spindellager defekt", "Heute, 13:10", "16:00 Uhr"});
    for (const char *text : {"Filterwechsel", "Heute, 08:00", "18:00 Uhr", "Außer Betrieb", "Absaugung: Kein Signal seit 12:40"})
        assert(machine.shows(text)); // further down
    assert(!machine.shows("Als gesund markieren")); // a worker reads it and changes nothing
    display.capture(output, "card-10b-two-and-a-fault-page");
    click(LV_SYMBOL_LEFT);

    // An older server sends neither reason nor end.
    machine.supported = false; machine.authenticate(); machine.list();
    expectTexts({"In Wartung", "Auch gestört: Absaugung: Kein Signal seit 12:40"});
    const auto unasked = server.count("MAINTENANCE_DETAILS");
    display.capture(output, "card-11-older-server");
    // Nor does it offer anything to somebody who maintains the machine.
    machine.manager = true; machine.list();
    hostAdvanceMillis(21000); pump();
    display.capture(output, "card-12-older-server-maintainer");
    machine.openReason();
    assert(!machine.shows("Voraussichtlich bis"));
    assert(machine.visible(FirmwareI18n::messageText(FirmwareI18n::Message::ThisResourceIsUnavailableDuringMaintenanceOnlyThePeopleListedBelowMayPerformMain, State::getActiveLanguage())));
    lv_obj_scroll_to_view_recursive(requireLabel(lv_screen_active(), "Absaugung: Kein Signal seit 12:40"), LV_ANIM_OFF); pump();
    expectTexts({"Absaugung: Kein Signal seit 12:40"});
    assert(!machine.shows("Als gesund markieren") && !machine.shows("Spindellager defekt"));
    click(LV_SYMBOL_LEFT);
    assert(!machine.visible(LV_SYMBOL_SETTINGS));
    assert(server.count("MAINTENANCE_DETAILS") == unasked);
    machine.supported = true; machine.authenticate();
    machine.signOut();
}

void ReaderWorkflow::testMaintenanceStart()
{
    ManageFixture machine(*this);
    machine.openMachine();
    const auto open = [&] { click(LV_SYMBOL_SETTINGS); click("Wartung starten"); };
    open();
    assert(Display::isActive(&Display::maintenanceStartScreen) && machine.shows("Eigener Text"));
    display.capture(output, "start-01-empty");
    click("Abbrechen");
    assert(Display::isActive(&Display::manageScreen));

    // A pick fills the field; a second tap empties it.
    click("Wartung starten");
    click("Defekt");
    assert(Display::maintenanceStartScreen.reason() == "Defekt");
    display.capture(output, "start-02-picked");
    click("Defekt");
    assert(Display::maintenanceStartScreen.reason().empty());
    click(LV_SYMBOL_KEYBOARD);
    assert(Display::isActive(&Display::maintenanceReasonScreen) && machine.shows("Grund der Wartung"));
    Display::maintenanceReasonScreen.setText("Spindellager defekt");
    display.capture(output, "start-03-typing");
    click("Übernehmen");
    click("4 Std.");
    display.capture(output, "start-04-filled");

    // A lost answer: the input stays, and the retry sends the same again.
    const auto before = server.count("START_MAINTENANCE");
    click("Jetzt starten");
    assert(server.count("START_MAINTENANCE") == before + 1 && machine.shows("Wartung wird gestartet"));
    display.capture(output, "start-05-sending");
    hostAdvanceMillis(21000); pump();
    assert(machine.shows(LV_SYMBOL_WARNING " Fehlgeschlagen – erneut tippen") && Display::maintenanceStartScreen.reason() == "Spindellager defekt");
    display.capture(output, "start-06-failed");
    click("Jetzt starten");
    JsonDocument payload(machine.sent("START_MAINTENANCE")["data"]["payload"]);
    assert(payload["reason"] == "Spindellager defekt" && payload["expectedDurationMinutes"] == 240 && !payload["reportId"].is<uint32_t>());
    machine.answer("START_MAINTENANCE", "\"success\":true");
    display.capture(output, "start-07-started");
    assert(machine.shows("Wartung gestartet") && machine.shows("CNC-Fräse"));
    machine.maintenances = {{20, "Spindellager defekt", machine.at(14, 32), machine.at(18, 30)}};
    machine.list();
    clearStatus();
    assert(Display::isActive(&Display::resourceDetailsScreen) && machine.visible("In Wartung · bis 18:30"));
    machine.answerDetails();

    // Without any input, while somebody uses the machine.
    machine.maintenances.clear(); machine.otherUser = "Kim Sommer"; machine.list();
    open();
    assert(machine.shows("Kim Sommer nutzt sie gerade. Sitzung läuft weiter."));
    display.capture(output, "start-08-in-use");
    click("Jetzt starten");
    payload = machine.sent("START_MAINTENANCE")["data"]["payload"];
    assert(payload["reason"].isNull() && payload["expectedDurationMinutes"].isNull());
    // Somebody was faster.
    machine.refuse("START_MAINTENANCE", "MAINTENANCE_ALREADY_ACTIVE");
    assert(machine.shows("Schon in Wartung"));
    display.capture(output, "start-09-already");
    click("OK");
    assert(Display::isActive(&Display::resourceDetailsScreen));
    open();
    click("Jetzt starten");
    machine.refuse("START_MAINTENANCE", "MAINTENANCE_NOT_ALLOWED");
    assert(machine.shows("Nicht mehr möglich"));
    click("OK");

    // With a long name the note takes a second line: that the session continues is not cut off.
    machine.otherUser = "Maximiliane Schmidt-Obermeier"; machine.list();
    open();
    lv_obj_t *note = requireLabel(lv_screen_active(), "Maximiliane Schmidt-Obermeier nutzt sie gerade. Sitzung läuft weiter.");
    lv_obj_update_layout(lv_screen_active());
    assert(lv_obj_get_height(note) == 2 * lv_font_get_line_height(lv_obj_get_style_text_font(note, LV_PART_MAIN)));
    display.capture(output, "start-10-in-use-long-name");
    click("Jetzt starten");

    // The connection ends while the request runs: the late answer changes nothing for the next person, and their
    // session times out as always.
    State::setWebsocketState(false, "reader.test", 80, false); pump();
    assert(!State::getApiState().userAuthenticated);
    State::setWebsocketState(true, "reader.test", 80, false); pump();
    machine.authenticate(); machine.otherUser.clear(); machine.list(false);
    machine.openMachine();
    machine.answer("START_MAINTENANCE", "\"success\":true");
    assert(Display::isActive(&Display::resourceDetailsScreen) && !machine.shows("Wartung gestartet"));
    hostAdvanceMillis(31000); pump(300);
    assert(!State::getApiState().userAuthenticated);
    clearStatus();
}

void ReaderWorkflow::testMaintenanceFinish()
{
    ManageFixture machine(*this);
    machine.maintenances = {{30, "Spindellager defekt", machine.at(14, 32), machine.at(18, 30)}};
    machine.openMachine();
    // The tile before the details are here: they are loaded first.
    click(LV_SYMBOL_SETTINGS); click("Wartung beenden");
    assert(Display::isActive(&Display::manageListScreen));
    machine.answerDetails();
    assert(machine.shows("Wartung beenden?") && machine.shows("Spindellager defekt") && machine.shows("Danach können alle die Maschine wieder nutzen."));
    display.capture(output, "finish-01-question");
    click("Abbrechen");
    assert(Display::isActive(&Display::manageScreen));
    machine.openReports = 2; machine.list();
    click("Wartung beenden");
    if (Display::isActive(&Display::manageListScreen)) machine.answerDetails();
    assert(machine.shows("2 gemeldete Probleme sind noch offen."));
    display.capture(output, "finish-02-open-reports");
    click("Beenden");
    assert(machine.sent("FINISH_MAINTENANCE")["data"]["payload"]["maintenanceId"] == 30);
    machine.refuse("FINISH_MAINTENANCE", "REQUEST_FAILED");
    assert(machine.shows(LV_SYMBOL_WARNING " Erneut tippen"));
    display.capture(output, "finish-03-failed");
    click("Beenden");
    machine.answer("FINISH_MAINTENANCE", "\"success\":true,\"activeMaintenances\":0,\"remainingFaults\":0");
    assert(machine.shows("Wartung beendet") && machine.shows("CNC-Fräse ist wieder frei."));
    display.capture(output, "finish-04-finished");
    machine.maintenances.clear(); machine.openReports = 0; machine.list();
    clearStatus();

    // Two active: pick one. A fault keeps the machine blocked.
    machine.maintenances = {{31, "Spindellager defekt", machine.at(14, 32), machine.at(18, 30)}, {32, "Filterwechsel alle 100 Std.", machine.at(13, 10), 0}};
    machine.faults = {{5, "Absaugung", "Kein Signal", machine.at(12, 40)}};
    machine.list(); machine.answerDetails();
    click(LV_SYMBOL_SETTINGS); click("Wartung beenden");
    assert(machine.shows("Welche Wartung beenden?") && machine.shows("Seit 14:32 · bis 18:30") && machine.shows("Seit 13:10 · Ende offen"));
    display.capture(output, "finish-05-pick");
    click("Filterwechsel alle 100 Std.");
    assert(machine.shows("Die Maschine bleibt gesperrt: Absaugung meldet eine Störung."));
    display.capture(output, "finish-06-fault");
    click("Abbrechen");
    assert(machine.shows("Welche Wartung beenden?"));
    click("Filterwechsel alle 100 Std.");
    click("Beenden");
    assert(machine.sent("FINISH_MAINTENANCE")["data"]["payload"]["maintenanceId"] == 32);
    machine.refuse("FINISH_MAINTENANCE", "MAINTENANCE_ALREADY_FINISHED");
    assert(machine.shows("Schon beendet"));
    display.capture(output, "finish-07-already");
    click("OK");

    // More than fit: the list scrolls to the last one.
    machine.faults.clear(); machine.maintenances.clear();
    for (uint32_t i = 0; i < 8; ++i) machine.maintenances.push_back({40 + i, "Wartung " + std::to_string(i + 1), machine.at(13, 10), 0});
    machine.list(); machine.answerDetails();
    click(LV_SYMBOL_SETTINGS); click("Wartung beenden");
    lv_obj_update_layout(lv_screen_active());
    lv_obj_t *lastRow = lv_obj_get_parent(requireLabel(lv_screen_active(), "Wartung 8"));
    lv_obj_t *rows = lv_obj_get_parent(lastRow);
    assert(lv_obj_has_flag(rows, LV_OBJ_FLAG_SCROLLABLE) && lv_obj_get_scroll_bottom(rows) > 0);
    lv_obj_scroll_to_view(lastRow, LV_ANIM_OFF);
    assert(lv_obj_get_scroll_bottom(rows) <= 0 && machine.visible("Wartung 8"));
    display.capture(output, "finish-08-many");
    click("Wartung 8");
    assert(machine.shows("Wartung beenden?"));
    click("Abbrechen");
    assert(machine.visible("Wartung 1"));
    machine.signOut();
}
