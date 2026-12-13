#include "introduction-fixtures.hpp"

// Introducing somebody by their card (ATT-1568): tap, check, confirm.
void ReaderWorkflow::testIntroductionGrant()
{
    const char *card = "CARD_DETECTED", *confirm = "CONFIRM_INTRODUCTION_GRANT";
    const auto onTap = [] { return onScreen(Display::introductionTapScreen); };
    const auto onManage = [] { return onScreen(Display::manageScreen); };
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
        click("CNC Fräse"); click(LV_SYMBOL_SETTINGS); clickButton(*this, "Einweisung geben");
        assert(onTap());
    };
    const std::string sam = R"("grantId":"grant-1","displayName":"Sam Okoye")";

    // Whoever may not introduce has no entry.
    login(false);
    IntroductionScenario scenario; scenario.introduced = true;
    pushIntroductionList(*this, scenario);
    click("CNC Fräse");
    assert(!shown(LV_SYMBOL_SETTINGS));
    scenario.mayIntroduce = true; scenario.ownSession = true;
    pushIntroductionList(*this, scenario);
    assert(shown(LV_SYMBOL_SETTINGS)); // also during a session
    scenario.ownSession = false;
    scenario.groups = {{4, "Holzwerkstatt"}};
    pushIntroductionList(*this, scenario);
    display.capture(output, "grant-01-details");
    click(LV_SYMBOL_SETTINGS);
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

    // Other refusals of the confirmation: the card again, or an end without "again" when that cannot help.
    const auto check = [&] { tap(1); cardAnswer(sam); clickButton(*this, "Einweisung geben"); };
    check();
    answer(*this, confirm, R"("error":"CARD_NOT_ACTIVE")");
    assert(onTap() && shown("Diese Karte ist gesperrt."));
    check();
    answer(*this, confirm, R"("error":"REQUEST_FAILED")");
    assert(shown("Nicht gespeichert") && shown("Nochmal"));
    click("Abbrechen");
    assert(onManage());
    for (const bool atTheCard : {true, false}) {
        clickButton(*this, "Einweisung geben");
        tap(1);
        if (atTheCard) cardAnswer(R"("error":"RESOURCE_NOT_ASSOCIATED_WITH_READER")");
        else { cardAnswer(sam); clickButton(*this, "Einweisung geben"); answer(*this, confirm, R"("error":"RESOURCE_NOT_ASSOCIATED_WITH_READER")"); }
        assert(shown("Nicht gespeichert") && shown("Sie haben hier keinen Zugriff auf diese Ressource mehr.") && !shown("Nochmal"));
        click("OK");
        assert(onScreen(Display::resourceDetailsScreen));
        click(LV_SYMBOL_SETTINGS);
    }

    // The card comes late in its minute: the check does not sign the introducer out.
    clickButton(*this, "Einweisung geben");
    pump(45000);
    tap(1);
    pump(1000);
    assert(State::getApiState().userAuthenticated);
    cardAnswer(sam);
    assert(shown("Sam Okoye") && State::getApiState().userAuthenticated);
    click("Andere Karte");

    // No answer about the card: the next card at once; the late answer changes nothing.
    tap(1);
    const std::string late = std::to_string(field(card, "detectionId").as<uint32_t>());
    const auto lateAnswer = [&](const std::string &id) {
        server.push("INTRODUCTION_GRANT_CARD", "{\"resourceId\":12,\"detectionId\":" + id + "," + sam + "}"); pump();
    };
    pump(20100);
    assert(onTap() && shown("Keine Antwort vom Server."));
    lateAnswer(late);
    assert(onTap());

    // "Abbrechen" while the card is checked: nothing goes on, and the next attempt works at once.
    tap(1);
    assert(shown("Abbrechen"));
    const std::string cancelled = std::to_string(field(card, "detectionId").as<uint32_t>());
    click("Abbrechen");
    assert(onManage());
    lateAnswer(cancelled);
    assert(onManage());
    clickButton(*this, "Einweisung geben");
    cards = server.count(card);
    tap(1);
    assert(server.count(card) == cards + 1);
    cardAnswer(sam);
    assert(shown("Sam Okoye"));
    click("Andere Karte");

    // A minute without a card: back, and the person is still signed in.
    pump(59000);
    assert(onTap());
    pump(1500);
    assert(onManage() && State::getApiState().userAuthenticated);
    // "Abbrechen" does the same at once.
    clickButton(*this, "Einweisung geben");
    click("Abbrechen");
    assert(onManage());

    // Long names: what happened to the person stays readable. Of many groups the chosen one is in view.
    scenario.groups.clear();
    for (int i = 1; i <= 9; ++i) scenario.groups.push_back({i, "Gruppe " + std::to_string(i)});
    scenario.groups.back().second = "Holzbearbeitung, Kunststoffbearbeitung und Oberflächentechnik in Halle 2";
    pushIntroductionList(*this, scenario);
    clickButton(*this, "Einweisung geben");
    tap(1);
    cardAnswer(R"("grantId":"grant-3","displayName":"Maximiliane Wolkenstein-Hohenzollern-Sigmaringen von Mecklenburg-Mommsen am Damm")");
    lv_obj_t *lastGroup = label(lv_screen_active(), textStarting("Gruppe Holzbearb", lv_screen_active(), true).c_str());
    assert(lastGroup);
    lv_obj_scroll_to_view_recursive(lv_obj_get_parent(lastGroup), LV_ANIM_OFF); pump();
    click(lv_label_get_text(lastGroup));
    clickButton(*this, "Einweisung geben");
    display.capture(output, "grant-15-saving-for-group");
    answer(*this, confirm, R"("success":true,"alreadyIntroduced":true)");
    const std::string said = textStarting("Maximiliane");
    assert(said.size() > 20 && said.rfind("schon eingewiesen.") == said.size() - 18);
    display.capture(output, "grant-16-long-names");
    click("Fertig");
    click(LV_SYMBOL_SETTINGS);
    State::setUserLanguage(true, "en"); pump();
    display.capture(output, "grant-13-manage-english");
    clickButton(*this, "Give introduction"); tap(1); cardAnswer(sam);
    display.capture(output, "grant-14-confirm-english");
    State::setUserLanguage(true, "de"); pump();
    click("Abbrechen");
    click(LV_SYMBOL_LEFT); click(LV_SYMBOL_LEFT); click("Abmelden");
    std::cout << "PASS introducing somebody by card" << std::endl;
}
