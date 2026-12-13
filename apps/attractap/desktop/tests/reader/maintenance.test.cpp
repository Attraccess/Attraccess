#include "workflow.hpp"
#include "freed-pointers.hpp"

// Maintenance requests on the reader: "Report a problem" and the "Is the machine OK?" check before the card holder's
// own session ends. The production API parser, details, screens and action flow run against hand-written payloads.
void ReaderWorkflow::testMaintenance()
{
    if (label(lv_screen_active(), "Abmelden")) click("Abmelden");
    clearStatus();
    struct Scenario {
        bool own = false; const char *otherUser = nullptr; bool manager = false;
        bool canRequest = true; bool ask = true; bool underMaintenance = false; bool introduced = true;
        bool door = false; bool accessOnly = false; const char *name = "Laser"; uint32_t usageId = 9;
        bool continued = false;
    };
    const auto maintenanceList = [&](const Scenario &scenario) {
        JsonDocument doc;
        doc["messageId"] = ++listVersion;
        doc["revision"] = listVersion;
        if (server.count("REQUEST_RESOURCE_LIST"))
            doc["requestId"] = server.last("REQUEST_RESOURCE_LIST")["data"]["payload"]["requestId"].as<uint32_t>();
        doc["authenticatedUsername"] = username;
        auto resources = doc["resources"].to<JsonArray>();
        // A second row keeps the reader on its list instead of opening the only resource.
        auto door = resources.add<JsonObject>();
        door["id"] = 2; door["name"] = "Tür"; door["type"] = "door"; door["isHealthy"] = true; door["hasIntroduction"] = true;
        auto r = resources.add<JsonObject>();
        r["id"] = 1; r["name"] = scenario.name; r["description"] = ""; r["type"] = scenario.door ? "door" : "machine";
        if (scenario.door) {
            r["accessOnly"] = scenario.accessOnly; r["separateUnlockAndUnlatch"] = !scenario.accessOnly;
            if (scenario.own) { auto flow = r["flowButtons"].to<JsonArray>().add<JsonObject>(); flow["id"] = "f1"; flow["label"] = "Licht"; }
        }
        r["isHealthy"] = true; r["hasIntroduction"] = scenario.introduced; r["requiresSupervisor"] = false;
        r["isUnderMaintenance"] = scenario.underMaintenance;
        r["canManageResource"] = scenario.manager; r["canEndOtherSessions"] = scenario.manager;
        r["canRequestMaintenance"] = scenario.canRequest; r["askMaintenanceCheckOnEnd"] = scenario.ask;
        r["maxParallelSessions"] = 1;
        const bool running = scenario.own || scenario.otherUser;
        r["canStart"] = !running;
        r["activeSessionCount"] = running ? 1 : 0;
        if (running) {
            auto session = scenario.own ? r["ownUsageSession"].to<JsonObject>() : r["activeUsageSession"].to<JsonObject>();
            session["id"] = scenario.usageId; session["user"]["username"] = scenario.own ? username.c_str() : scenario.otherUser;
            session["startTime"] = "2026-01-01T10:00:00Z";
            if (scenario.own) r["activeUsageSession"] = session;
            // A split (ATT-1421): the session runs on as a new record.
            if (scenario.own && scenario.continued) { r["canSwitchProject"] = true; r["ownSessionContinued"] = true; }
            r["activeUsageSessions"].add(session);
        }
        std::string payload; serializeJson(doc, payload); server.push("RESOURCE_LIST", payload);
        pump();
    };
    const auto actionReply = [&](const char *type, const std::string &body) {
        server.push(type, "{\"requestId\":" + std::to_string(requestIdOf(type)) + "," + body + "}");
        pump();
    };
    const char *stop = "STOP_RESOURCE_USAGE_SESSION";
    const auto asking = [] { return lv_screen_active() == Display::maintenanceCheckScreen.getScreen(); };
    const auto enteringReason = [] { return lv_screen_active() == Display::maintenanceReasonScreen.getScreen(); };
    const auto sentUsageId = [&] { return server.last(stop)["data"]["payload"]["usageId"] | 0u; };
    const auto sentReason = [&] {
        const auto request = server.last(stop);
        return std::string(request["data"]["payload"]["maintenanceRequest"]["reason"] | "");
    };

    supervised = false; active = false;
    login(false);
    const Scenario ownSession{true};
    maintenanceList(ownSession);

    // Stopping the own session asks first; nothing is sent, and Cancel keeps the session running.
    const auto stops = server.count(stop);
    click("Stop");
    assert(asking() && server.count(stop) == stops);
    assert(label(lv_screen_active(), "Ist die Maschine in Ordnung?"));
    display.capture(output, "maintenance-01-check");
    click("Abbrechen");
    assert(!asking() && server.count(stop) == stops);
    assert(label(lv_screen_active(), "Stop"));

    // "Machine is OK" stops without a request. A refused stop asks again the next time.
    click("Stop");
    click("Maschine ist in Ordnung");
    assert(server.count(stop) == stops + 1);
    assert(server.last(stop)["data"]["payload"]["maintenanceRequest"].isNull());
    // An own stop names the session of the tap (ATT-1450), here from the list row.
    assert(sentUsageId() == 9);
    actionReply(stop, R"("error":"MachineBusyError")");
    maintenanceList(ownSession);
    clearStatus();

    // "Needs maintenance" asks for at least three characters.
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    click("Sitzung beenden");
    assert(asking());
    click("Wartung nötig");
    assert(enteringReason() && server.count(stop) == stops + 1);
    Display::maintenanceReasonScreen.setText("  ab  ");
    assert(lv_obj_has_state(buttonOf(lv_screen_active(), "Weiter"), LV_STATE_DISABLED));
    Display::maintenanceReasonScreen.confirm();
    assert(server.count(stop) == stops + 1);
    Display::maintenanceReasonScreen.setText("  Säge stumpf  ");
    assert(!lv_obj_has_state(buttonOf(lv_screen_active(), "Weiter"), LV_STATE_DISABLED));
    pump(300); // the button finishes its enable animation
    {
        // The buttons span the same width as the text area, in equal halves.
        lv_obj_t *textArea = nullptr;
        for (uint32_t i = 0; i < lv_obj_get_child_count(lv_screen_active()); ++i)
            if (lv_obj_check_type(lv_obj_get_child(lv_screen_active(), i), &lv_textarea_class))
                textArea = lv_obj_get_child(lv_screen_active(), i);
        assert(textArea);
        const auto field = areaOf(textArea), left = areaOf(buttonOf(lv_screen_active(), "Abbrechen")),
                   right = areaOf(buttonOf(lv_screen_active(), "Weiter"));
        assert(left.x1 == field.x1 && right.x2 == field.x2);
        assert(std::abs(lv_area_get_width(&left) - lv_area_get_width(&right)) <= 1);
    }
    display.capture(output, "maintenance-02-reason");
    click("Weiter");
    assert(server.count(stop) == stops + 2 && sentReason() == "Säge stumpf" && sentUsageId() == 9);

    // The end forms follow, and the resent stop carries the same answer without asking again.
    const auto formRequest = [&] {
        server.push("RESOURCE_USAGE_FORM_REQUEST", "{\"requestId\":" + std::to_string(requestIdOf(stop)) +
                    R"(,"resourceId":1,"action":"end","forms":[{"id":8,"name":"Check","fieldCount":1}]})");
        pump();
        server.push("RESOURCE_USAGE_FORM_FIELDS", R"({"resourceId":1,"action":"end","formId":8,"offset":0,"totalFieldCount":1,"fields":[{"id":9,"name":"Sichtprüfung","type":"text","isRequired":true,"value":"OK"}]})");
        pump();
        assert(lv_screen_active() == Display::formsScreen.getScreen());
    };
    formRequest();
    click("Absenden");
    server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", R"({"resourceId":1,"action":"end","formId":8,"offset":0,"valid":true})");
    pump();
    assert(!asking() && server.count(stop) == stops + 3 && sentReason() == "Säge stumpf" && sentUsageId() == 9);
    actionReply(stop, R"("success":true,"durationSeconds":60,"endedOwnSession":true,"maintenanceRequestFiled":true)");
    assert(lv_screen_active() == Display::sessionSummaryScreen.getScreen());
    assert(label(lv_screen_active(), "Wartungsteam benachrichtigt"));
    display.capture(output, "maintenance-03-summary-filed");
    display.touch = {1, 1, true}; pump(); display.touch.pressed = false; pump();

    // A request the server could not file is said on the summary too.
    login(false);
    maintenanceList(ownSession);
    click("Stop"); click("Wartung nötig");
    Display::maintenanceReasonScreen.setText("Rauch");
    click("Weiter");
    actionReply(stop, R"("success":true,"durationSeconds":60,"endedOwnSession":true,"maintenanceRequestFiled":false)");
    assert(label(lv_screen_active(), "Meldung nicht gesendet. Bitte erneut melden."));
    display.capture(output, "maintenance-04-summary-not-filed");
    display.touch = {1, 1, true}; pump(); display.touch.pressed = false; pump();

    // Cancelling the end forms drops the answer: the next stop asks again and starts empty.
    login(false);
    maintenanceList(ownSession);
    // The unfiled reason comes back, also after Cancel on the question, which never showed it.
    click("Stop"); click("Abbrechen");
    click("Stop"); click("Wartung nötig");
    assert(Display::maintenanceReasonScreen.reason() == "Rauch");
    Display::maintenanceReasonScreen.setText("Lüfter laut");
    click("Weiter");
    formRequest();
    const auto beforeCancel = server.count(stop);
    click("Abbrechen");
    maintenanceList(ownSession);
    clearStatus();
    assert(server.count(stop) == beforeCancel);
    if (lv_screen_active() == Display::resourceDetailsScreen.getScreen()) click(LV_SYMBOL_LEFT);
    click("Stop");
    assert(asking() && server.count(stop) == beforeCancel);
    click("Maschine ist in Ordnung");
    assert(server.count(stop) == beforeCancel + 1);
    assert(server.last(stop)["data"]["payload"]["maintenanceRequest"].isNull());
    actionReply(stop, R"("error":"MachineBusyError")");
    maintenanceList(ownSession);
    clearStatus();
    click("Abmelden");

    // A resource that does not ask stops at once.
    login(false);
    Scenario silent{true}; silent.ask = false;
    maintenanceList(silent);
    const auto beforeSilent = server.count(stop);
    click("Stop");
    assert(!asking() && server.count(stop) == beforeSilent + 1);
    actionReply(stop, R"("error":"MachineBusyError")");
    maintenanceList(silent);
    clearStatus();

    // A setting that changes while the question is open must not swallow the stop.
    maintenanceList(ownSession);
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    const auto beforeToggle = server.count(stop);
    click("Sitzung beenden");
    assert(asking());
    maintenanceList(silent);
    click("Maschine ist in Ordnung");
    assert(server.count(stop) == beforeToggle + 1);
    actionReply(stop, R"("error":"MachineBusyError")");
    maintenanceList(ownSession);
    clearStatus();

    // A session that ends elsewhere while the reason is typed leaves nothing to stop; the reader says that the
    // report was not sent.
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    const auto beforeGone = server.count(stop);
    click("Sitzung beenden");
    click("Wartung nötig");
    Display::maintenanceReasonScreen.setText("Öl läuft aus");
    maintenanceList(Scenario{});
    click("Weiter");
    assert(server.count(stop) == beforeGone);
    assert(label(lv_screen_active(), "Meldung nicht gesendet"));
    assert(label(lv_screen_active(), "Die Sitzung war schon beendet. Bitte erneut melden."));
    display.capture(output, "maintenance-08-session-gone");
    clearStatus();
    // Without a reason it says that the session had already ended.
    maintenanceList(ownSession);
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    click("Sitzung beenden");
    maintenanceList(Scenario{});
    click("Maschine ist in Ordnung");
    assert(server.count(stop) == beforeGone);
    assert(label(lv_screen_active(), "Die Sitzung war schon beendet."));
    clearStatus();

    // ATT-1450: the answer ends only the session of the tap. When it ended meanwhile and the card holder started a new
    // one (here or elsewhere), the stop still names the old one; the server ends nothing and says so.
    Scenario newer = ownSession; newer.usageId = 10;
    const auto tapEnd = [&] {
        maintenanceList(ownSession);
        if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
        click("Sitzung beenden");
        assert(asking());
    };
    // (a) "Machine is OK".
    tapEnd();
    maintenanceList(newer);
    const auto beforeNewer = server.count(stop);
    click("Maschine ist in Ordnung");
    assert(server.count(stop) == beforeNewer + 1 && sentUsageId() == 9);
    actionReply(stop, R"("error":"SESSION_ALREADY_ENDED")");
    maintenanceList(newer);
    assert(label(lv_screen_active(), "Die Sitzung war schon beendet."));
    display.capture(output, "maintenance-16-session-already-ended");
    clearStatus();
    // (b) A typed reason: not sent, said so, and offered again.
    tapEnd();
    click("Wartung nötig");
    Display::maintenanceReasonScreen.setText("Kette lose");
    maintenanceList(newer);
    click("Weiter");
    assert(server.count(stop) == beforeNewer + 2 && sentUsageId() == 9 && sentReason() == "Kette lose");
    actionReply(stop, R"("error":"SESSION_ALREADY_ENDED")");
    maintenanceList(newer);
    assert(label(lv_screen_active(), "Meldung nicht gesendet"));
    assert(label(lv_screen_active(), "Die Sitzung war schon beendet. Bitte erneut melden."));
    clearStatus();
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    click("Problem melden");
    assert(enteringReason() && Display::maintenanceReasonScreen.reason() == "Kette lose");
    Display::returnFromTransient(); pump();
    // (c) End forms between the answer and the stop: the resend names the same session.
    tapEnd();
    click("Maschine ist in Ordnung");
    assert(server.count(stop) == beforeNewer + 3 && sentUsageId() == 9);
    formRequest();
    maintenanceList(newer);
    click("Absenden");
    server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", R"({"resourceId":1,"action":"end","formId":8,"offset":0,"valid":true})");
    pump();
    assert(server.count(stop) == beforeNewer + 4 && sentUsageId() == 9);
    actionReply(stop, R"("error":"SESSION_ALREADY_ENDED")");
    maintenanceList(newer);
    assert(label(lv_screen_active(), "Die Sitzung war schon beendet."));
    clearStatus();
    // (d) A split while the question is open: the stop names the session of the tap, the server ends its continuation
    // and files the reason with it.
    Scenario split = ownSession; split.usageId = 11; split.continued = true;
    tapEnd();
    click("Wartung nötig");
    Display::maintenanceReasonScreen.setText("Kette lose");
    maintenanceList(split);
    click("Weiter");
    assert(server.count(stop) == beforeNewer + 5 && sentUsageId() == 9 && sentReason() == "Kette lose");
    actionReply(stop, R"("success":true,"durationSeconds":60,"endedOwnSession":true,"maintenanceRequestFiled":true)");
    assert(lv_screen_active() == Display::sessionSummaryScreen.getScreen());
    assert(label(lv_screen_active(), "Wartungsteam benachrichtigt"));
    display.touch = {1, 1, true}; pump(); display.touch.pressed = false; pump();
    login(false);
    maintenanceList(Scenario{});
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    click("Problem melden");
    assert(Display::maintenanceReasonScreen.reason().empty()); // filed, so no longer kept
    click("Abbrechen");

    // Force-stopping somebody else's session never asks about the machine, whatever the flag says.
    Scenario foreign; foreign.otherUser = "robin"; foreign.manager = true;
    maintenanceList(foreign);
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    const auto beforeForeign = server.count(stop);
    click("Fremde Sitzung beenden");
    assert(server.count(stop) == beforeForeign);
    click("Beenden"); // the confirmation
    assert(!asking() && server.count(stop) == beforeForeign + 1);
    assert(server.last(stop)["data"]["payload"]["usageId"].as<int>() == 9);
    assert(server.last(stop)["data"]["payload"]["maintenanceRequest"].isNull());
    actionReply(stop, R"("error":"MachineBusyError")");
    maintenanceList(foreign);
    clearStatus();
    // ATT-1459: the other session ended meanwhile. The resent row takes its button away, so the reason is a screen of
    // its own, not an in-place error that would vanish unseen.
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    click("Fremde Sitzung beenden");
    click("Beenden");
    assert(server.count(stop) == beforeForeign + 2);
    actionReply(stop, R"("error":"SESSION_NOT_ACTIVE")");
    Scenario goneForeign; goneForeign.manager = true;
    maintenanceList(goneForeign);
    assert(label(lv_screen_active(), "Nichts beendet"));
    assert(label(lv_screen_active(), "Diese Sitzung läuft nicht mehr."));
    clearStatus();

    // "Report a problem": also without an introduction and while the machine is under maintenance.
    Scenario blocked; blocked.introduced = false; blocked.underMaintenance = true;
    maintenanceList(blocked);
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    auto *report = buttonOf(lv_screen_active(), "Problem melden");
    assert(report && lv_obj_is_visible(report));
    display.capture(output, "maintenance-05-report-button");
    const char *create = "CREATE_MAINTENANCE_REQUEST";
    const auto reports = server.count(create);
    click("Problem melden");
    assert(enteringReason());
    click("Abbrechen");
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen() && server.count(create) == reports);

    click("Problem melden");
    assert(Display::maintenanceReasonScreen.reason().empty());
    Display::maintenanceReasonScreen.setText("Notaus klemmt");
    click("Senden");
    assert(server.count(create) == reports + 1);
    const auto reportRequest = server.last(create);
    assert(reportRequest["data"]["payload"]["resourceId"].as<int>() == 1);
    assert(std::string(reportRequest["data"]["payload"]["reason"] | "") == "Notaus klemmt");
    actionReply(create, R"("success":true)");
    maintenanceList(blocked);
    assert(label(lv_screen_active(), "Wartungsteam benachrichtigt"));
    display.capture(output, "maintenance-06-reported");
    clearStatus();
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());

    // A refused report is said on the button, which retries.
    click("Problem melden");
    Display::maintenanceReasonScreen.setText("Notaus klemmt");
    click("Senden");
    actionReply(create, R"("error":"REQUEST_FAILED")");
    maintenanceList(blocked);
    assert(label(lv_screen_active(), warned("Meldung nicht gesendet").c_str()));
    display.capture(output, "maintenance-07-report-failed");

    // The unsent text comes back on the next try. The keyboard's hide key only hides the keyboard; Cancel discards it.
    click("Problem melden");
    assert(enteringReason() && Display::maintenanceReasonScreen.reason() == "Notaus klemmt");
    lv_obj_t *keyboard = nullptr;
    for (uint32_t i = 0; i < lv_obj_get_child_count(lv_screen_active()); ++i)
        if (lv_obj_check_type(lv_obj_get_child(lv_screen_active(), i), &lv_keyboard_class))
            keyboard = lv_obj_get_child(lv_screen_active(), i);
    assert(keyboard);
    lv_obj_send_event(keyboard, LV_EVENT_CANCEL, nullptr);
    pump();
    assert(enteringReason() && lv_obj_has_flag(keyboard, LV_OBJ_FLAG_HIDDEN));
    assert(Display::maintenanceReasonScreen.reason() == "Notaus klemmt" && server.count(create) == reports + 2);
    click("Abbrechen");
    click("Problem melden");
    assert(Display::maintenanceReasonScreen.reason().empty());
    click("Abbrechen");

    // Where the button sits. A machine with a session to end: beside "End session", two equal buttons in one row.
    const auto expectBesideStop = [&](const char *stopCaption, const char *reportCaption) {
        auto *end = buttonOf(lv_screen_active(), stopCaption);
        auto *reportButton = buttonOf(lv_screen_active(), reportCaption);
        assert(end && reportButton && lv_obj_is_visible(end) && lv_obj_is_visible(reportButton));
        const auto left = areaOf(end), right = areaOf(reportButton);
        assert(left.y1 == right.y1 && left.y2 == right.y2 && left.x2 < right.x1);
        assert(std::abs(lv_area_get_width(&left) - lv_area_get_width(&right)) <= 1);
    };
    maintenanceList(ownSession);
    expectBesideStop("Sitzung beenden", "Problem melden");
    display.capture(output, "maintenance-09-machine-own-session");
    // The picture of the user guide.
    Scenario guide = ownSession; guide.name = "Lasercutter";
    maintenanceList(guide);
    display.capture(output, "maintenance-10-user-guide-details");
    // The longer caption of a force-stop wraps instead of leaving its half.
    Scenario forceStop; forceStop.otherUser = "robin"; forceStop.manager = true;
    maintenanceList(forceStop);
    expectBesideStop("Fremde Sitzung beenden", "Problem melden");
    display.capture(output, "maintenance-11-machine-force-stop");
    State::setUserLanguage(true, "en"); pump();
    expectBesideStop("End other user's session", "Report a problem");
    display.capture(output, "maintenance-12-machine-force-stop-english");
    State::setUserLanguage(true, "de"); pump();

    // Without a session to end, and without a stop button for a card holder who cannot report: full width.
    // The stop button's row, empty and hidden then; the button sits in the help row at the end of the details instead,
    // followed only by the container for the texts of plugins.
    const auto stopRow = [&] { return lv_obj_get_parent(lv_obj_get_parent(requireLabel(lv_screen_active(), "Sitzung beenden"))); };
    maintenanceList(Scenario{});
    auto *alone = buttonOf(lv_screen_active(), "Problem melden");
    assert(lv_obj_is_visible(alone) && lv_obj_get_width(alone) == lv_obj_get_width(lv_obj_get_parent(alone)));
    assert(lv_obj_get_height(alone) == 50);
    assert(lv_obj_has_flag(stopRow(), LV_OBJ_FLAG_HIDDEN) && lv_obj_get_parent(alone) != stopRow());
    auto *helpRow = lv_obj_get_parent(alone);
    const auto expectAtEnd = [&] {
        auto *details = lv_obj_get_parent(helpRow);
        assert(lv_obj_get_index(helpRow) == static_cast<int32_t>(lv_obj_get_child_count(details)) - 2);
        auto *pluginTexts = lv_obj_get_child(details, -1);
        assert(lv_obj_has_flag(pluginTexts, LV_OBJ_FLAG_HIDDEN) && lv_obj_get_child_count(pluginTexts) == 0);
    };
    expectAtEnd();
    // The row moves below the buttons of a door and back to the same place.
    Scenario doorBetween; doorBetween.door = true;
    maintenanceList(doorBetween);
    maintenanceList(Scenario{});
    alone = buttonOf(lv_screen_active(), "Problem melden");
    helpRow = lv_obj_get_parent(alone);
    expectAtEnd();
    Scenario noReport = ownSession; noReport.canRequest = false;
    maintenanceList(noReport);
    auto *wide = buttonOf(lv_screen_active(), "Sitzung beenden");
    assert(lv_obj_get_width(wide) == lv_obj_get_width(lv_obj_get_parent(wide)));
    assert(!lv_obj_is_visible(requireLabel(lv_screen_active(), "Problem melden")));

    // LVGL does not free user data. Leaving the details destroys the screen, which must free what its buttons carry.
    const auto expectFreedOnLeaving = [&](const std::vector<lv_obj_t *> &buttons) {
        FreedPointers::reset();
        for (auto *button : buttons) {
            bool carriesData = false;
            for (uint32_t i = 0; i < lv_obj_get_event_count(button); ++i)
                if (void *data = lv_event_dsc_get_user_data(lv_obj_get_event_dsc(button, i))) {
                    FreedPointers::watch(data);
                    carriesData = true;
                }
            assert(carriesData);
        }
        assert(FreedPointers::pending() >= static_cast<int>(buttons.size()));
        click(LV_SYMBOL_LEFT);
        pump(1000);
        assert(FreedPointers::pending() == 0);
        click("Laser");
        assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    };
    maintenanceList(ownSession);
    expectFreedOnLeaving({buttonOf(lv_screen_active(), "Sitzung beenden"), buttonOf(lv_screen_active(), "Problem melden")});
    maintenanceList(Scenario{});
    expectFreedOnLeaving({buttonOf(lv_screen_active(), "Ressource verwenden")});

    // A door: directly below its action buttons, before anything else (here also a flow button).
    const auto expectBelowDoorButtons = [&](FirmwareI18n::Message action) {
        auto *door = buttonOf(lv_screen_active(), FirmwareI18n::messageText(action, "de"));
        auto *reportButton = buttonOf(lv_screen_active(), "Problem melden");
        assert(door && reportButton && lv_obj_is_visible(door) && lv_obj_is_visible(reportButton));
        auto *doorRow = lv_obj_get_parent(door);
        // In the row it shares with "Anleitung".
        auto *helpRow = lv_obj_get_parent(reportButton);
        assert(lv_obj_get_parent(helpRow) == lv_obj_get_parent(doorRow));
        assert(lv_obj_get_index(helpRow) == lv_obj_get_index(doorRow) + 1);
        const auto buttons = areaOf(doorRow), below = areaOf(reportButton);
        assert(below.y1 - buttons.y2 - 1 == 10); // only the gap between rows
        assert(lv_area_get_width(&below) == lv_area_get_width(&buttons));
        assert(lv_obj_has_flag(stopRow(), LV_OBJ_FLAG_HIDDEN));
    };
    Scenario doorWithFlow{true}; doorWithFlow.door = true;
    maintenanceList(doorWithFlow);
    expectBelowDoorButtons(FirmwareI18n::Message::Unlock);
    assert(areaOf(buttonOf(lv_screen_active(), "Licht")).y1 > areaOf(buttonOf(lv_screen_active(), "Problem melden")).y2);
    display.capture(output, "maintenance-13-door");
    Scenario accessOnlyDoor; accessOnlyDoor.door = true; accessOnlyDoor.accessOnly = true;
    maintenanceList(accessOnlyDoor);
    expectBelowDoorButtons(FirmwareI18n::Message::Open);
    display.capture(output, "maintenance-14-door-access-only");
    {
        // Lock, unlock and open: all three exist on every door, hidden or not.
        auto *doorRow = lv_obj_get_parent(buttonOf(lv_screen_active(), FirmwareI18n::messageText(FirmwareI18n::Message::Open, "de")));
        assert(lv_obj_get_child_count(doorRow) == 3);
        expectFreedOnLeaving({lv_obj_get_child(doorRow, 0), lv_obj_get_child(doorRow, 1), lv_obj_get_child(doorRow, 2)});
    }
    // Back on a machine the button leaves the door controls again.
    maintenanceList(ownSession);
    expectBesideStop("Sitzung beenden", "Problem melden");

    // An error on the button keeps covering it exactly when a refresh moves it into the row.
    maintenanceList(Scenario{});
    click("Problem melden");
    Display::maintenanceReasonScreen.setText("Lampe flackert");
    click("Senden");
    actionReply(create, R"("error":"REQUEST_FAILED")");
    maintenanceList(Scenario{});
    maintenanceList(ownSession);
    {
        auto *moved = buttonOf(lv_screen_active(), "Problem melden");
        assert(lv_obj_get_parent(moved) == stopRow() && label(lv_screen_active(), warned("Meldung nicht gesendet").c_str()));
        auto *skin = lv_obj_get_child(moved, -1);
        assert(lv_obj_get_width(skin) == lv_obj_get_width(moved) && lv_obj_get_width(moved) < lv_obj_get_width(stopRow()));
    }

    // The unsent text belongs to its card holder and resource: somebody else who cancels an empty reason screen, or
    // who ends their own session there, leaves it in place.
    const auto openReport = [&] {
        if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
        click("Problem melden");
        assert(enteringReason());
    };
    const auto signInAs = [&](const char *name, const Scenario &scenario) {
        clearStatus();
        if (label(lv_screen_active(), "Abmelden")) click("Abmelden");
        username = name;
        login(false);
        maintenanceList(scenario);
    };
    const std::string owner = username;
    maintenanceList(Scenario{});
    openReport();
    Display::maintenanceReasonScreen.setText("Riemen locker");
    click("Senden");
    actionReply(create, R"("error":"REQUEST_FAILED")");
    maintenanceList(Scenario{});
    signInAs("robin", Scenario{});
    openReport();
    assert(Display::maintenanceReasonScreen.reason().empty());
    click("Abbrechen");
    signInAs("robin", ownSession);
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    click("Sitzung beenden");
    click("Maschine ist in Ordnung");
    actionReply(stop, R"("success":true,"durationSeconds":60,"endedOwnSession":true)");
    assert(lv_screen_active() == Display::sessionSummaryScreen.getScreen());
    display.touch = {1, 1, true}; pump(); display.touch.pressed = false; pump();
    signInAs(owner.c_str(), Scenario{});
    openReport();
    assert(Display::maintenanceReasonScreen.reason() == "Riemen locker");
    // Back to the details without discarding it, to check that the owner's own session ending without it does.
    Display::returnFromTransient(); pump();
    maintenanceList(ownSession);
    if (lv_screen_active() != Display::resourceDetailsScreen.getScreen()) click("Laser");
    click("Sitzung beenden");
    click("Maschine ist in Ordnung");
    actionReply(stop, R"("success":true,"durationSeconds":60,"endedOwnSession":true)");
    display.touch = {1, 1, true}; pump(); display.touch.pressed = false; pump();
    signInAs(owner.c_str(), Scenario{});
    openReport();
    assert(Display::maintenanceReasonScreen.reason().empty());
    click("Abbrechen");

    // A refusal that takes the button away (the resource is no longer visible, or the license is gone) gets its own
    // screen: an error on the button would vanish with it.
    openReport();
    Display::maintenanceReasonScreen.setText("Spiegel verschmutzt");
    click("Senden");
    actionReply(create, R"("error":"RESOURCE_NOT_FOUND")");
    Scenario hidden; hidden.canRequest = false; hidden.ask = false;
    maintenanceList(hidden);
    assert(label(lv_screen_active(), "Meldung nicht gesendet"));
    assert(label(lv_screen_active(), "Hier können Sie kein Problem mehr melden."));
    display.capture(output, "maintenance-15-report-no-longer-allowed");
    clearStatus();
    // The same when the license lost its maintenance module.
    maintenanceList(Scenario{});
    openReport();
    Display::maintenanceReasonScreen.setText("Spiegel verschmutzt");
    click("Senden");
    actionReply(create, R"("error":"MAINTENANCE_NOT_LICENSED")");
    maintenanceList(hidden);
    assert(label(lv_screen_active(), "Hier können Sie kein Problem mehr melden."));
    clearStatus();

    // Without the right to request maintenance (a maintainer, or no license) there is no button.
    Scenario maintainer; maintainer.canRequest = false; maintainer.ask = false;
    maintenanceList(maintainer);
    assert(!lv_obj_is_visible(requireLabel(lv_screen_active(), "Problem melden")));
    click(LV_SYMBOL_LEFT);
}
