#include "introduction-fixtures.hpp"

// A mass introduction started at the reader (ATT-1568): the introducer is signed out, people join by card or phone,
// and ending it shows who took part.
void ReaderWorkflow::testReaderMassIntroduction()
{
    const char *startType = "START_MASS_INTRODUCTION", *finish = "MASS_INTRODUCTION_FINISH", *cancel = "MASS_INTRODUCTION_CANCEL";
    const auto running = [] { return onScreen(Display::massIntroductionScreen); };
    const auto onList = [] { return onScreen(Display::resourceListScreen) && !State::getApiState().userAuthenticated; };
    IntroductionScenario scenario; scenario.introduced = true; scenario.mayIntroduce = true; scenario.groups = {{4, "Holzwerkstatt"}};
    const auto choose = [&] {
        login(false);
        pushIntroductionList(*this, scenario);
        click("CNC Fräse"); click(LV_SYMBOL_SETTINGS); click("Sammeleinweisung");
    };
    std::string targetName = "CNC Fräse";
    const auto arm = [&](const std::string &session, bool phones = true, uint32_t requestId = 0) {
        JsonDocument doc;
        doc["sessionId"] = session; doc["targetName"] = targetName; doc["introducerUsername"] = "jana";
        doc["introducerDisplayName"] = "Jana Beck"; doc["remainingMs"] = 900000; doc["startedAtReader"] = true;
        doc["requestId"] = requestId ? requestId : requestIdOf(startType);
        doc["codeChangesInMs"] = 5000; doc["codePeriodMs"] = 10000;
        if (phones) doc["joinUrl"] = "https://werkstatt.example.org/mass-introduction/3f1c2b7e-7a51-4f0e-9d1c-2f6f3a1b9c55";
        else doc["joinUrl"] = nullptr;
        for (const char *code : {"482913", "207655", "731048"}) doc["codes"].add(code);
        std::string text; serializeJson(doc, text);
        server.push("MASS_INTRODUCTION_START", text); pump();
        if (requestId) return;
        answer(*this, startType, R"("success":true)");
    };
    const auto start = [&](const std::string &session, bool phones = true) {
        choose();
        click("Starten");
        arm(session, phones);
        assert(running());
    };
    const auto result = [&](const std::string &session, const std::string &body) {
        server.push("MASS_INTRODUCTION_RESULT", "{\"sessionId\":\"" + session + "\"," + body + "}"); pump();
    };
    const auto end = [&](const std::string &session, const std::string &body) {
        server.push("MASS_INTRODUCTION_END", "{\"sessionId\":\"" + session + "\"," + body + "}"); pump();
    };
    const auto tap = [&](int which) { nfc.setPresent(which, true); pump(); nfc.setPresent(which, false); pump(); };

    // Choosing, and the ways a start fails.
    choose();
    assert(shown("Nur CNC Fräse") && shown("Gruppe Holzwerkstatt") && shown("Starten"));
    display.capture(output, "mass-01-choose");
    click("Starten");
    answer(*this, startType, R"("error":"READER_BUSY")");
    assert(shown("Lesegerät beschäftigt"));
    display.capture(output, "mass-02-busy");
    click("OK");
    click("Gruppe Holzwerkstatt"); click("Starten");
    {
        const JsonDocument sent = server.last(startType);
        assert(sent["data"]["payload"]["resourceId"] == 12 && sent["data"]["payload"]["groupId"] == 4);
    }
    display.capture(output, "mass-03-starting");
    const uint32_t givenUp = requestIdOf(startType);
    pump(20100);
    assert(shown("Nicht gestartet") && shown("Keine Antwort vom Server."));
    display.capture(output, "mass-04-not-started");
    // It comes after all, but nobody waits for it any more: refused, and the introducer stays signed in.
    const unsigned refused = server.count(cancel);
    arm("late", true, givenUp);
    assert(!running() && server.count(cancel) == refused + 1 && State::getApiState().userAuthenticated);
    click("Nochmal");
    // Out of it: where it was opened.
    click("Abbrechen");
    assert(onScreen(Display::manageScreen));
    click("Sammeleinweisung"); click("Starten");
    answer(*this, startType, R"("error":"RESOURCE_NOT_ASSOCIATED_WITH_READER")");
    assert(shown("Nicht gestartet") && !shown("Nochmal"));
    click("OK"); click(LV_SYMBOL_SETTINGS); click("Sammeleinweisung"); click("Starten");
    answer(*this, startType, R"("error":"NOT_AUTHORIZED")");
    assert(shown("Keine Berechtigung"));
    click("OK"); click(LV_SYMBOL_SETTINGS); click("Sammeleinweisung"); click("Starten");

    // It runs: the introducer is signed out; the number changes in step with the server's.
    arm("one");
    assert(running() && !State::getApiState().userAuthenticated);
    assert(shown("482 913") && shown("Bereit für die nächste Karte") && shown("Sammeleinweisung CNC Fräse"));
    display.capture(output, "mass-05-running");
    pump(5100);
    assert(shown("207 655"));
    pump(10000);
    assert(shown("731 048"));

    tap(1);
    result("one", R"("success":true,"username":"alex","displayName":"Alex Novak","alreadyIntroduced":false,"participantCount":1)");
    assert(shown("Alex Novak eingewiesen"));
    display.capture(output, "mass-06-introduced");
    const auto byCard = [&] { return lv_obj_get_style_text_opa(label(lv_screen_active(), "Mit Karte:"), LV_PART_MAIN); };
    assert(byCard() == LV_OPA_TRANSP); // it may have been by phone
    pump(3100);
    assert(shown("Bereit für die nächste Karte") && byCard() == LV_OPA_COVER);
    tap(2);
    result("one", R"("success":false,"error":"CARD_NOT_FOUND")");
    assert(shown("Diese Karte ist nicht bekannt.\nBitte eine andere Karte auflegen."));
    display.capture(output, "mass-07-unknown-card");
    // By phone: named here too. While a card is checked only the count follows.
    server.push("MASS_INTRODUCTION_UPDATE", R"({"sessionId":"one","displayName":"Mika Sørensen","alreadyIntroduced":false,"participantCount":2})"); pump();
    assert(shown("Mika Sørensen eingewiesen"));
    nfc.setPresent(3, true); pump();
    server.push("MASS_INTRODUCTION_UPDATE", R"({"sessionId":"one","displayName":"Priya Raman","alreadyIntroduced":true,"participantCount":3})"); pump();
    assert(shown("Karte gelesen...\nbitte nicht bewegen"));
    nfc.setPresent(3, false); pump();
    result("one", R"("success":true,"username":"tom","displayName":"Tom Adler","alreadyIntroduced":false,"participantCount":4)");

    // "Beenden" ends it for everybody; the server says who took part.
    click("Beenden");
    assert(server.count(finish) == 1 && running());
    display.capture(output, "mass-08-ending");
    end("one", R"("reason":"cancelled","participantCount":4,"participants":[{"displayName":"Alex Novak","alreadyIntroduced":false},{"displayName":"Mika Sørensen","alreadyIntroduced":false},{"displayName":"Priya Raman","alreadyIntroduced":true},{"displayName":"Tom Adler","alreadyIntroduced":false}])");
    assert(shown("Sammeleinweisung beendet") && shown("CNC Fräse · 4 Personen") && shown("war schon eingewiesen") && shown("Tom Adler"));
    display.capture(output, "mass-09-summary");
    click("Fertig");
    assert(onList());

    // Without the server's answer the reader shows what it saw itself; the summary closes by itself.
    start("two");
    tap(1);
    result("two", R"("success":true,"username":"alex","displayName":"Alex Novak","alreadyIntroduced":false,"participantCount":1)");
    pump(1100);
    click("Beenden");
    const unsigned asked = server.count(finish);
    pump(5100);
    assert(shown("CNC Fräse · 1 Person") && shown("Alex Novak"));
    assert(server.count(finish) == asked + 1); // the request may have got lost
    pump(29000);
    assert(running());
    pump(1500);
    assert(onList() && server.count(finish) == asked + 2);

    // Nobody came.
    start("three");
    pump(1100);
    click("Beenden");
    end("three", R"("reason":"cancelled","participantCount":0,"participants":[])");
    assert(shown("Es wurde niemand eingewiesen."));
    display.capture(output, "mass-10-nobody");
    click("Fertig");
    assert(onList());

    // The 15 minutes are over, many people.
    start("four");
    pump(900100);
    const unsigned finished = server.count(finish);
    end("four", R"("reason":"expired","participantCount":14,"participants":[{"displayName":"Maximilian Alexander von Hohenstein-Waldburg","alreadyIntroduced":true},{"displayName":"Mika Sørensen"},{"displayName":"Priya Raman"},{"displayName":"Tom Adler"},{"displayName":"A"},{"displayName":"B"},{"displayName":"C"},{"displayName":"D"}])");
    assert(server.count(finish) == finished && shown("Zeit abgelaufen") && shown("CNC Fräse · 14 Personen eingewiesen") && shown("und 10 weitere"));
    display.capture(output, "mass-11-time-up");
    State::setUserLanguage(false); click("Fertig");

    // The introducer lost the right meanwhile.
    start("five");
    end("five", R"("reason":"revoked","participantCount":2,"participants":[])");
    assert(shown("Sammeleinweisung beendet") && shown("Jana Beck darf für CNC Fräse keine Einweisungen mehr geben."));
    display.capture(output, "mass-12-revoked");
    click("OK");
    assert(onList());

    // Without a public address: cards only, and it still ends for everybody here.
    start("six", false);
    assert(shown("CNC Fräse") && shown("Beenden") && !shown("Abbrechen"));
    display.capture(output, "mass-13-cards-only");
    pump(1100);
    click("Beenden");
    end("six", R"("reason":"cancelled","participantCount":0,"participants":[])");
    click("Fertig");
    assert(onList());

    // Long names make room for what is said about them, and one resource is one resource.
    scenario.resourceCount = 1;
    choose();
    assert(shown("1 Ressource"));
    targetName = "Fünfachs-Bearbeitungszentrum mit Werkzeugwechsler Halle 3";
    click("Starten"); arm("seven");
    display.capture(output, "mass-14-long-target");
    const std::string person = "Maximiliane Wolkenstein-Hohenzollern-Sigmaringen von Mecklenburg-Mommsen am Damm";
    tap(1);
    result("seven", "\"success\":true,\"displayName\":\"" + person + "\",\"alreadyIntroduced\":true,\"participantCount\":1");
    const std::string status = textStarting("Maximilian");
    assert(status.size() < person.size() + 10 && status.find("... war bereits eingewiesen") != std::string::npos);
    display.capture(output, "mass-15-long-name");
    click("Beenden");
    end("seven", "\"reason\":\"expired\",\"participantCount\":1,\"participants\":[{\"displayName\":\"" + person + "\"}]");
    assert(textStarting("Fünfachs-").find("... · 1 Person eingewiesen") != std::string::npos);
    display.capture(output, "mass-16-long-summary");
    click("Fertig");
    assert(onList());
    std::cout << "PASS mass introduction started at the reader" << std::endl;
}
