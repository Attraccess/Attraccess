#include "workflow.hpp"
#include "display/theme.hpp"

namespace {
// The first label under `root` whose text starts with `prefix`; dot truncation changes the end of a label's text.
lv_obj_t *labelStartingWith(lv_obj_t *root, const std::string &prefix) {
    if (lv_obj_check_type(root, &lv_label_class) && std::string(lv_label_get_text(root)).rfind(prefix, 0) == 0) return root;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
        if (auto *found = labelStartingWith(lv_obj_get_child(root, i), prefix)) return found;
    return nullptr;
}

// Whether the label is tall enough for all lines of the text it holds, so none is cut off without dots.
bool showsWholeText(lv_obj_t *label) {
    lv_obj_update_layout(lv_obj_get_screen(label));
    lv_point_t size;
    lv_text_get_size(&size, lv_label_get_text(label), lv_obj_get_style_text_font(label, LV_PART_MAIN),
                     lv_obj_get_style_text_letter_space(label, LV_PART_MAIN),
                     lv_obj_get_style_text_line_space(label, LV_PART_MAIN), lv_obj_get_content_width(label),
                     LV_TEXT_FLAG_NONE);
    return size.y <= lv_obj_get_content_height(label);
}
} // namespace

// ATT-1421: the card holder moves their running session to another project. The production API parser, details,
// project picker, usage form flow and result screens run against hand-written server payloads.
void ReaderWorkflow::testProjectSwitch()
{
    // The handshake (api/handlers/auth.cpp) announces that this touch build offers the switch; without it the
    // server refuses SWITCH_SESSION_PROJECT.
    assert(server.last("READER_FIRMWARE_INFO")["data"]["payload"]["capabilities"]["projectSwitch"] == true);
    click("Abmelden");
    struct Running {
        bool offered = true;
        uint32_t projectId = 42;
        const char *projectName = "Werkstattprojekt";
        uint32_t usageId = 9;
        bool timed = false; // an automatic end adds "Extend" above the project
        bool running = true; // false: the session has ended
        bool continued = false; // the record continues an earlier split
    };
    const auto runningList = [&](const Running &running) {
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
        r["id"] = 1; r["name"] = "Laser"; r["description"] = ""; r["type"] = "machine";
        r["isHealthy"] = true; r["hasIntroduction"] = true; r["maxParallelSessions"] = 1;
        r["canStart"] = !running.running; r["activeSessionCount"] = running.running ? 1 : 0;
        const auto push = [&] {
            std::string payload; serializeJson(doc, payload); server.push("RESOURCE_LIST", payload);
            pump();
        };
        if (!running.running) return push();
        auto own = r["ownUsageSession"].to<JsonObject>();
        own["id"] = running.usageId; own["user"]["username"] = username.c_str(); own["startTime"] = "2026-01-01T10:00:00Z";
        if (running.timed) {
            own["autoEndAt"] = "2026-01-01T11:00:00Z"; own["autoEndUtcOffsetMinutes"] = 60;
            own["autoEndInSeconds"] = 3579; own["extendLimitInSeconds"] = 10779; own["hasMaxSessionTime"] = true;
        }
        r["activeUsageSession"] = own;
        r["activeUsageSessions"].add(own);
        if (running.offered) {
            r["canSwitchProject"] = true;
            r["ownProjectId"] = running.projectId;
            if (running.projectName) r["ownProjectName"] = running.projectName;
            else r["ownProjectName"] = nullptr;
            r["ownSessionContinued"] = running.continued;
        }
        push();
    };
    const auto ended = [] { Running row; row.running = false; return row; }();
    const auto projects = [&](const std::string &other) {
        const auto request = server.last("PROJECTS_OF_USER");
        server.push("PROJECTS_OF_USER",
                    R"({"page":1,"limit":4,"total":2,"search":"","requestId":)" +
                        std::to_string(request["data"]["payload"]["requestId"].as<uint32_t>()) +
                        R"(,"projects":[{"id":42,"name":"Werkstattprojekt"},{"id":43,"name":")" + other + R"("}]})");
        pump();
    };
    const auto reply = [&](const char *body) {
        const auto id = server.last("SWITCH_SESSION_PROJECT")["data"]["payload"]["requestId"].as<uint32_t>();
        server.push("SWITCH_SESSION_PROJECT", "{\"requestId\":" + std::to_string(id) + "," + body + "}");
        pump();
    };
    // A real tap: unlike click(), it restarts the sign-in countdown as the card holder's own touch does, so the
    // journeys do not have to fit into one countdown on a slow host.
    const auto openPicker = [&](const std::string &other = "Zweitprojekt") {
        touchCentre(buttonOf(lv_screen_active(), "Projekt wechseln"));
        assert(lv_screen_active() == Display::projectSelectScreen.getScreen());
        projects(other);
        assert(label(lv_screen_active(), "Kein Projekt"));
    };
    // After the project, the card holder says what the change applies to.
    const auto pick = [&](const char *project, const char *scope = "Ab jetzt") {
        click(project);
        assert(label(lv_screen_active(), "Ganze Sitzung") && label(lv_screen_active(), "Ab jetzt"));
        click(scope);
    };
    const auto disabled = [](const char *caption) {
        return lv_obj_has_state(buttonOf(lv_screen_active(), caption), LV_STATE_DISABLED);
    };

    // The tile names the project the session is booked to below its caption.
    const auto projectLine = [] {
        lv_obj_t *tile = buttonOf(lv_screen_active(), "Projekt wechseln");
        assert(tile);
        for (uint32_t i = 0; i < lv_obj_get_child_count(tile); ++i) {
            lv_obj_t *child = lv_obj_get_child(tile, i);
            if (lv_obj_check_type(child, &lv_label_class) && !lv_obj_has_flag(child, LV_OBJ_FLAG_HIDDEN) &&
                std::string(lv_label_get_text(child)) != "Projekt wechseln") return child;
        }
        throw std::runtime_error("The tile names no project");
    };
    const auto currentProject = [&](const std::string &name) { return lv_label_get_text(projectLine()) == name; };

    supervised = false; active = false;
    login(false);

    // A server that does not offer the switch (an older one): the details show nothing new.
    runningList({false});
    click("Laser");
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(!showsText("Projekt wechseln"));

    // The offered switch shows the project the session is booked to.
    runningList({});
    assert(currentProject("Werkstattprojekt"));
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Projekt wechseln")));
    display.capture(output, "project-switch-01-details");

    // The picker offers "no project" and refuses the current one; cancelling sends nothing.
    const auto sent = server.count("SWITCH_SESSION_PROJECT");
    openPicker();
    assert(disabled("Werkstattprojekt") && !disabled("Kein Projekt") && !disabled("Zweitprojekt"));
    display.capture(output, "project-switch-02-picker");
    click("Abbrechen");
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(server.count("SWITCH_SESSION_PROJECT") == sent);

    // The choice follows the picker: the whole session comes first, and each choice says where the usage goes.
    // Cancelling it sends nothing.
    openPicker();
    click("Zweitprojekt");
    assert(server.count("SWITCH_SESSION_PROJECT") == sent);
    assert(label(lv_screen_active(), "Alles bisher wird Zweitprojekt zugeordnet"));
    assert(label(lv_screen_active(), "Bisherige Zeit bleibt bei Werkstattprojekt"));
    assert(areaOf(buttonOf(lv_screen_active(), "Ganze Sitzung")).y1 < areaOf(buttonOf(lv_screen_active(), "Ab jetzt")).y1);
    {
        // The whole session is the highlighted choice; "from now on" is not.
        const auto filled = [](const char *caption) {
            return lv_color_eq(lv_obj_get_style_bg_color(buttonOf(lv_screen_active(), caption), LV_PART_MAIN),
                               DisplayTheme::primary());
        };
        assert(filled("Ganze Sitzung") && !filled("Ab jetzt"));
    }
    display.capture(output, "project-switch-09-choice");
    click("Abbrechen");
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(server.count("SWITCH_SESSION_PROJECT") == sent);

    // For a session that was split before, the whole session only reaches back to that split; "no project" has its
    // own wording on both sides.
    {
        Running continued;
        continued.continued = true;
        runningList(continued);
        openPicker();
        click("Kein Projekt");
        assert(label(lv_screen_active(), "Alles seit der letzten Aufteilung wird keinem Projekt zugeordnet"));
        display.capture(output, "project-switch-10-choice-continuation");
        click("Abbrechen");
        openPicker();
        click("Zweitprojekt");
        assert(label(lv_screen_active(), "Alles seit der letzten Aufteilung wird Zweitprojekt zugeordnet"));
        click("Abbrechen");
        runningList({true, 0, nullptr});
        openPicker();
        click("Zweitprojekt");
        assert(label(lv_screen_active(), "Bisherige Zeit bleibt ohne Projekt"));
        click("Abbrechen");
        runningList({});
        openPicker();
        click("Kein Projekt");
        assert(label(lv_screen_active(), "Alles bisher wird keinem Projekt zugeordnet"));
        click("Abbrechen");
    }
    // The longest choice text: a long project name still shows in full; a longer one ends in dots instead of being
    // cut off silently.
    {
        Running continued;
        continued.continued = true;
        runningList(continued);
        const std::string prefix = "Alles seit der letzten Aufteilung wird ";
        const std::string longName = "Forschungsprojekt Lasergravur, Holz und Acryl 26"; // 48 characters
        openPicker(longName);
        touchCentre(labelStartingWith(lv_screen_active(), "Forschungsprojekt"));
        lv_obj_t *effect = label(lv_screen_active(), (prefix + longName + " zugeordnet").c_str());
        assert(effect && showsWholeText(effect));
        display.capture(output, "project-switch-11-choice-long-name");
        click("Abbrechen");
        const std::string longerName = longName + " mit Zusatzmaterial, Gutachten und Nachbearbeitung im Haus";
        openPicker(longerName);
        touchCentre(labelStartingWith(lv_screen_active(), "Forschungsprojekt"));
        effect = labelStartingWith(lv_screen_active(), prefix);
        assert(effect && showsWholeText(effect));
        const std::string shown = lv_label_get_text(effect);
        assert(shown.size() < prefix.size() + longerName.size() && shown.substr(shown.size() - 3) == "...");
        display.capture(output, "project-switch-12-choice-longer-name");
        click("Abbrechen");
        runningList({});
    }

    // The whole session: the same record moves, the required forms are those of this choice.
    openPicker();
    pick("Zweitprojekt", "Ganze Sitzung");
    assert(server.count("SWITCH_SESSION_PROJECT") == sent + 1);
    {
        const auto request = server.last("SWITCH_SESSION_PROJECT");
        assert(std::string(request["data"]["payload"]["mode"].as<const char *>()) == "whole-session");
        assert(request["data"]["payload"]["projectId"].as<int>() == 43 && request["data"]["payload"]["usageId"].as<int>() == 9);
        assert(request["data"]["payload"]["expectedProjectId"].as<int>() == 42);
    }
    server.push("RESOURCE_USAGE_FORM_REQUEST",
                "{\"requestId\":" + std::to_string(requestIdOf("SWITCH_SESSION_PROJECT")) +
                    R"(,"resourceId":1,"action":"project-reassign","forms":[{"id":7,"name":"Projektkorrektur","fieldCount":1}]})");
    pump();
    assert(lv_screen_active() == Display::formsScreen.getScreen());
    {
        const auto fields = server.last("RESOURCE_USAGE_FORM_GET_FIELDS");
        assert(std::string(fields["data"]["payload"]["action"].as<const char *>()) == "project-reassign");
    }
    server.push("RESOURCE_USAGE_FORM_FIELDS", R"({"resourceId":1,"action":"project-reassign","formId":7,"offset":0,"totalFieldCount":1,"fields":[{"id":6,"name":"Grund","type":"text","isRequired":true,"value":"Vertippt"}]})");
    pump();
    assert(label(lv_screen_active(), "Vor der Projektänderung ausfüllen"));
    click("Absenden");
    server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", R"({"resourceId":1,"action":"project-reassign","formId":7,"offset":0,"valid":true,"errors":[]})");
    pump();
    assert(server.count("SWITCH_SESSION_PROJECT") == sent + 2);
    {
        const auto request = server.last("SWITCH_SESSION_PROJECT");
        assert(std::string(request["data"]["payload"]["mode"].as<const char *>()) == "whole-session");
        assert(request["data"]["payload"]["projectId"].as<int>() == 43 && request["data"]["payload"]["usageId"].as<int>() == 9);
        assert(request["data"]["payload"]["expectedProjectId"].as<int>() == 42);
    }
    // A request already sent is left alone, also when the moved row of a whole change arrives before its answer.
    {
        const auto cancelsBefore = server.count("RESOURCE_USAGE_FORM_CANCEL");
        runningList({true, 43, "Zweitprojekt"});
        assert(server.count("RESOURCE_USAGE_FORM_CANCEL") == cancelsBefore);
    }
    reply(R"("success":true,"usageId":9,"projectName":"Zweitprojekt")");
    runningList({true, 43, "Zweitprojekt"});
    assert(label(lv_screen_active(), "Projekt gewechselt") && label(lv_screen_active(), "Zweitprojekt"));
    clearStatus();
    runningList({});
    // The journeys below count from here.
    const auto splitsFrom = server.count("SWITCH_SESSION_PROJECT");

    // Another project: the request names the running session; the confirmation names the new project.
    openPicker();
    pick("Zweitprojekt");
    assert(server.count("SWITCH_SESSION_PROJECT") == splitsFrom + 1);
    {
        const auto request = server.last("SWITCH_SESSION_PROJECT");
        const auto payload = request["data"]["payload"];
        assert(payload["resourceId"].as<int>() == 1 && payload["usageId"].as<int>() == 9);
        assert(payload["projectId"].as<int>() == 43);
        assert(payload["expectedProjectId"].as<int>() == 42);
        assert(std::string(payload["mode"].as<const char *>()) == "split");
    }
    reply(R"("success":true,"usageId":10,"projectName":"Zweitprojekt")");
    runningList({true, 43, "Zweitprojekt"});
    assert(label(lv_screen_active(), "Projekt gewechselt") && label(lv_screen_active(), "Zweitprojekt"));
    display.capture(output, "project-switch-03-confirmed");
    clearStatus();
    assert(currentProject("Zweitprojekt"));

    // No project: the request carries an explicit null.
    openPicker();
    pick("Kein Projekt");
    assert(server.count("SWITCH_SESSION_PROJECT") == splitsFrom + 2);
    {
        const auto request = server.last("SWITCH_SESSION_PROJECT");
        const auto payload = request["data"]["payload"].as<JsonObjectConst>();
        assert(!payload["projectId"].is<int>() && payload["projectId"].isNull());
        std::string text; serializeJson(payload, text);
        assert(text.find("\"projectId\":null") != std::string::npos);
        assert(payload["expectedProjectId"].as<int>() == 43);
    }
    reply(R"("success":true,"usageId":11,"projectName":null)");
    runningList({true, 0, nullptr});
    assert(label(lv_screen_active(), "Kein Projekt"));
    clearStatus();
    assert(currentProject("Kein Projekt"));
    // Without a project, "no project" is the current choice.
    openPicker();
    assert(disabled("Kein Projekt") && !disabled("Werkstattprojekt"));

    // Required forms: shown with the reader's usage form flow, then the same switch is sent again.
    pick("Werkstattprojekt");
    assert(server.count("SWITCH_SESSION_PROJECT") == splitsFrom + 3);
    // A session without a project is expected to still have none: an explicit null, not a missing field.
    const auto expectsNoProject = [&] {
        const auto request = server.last("SWITCH_SESSION_PROJECT");
        std::string text; serializeJson(request["data"]["payload"], text);
        return text.find("\"expectedProjectId\":null") != std::string::npos;
    };
    assert(expectsNoProject());
    const auto formRequestId = server.last("SWITCH_SESSION_PROJECT")["data"]["payload"]["requestId"].as<uint32_t>();
    server.push("RESOURCE_USAGE_FORM_REQUEST",
                "{\"requestId\":" + std::to_string(formRequestId) +
                    R"(,"resourceId":1,"action":"project-switch","forms":[{"id":8,"name":"Wechselprotokoll","fieldCount":1}]})");
    pump();
    assert(lv_screen_active() == Display::formsScreen.getScreen());
    {
        const auto fields = server.last("RESOURCE_USAGE_FORM_GET_FIELDS");
        assert(std::string(fields["data"]["payload"]["action"].as<const char *>()) == "project-switch");
    }
    server.push("RESOURCE_USAGE_FORM_FIELDS", R"({"resourceId":1,"action":"project-switch","formId":8,"offset":0,"totalFieldCount":1,"fields":[{"id":9,"name":"Material","type":"text","isRequired":true,"value":"Holz"}]})");
    pump();
    display.capture(output, "project-switch-04-form");
    assert(label(lv_screen_active(), "Vor der Projektänderung ausfüllen"));
    click("Absenden");
    server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", R"({"resourceId":1,"action":"project-switch","formId":8,"offset":0,"valid":true,"errors":[]})");
    pump();
    assert(server.count("SWITCH_SESSION_PROJECT") == splitsFrom + 4);
    {
        const auto request = server.last("SWITCH_SESSION_PROJECT");
        assert(request["data"]["payload"]["projectId"].as<int>() == 42 && request["data"]["payload"]["usageId"].as<int>() == 9);
        assert(expectsNoProject());
    }
    reply(R"("success":true,"usageId":12,"projectName":"Werkstattprojekt")");
    runningList({});
    clearStatus();

    // A number outside its limits, for both kinds of change: the form stays open and says what is allowed (ATT-1905).
    for (const auto &[scope, action] : {std::pair{"Ab jetzt", "project-switch"}, std::pair{"Ganze Sitzung", "project-reassign"}}) {
        openPicker();
        pick("Zweitprojekt", scope);
        const auto ofForm = R"("resourceId":1,"action":")" + std::string(action) + "\"";
        server.push("RESOURCE_USAGE_FORM_REQUEST",
                    "{\"requestId\":" + std::to_string(requestIdOf("SWITCH_SESSION_PROJECT")) + "," + ofForm +
                        R"(,"forms":[{"id":8,"name":"Wechselprotokoll","fieldCount":1}]})");
        pump();
        server.push("RESOURCE_USAGE_FORM_FIELDS", "{" + ofForm + R"(,"formId":8,"offset":0,"totalFieldCount":1,"fields":[{"id":9,"name":"Stunden","type":"number","isRequired":true,"value":"11"}]})");
        pump();
        click("Absenden");
        assert(server.last("RESOURCE_USAGE_FORM_SUBMIT_PAGE")["data"]["payload"]["action"].as<std::string>() == action);
        server.push("RESOURCE_USAGE_FORM_PAGE_RESULT", "{" + ofForm + R"(,"formId":8,"offset":0,"valid":false,"errors":[{"fieldId":9,"code":"INVALID_NUMBER","limits":{"max":"10"}}]})");
        pump();
        assert(lv_screen_active() == Display::formsScreen.getScreen());
        expectTexts({"Bitte eine Zahl bis 10 eingeben"});
        click("Abbrechen");
        runningList({});
        clearStatus();
    }

    // A refused switch says why on the button; the session keeps its project.
    openPicker();
    pick("Zweitprojekt");
    reply(R"("error":"METER_SWITCH_FAILED")");
    runningList({});
    pump();
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(label(lv_screen_active(), warned("Zähler nicht lesbar. Projekt unverändert.").c_str()));
    assert(currentProject("Werkstattprojekt"));
    display.capture(output, "project-switch-05-refused");
    pump(4500);

    // A resource that charges a switch like a new session can refuse it for the balance.
    openPicker();
    pick("Zweitprojekt");
    reply(R"("error":"INSUFFICIENT_BALANCE","sumUpEnabled":false)");
    runningList({});
    assert(label(lv_screen_active(), "Unzureichendes Guthaben"));
    clearStatus();
    assert(currentProject("Werkstattprojekt"));


    // A full page: "No project" and all projects of the page are visible without scrolling.
    const auto pageReply = [&](unsigned page, const char *search, unsigned total, const std::vector<std::string> &names) {
        const auto request = server.last("PROJECTS_OF_USER");
        std::string items;
        for (size_t i = 0; i < names.size(); ++i)
            items += std::string(i ? "," : "") + "{\"id\":" + std::to_string(50 + 10 * page + i) + ",\"name\":\"" + names[i] + "\"}";
        server.push("PROJECTS_OF_USER",
                    "{\"page\":" + std::to_string(page) + ",\"limit\":4,\"total\":" + std::to_string(total) +
                        ",\"search\":\"" + search + "\",\"hasMore\":" + (page * 4 < total ? "true" : "false") +
                        ",\"requestId\":" + std::to_string(request["data"]["payload"]["requestId"].as<uint32_t>()) +
                        ",\"projects\":[" + items + "]}");
        pump();
    };
    // Types into the picker's search field (it shows its placeholder or the active query) and confirms.
    const auto searchFor = [&](const char *fieldCaption, const char *query) {
        click(fieldCaption);
        std::function<lv_obj_t *(lv_obj_t *)> keyboardIn = [&](lv_obj_t *root) -> lv_obj_t * {
            if (lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) return nullptr;
            if (lv_obj_check_type(root, &lv_keyboard_class)) return root;
            for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
                if (auto *found = keyboardIn(lv_obj_get_child(root, i))) return found;
            return nullptr;
        };
        lv_obj_t *keyboard = keyboardIn(lv_screen_active());
        assert(keyboard);
        lv_textarea_set_text(lv_keyboard_get_textarea(keyboard), query);
        lv_obj_send_event(keyboard, LV_EVENT_READY, nullptr);
        pump();
    };
    const auto fullyVisible = [](const char *caption) {
        lv_obj_t *button = buttonOf(lv_screen_active(), caption);
        if (!button || !lv_obj_is_visible(button)) return false;
        const lv_area_t area = areaOf(button);
        for (auto *parent = lv_obj_get_parent(button); parent; parent = lv_obj_get_parent(parent))
            if (!LayoutCheck::inside(area, areaOf(parent))) return false;
        return true;
    };
    const std::vector<std::string> fullPage = {
        "Alpha", "Beta", "Ein Projekt mit einem sehr langen Namen, der nicht in eine Zeile passt", "Delta"};
    runningList({});
    click("Projekt wechseln");
    pageReply(1, "", 5, fullPage);
    assert(fullyVisible("Kein Projekt"));
    assert(fullyVisible("Alpha") && fullyVisible("Beta") && fullyVisible("Delta"));
    {
        // The list holds exactly the page, as before a start: nothing is left to scroll to.
        lv_obj_t *list = lv_obj_get_parent(buttonOf(lv_screen_active(), "Delta"));
        lv_obj_update_layout(list);
        assert(lv_obj_get_child_count(list) == fullPage.size() && lv_obj_get_scroll_bottom(list) <= 0);
    }
    display.capture(output, "project-switch-06-full-page");

    // "No project" is not an entry of one page: it stays on later pages and in search results.
    click("Weiter");
    pageReply(2, "", 5, {"Epsilon"});
    assert(fullyVisible("Kein Projekt") && fullyVisible("Epsilon"));

    // Reopening starts on the first page of all projects, whatever was viewed last.
    const auto reopen = [&] {
        click("Abbrechen");
        const auto requests = server.count("PROJECTS_OF_USER");
        click("Projekt wechseln");
        assert(server.count("PROJECTS_OF_USER") == requests + 1);
        const auto request = server.last("PROJECTS_OF_USER");
        assert(request["data"]["payload"]["page"].as<int>() == 1 && request["data"]["payload"]["search"].isNull());
        assert(!label(lv_screen_active(), "Epsilon"));
        pageReply(1, "", 5, fullPage);
    };
    reopen();
    assert(label(lv_screen_active(), "Seite 1 von 2") && fullyVisible("Alpha"));
    // The same for a search.
    searchFor("Projekte suchen", "eps");
    pageReply(1, "eps", 1, {"Epsilon"});
    assert(fullyVisible("Kein Projekt") && fullyVisible("Epsilon"));
    reopen();
    assert(label(lv_screen_active(), "Projekte suchen") && fullyVisible("Alpha"));
    click("Abbrechen");

    // A long project name ends in dots on one line, so a timed session still shows "End session" completely.
    const char *longName = "Ein Projekt mit einem sehr langen Namen für schmale Bildschirme ÄÖÜ";
    runningList({true, 42, longName, 9, true});
    {
        lv_obj_t *line = projectLine();
        lv_obj_update_layout(line);
        const auto *font = lv_obj_get_style_text_font(line, LV_PART_MAIN);
        assert(lv_obj_get_height(line) == lv_font_get_line_height(font));
        const std::string shownText = lv_label_get_text(line);
        assert(shownText.size() > 3 && shownText.compare(shownText.size() - 3, 3, "...") == 0);
    }
    // The project follows the automatic end, as the next tile; the stop button is below all of them.
    {
        const auto extend = areaOf(buttonOf(lv_screen_active(), "Verlängern")), project = areaOf(buttonOf(lv_screen_active(), "Projekt wechseln"));
        assert(extend.y1 == project.y1 && extend.x2 < project.x1);
        assert(project.y2 < areaOf(buttonOf(lv_screen_active(), "Sitzung beenden")).y1);
    }
    assert(fullyVisible("Sitzung beenden"));
    display.capture(output, "project-switch-07-long-name");
    // On the choice screen both subtitles stay inside their buttons, in either language and for the longest wordings.
    // Only a name that is too long ends in dots.
    {
        const auto shownWhole = [](const char *title) {
            lv_obj_t *button = buttonOf(lv_screen_active(), title);
            assert(button && lv_obj_get_child_count(button) == 2);
            lv_obj_t *effect = lv_obj_get_child(button, 1);
            assert(LayoutCheck::inside(areaOf(lv_obj_get_child(button, 0)), areaOf(button)));
            assert(LayoutCheck::inside(areaOf(effect), areaOf(button)));
            const std::string text = lv_label_get_text(effect);
            return text.size() < 3 || text.compare(text.size() - 3, 3, "...") != 0;
        };
        openPicker(); // restarts the sign-in countdown
        click("Abbrechen");
        for (const char *language : {"de", "en"}) {
            State::setUserLanguage(true, language);
            const bool german = std::string(language) == "de";
            for (const bool continuation : {false, true}) {
                for (const std::string &project : {std::string(), std::string("Werkstattprojekt"), std::string(longName)}) {
                    Display::projectChangeModeScreen.configure({.resourceName = "Laser", .currentProjectName = project,
                        .newProjectName = project, .continuation = continuation, .onChoose = nullptr, .onCancel = nullptr});
                    if (!Display::isActive(&Display::projectChangeModeScreen))
                        Display::transitionToScreen(&Display::projectChangeModeScreen);
                    pump();
                    const bool whole = shownWhole(german ? "Ganze Sitzung" : "Whole session");
                    const bool split = shownWhole(german ? "Ab jetzt" : "From now on");
                    assert(project == longName || (whole && split));
                    const std::string name = std::string("project-switch-11-choice-") + language +
                        (continuation ? "-continuation-" : "-") +
                        (project.empty() ? "none" : project == longName ? "long" : "named");
                    display.capture(output, name.c_str());
                }
            }
        }
        State::setUserLanguage(true, "de");
        Display::returnFromTransient();
        pump();
        assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    }

    // A short name after a long one is shown in full again.
    runningList({true, 43, "Zweitprojekt", 9, true});
    assert(currentProject("Zweitprojekt"));

    // The picker closes when its session is no longer offered for a switch, or is another one (it ended, or was
    // switched elsewhere). A refresh that changes neither leaves it open.
    const auto onDetails = [] { return lv_screen_active() == Display::resourceDetailsScreen.getScreen(); };
    const auto switchesBefore = server.count("SWITCH_SESSION_PROJECT");
    runningList({});
    openPicker();
    runningList({});
    assert(lv_screen_active() == Display::projectSelectScreen.getScreen());
    runningList({false});
    assert(onDetails());
    runningList({});
    openPicker();
    runningList({true, 43, "Zweitprojekt", 20});
    assert(onDetails() && currentProject("Zweitprojekt"));
    assert(server.count("SWITCH_SESSION_PROJECT") == switchesBefore);

    // The choice closes like the picker, also when its session was moved as a whole elsewhere: it would name the
    // project the session is no longer booked to.
    for (const Running &changed : {Running{false}, Running{true, 43, "Zweitprojekt", 20}, Running{true, 43, "Zweitprojekt", 9}}) {
        runningList({});
        openPicker();
        click("Zweitprojekt");
        runningList({});
        assert(label(lv_screen_active(), "Ganze Sitzung"));
        runningList(changed);
        assert(onDetails());
    }
    assert(server.count("SWITCH_SESSION_PROJECT") == switchesBefore);

    // So do the usage forms of a switch: the draft is cancelled, the switch is not sent again, and the card holder, who
    // may have typed answers already, is told why (ATT-1459).
    runningList({});
    openPicker();
    pick("Zweitprojekt");
    server.push("RESOURCE_USAGE_FORM_REQUEST",
                "{\"requestId\":" + std::to_string(requestIdOf("SWITCH_SESSION_PROJECT")) +
                    R"(,"resourceId":1,"action":"project-switch","forms":[{"id":8,"name":"Wechselprotokoll","fieldCount":1}]})");
    pump();
    assert(lv_screen_active() == Display::formsScreen.getScreen());
    runningList({});
    assert(lv_screen_active() == Display::formsScreen.getScreen());
    const auto cancels = server.count("RESOURCE_USAGE_FORM_CANCEL");
    runningList({true, 43, "Zweitprojekt", 21});
    assert(lv_screen_active() == Display::statusScreen.getScreen());
    assert(label(lv_screen_active(), "Projekt nicht gewechselt"));
    assert(label(lv_screen_active(), "Ihre Sitzung wurde inzwischen geändert."));
    assert(server.count("RESOURCE_USAGE_FORM_CANCEL") == cancels + 1);
    {
        const auto cancel = server.last("RESOURCE_USAGE_FORM_CANCEL");
        assert(std::string(cancel["data"]["payload"]["action"].as<const char *>()) == "project-switch");
    }
    assert(server.count("SWITCH_SESSION_PROJECT") == switchesBefore + 1);
    clearStatus();
    // The row requested after the cancel unblocks the details.
    runningList({true, 43, "Zweitprojekt", 21});
    assert(onDetails() && currentProject("Zweitprojekt"));

    // So do they when the session was moved as a whole elsewhere, to another project or to the one picked here. The
    // record stays the same, but sending the answers would override that change, or book the time so far to another
    // project than the choice named.
    for (const auto &[scope, action] : {std::pair{"Ganze Sitzung", "project-reassign"},
                                        std::pair{"Ab jetzt", "project-switch"}}) {
        for (const Running &movedTo : {Running{true, 44, "Drittprojekt", 9}, Running{true, 43, "Zweitprojekt", 9}}) {
            runningList({});
            openPicker();
            pick("Zweitprojekt", scope);
            server.push("RESOURCE_USAGE_FORM_REQUEST",
                        "{\"requestId\":" + std::to_string(requestIdOf("SWITCH_SESSION_PROJECT")) +
                            R"(,"resourceId":1,"action":")" + action +
                            R"(","forms":[{"id":8,"name":"Wechselprotokoll","fieldCount":1}]})");
            pump();
            runningList({});
            assert(lv_screen_active() == Display::formsScreen.getScreen());
            const auto sentBefore = server.count("SWITCH_SESSION_PROJECT");
            const auto cancelsBefore = server.count("RESOURCE_USAGE_FORM_CANCEL");
            runningList(movedTo);
            assert(label(lv_screen_active(), "Ihre Sitzung wurde inzwischen geändert."));
            assert(server.count("RESOURCE_USAGE_FORM_CANCEL") == cancelsBefore + 1);
            const auto cancel = server.last("RESOURCE_USAGE_FORM_CANCEL");
            assert(std::string(cancel["data"]["payload"]["action"].as<const char *>()) == action);
            assert(server.count("SWITCH_SESSION_PROJECT") == sentBefore);
            clearStatus();
            // The row requested after the cancel unblocks the details.
            runningList(movedTo);
            assert(onDetails() && currentProject(movedTo.projectName));
        }
    }
    // A whole move that overtakes the first request: its forms arrive for a session that changed meanwhile. They do
    // not open, so nobody types answers the server would refuse; the draft is cancelled and the reason shown.
    runningList({});
    openPicker();
    pick("Zweitprojekt", "Ganze Sitzung");
    runningList({true, 44, "Drittprojekt", 9});
    {
        const auto cancels = server.count("RESOURCE_USAGE_FORM_CANCEL");
        server.push("RESOURCE_USAGE_FORM_REQUEST",
                    "{\"requestId\":" + std::to_string(requestIdOf("SWITCH_SESSION_PROJECT")) +
                        R"(,"resourceId":1,"action":"project-reassign","forms":[{"id":7,"name":"Projektkorrektur","fieldCount":1}]})");
        pump();
        assert(lv_screen_active() == Display::statusScreen.getScreen());
        assert(label(lv_screen_active(), "Projekt nicht gewechselt"));
        assert(label(lv_screen_active(), "Ihre Sitzung wurde inzwischen geändert."));
        assert(server.count("RESOURCE_USAGE_FORM_CANCEL") == cancels + 1);
        assert(std::string(server.last("RESOURCE_USAGE_FORM_CANCEL")["data"]["payload"]["action"].as<const char *>()) ==
               "project-reassign");
    }
    clearStatus();
    runningList({true, 44, "Drittprojekt", 9});
    assert(onDetails() && currentProject("Drittprojekt"));

    // A switch already sent is left alone: the refreshed row may arrive before its answer.
    openPicker();
    pick("Werkstattprojekt");
    runningList({true, 42, "Werkstattprojekt", 22});
    reply(R"("success":true,"usageId":22,"projectName":"Werkstattprojekt")");
    runningList({true, 42, "Werkstattprojekt", 22});
    assert(label(lv_screen_active(), "Projekt gewechselt") && label(lv_screen_active(), "Werkstattprojekt"));
    clearStatus();
    assert(currentProject("Werkstattprojekt"));

    // The session ended just as the choice was made: the refusal has no button left to appear on and says why on a
    // screen of its own, whether the refreshed row arrives after the answer or before it.
    for (const bool rowFirst : {false, true}) {
        runningList({});
        openPicker();
        pick("Zweitprojekt");
        if (rowFirst) runningList(ended);
        reply(R"("error":"NoOwnActiveSessionError")");
        runningList(ended);
        assert(lv_screen_active() == Display::statusScreen.getScreen());
        assert(label(lv_screen_active(), "Projekt nicht gewechselt"));
        assert(label(lv_screen_active(), "Ihre Sitzung läuft nicht mehr."));
        // Not the text of a stop without an own session: nothing was to be ended here.
        assert(!label(lv_screen_active(), "Sie haben hier keine eigene Sitzung. Es wurde nichts beendet."));
        assert(!label(lv_screen_active(), "Code: NoOwnActiveSessionError"));
        display.capture(output, "project-switch-08-session-ended");
        clearStatus();
        assert(onDetails() && !showsText("Projekt wechseln"));
    }
    // Another refusal whose button goes before it could be read moves to the full-screen error, in both orders.
    for (const bool rowFirst : {false, true}) {
        runningList({});
        openPicker();
        pick("Zweitprojekt");
        if (rowFirst) runningList(ended);
        reply(R"("error":"METER_SWITCH_FAILED")");
        runningList(ended);
        assert(lv_screen_active() == Display::statusScreen.getScreen());
        assert(label(lv_screen_active(), "Zähler nicht lesbar. Projekt unverändert."));
        assert(label(lv_screen_active(), "Code: METER_SWITCH_FAILED"));
        click("Zurück");
        assert(onDetails());
    }
    // A switch made elsewhere continued the named record (the row now names the continuation): nothing to retry, so the
    // reason gets a screen of its own like a session that ended (ATT-1459).
    runningList({});
    openPicker();
    pick("Zweitprojekt", "Ab jetzt");
    reply(R"("error":"PROJECT_SWITCH_SESSION_CHANGED")");
    runningList({true, 43, "Zweitprojekt", 30});
    assert(lv_screen_active() == Display::statusScreen.getScreen());
    assert(label(lv_screen_active(), "Projekt nicht gewechselt"));
    assert(label(lv_screen_active(), "Ihre Sitzung wurde inzwischen geändert."));
    clearStatus();
    assert(onDetails() && currentProject("Zweitprojekt"));
    // Refusals the reader has no text of its own for show the general failure on the button, and the session keeps
    // running: a flow of either choice failed and the project stays as it was.
    struct Refusal {
        const char *code;
        Running rowAfter;
        const char *scope;
        const char *mode;
    };
    for (const auto &[code, rowAfter, scope, mode] :
         {Refusal{"FLOW_EXECUTION_ERROR", Running{}, "Ab jetzt", "split"},
          Refusal{"FLOW_EXECUTION_ERROR", Running{}, "Ganze Sitzung", "whole-session"}}) {
        runningList({});
        openPicker();
        pick("Zweitprojekt", scope);
        assert(std::string(server.last("SWITCH_SESSION_PROJECT")["data"]["payload"]["mode"].as<const char *>()) == mode);
        reply((std::string(R"("error":")") + code + R"(")").c_str());
        runningList(rowAfter);
        assert(onDetails());
        assert(label(lv_screen_active(), warned("Fehlgeschlagen – erneut tippen").c_str()));
        assert(currentProject(rowAfter.projectName));
        assert(!label(lv_screen_active(), "Projekt gewechselt"));
        pump(4500);
        assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Projekt wechseln")));
    }
    // Once the refreshed row kept the button, the reason was readable there: a later end just takes both away.
    runningList({});
    openPicker();
    pick("Zweitprojekt");
    reply(R"("error":"METER_SWITCH_FAILED")");
    runningList({});
    assert(label(lv_screen_active(), warned("Zähler nicht lesbar. Projekt unverändert.").c_str()));
    runningList(ended);
    assert(onDetails() && !label(lv_screen_active(), warned("Zähler nicht lesbar. Projekt unverändert.").c_str()));

    // The choice before a start does not take over what the switch picker was searching for.
    runningList({});
    openPicker();
    searchFor("Projekte suchen", "eps");
    pageReply(1, "eps", 1, {"Epsilon"});
    runningList(ended);
    assert(onDetails());
    {
        const auto requests = server.count("PROJECTS_OF_USER");
        click("Projekt");
        assert(server.count("PROJECTS_OF_USER") == requests + 1);
        const auto request = server.last("PROJECTS_OF_USER");
        assert(request["data"]["payload"]["page"].as<int>() == 1 && request["data"]["payload"]["search"].isNull());
        assert(label(lv_screen_active(), "Projekte suchen") && !label(lv_screen_active(), "Epsilon"));
        // Before a start "no project" is offered too; it is the choice now.
        assert(showsText("Kein Projekt") && disabled("Kein Projekt"));
    }
    // Its own search it keeps, as before.
    pageReply(1, "", 5, fullPage);
    searchFor("Projekte suchen", "alp");
    pageReply(1, "alp", 1, {"Alpha"});
    click("Abbrechen");
    {
        const auto requests = server.count("PROJECTS_OF_USER");
        click("Projekt");
        assert(server.count("PROJECTS_OF_USER") == requests);
        assert(label(lv_screen_active(), "alp") && label(lv_screen_active(), "Alpha"));
    }
    click("Abbrechen");
    click(LV_SYMBOL_LEFT);
}
