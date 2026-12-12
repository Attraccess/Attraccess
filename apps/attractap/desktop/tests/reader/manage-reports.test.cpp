#include "manage-fixture.hpp"

// Problem reports behind "Manage", and faults on the resource details (ATT-1567).

void ReaderWorkflow::testReports()
{
    ManageFixture machine(*this);
    const std::string full = "Spindel macht Schleifgeräusche und bleibt im Schnitt stehen. Passiert vor allem bei Alu ab 8.000 U/min. "
                             "Ich habe das Programm abgebrochen und das Werkstück liegt noch auf der Maschine.";
    const std::vector<ManageFixture::Report> reports = {
        {41, "Spindel macht Schleifgeräusche und bleibt im Schnitt stehen. Passiert vor all...", "Kim Sommer", machine.at(12, 40)},
        {42, "Not-Aus-Schalter klemmt", "Deniz Yilmaz", machine.at(18, 5, -1)},
        {43, "Absaugschlauch hat einen Riss am Anschluss zur Maschine", "Robin Falk", machine.at(9, 12, -2)}};
    auto first = reports[0]; first.text = full;

    machine.openReports = 3;
    login(false); machine.list();
    assert(machine.shows("3 gemeldete Probleme"));
    display.capture(output, "reports-01-resource-list");
    // Somebody who may not handle them never sees a number.
    machine.manager = false; machine.list();
    assert(!machine.shows("3 gemeldete Probleme"));
    machine.manager = true; machine.list();
    click("CNC-Fräse");
    click("Verwalten"); click("Gemeldete Probleme");
    assert(machine.shows("Meldungen werden geladen"));
    display.capture(output, "reports-02-loading");
    machine.refuse("MAINTENANCE_REPORTS", "REQUEST_FAILED");
    assert(machine.shows("Meldungen konnten nicht geladen werden."));
    display.capture(output, "reports-03-load-failed");
    click("Erneut versuchen");
    machine.answerReports(reports);
    assert(machine.shows("Kim Sommer · Heute, 12:40") && machine.shows("Deniz Yilmaz · Gestern, 18:05"));
    display.capture(output, "reports-04-list");

    machine.tapRow("Kim Sommer · Heute, 12:40");
    assert(machine.sent("MAINTENANCE_REPORT")["data"]["payload"]["reportId"] == 41);
    machine.answerReport(first);
    assert(machine.shows(full.c_str()) && machine.visible("Ablehnen") && machine.visible("Wartung starten"));
    display.capture(output, "reports-05-report");

    // Started from the report: it is the reason, unchanged in full length.
    click("Wartung starten");
    assert(machine.shows("Aus der Meldung von Kim Sommer"));
    display.capture(output, "reports-06-start");
    click("1 Tag");
    click("Jetzt starten");
    JsonDocument payload(machine.sent("START_MAINTENANCE")["data"]["payload"]);
    assert(payload["reportId"] == 41 && payload["reason"].isNull() && payload["expectedDurationMinutes"] == 1440);
    machine.refuse("START_MAINTENANCE", "REQUEST_FAILED");
    // Edited: the new text goes along.
    click(LV_SYMBOL_KEYBOARD);
    Display::maintenanceReasonScreen.setText("");
    assert(!Display::maintenanceReasonScreen.canConfirm());
    Display::maintenanceReasonScreen.setText("Spindel prüfen");
    click("Übernehmen");
    click("Jetzt starten");
    payload = machine.sent("START_MAINTENANCE")["data"]["payload"];
    assert(payload["reportId"] == 41 && payload["reason"] == "Spindel prüfen" && payload["expectedDurationMinutes"] == 1440);
    machine.answer("START_MAINTENANCE", "\"success\":true");
    assert(machine.shows("Wartung gestartet") && machine.shows("Die Meldung ist erledigt."));
    display.capture(output, "reports-07-started");
    machine.maintenances = {{50, "Spindel prüfen", machine.at(14, 32), machine.at(14, 32, 1)}};
    machine.openReports = 2; machine.list(); machine.answerDetails();
    clearStatus();

    // During a maintenance a report can only be dismissed.
    click("Verwalten"); click("Gemeldete Probleme");
    machine.answerReports({reports[1], reports[2]});
    machine.tapRow("Deniz Yilmaz · Gestern, 18:05");
    machine.answerReport(reports[1]);
    assert(machine.shows("Es läuft schon eine Wartung.") && !machine.shows("Wartung starten"));
    display.capture(output, "reports-08-in-maintenance");
    machine.maintenances.clear(); machine.list();
    assert(!machine.shows("Es läuft schon eine Wartung.") && machine.shows("Wartung starten"));
    click("Ablehnen");
    assert(machine.shows("Meldung ablehnen?") && machine.shows("Meldung von Deniz Yilmaz"));
    display.capture(output, "reports-09-dismiss");
    click("Abbrechen");
    assert(machine.shows("Gemeldetes Problem"));
    click("Ablehnen"); click("Ablehnen");
    assert(machine.sent("DISMISS_MAINTENANCE_REPORT")["data"]["payload"]["reportId"] == 42);
    machine.answer("DISMISS_MAINTENANCE_REPORT", "\"success\":true,\"openReports\":2");
    assert(machine.shows("Meldung abgelehnt") && machine.shows("Noch 2 offen"));
    display.capture(output, "reports-10-dismissed");
    clearStatus();
    assert(Display::isActive(&Display::manageListScreen));

    // More than a page.
    std::vector<ManageFixture::Report> many;
    for (uint32_t i = 0; i < 4; ++i) many.push_back({60 + i, "Meldung " + std::to_string(i + 1), "Kim Sommer", machine.at(12, 40)});
    machine.answerReports(many, 1, 6);
    // Four rows and the pager need no scrolling.
    lv_obj_t *page = lv_obj_get_parent(lv_obj_get_parent(requireLabel(lv_screen_active(), "Meldung 4")));
    lv_obj_update_layout(page);
    assert(lv_obj_get_scroll_bottom(page) <= 0);
    display.capture(output, "reports-11-pages");
    click("Weiter");
    assert(machine.sent("MAINTENANCE_REPORTS")["data"]["payload"]["page"] == 2);
    machine.answerReports({{70, "Meldung 5", "Kim Sommer", machine.at(12, 40)}, {71, "Meldung 6", "", machine.at(12, 40)}}, 2, 6);
    assert(machine.shows("Unbekannt · Heute, 12:40"));
    // A report handled or added elsewhere updates the open page; its rows stay until the new ones are here.
    const auto requests = server.count("MAINTENANCE_REPORTS");
    machine.list();
    assert(server.count("MAINTENANCE_REPORTS") == requests);
    machine.openReports = 5; machine.list();
    assert(server.count("MAINTENANCE_REPORTS") == requests + 1 && machine.sent("MAINTENANCE_REPORTS")["data"]["payload"]["page"] == 2);
    assert(machine.shows("Meldung 6"));
    machine.answerReports({{70, "Meldung 5", "Kim Sommer", machine.at(12, 40)}}, 2, 5);
    assert(machine.shows("Meldung 5") && !machine.shows("Meldung 6"));
    click("Meldung 5");
    // Somebody else was faster.
    machine.refuse("MAINTENANCE_REPORT", "MAINTENANCE_REPORT_RESOLVED");
    assert(machine.shows("Schon erledigt"));
    display.capture(output, "reports-12-already");
    click("OK");
    machine.answerReports({}, 1, 0);
    assert(machine.shows("Keine offenen Meldungen"));
    display.capture(output, "reports-13-none");
    click(LV_SYMBOL_LEFT);
    assert(Display::isActive(&Display::manageScreen));

    // A single report opens directly; back leads to "Manage".
    click("Gemeldete Probleme");
    machine.answerReports({reports[0]});
    machine.answerReport(first);
    assert(machine.shows("Gemeldetes Problem"));
    click(LV_SYMBOL_LEFT);
    assert(Display::isActive(&Display::manageScreen));
    click("Gemeldete Probleme");
    machine.refuse("MAINTENANCE_REPORTS", "MAINTENANCE_NOT_LICENSED");
    assert(machine.shows("Nicht mehr möglich"));
    click("OK");
    machine.signOut();
}

