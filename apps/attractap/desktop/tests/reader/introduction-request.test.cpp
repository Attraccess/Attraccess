#include "introduction-fixtures.hpp"

// Asking for an introduction (ATT-1568): the panel on the details, the request, and everything that can go wrong.
void ReaderWorkflow::testIntroductionRequest()
{
    const char *type = "REQUEST_INTRODUCTION";
    const char *needed = "Sie benötigen eine Einweisung, bevor Sie diese Ressource nutzen können.";
    const std::string standard = "Hallo, ich hätte gern eine Einweisung für CNC Fräse. Wann passt es?";
    const auto onDetails = [] { return onScreen(Display::resourceDetailsScreen); };
    const auto composing = [] { return onScreen(Display::introductionRequestScreen); };
    const auto attempt = [&] { return server.last(type)["data"]["payload"]["attempt"].as<uint32_t>(); };
    const auto sentMessage = [&] { return server.last(type)["data"]["payload"]["message"].as<std::string>(); };
    {
        // What makes the server offer any of this to the reader.
        server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"de"})"); pump();
        const JsonDocument info = server.last("READER_FIRMWARE_INFO");
        const JsonVariantConst capabilities = info["data"]["payload"]["capabilities"];
        assert(capabilities["documentation"] == true && capabilities["introductions"] == true);
    }
    login(false);
    pushIntroductionList(*this, {});
    click("CNC Fräse");
    assert(onDetails() && shown(needed) && shown("Einweiser: Jana Beck, Sam Okoye, Ute Lindqvist"));
    display.capture(output, "ask-01-details");

    // Compose, cancel: nothing is sent.
    click("Einweisung anfragen");
    assert(composing() && shown("An alle Einweiser") && shown("Jana Beck, Sam Okoye, Ute Lindqvist") && shown(standard));
    display.capture(output, "ask-02-compose");
    click("Abbrechen");
    assert(onDetails() && server.count(type) == 0);

    // The message can be changed, but not emptied.
    click("Einweisung anfragen");
    const auto editMessage = [&](const std::string &from, const char *text) {
        click(from.c_str());
        assert(onScreen(Display::maintenanceReasonScreen) && Display::maintenanceReasonScreen.reason() == from);
        Display::maintenanceReasonScreen.setText("   ");
        assert(lv_obj_has_state(buttonOf(lv_screen_active(), "Übernehmen"), LV_STATE_DISABLED));
        Display::maintenanceReasonScreen.setText(text);
        pump(300);
    };
    editMessage(standard, "Donnerstag ab 17 Uhr?");
    display.capture(output, "ask-03-editor");
    click("Übernehmen");
    assert(composing() && shown("Donnerstag ab 17 Uhr?"));

    // While the server works the countdown stands still; without an answer the text is kept.
    click("Anfrage senden");
    assert(shown("Anfrage wird gesendet") && sentMessage() == "Donnerstag ab 17 Uhr?");
    display.capture(output, "ask-04-sending");
    assert(server.last(type)["data"]["payload"]["resourceId"].as<int>() == 12);
    const auto refreshes = server.count("REQUEST_RESOURCE_LIST");
    pump(20100);
    assert(onScreen(Display::statusScreen) && shown("Anfrage nicht gesendet"));
    assert(server.count("REQUEST_RESOURCE_LIST") == refreshes + 1);
    display.capture(output, "ask-05-not-sent");
    const auto lateId = requestIdOf(type);
    const auto lostAttempt = attempt();
    assert(lostAttempt > 0);
    click("Nochmal");
    assert(composing() && shown("Donnerstag ab 17 Uhr?"));
    // The late answer of the abandoned request changes nothing.
    server.push(type, "{\"requestId\":" + std::to_string(lateId) + R"(,"error":"RATE_LIMITED"})"); pump();
    assert(composing());
    // Unless it was sent after all: then the resources are asked again for "requested today".
    const auto beforeLate = server.count("REQUEST_RESOURCE_LIST");
    server.push(type, "{\"requestId\":" + std::to_string(lateId) + R"(,"success":true})"); pump();
    assert(composing() && server.count("REQUEST_RESOURCE_LIST") == beforeLate + 1);

    // Too many requests, then the rest of the server's refusals.
    click("Anfrage senden");
    assert(server.count(type) == 2);
    // The same attempt: the server does not post a message twice whose answer was lost.
    assert(attempt() == lostAttempt && requestIdOf(type) != lateId);
    answer(*this, type, R"("error":"RATE_LIMITED")");
    assert(shown("Zu viele Anfragen"));
    display.capture(output, "ask-06-rate-limited");
    click("OK");
    assert(onDetails());
    // The kept text is offered again.
    click("Einweisung anfragen");
    assert(shown("Donnerstag ab 17 Uhr?"));
    click("Anfrage senden");
    answer(*this, type, R"("error":"NO_INTRODUCER")");
    assert(shown("Anfrage nicht gesendet"));
    click("OK");

    // The resource left this reader: "again" cannot help. Giving up a failed request drops its text.
    click("Einweisung anfragen");
    click("Anfrage senden");
    answer(*this, type, R"("error":"RESOURCE_NOT_ASSOCIATED_WITH_READER")");
    assert(shown("Sie haben hier keinen Zugriff auf diese Ressource mehr.") && !shown("Nochmal"));
    click("OK");
    click("Einweisung anfragen");
    assert(shown("Donnerstag ab 17 Uhr?"));
    click("Anfrage senden");
    answer(*this, type, R"("error":"REQUEST_FAILED")");
    click("Abbrechen");
    assert(onDetails());

    // Sent: returns by itself, and the refreshed list says when.
    click("Einweisung anfragen");
    assert(shown(standard));
    click("Anfrage senden");
    assert(attempt() != lostAttempt); // a new request
    answer(*this, type, R"("success":true,"requestedAt":"2026-12-12T13:32:00.000Z","requestedAtUtcOffsetMinutes":60)");
    assert(shown("Anfrage gesendet"));
    display.capture(output, "ask-07-sent");
    IntroductionScenario asked; asked.requestedAt = "2026-12-12T13:32:00.000Z";
    pushIntroductionList(*this, asked);
    pump(8200);
    assert(onDetails() && shown("Angefragt heute um 14:32 Uhr"));
    display.capture(output, "ask-08-asked");
    click("Erneut anfragen");
    assert(composing() && shown(standard)); // the sent text is not a draft any more
    click("Abbrechen");

    // Another day, many introducers, English.
    asked.requestedAt = "2026-12-03T13:32:00.000Z";
    asked.receivers = {"Jana Beck", "Sam Okoye", "Ute Lindqvist", "Chris Adebayo-Winterfeld", "Maximilian Alexander von Hohenstein-Waldburg"};
    asked.receiverCount = 11;
    pushIntroductionList(*this, asked);
    assert(shown("Angefragt am 3. Dezember"));
    assert(shown("Einweiser: Jana Beck, Sam Okoye, Ute Lindqvist, Chris Adebayo-Winterfeld +7")); // two lines
    display.capture(output, "ask-09-many-introducers");
    click("Erneut anfragen");
    display.capture(output, "ask-10-compose-many");
    State::setUserLanguage(true, "en"); pump();
    display.capture(output, "ask-11-compose-english");
    click("Cancel");
    display.capture(output, "ask-12-asked-english");
    State::setUserLanguage(true, "de"); pump();

    // Nobody to ask; no access; an older server; introduced already.
    IntroductionScenario nobody; nobody.request = "nobody"; nobody.receivers.clear(); nobody.receiverCount = 0;
    pushIntroductionList(*this, nobody);
    assert(shown(needed) && shown("Für diese Ressource ist kein Einweiser eingetragen. Bitte wenden Sie sich an das Team."));
    assert(!shown("Einweisung anfragen") && shown("Anleitung"));
    display.capture(output, "ask-13-nobody");
    for (const char *state : {"denied", ""}) {
        IntroductionScenario closed; closed.request = state; closed.documentation = false;
        pushIntroductionList(*this, closed);
        assert(!shown("Einweisung anfragen") && !shown("Erneut anfragen") && !shown("Anleitung") && shown("Jana Beck"));
    }
    display.capture(output, "ask-14-denied");
    IntroductionScenario introduced; introduced.introduced = true;
    pushIntroductionList(*this, introduced);
    assert(!shown(needed) && !shown("Einweisung anfragen"));

    // Signing out with the request open leaves nothing for the next person.
    pushIntroductionList(*this, {});
    click("Einweisung anfragen");
    editMessage(standard, "Privat");
    click("Übernehmen");
    pump(30500);
    assert(!State::getApiState().userAuthenticated && onScreen(Display::resourceListScreen));
    login(false);
    pushIntroductionList(*this, {});
    click("CNC Fräse"); click("Einweisung anfragen");
    assert(shown(standard) && !label(lv_screen_active(), "Privat"));
    click("Abbrechen"); click(LV_SYMBOL_LEFT); click("Abmelden");
    std::cout << "PASS asking for an introduction" << std::endl;
}
