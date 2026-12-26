#include "workflow.hpp"

// A number outside the limits of its field (ATT-1905): the reader stays on the question and says what is allowed, in
// the language of the person, for every action that can ask a form (the project
// changes: project-switch.test.cpp). The number travels exactly as typed.
namespace
{
    lv_obj_t *shownObject(lv_obj_t *root, const lv_obj_class_t *type)
    {
        if (lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) return nullptr;
        if (lv_obj_check_type(root, type)) return root;
        for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
            if (auto *found = shownObject(lv_obj_get_child(root, i), type)) return found;
        return nullptr;
    }

    std::string page(const std::string &action, const std::string &more)
    {
        return R"({"resourceId":1,"action":")" + action + R"(","formId":8,"offset":0,)" + more + "}";
    }

    std::string numberField(const std::string &action, const std::string &value, const std::string &description = "", bool required = true)
    {
        return page(action, R"("totalFieldCount":2,"fields":[{"id":12,"name":"Betriebsstunden","type":"number","isRequired":)" + std::string(required ? "true" : "false") + R"(,"description":")" +
                                description + R"(","options":{"min":1,"max":10},"value":)" + value + "}]");
    }

    std::string refusedNumber(const std::string &action, const std::string &limits)
    {
        return page(action, R"("valid":false,"errors":[{"fieldId":12,"code":"INVALID_NUMBER","message":"Server diagnostic")" +
                                (limits.empty() ? "" : ",\"limits\":" + limits) + "}]");
    }
}