void ReaderWorkflow::testFaults()
{
    ManageFixture machine(*this);
    machine.licensed = false; // removing a fault needs no license
    machine.faults = {{5, "Absaugung", "Kein Signal seit dem Filterwechsel", machine.at(12, 40)}};
    machine.openMachine();
    assert(machine.visible("Außer Betrieb") && !machine.shows("Als gesund markieren"));
    machine.answerDetails();
    assert(machine.visible("Als gesund markieren") && !machine.visible("Verwalten"));
    display.capture(output, "faults-01-one");
    click("Als gesund markieren");
    assert(machine.shows("Wieder in Ordnung?") && machine.shows("Zuletzt gemeldet: heute, 12:40"));
    display.capture(output, "faults-02-question");
    click("Abbrechen");
    assert(Display::isActive(&Display::resourceDetailsScreen));
    click("Als gesund markieren"); click("Ist in Ordnung");
    assert(machine.sent("CLEAR_RESOURCE_FAULT")["data"]["payload"]["faultId"] == 5);
    machine.refuse("CLEAR_RESOURCE_FAULT", "REQUEST_FAILED");
    assert(machine.shows(LV_SYMBOL_WARNING " Erneut tippen"));
    display.capture(output, "faults-03-failed");
    click("Ist in Ordnung");
    machine.answer("CLEAR_RESOURCE_FAULT", "\"success\":true,\"activeMaintenances\":0,\"remainingFaults\":0");
    assert(machine.shows("Störung entfernt") && machine.shows("CNC-Fräse ist wieder frei."));
    display.capture(output, "faults-04-removed");
    machine.faults.clear(); machine.list();
    clearStatus();
    assert(!machine.visible("Außer Betrieb"));

    // Several faults: one card each, with its own button. A maintenance keeps the machine blocked.
    machine.licensed = true;
    machine.maintenances = {{7, "Spindellager defekt", machine.at(13, 10), machine.at(16, 0)}};
    machine.faults = {{5, "Absaugung", "Kein Signal seit dem Filterwechsel", machine.at(12, 40)}, {6, "Kühlmittel", "Füllstand zu niedrig", machine.at(12, 40)}};
    machine.maintenances.clear(); machine.list(); machine.answerDetails();
    assert(machine.visible("Absaugung: Kein Signal seit dem Filterwechsel") && machine.visible("Kühlmittel: Füllstand zu niedrig") && !machine.visible("Außer Betrieb"));
    display.capture(output, "faults-05-two");
    click("Als gesund markieren"); click("Ist in Ordnung");
    machine.answer("CLEAR_RESOURCE_FAULT", "\"success\":true,\"activeMaintenances\":0,\"remainingFaults\":1,\"firstFault\":\"Kühlmittel: Füllstand zu niedrig\"");
    assert(machine.shows("Noch 1 Störung: Kühlmittel, Füllstand zu niedrig."));
    display.capture(output, "faults-06-one-left");
    machine.faults.erase(machine.faults.begin());
    machine.maintenances = {{7, "Spindellager defekt", machine.at(13, 10), machine.at(16, 0)}};
    machine.list(); machine.answerDetails();
    click("OK");
    assert(machine.visible("Außer Betrieb"));
    display.capture(output, "faults-07-maintenance-and-fault");
    lv_obj_scroll_to_view_recursive(buttonOf(lv_screen_active(), "Als gesund markieren"), LV_ANIM_OFF); pump();
    click("Als gesund markieren");
    assert(machine.shows("Bitte erst prüfen. Meldet das Gerät die Störung erneut, wird sie wieder gesperrt."));
    click("Ist in Ordnung");
    machine.answer("CLEAR_RESOURCE_FAULT", "\"success\":true,\"activeMaintenances\":1,\"remainingFaults\":0");
    assert(machine.shows("Die Maschine ist noch in Wartung."));
    display.capture(output, "faults-08-still-in-maintenance");
    clearStatus();
    lv_obj_scroll_to_view_recursive(buttonOf(lv_screen_active(), "Als gesund markieren"), LV_ANIM_OFF); pump();
    click("Als gesund markieren"); click("Ist in Ordnung");
    machine.refuse("CLEAR_RESOURCE_FAULT", "FAULT_NOT_FOUND");
    assert(machine.shows("Schon erledigt") && machine.shows("Diese Störung ist nicht mehr gemeldet."));
    display.capture(output, "faults-09-already");
    click("OK");

    // Somebody who may not manage it sees the fault without a button.
    machine.manager = false; machine.list();
    assert(machine.visible("Außer Betrieb") && !machine.shows("Als gesund markieren"));
    machine.signOut();
}

