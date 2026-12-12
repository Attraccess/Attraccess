#include "introduction-fixtures.hpp"

// Introducing somebody by their card (ATT-1568): tap, check, confirm.
void ReaderWorkflow::testIntroductionGrant()
{
    const char *card = "CARD_DETECTED", *confirm = "CONFIRM_INTRODUCTION_GRANT";
    const auto onTap = [] { return onScreen(Display::introductionTapScreen); };
    const auto field = [&](const char *type, const char *name) {
        const JsonDocument sent = server.last(type);
        JsonDocument value; value.set(sent["data"]["payload"][name]);
        return value;
    };
    // The server's answer about the card on the reader.
    const auto cardAnswer = [&](const std::string &body) {
        server.push("INTRODUCTION_GRANT_CARD", "{\"resourceId\":12,\"detectionId\":" + std::to_string(field(card, "detectionId").as<uint32_t>()) + "," + body + "}");
        pump();
    };
    const auto tap = [&](int which) { nfc.setPresent(which, true); pump(); nfc.setPresent(which, false); pump(); };
    const auto open = [&] {
        click("CNC Fräse"); click("Verwalten"); clickButton(*this, "Einweisung geben");
        assert(onTap());
    };
    const std::string sam = R"("grantId":"grant-1","displayName":"Sam Okoye")";

    // Whoever may not introduce has no entry.
    login(false);
    IntroductionScenario scenario; scenario.introduced = true;
    pushIntroductionList(*this, scenario);
    click("CNC Fräse");
    assert(!shown("Verwalten"));
    scenario.mayIntroduce = true; scenario.ownSession = true;
    pushIntroductionList(*this, scenario);
    assert(shown("Verwalten")); // also during a session
    scenario.ownSession = false;
    scenario.groups = {{4, "Holzwerkstatt"}};
    pushIntroductionList(*this, scenario);
    display.capture(output, "grant-01-details");
    click("Verwalten");
    assert(shown("Einweisung geben") && shown("Sammeleinweisung"));
    display.capture(output, "grant-02-manage");
    clickButton(*this, "Einweisung geben");
    assert(onTap() && shown("Karte auflegen"));
    display.capture(output, "grant-03-tap");

    // Cards that cannot be used: the reason, and the next card at once.
    unsigned cards = server.count(card);
    const std::pair<const char *, const char *> refusals[] = {
        {"CARD_NOT_FOUND", "Diese Karte ist nicht bekannt.\nBitte eine andere Karte auflegen."},
        {"CARD_NOT_ACTIVE", "Diese Karte ist gesperrt."},
        {"OWN_CARD", "Das ist Ihre eigene Karte.\nBitte die Karte der anderen Person auflegen."},
        {"UID_ONLY_CARDS_DISABLED", "Diese Karte ist nicht sicher genug.\nBitte die Einweisung im Browser geben."},
    };
    for (const auto &[code, text] : refusals) {
        tap(1);
        assert(server.count(card) == ++cards && field(card, "purpose") == "introduction-grant" && field(card, "resourceId") == 12);
        cardAnswer("\"error\":\"" + std::string(code) + "\"");
        assert(onTap() && shown(text));
        if (code == std::string("CARD_NOT_FOUND")) display.capture(output, "grant-04-unknown-card");
        if (code == std::string("OWN_CARD")) display.capture(output, "grant-05-own-card");
    }

    // The right card: the name to check; nothing is saved before the confirmation.
    tap(1);
    cardAnswer(sam);
    assert(shown("Sam Okoye") && shown("Nur CNC Fräse") && shown("Gruppe Holzwerkstatt") && shown("8 Ressourcen"));
    assert(server.count(confirm) == 0);
    display.capture(output, "grant-06-confirm");
    click("Andere Karte");
    assert(onTap() && server.count(confirm) == 0);
    tap(1);
    cardAnswer(sam);

    // No answer: "again" repeats the same grant, so it cannot count twice.
    clickButton(*this, "Einweisung geben");
    assert(server.count(confirm) == 1 && field(confirm, "grantId") == "grant-1" && field(confirm, "groupId").isNull());
    pump(20100);
    assert(shown("Nicht gespeichert"));
    display.capture(output, "grant-07-not-saved");
    click("Nochmal");
    assert(server.count(confirm) == 2 && field(confirm, "grantId") == "grant-1");
    answer(*this, confirm, R"("success":true,"alreadyIntroduced":false)");
    assert(shown("Eingewiesen") && shown("Sam Okoye darf jetzt CNC Fräse verwenden."));
    display.capture(output, "grant-08-saved");

    // The next person, for the group.
    click("Nächste Person");
    assert(onTap());
    tap(2);
    cardAnswer(R"("grantId":"grant-2","displayName":"Maximilian Alexander von Hohenstein-Waldburg")");
    click("Gruppe Holzwerkstatt");
    display.capture(output, "grant-09-confirm-group-long-name");
    clickButton(*this, "Einweisung geben");
    assert(field(confirm, "groupId") == 4 && field(confirm, "grantId") == "grant-2");
    answer(*this, confirm, R"("success":true,"alreadyIntroduced":true)");
    assert(shown("Bereits eingewiesen"));
    display.capture(output, "grant-10-already");
    click("Fertig");
    assert(onScreen(Display::resourceDetailsScreen) && State::getApiState().userAuthenticated); // still signed in

    // The right is gone meanwhile.
    click(LV_SYMBOL_LEFT);
    open();
    tap(1);
    cardAnswer(R"("error":"NOT_AUTHORIZED")");
    assert(shown("Keine Berechtigung") && shown("Sie dürfen für CNC Fräse keine Einweisungen geben."));
    display.capture(output, "grant-11-not-allowed");
    click("OK");
    assert(onScreen(Display::resourceDetailsScreen));

    // A check that no longer counts asks for the card again. Without a group there is nothing to choose.
    scenario.groups.clear();
    pushIntroductionList(*this, scenario);
    click(LV_SYMBOL_LEFT);
    open();
    tap(1);
    cardAnswer(sam);
    assert(shown("CNC Fräse") && !shown("Nur CNC Fräse"));
    display.capture(output, "grant-12-confirm-no-group");
    clickButton(*this, "Einweisung geben");
    answer(*this, confirm, R"("error":"GRANT_EXPIRED")");
    assert(onTap() && shown("Bitte die Karte noch einmal auflegen."));

    // A minute without a card: back, and the person is still signed in.
    pump(59000);
    assert(onTap());
    pump(1500);
    assert(onScreen(Display::resourceDetailsScreen) && State::getApiState().userAuthenticated);
    // "Abbrechen" does the same at once.
    click(LV_SYMBOL_LEFT);
    open();
    click("Abbrechen");
    assert(onScreen(Display::resourceDetailsScreen));
    State::setUserLanguage(true, "en"); pump();
    click("Manage"); display.capture(output, "grant-13-manage-english");
    clickButton(*this, "Give introduction"); tap(1); cardAnswer(sam);
    display.capture(output, "grant-14-confirm-english");
    State::setUserLanguage(true, "de"); pump();
    click("Abbrechen");
    click(LV_SYMBOL_LEFT); click("Abmelden");
    std::cout << "PASS introducing somebody by card" << std::endl;
}
