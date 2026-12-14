#include "workflow.hpp"

void ReaderWorkflow::testSessionStart()
{
    const auto starts = server.count("START_RESOURCE_USAGE_SESSION");
    click("Start");
    assert(server.count("START_RESOURCE_USAGE_SESSION") == starts + 1);
    assert(server.last("START_RESOURCE_USAGE_SESSION")["data"]["payload"]["resourceId"].as<int>() == 1);
    assert(lv_screen_active() == Display::resourceListScreen.getScreen());
    click("Start"); click("Abmelden"); click("CNC Fräse");
    assert(server.count("START_RESOURCE_USAGE_SESSION") == starts + 1);
    // The passive top-edge gesture must not bypass the blocking action overlay.
    display.touch = {240, 10, true}; pump();
    display.touch = {240, 140, true}; pump();
    display.touch.pressed = false; pump();
    assert(!lv_obj_is_visible(requireLabel(lv_layer_top(), FirmwareI18n::messageText(FirmwareI18n::Message::Maintenance, State::getActiveLanguage()))));
    display.capture(output, "03-pending-start");
    server.push("START_RESOURCE_USAGE_SESSION", R"({"success":true})"); pump();
    assert(server.count("REQUEST_RESOURCE_LIST") > 0);
    assert(label(lv_screen_active(), "Status wird geladen"));
    // An unrelated broadcast must not release the status refresh guard.
    list(true, false, false);
    assert(label(lv_screen_active(), "Status wird geladen"));
    active = true; list();
    // The refresh confirms the start: a full-screen "usage started", then the list again.
    assert(lv_screen_active() == Display::statusScreen.getScreen() && label(lv_screen_active(), "Nutzung gestartet"));
    display.capture(output, "03b-usage-started");
    clearStatus();
    assert(label(lv_screen_active(), "Stop"));
    display.capture(output, "04-started-list");
    click("Lasercutter");
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(label(lv_screen_active(), "Alex"));
    // The description is not on the page; the name opens it, all of it, and Back returns.
    assert(!label(lv_screen_active(), longDescription.c_str()));
    click("Lasercutter");
    assert(lv_screen_active() == Display::manageTextScreen.getScreen());
    assert(label(lv_screen_active(), "Über diese Ressource") && label(lv_screen_active(), longDescription.c_str()));
    display.capture(output, "04b-description");
    click(LV_SYMBOL_LEFT);
    assert(lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(server.count("RESOURCE_USAGE_STATS") == 1);
}