// What ends a signed-in session, on the screens behind "Manage"; and the English texts.
void ReaderWorkflow::testManageSessions()
{
    ManageFixture machine(*this);
    const ManageFixture::Report report{41, "Not-Aus-Schalter klemmt", "Kim Sommer", machine.at(12, 40)};
    const auto openFinish = [&] {
        click("Verwalten"); click("Wartung beenden");
        if (Display::isActive(&Display::manageListScreen)) machine.answerDetails();
        assert(Display::isActive(&Display::manageQuestionScreen));
    };
    const auto openReport = [&] {
        click("Verwalten"); click("Gemeldete Probleme");
        machine.answerReports({report}); machine.answerReport(report);
        assert(Display::isActive(&Display::manageTextScreen));
    };
    const auto signedIn = [] { return State::getApiState().userAuthenticated; };
    const auto leave = [&](const std::function<void()> &open, const char *what, bool inMaintenance) {
        // Left alone, every one of them signs out.
        machine.maintenances.clear();
        if (inMaintenance) machine.maintenances = {{30, "Spindellager defekt", machine.at(13, 10), 0}};
        machine.openMachine(); open();
        hostAdvanceMillis(31000); pump(300);
        if (signedIn()) throw std::runtime_error(std::string("The session timeout left the reader on ") + what);
        clearStatus();
        // So does a lost connection.
        machine.openMachine(); open();
        State::setWebsocketState(false, "reader.test", 80, false); pump();
        assert(!signedIn() && !Display::isActive(&Display::maintenanceStartScreen) && !Display::isActive(&Display::manageQuestionScreen) &&
               !Display::isActive(&Display::manageTextScreen) && !Display::isActive(&Display::manageListScreen));
        State::setWebsocketState(true, "reader.test", 80, false); pump();
        machine.authenticate(); machine.list(false);
    };
    leave([&] { click("Verwalten"); }, "the tiles", false);
    leave(openReport, "a report", false);
    leave(openFinish, "the question to finish a maintenance", true);

    // A running request holds the session; giving up on it lets it run again.
    machine.openMachine();
    openFinish();
    click("Beenden");
    hostAdvanceMillis(19000); pump();
    assert(signedIn());
    hostAdvanceMillis(2000); pump();
    assert(signedIn() && machine.shows(LV_SYMBOL_WARNING " Erneut tippen"));
    // The answer comes after all: it belongs to no request any more.
    machine.answer("FINISH_MAINTENANCE", "\"success\":true,\"activeMaintenances\":0,\"remainingFaults\":0");
    assert(Display::isActive(&Display::manageQuestionScreen));
    hostAdvanceMillis(31000); pump(300);
    assert(!signedIn());
    clearStatus();

    // English, including the form.
    userLocale = "en";
    machine.maintenances = {{30, "Spindle bearing broken", machine.at(13, 10), machine.at(16, 0)}};
    machine.openReports = 2;
    machine.openMachine();
    machine.capture("english-01-details");
    click("Manage");
    machine.capture("english-02-tiles");
    click("Finish maintenance");
    if (Display::isActive(&Display::manageListScreen)) machine.answerDetails();
    machine.capture("english-03-finish");
    click("Cancel");
    machine.maintenances.clear(); machine.list();
    click("Start maintenance");
    machine.capture("english-04-start");
    click("Cancel");
    click("Reported problems");
    machine.answerReports({report, report});
    machine.capture("english-05-reports");
    click(LV_SYMBOL_LEFT); click(LV_SYMBOL_LEFT);
    machine.faults = {{5, "Extraction", "No signal", machine.at(12, 40)}};
    machine.list(); machine.answerDetails();
    machine.capture("english-06-fault");
    click("Mark as healthy");
    machine.capture("english-07-healthy");
    click("Cancel");
    click("Sign out");
    userLocale = "de";
}
