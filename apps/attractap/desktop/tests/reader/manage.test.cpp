#include "manage-fixture.hpp"

// "Manage" on the resource details (ATT-1567): who gets the button, and its tiles.
void ReaderWorkflow::testManage()
{
    username = "alex"; displayName = "Alex Berger";
    ManageFixture machine(*this);
    machine.authenticate();
    machine.list(false);

    // Somebody who may manage nothing sees no trace of it.
    machine.manager = false;
    machine.openMachine();
    assert(!machine.visible(LV_SYMBOL_SETTINGS));
    display.capture(output, "manage-01-worker");

    // With the permission it shows, with the number of open reports, in every state of the machine.
    machine.manager = true; machine.openReports = 2;
    machine.list();
    assert(machine.visible(LV_SYMBOL_SETTINGS) && machine.visible("2"));
    display.capture(output, "manage-02-details");
    const auto place = areaOf(buttonOf(lv_screen_active(), LV_SYMBOL_SETTINGS));
    machine.otherUser = "Kim Sommer"; machine.list();
    assert(sameArea(place, areaOf(buttonOf(lv_screen_active(), LV_SYMBOL_SETTINGS))));
    machine.otherUser.clear();

    // Without the license only faults can be removed, and that has no tile.
    machine.licensed = false; machine.list();
    assert(!machine.visible(LV_SYMBOL_SETTINGS));
    machine.licensed = true; machine.list();

    click(LV_SYMBOL_SETTINGS);
    assert(Display::isActive(&Display::manageScreen));
    assert(machine.shows("Wartung starten") && machine.shows("Sperrt für andere") && machine.shows("Gemeldete Probleme"));
    assert(machine.shows("Neueste: vor 2 Std.") && machine.shows("Alex Berger"));
    display.capture(output, "manage-03-tiles");

    // The tiles follow the state while the screen is open.
    machine.maintenances = {{7, "Spindellager defekt", machine.at(13, 10), machine.at(16, 0)}};
    machine.openReports = 0;
    machine.list();
    assert(machine.shows("Wartung beenden") && machine.shows("Läuft seit 13:10") && machine.shows("Keine offen"));
    assert(!machine.visible("2"));
    display.capture(output, "manage-04-tiles-in-maintenance");

    click(LV_SYMBOL_LEFT);
    assert(Display::isActive(&Display::resourceDetailsScreen));
    click(LV_SYMBOL_SETTINGS);
    // A permission that goes away takes the screen and the button away.
    machine.manager = false; machine.list();
    assert(machine.shows("Nicht mehr möglich"));
    display.capture(output, "manage-05-no-longer-allowed");
    click("OK");
    assert(Display::isActive(&Display::resourceDetailsScreen) && !machine.visible(LV_SYMBOL_SETTINGS));
    machine.manager = true; machine.maintenances.clear(); machine.list();

    // Signing out on the screen ends on the signed-out list.
    click(LV_SYMBOL_SETTINGS);
    click("Abmelden");
    machine.list(false);
    assert(Display::isActive(&Display::resourceListScreen));
}
