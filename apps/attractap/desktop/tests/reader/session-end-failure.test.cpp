#include "session-lists.hpp"

namespace
{
constexpr const char *Stop = "STOP_RESOURCE_USAGE_SESSION";
constexpr const char *Start = "START_RESOURCE_USAGE_SESSION";
constexpr const char *Contact = "CONTACT_MACHINE_MANAGER";

std::string failure(int usageId, bool force, bool contact, const char *kind = "no-answer")
{
    return std::string(R"("error":"SESSION_END_DEVICE_FAILED","failure":{"kind":")") + kind +
           R"(","deviceName":"Shelly 1","reason":{"en":"Cannot be reached.","de":"Nicht erreichbar."},"usageId":)" +
           std::to_string(usageId) + ",\"canForceEnd\":" + (force ? "true" : "false") +
           ",\"canContactManager\":" + (contact ? "true" : "false") + "}";
}
}

// ATT-1760: a device of the machine does not do its part, so the server keeps the session. Every way to end a session
// leads to the same screen, and Back leads to where the end came from. ATT-1764: failed starts say so.
void ReaderWorkflow::testSessionEndFailure()
{
    const auto on = [](const IScreen &screen) { return Display::isActive(&screen); };
    const auto shown = [](const char *text) {
        auto *found = label(lv_screen_active(), text);
        return found && lv_obj_is_visible(found);
    };
    const auto failed = [&] { return on(Display::sessionEndFailureScreen); };
    const auto stop = [&] { // a copy: the message itself is a temporary
        const JsonDocument message = server.last(Stop);
        JsonDocument payload;
        payload.set(message["data"]["payload"]);
        return payload;
    };
    username = "Dana";
    const ListedMachine other{2, "Drehbank"};
    const ListedSession own{80, "Dana"}, alex{81, "Alex", -1, 0, true};
    const std::vector<ListedElsewhere> none, away{{7, "Bandsäge", 3600, -1, true}};
    const auto push = [&](const ListedMachine &machine, const std::vector<ListedElsewhere> *elsewhere) {
        pushSessionList(*this, username, {machine, other}, elsewhere);
    };
    const ListedMachine mine{1, "Lasercutter", 1, {own}, false, false, true};
    const ListedMachine theirs{1, "Lasercutter", 1, {alex}, true};
    const ListedMachine shared{1, "Lasercutter", 4, {own, alex}, true};

    // The server sends none of this to a reader that does not say it can show it.
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"de"})");
    pump();
    assert(server.last("READER_FIRMWARE_INFO")["data"]["payload"]["capabilities"]["sessionEndFailure"] == true);
    pushSessionList(*this, "", {mine, other});

    // ---- From the list row: the answered check travels with every try, and is never asked again.
    login(false);
    push(mine, &none);
    assert(on(Display::resourceListScreen));
    click("Stop");
    assert(on(Display::maintenanceCheckScreen));
    click("Maschine ist in Ordnung");
    assert(server.count(Stop) == 1 && stop()["force"].isNull());
    answerAction(*this, Stop, failure(80, false, false).c_str());
    assert(failed() && shown("Sitzung nicht beendet") && shown("Lasercutter"));
    assert(shown("Das Gerät hat nicht geantwortet. Die Sitzung läuft weiter."));
    assert(shown("Gerät: Shelly 1") && shown("Grund: Nicht erreichbar.") && !label(lv_screen_active(), "Grund: Cannot be reached."));
    assert(shown("Erneut versuchen") && shown("Zurück") && !shown("Verantwortliche benachrichtigen") && !shown("Trotzdem beenden"));
    assert(server.count("RESOURCE_USAGE_FORM_CANCEL") == 0); // the server keeps the answers of the end forms
    push(mine, &none); // the list that follows does not close it
    pump(500);
    assert(failed());
    display.capture(output, "end-failure-01-list");
    click("Erneut versuchen");
    assert(server.count(Stop) == 2 && stop()["resourceId"] == 1 && stop()["usageId"] == 80);
    assert(failed() && shown("Nutzung wird beendet"));
    // The same failure again, in other words and for the session as it is called now.
    answerAction(*this, Stop, failure(90, false, false, "refused").c_str());
    assert(failed() && shown("Das Gerät hat abgelehnt. Die Sitzung läuft weiter.") && !shown("Nutzung wird beendet"));
    assert(shown("Es hat auch dieses Mal nicht geklappt."));
    click("Erneut versuchen");
    assert(stop()["usageId"] == 90);
    // An unknown kind never claims that the device did not answer.
    answerAction(*this, Stop, failure(90, false, false, "exploded").c_str());
    assert(failed() && shown("Ein Schritt ist fehlgeschlagen. Die Sitzung läuft weiter."));
    assert(server.count("RESOURCE_USAGE_FORM_CANCEL") == 0);
    click("Zurück");
    // Without another try, the answers must not serve the next end on this machine, maybe of somebody else's session.
    assert(server.count("RESOURCE_USAGE_FORM_CANCEL") == 1);
    assert(server.last("RESOURCE_USAGE_FORM_CANCEL")["data"]["payload"]["resourceId"] == 1 &&
           server.last("RESOURCE_USAGE_FORM_CANCEL")["data"]["payload"]["action"] == "end");
    assert(on(Display::resourceListScreen) && shown("Drehbank"));
    pump(300);
    assert(on(Display::resourceListScreen));

    // ---- From the details, with a reason for the maintenance team that every try carries.
    click("Lasercutter");
    click("Sitzung beenden");
    click("Wartung nötig");
    {
        lv_obj_t *input = nullptr;
        for (uint32_t i = 0; i < lv_obj_get_child_count(lv_screen_active()); ++i)
            if (lv_obj_check_type(lv_obj_get_child(lv_screen_active(), i), &lv_textarea_class))
                input = lv_obj_get_child(lv_screen_active(), i);
        assert(input);
        lv_textarea_set_text(input, "Not-Aus klemmt");
        pump();
    }
    click("Weiter");
    assert(stop()["maintenanceRequest"]["reason"] == "Not-Aus klemmt");
    answerAction(*this, Stop, failure(80, false, true).c_str());
    assert(failed() && shown("Verantwortliche benachrichtigen"));
    display.capture(output, "end-failure-02-details");
    // The message to the manager: one press, one message, however often it is pressed.
    auto *contact = lv_obj_get_parent(requireLabel(lv_screen_active(), "Verantwortliche benachrichtigen"));
    lv_obj_send_event(contact, LV_EVENT_CLICKED, nullptr);
    lv_obj_send_event(contact, LV_EVENT_CLICKED, nullptr);
    pump();
    assert(server.count(Contact) == 1 && shown("Nachricht wird gesendet") && lv_obj_has_state(contact, LV_STATE_DISABLED));
    assert(server.last(Contact)["data"]["payload"]["resourceId"] == 1 && server.last(Contact)["data"]["payload"]["usageId"] == 80);
    // An answer to something else changes nothing.
    server.push(Contact, R"({"resourceId":1,"requestId":999999,"success":true})"); pump();
    assert(shown("Nachricht wird gesendet"));
    const auto refuse = [&](const char *code, const char *text) {
        answerAction(*this, Contact, (std::string("\"resourceId\":1,\"error\":\"") + code + "\"").c_str());
        assert(failed() && shown(text) && shown("Verantwortliche benachrichtigen") && !label(lv_screen_active(), code));
        click("Verantwortliche benachrichtigen");
    };
    refuse("NO_MANAGER", "Es gibt niemanden, den Sie benachrichtigen können.");
    refuse("RATE_LIMITED", "Zu viele Nachrichten. Bitte später erneut versuchen.");
    refuse("SESSION_NOT_ACTIVE", "Diese Sitzung läuft nicht mehr.");
    refuse("NOT_ALLOWED_TO_END_SESSION", "Sie dürfen diese Sitzung nicht beenden.");
    refuse("CONTACT_FAILED", "Nachricht nicht gesendet. Bitte erneut versuchen.");
    refuse("SOMETHING_NEW", "Nachricht nicht gesendet. Bitte erneut versuchen.");
    // No answer at all.
    hostAdvanceMillis(20500); pump();
    assert(failed() && shown("Nachricht nicht gesendet. Bitte erneut versuchen."));
    click("Verantwortliche benachrichtigen");
    const auto messages = server.count(Contact);
    answerAction(*this, Contact, R"("resourceId":1,"success":true)");
    contact = lv_obj_get_parent(requireLabel(lv_screen_active(), "Nachricht gesendet"));
    lv_obj_send_event(contact, LV_EVENT_CLICKED, nullptr); pump();
    assert(server.count(Contact) == messages && lv_obj_has_state(contact, LV_STATE_DISABLED));
    display.capture(output, "end-failure-03-contacted");
    // The next failure of the same session does not offer it again, and the reason still travels along.
    click("Erneut versuchen");
    assert(stop()["maintenanceRequest"]["reason"] == "Not-Aus klemmt");
    answerAction(*this, Stop, failure(80, false, true).c_str());
    assert(failed() && shown("Nachricht gesendet"));
    // End forms are handled as ever, and the failure after them comes back to this screen.
    click("Erneut versuchen");
    server.push("RESOURCE_USAGE_FORM_REQUEST", "{\"requestId\":" + std::to_string(requestIdOf(Stop)) +
                R"(,"resourceId":1,"action":"end","forms":[{"id":1,"name":"Ende","fieldCount":1}]})");
    pump();
    assert(on(Display::formsScreen));
    click("Abbrechen");
    push(mine, &none);
    assert(on(Display::resourceDetailsScreen));

    // ---- Another refusal is reported where the end came from.
    const auto endFromDetails = [&] {
        click("Sitzung beenden");
        click("Maschine ist in Ordnung");
    };
    endFromDetails();
    answerAction(*this, Stop, failure(80, false, true).c_str());
    assert(shown("Verantwortliche benachrichtigen") && !shown("Es hat auch dieses Mal nicht geklappt.")); // a new failure starts afresh
    click("Erneut versuchen");
    answerAction(*this, Stop, R"("error":"MachineBusyError")");
    push(mine, &none);
    assert(on(Display::resourceDetailsScreen));
    requireLabel(lv_screen_active(), warned("Sitzung wird geändert. Gleich erneut versuchen.").c_str());
    hostAdvanceMillis(5000); pump();

    // ---- An older server, and one that sends no details.
    endFromDetails();
    answerAction(*this, Stop, R"("error":"STOP_FAILED")");
    push(mine, &none);
    assert(on(Display::resourceDetailsScreen) && !shown("Sitzung nicht beendet"));
    hostAdvanceMillis(5000); pump();
    endFromDetails();
    answerAction(*this, Stop, R"("error":"SESSION_END_DEVICE_FAILED")");
    assert(failed() && shown("Erneut versuchen") && shown("Zurück") && !shown("Trotzdem beenden") && !shown("Verantwortliche benachrichtigen"));
    click("Erneut versuchen");
    assert(stop()["usageId"] == 80);
    answerAction(*this, Stop, failure(80, true, true).c_str());

    // ---- Force: asks first; Cancel sends nothing.
    auto stops = server.count(Stop);
    display.capture(output, "end-failure-04-all");
    click("Trotzdem beenden");
    assert(shown("Sitzung trotzdem beenden?") && shown("Die Maschine ist vielleicht noch an. Bitte prüfen Sie das direkt an der Maschine."));
    pump(500);
    display.capture(output, "end-failure-05-confirm");
    click("Abbrechen");
    assert(failed() && server.count(Stop) == stops);
    pump(500);
    click("Trotzdem beenden");
    click("Beenden");
    assert(server.count(Stop) == stops + 1 && stop()["force"] == true && stop()["usageId"] == 80);
    answerAction(*this, Stop, R"("error":"NOT_ALLOWED_TO_FORCE_END")");
    assert(failed() && shown("Das darf nur, wer die Maschine verwaltet.") && !shown("Trotzdem beenden") && shown("Erneut versuchen"));
    display.capture(output, "end-failure-06-force-refused");
    click("Erneut versuchen");
    assert(stop()["force"].isNull());
    answerAction(*this, Stop, failure(80, true, true).c_str());
    click("Trotzdem beenden");
    click("Beenden");
    // The own session ended: its summary warns and still shows duration and total.
    answerAction(*this, Stop, R"("success":true,"endedOwnSession":true,"durationSeconds":60,"billingSummary":{"amount":150,"total":"1,50 €"},"endedDespite":"maintenance-started")");
    pump(500);
    assert(on(Display::sessionSummaryScreen) && shown("00:01:00") && shown("1,50 €"));
    assert(shown("Die Maschine ist vielleicht noch an. Eine Wartung wurde gestartet."));
    display.capture(output, "end-failure-07-summary");
    hostAdvanceMillis(9500); pump(300);
    assert(!on(Display::sessionSummaryScreen));

    // ---- The own session on another machine; its page stays the way back.
    login(false);
    push({1, "Lasercutter"}, &away);
    const auto openAway = [&] {
        if (on(Display::sessionsElsewhereScreen)) return;
        lv_obj_send_event(lv_obj_get_parent(requireLabel(lv_screen_active(), "Läuft noch: Bandsäge · 1 h")), LV_EVENT_CLICKED, nullptr);
        pump();
    };
    Display::transitionToScreen(&Display::resourceListScreen); pump();
    openAway();
    assert(on(Display::sessionsElsewhereScreen));
    clickInRow("Bandsäge", "Stop");
    click("Beenden");
    click("Maschine ist in Ordnung");
    assert(stop()["resourceId"] == 507 && stop()["usageId"] == 7);
    answerAction(*this, Stop, failure(7, false, true).c_str());
    assert(failed() && shown("Bandsäge"));
    click("Erneut versuchen");
    assert(stop()["resourceId"] == 507 && stop()["usageId"] == 7 && failed());
    answerAction(*this, Stop, failure(7, false, true).c_str());
    click("Zurück");
    pump(300);
    assert(on(Display::sessionsElsewhereScreen));

    // ---- Somebody else's session: from the details and from the page of a shared machine.
    click(LV_SYMBOL_LEFT);
    push(theirs, &none);
    click("Lasercutter");
    const auto endAlex = [&] {
        click(on(Display::resourceDetailsScreen) ? "Sitzung von Alex beenden" : "Beenden");
        assert(shown("Sitzung von Alex beenden?"));
        click("Beenden");
    };
    endAlex();
    answerAction(*this, Stop, failure(81, true, false).c_str());
    assert(failed());
    click("Zurück");
    pump(300);
    assert(on(Display::resourceDetailsScreen));
    endAlex();
    answerAction(*this, Stop, failure(81, true, false).c_str());
    click("Trotzdem beenden");
    click("Beenden");
    assert(stop()["force"] == true && stop()["usageId"] == 81);
    // No summary for somebody else's session: a warning, then the total.
    answerAction(*this, Stop, R"("success":true,"endedOwnSession":false,"durationSeconds":60,"billingSummary":{"amount":150,"total":"1,50 €"},"endedDespite":"something-new")");
    push({1, "Lasercutter"}, &none);
    assert(on(Display::statusScreen) && shown("Nutzung beendet") && shown("Die Maschine ist vielleicht noch an."));
    display.capture(output, "end-failure-08-foreign");
    click("OK");
    assert(on(Display::statusScreen) && shown("1,50 €"));
    click("OK");
    assert(on(Display::resourceDetailsScreen));
    push(shared, &none);
    click(LV_SYMBOL_SETTINGS);
    click("Andere Sitzungen");
    clickInRow("Alex", "Beenden");
    click("Beenden");
    answerAction(*this, Stop, failure(81, false, false).c_str());
    assert(failed());
    click("Erneut versuchen");
    answerAction(*this, Stop, R"("success":true,"endedOwnSession":false,"durationSeconds":60,"endedDespite":"maintenance-request-failed")");
    push({1, "Lasercutter", 4, {own}, true}, &none);
    assert(on(Display::statusScreen) && shown("Die Maschine ist vielleicht noch an. Die Wartungsanfrage ging nicht durch."));
    click("OK");
    assert(on(Display::otherSessionsScreen));
    click(LV_SYMBOL_LEFT);
    if (on(Display::manageScreen)) click(LV_SYMBOL_LEFT);

    // ---- Signing out by time or losing the connection leaves nothing behind.
    push(mine, &none);
    endFromDetails();
    answerAction(*this, Stop, failure(80, true, true).c_str());
    click("Verantwortliche benachrichtigen");
    // No answer: the person gets the whole time again to read that. Then the reader signs them out.
    hostAdvanceMillis(20500); pump();
    hostAdvanceMillis(20000); pump();
    assert(failed() && shown("Nachricht nicht gesendet. Bitte erneut versuchen."));
    hostAdvanceMillis(11000); pump(300);
    assert(!failed());
    answerAction(*this, Contact, R"("resourceId":1,"success":true)");
    assert(!failed());
    pushSessionList(*this, "", {mine, other});
    if (on(Display::lockscreen)) { hostAdvanceMillis(10500); pump(); }
    login(false);
    push(mine, &none);
    if (!on(Display::resourceDetailsScreen)) click("Lasercutter");
    endFromDetails();
    answerAction(*this, Stop, failure(80, true, true).c_str());
    assert(failed() && shown("Verantwortliche benachrichtigen"));
    State::setWebsocketState(false, "reader.test", 80, false); pump(300);
    assert(on(Display::initScreen));
    State::setWebsocketState(true, "reader.test", 80, false); pump(300);
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"de"})"); pump();
    pushSessionList(*this, "", {{1, "Lasercutter"}, other});

    // ---- ATT-1764: a start that a device did not carry out.
    login(false);
    push({1, "Lasercutter"}, &none);
    if (!on(Display::resourceDetailsScreen)) click("Lasercutter");
    const auto failStart = [&](const char *body, const char *text) {
        click("Ressource verwenden");
        assert(on(Display::resourceDetailsScreen));
        answerAction(*this, Start, body);
        push({1, "Lasercutter"}, &none);
        assert(on(Display::statusScreen) && shown("Sitzung nicht gestartet") && shown(text));
    };
    failStart(R"("error":"START_DEVICE_FAILED","failure":{"kind":"no-answer","deviceName":"Shelly 1","reason":{"en":"Cannot be reached.","de":"Nicht erreichbar."}})",
              "Das Gerät hat nicht geantwortet. Ihre Sitzung wurde nicht gestartet.");
    assert(shown("Gerät: Shelly 1 · Grund: Nicht erreichbar."));
    display.capture(output, "end-failure-09-start");
    click("OK");
    failStart(R"("error":"START_DEVICE_FAILED")", "Ein Schritt ist fehlgeschlagen. Ihre Sitzung wurde nicht gestartet.");
    click("OK");
    assert(on(Display::resourceDetailsScreen));
}