void ReaderWorkflow::testFormNumberLimits()
{
    supervised = false; active = false;
    login();
    click("Lasercutter");
    const auto open = [&](const std::string &action, const std::string &value, const std::string &description = "", bool required = true) {
        server.push("RESOURCE_USAGE_FORM_REQUEST", R"({"resourceId":1,"action":")" + action + R"(","forms":[{"id":8,"name":"Laufzeit","fieldCount":2}]})"); pump();
        server.push("RESOURCE_USAGE_FORM_FIELDS", numberField(action, value, description, required)); pump();
        assert(lv_screen_active() == Display::formsScreen.getScreen());
    };
    // Types on the reader's own number keypad.
    const auto type = [&](const char *shownBefore, const char *typed) {
        lv_obj_send_event(lv_obj_get_parent(requireLabel(lv_screen_active(), shownBefore)), LV_EVENT_CLICKED, nullptr); pump();
        auto *keyboard = shownObject(lv_screen_active(), &lv_keyboard_class);
        assert(keyboard && lv_keyboard_get_mode(keyboard) == LV_KEYBOARD_MODE_NUMBER);
        lv_textarea_set_text(lv_keyboard_get_textarea(keyboard), "");
        lv_textarea_add_text(lv_keyboard_get_textarea(keyboard), typed);
        lv_obj_send_event(keyboard, LV_EVENT_READY, nullptr); pump();
    };
    // Types and sends the page; returns the answer as the server gets it.
    const auto send = [&](const char *shownBefore, const char *typed) {
        type(shownBefore, typed);
        click("Weiter");
        const auto message = server.last("RESOURCE_USAGE_FORM_SUBMIT_PAGE");
        const auto answer = message["data"]["payload"]["answers"][0];
        assert(answer["fieldId"].as<uint32_t>() == 12 && answer["value"].is<const char *>());
        return answer["value"].as<std::string>();
    };

    struct { const char *action, *button; } actions[] = {
        {"start", "Ressource verwenden"}, {"takeover", "Übernehmen"}, {"end", "Sitzung beenden"}};
    for (const auto &[action, button] : actions)
    {
        active = std::string(action) != "start";
        allowTakeOver = std::string(action) == "takeover";
        activeUser = allowTakeOver ? "robin" : "";
        list();
        click(button);
        open(action, "null");
        assert(send("Antippen zum Eingeben", "11") == "11");
        assert(server.last("RESOURCE_USAGE_FORM_SUBMIT_PAGE")["data"]["payload"]["action"].as<std::string>() == action);
        server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", refusedNumber(action, R"({"min":"1","max":"10"})")); pump();
        assert(lv_screen_active() == Display::formsScreen.getScreen());
        expectTexts({"Bitte eine Zahl von 1 bis 10 eingeben", "11"});
        click("Abbrechen");
    }
    active = allowTakeOver = false; list();
    click("Ressource verwenden");

    // Every combination of limits, in both languages, and the texts without limits (no number, or an older server).
    open("start", "null");
    struct { const char *typed, *limits, *german, *english, *capture; } cases[] = {
        {"11", R"({"min":"1","max":"10"})", "Bitte eine Zahl von 1 bis 10 eingeben", "Enter a number from 1 to 10", "form-number-range"},
        {"-3.5", R"({"min":"-2.5"})", "Bitte eine Zahl ab -2.5 eingeben", "Enter a number of at least -2.5", "form-number-min"},
        {"0.30", R"({"max":"0.25"})", "Bitte eine Zahl bis 0.25 eingeben", "Enter a number of at most 0.25", "form-number-max"},
        {"-", "", "Bitte eine gültige Zahl eingeben", "Please enter a valid number", "form-number-invalid"},
        {"12345678901234567", R"({"min":"-1000000000000000000000","max":"0.00000000000000000001"})",
         "Bitte eine Zahl von -1000000000000000000000 bis 0.00000000000000000001 eingeben",
         "Enter a number from -1000000000000000000000 to 0.00000000000000000001", "form-number-long"},
    };
    std::string before = "Antippen zum Eingeben";
    for (const auto &test : cases)
    {
        assert(send(before.c_str(), test.typed) == test.typed);
        server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", refusedNumber("start", test.limits)); pump();
        auto *error = requireLabel(lv_screen_active(), test.german);
        expectTexts({test.german, test.typed});
        display.capture(output, (std::string(test.capture) + "-german").c_str());
        State::setUserLanguage(true, "en"); pump();
        assert(label(lv_screen_active(), test.english) == error);
        display.capture(output, (std::string(test.capture) + "-english").c_str());
        State::setUserLanguage(true, "de"); pump();
        before = test.typed;
    }
    // Correcting the number takes the reason away at once, not only when the page is sent.
    type(before.c_str(), "5");
    expectTexts({"5"});
    assert(!label(lv_screen_active(), cases[4].german) && !label(lv_screen_active(), "Bitte Eingabe korrigieren."));
    display.capture(output, "form-number-corrected");
    click("Abbrechen"); list();

    // Below a description that fills the screen, the reader scrolls to the reason.
    click("Ressource verwenden");
    std::string description;
    for (int i = 0; i < 24; ++i) description += "Bitte die Betriebsstunden am Zähler der Maschine ablesen. ";
    open("start", "\"11\"", description);
    click("Weiter");
    server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", refusedNumber("start", R"({"min":"1","max":"10"})")); pump();
    expectTexts({"Bitte eine Zahl von 1 bis 10 eingeben"});
    display.capture(output, "form-number-long-description");
    click("Abbrechen"); list();
    // The same for a missing answer, which the reader finds itself.
    click("Ressource verwenden");
    open("start", "null", description);
    click("Weiter");
    expectTexts({"Pflichtfeld"});
    click("Abbrechen"); list();

    // Going back to a number: it goes out unchanged.
    click("Ressource verwenden");
    open("start", "\"1.234\"");
    expectTexts({"1.234"});
    click("Weiter");
    assert(server.last("RESOURCE_USAGE_FORM_SUBMIT_PAGE")["data"]["payload"]["answers"][0]["value"].as<std::string>() == "1.234");
    server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", refusedNumber("start", "")); pump();
    expectTexts({"Bitte eine gültige Zahl eingeben"});
    click("Abbrechen"); list();

    // Going back and removing an optional answer: the empty text replaces the one the server holds.
    click("Ressource verwenden");
    open("start", "\"7\"", "", false);
    assert(send("7", "").empty());
    click("Abbrechen"); list();
    click(LV_SYMBOL_LEFT);
    click("Abmelden");
    list(false);
    std::cout << "PASS a refused number names its limits, for every action and in both languages" << std::endl;
}
