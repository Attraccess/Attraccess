#include "render_harness.hpp"
#include "display/ui/ui_builder.hpp"
#include "src/misc/lv_text_private.h"
#include <algorithm>
#include <cstdlib>
#include <ctime>
#include <functional>
#include <string>
#include <vector>

void testUsageStatsExpiry(Renderer &renderer)
{
    ResourceDetailsScreen details;
    API::ResourceBrief resource{};
    resource.id = 1;
    resource.hasActiveUsage = true;
    resource.activeUsageId = 99;
    resource.activeStartEpoch = static_cast<uint32_t>(time(nullptr)) + 600; // "0:00 min" whenever this runs
    resource.isHealthy = true;
    resource.accessKnown = true;
    resource.hasIntroduction = true;
    std::strcpy(resource.name, "Lasercutter");
    std::strcpy(resource.activeUser, Fixtures::userName);
    details.setResourceAndUsageDetails(resource);
    details.setUserDetails({Fixtures::userName, false, true, false, false});
    details.init();
    ScreenGuard guard(details.getScreen(), &details);
    API::UsageStats stats{};
    stats.resourceId = 1;
    stats.usageId = 99;
    stats.meters = {{"Energy (kWh)", "0.125", 30, "0,30 EUR"}, {"Heartbeats", "3", 0, "0,00 EUR"}};
    stats.operatingDurationMs = 60000;
    stats.isOperating = 1;
    const auto receivedAt = Fixtures::nowMs;
    details.setUsageStats(stats);
    Fixtures::nowMs = receivedAt + 24400;
    details.loop();
    // The card has the first meter; the page behind the tile has all of them.
    const auto first = [&](bool &fresh) { return details.sessionConsumption(fresh); };
    bool fresh = false;
    expect(first(fresh) && fresh && first(fresh)->meters.size() == 2, "The page behind the tile gets every meter");
    requireObject(guard.root, &lv_label_class, "0,125 kWh · läuft");
    requireObject(guard.root, &lv_label_class, "Verbrauch");
    renderer.capture("usage-stats-meters");
    Fixtures::activeLanguage = "en";
    FirmwareI18n::refreshTree(guard.root, "en");
    Fixtures::nowMs = receivedAt + 24999; // the page redraws twice a second; the decimal separator follows then
    details.loop();
    requireObject(guard.root, &lv_label_class, "0.125 kWh · running");
    requireObject(guard.root, &lv_label_class, "Consumption");
    renderer.capture("usage-stats-meters-english");
    Fixtures::activeLanguage = "de";
    FirmwareI18n::refreshTree(guard.root, "de");
    Fixtures::nowMs = receivedAt + 25500;
    details.loop();
    expect(first(fresh) && !fresh, "The figures are known to be old");
    expect(!findObject(guard.root, &lv_label_class, "0,125 kWh · läuft"), "Expired consumption is unavailable, not the last value");
    expect(!findObject(guard.root, &lv_label_class, "Heartbeats: 0 · läuft"), "... nor zero");
    renderer.capture("usage-stats-expired");
    stats.meters = {{"Heartbeats", "0", 0, "0,00 EUR"}};
    stats.isOperating = 0;
    details.setUsageStats(stats);
    requireObject(guard.root, &lv_label_class, "Heartbeats: 0 · Leerlauf");
    renderer.capture("usage-stats-recovered");
}

void testIntroducerDetails(Renderer &renderer)
{
    ResourceDetailsScreen details;
    API::ResourceBrief resource{};
    std::strcpy(resource.name, "Lathe");
    resource.isHealthy = true;
    resource.accessKnown = true;
    for (int i = 1; i <= 30; ++i) resource.introducers.push_back("Tutor " + std::to_string(i));
    details.setResourceAndUsageDetails(resource);
    details.setUserDetails({"Learner", false, false, false, false});
    details.init();
    ScreenGuard guard(details.getScreen(), &details);
    for (bool occupied : {false, true}) {
        resource.hasActiveUsage = occupied;
        std::strcpy(resource.activeUser, "Someone else");
        details.setResourceAndUsageDetails(resource);
        settle();
        requireObject(guard.root, &lv_label_class, "Einweisung fehlt");
        const auto introducers = [&] {
            std::string found;
            const std::function<void(lv_obj_t *)> visit = [&](lv_obj_t *object) {
                if (lv_obj_check_type(object, &lv_label_class) && !std::string(lv_label_get_text(object)).rfind("Einweiser: ", 0)) found = lv_label_get_text(object);
                for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) visit(lv_obj_get_child(object, i));
            };
            visit(guard.root);
            return found;
        };
        // As many names as fit in the line, then how many more there are.
        const std::string line = introducers();
        const size_t more = line.rfind(" +");
        expect(line.rfind("Einweiser: Tutor 1, Tutor 2", 0) == 0 && more != std::string::npos, "The card names introducers: " + line);
        expect(std::count(line.begin(), line.end(), ',') + 1 + std::stoi(line.substr(more + 2)) == 30, "Nobody is left out of the count: " + line);
        auto *label = requireObject(guard.root, &lv_label_class, line.c_str());
        expect(lv_obj_get_height(label) == lv_font_get_line_height(lv_obj_get_style_text_font(label, LV_PART_MAIN)), "One line");
        renderer.capture(occupied ? "introducers-occupied-top" : "introducers-available-top");
        details.showActionProgress(FirmwareI18n::Message::PleaseWait);
        settle();
        auto *overlay = lv_obj_get_child(guard.root, -1);
        const auto expectOverlayCoverage = [&] {
            lv_area_t area;
            lv_obj_get_coords(overlay, &area);
            expect(area.x1 == 0 && area.y1 == 0 && area.x2 == 479 && area.y2 == 479,
                   "Pending action covers the viewport even when details are scrolled");
            expect(lv_obj_has_flag(overlay, LV_OBJ_FLAG_CLICKABLE), "Pending overlay intercepts input");
        };
        expectOverlayCoverage();
        renderer.capture(occupied ? "introducers-occupied-pending" : "introducers-available-pending");
        lv_obj_scroll_to_y(guard.root, 0, LV_ANIM_OFF);
        settle();
        expectOverlayCoverage();
        details.hideActionProgress();
        expect(lv_obj_has_flag(overlay, LV_OBJ_FLAG_HIDDEN), "Completed action hides its overlay");
    }
    resource.introducers = {"Updated tutor"};
    details.setResourceAndUsageDetails(resource);
    settle();
    requireObject(guard.root, &lv_label_class, "Einweiser: Updated tutor");
}

namespace
{
bool shownOnScreen(lv_obj_t *object)
{
    for (; object; object = lv_obj_get_parent(object))
        if (lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN)) return false;
    return true;
}

bool offers(lv_obj_t *root, const char *button)
{
    auto *label = findObject(root, &lv_label_class, button);
    return label && shownOnScreen(label);
}

// Width of the button holding `label`, as a percentage of its row (the door controls).
int doorButtonWidthPercent(lv_obj_t *root, const char *label)
{
    lv_obj_update_layout(root);
    auto *button = lv_obj_get_parent(requireObject(root, &lv_label_class, label));
    return lv_obj_get_width(button) * 100 / lv_obj_get_content_width(lv_obj_get_parent(button));
}

void expectDoorButtonWidths(lv_obj_t *root, int lockAndUnlock, const char *context)
{
    const std::string message = std::string(context) + ": lock and unlock width";
    for (const char *label : {"Abschließen", "Aufschließen"})
        expect(std::abs(doorButtonWidthPercent(root, label) - lockAndUnlock) <= 1, message.c_str());
}

// A door resource as the reader gets it from the resource list.
API::ResourceBrief doorResource(bool accessOnly, bool separateUnlockAndUnlatch)
{
    API::ResourceBrief door{};
    door.id = 7;
    door.type = 1;
    door.accessOnly = accessOnly;
    door.separateUnlockAndUnlatch = separateUnlockAndUnlatch;
    door.isHealthy = true;
    door.accessKnown = true;
    door.hasIntroduction = true;
    std::strcpy(door.name, "Workshop entrance");
    return door;
}
}

// An access-only door offers one Open button (an unlock on the wire); switching to a regular door brings back Lock
// and Unlock.
void testAccessOnlyDoorDetails(Renderer &renderer)
{
    ResourceDetailsScreen details;
    ResourceDetailsScreen::ButtonClickEventData clicked{};
    details.setButtonClickCallback([&](ResourceDetailsScreen::ButtonClickEventData event) { clicked = event; });
    API::ResourceBrief door = doorResource(true, false);
    details.setResourceAndUsageDetails(door);
    details.setUserDetails({Fixtures::userName, false, true, false, false});
    details.init();
    ScreenGuard guard(details.getScreen(), &details);
    settle();
    auto *open = requireObject(guard.root, &lv_label_class, "Öffnen");
    expect(shownOnScreen(open), "Access-only door shows Open");
    expect(!offers(guard.root, "Abschließen"), "Access-only door hides Lock");
    expect(!offers(guard.root, "Falle öffnen"), "Access-only door hides Unlatch");
    expect(!findObject(guard.root, &lv_label_class, "Aufschließen"), "Access-only door shows no Unlock");
    renderer.capture("access-only-door");
    FirmwareI18n::refreshTree(guard.root, "en");
    requireObject(guard.root, &lv_label_class, "Open");
    FirmwareI18n::refreshTree(guard.root, "de");
    lv_obj_send_event(lv_obj_get_parent(open), LV_EVENT_CLICKED, nullptr);
    expect(clicked.buttonClickType == ResourceDetailsScreen::BUTTON_CLICK_TYPE_UNLOCK_DOOR, "Open sends the unlock action");
    details.hideActionProgress();

    door.accessOnly = false;
    details.setResourceAndUsageDetails(door);
    settle();
    expect(offers(guard.root, "Aufschließen"), "Regular door shows Unlock");
    expect(offers(guard.root, "Abschließen"), "Regular door shows Lock");
    expect(!findObject(guard.root, &lv_label_class, "Öffnen"), "Regular door shows no Open");
    expectDoorButtonWidths(guard.root, 48, "Access-only switched to a regular door");
}

// ATT-1272: a regular door shows Unlatch only with a separate unlatch. Lock and Unlock fill the row without it. The
// same screen is reused across resources, so every update sets visibility and width in both directions.
void testDoorUnlatchVisibility(Renderer &renderer)
{
    ResourceDetailsScreen details;
    details.setButtonClickCallback([](ResourceDetailsScreen::ButtonClickEventData) {});
    API::ResourceBrief door = doorResource(false, false);
    details.setResourceAndUsageDetails(door);
    details.setUserDetails({Fixtures::userName, false, true, false, false});
    details.init();
    ScreenGuard guard(details.getScreen(), &details);
    const auto update = [&](bool accessOnly, bool separateUnlockAndUnlatch) {
        door.accessOnly = accessOnly;
        door.separateUnlockAndUnlatch = separateUnlockAndUnlatch;
        details.setResourceAndUsageDetails(door);
        settle();
    };
    const auto unlatchShown = [&] { return offers(guard.root, "Falle öffnen"); };
    settle();
    expect(offers(guard.root, "Aufschließen"), "Door without separate unlatch shows Unlock");
    expect(offers(guard.root, "Abschließen"), "Door without separate unlatch shows Lock");
    expect(!unlatchShown(), "Door without separate unlatch hides Unlatch");
    expectDoorButtonWidths(guard.root, 48, "Door without separate unlatch");
    renderer.capture("door-without-unlatch");

    update(false, true);
    expect(offers(guard.root, "Aufschließen"), "Separate-unlatch door shows Unlock");
    expect(offers(guard.root, "Abschließen"), "Separate-unlatch door shows Lock");
    expect(unlatchShown(), "Separate-unlatch door shows Unlatch");
    expectDoorButtonWidths(guard.root, 31, "Separate-unlatch door");
    expect(std::abs(doorButtonWidthPercent(guard.root, "Falle öffnen") - 31) <= 1, "Unlatch is as wide as the others");
    renderer.capture("door-with-unlatch");

    update(false, false);
    expect(!unlatchShown(), "Unlatch is hidden again after switching back");
    expect(offers(guard.root, "Abschließen"), "Lock stays shown after switching back");
    expectDoorButtonWidths(guard.root, 48, "Switched back to no separate unlatch");

    update(false, true);
    expectDoorButtonWidths(guard.root, 31, "Switched to separate unlatch again");

    // A machine in between hides the door controls; the next door still gets its own buttons.
    door.type = 0;
    details.setResourceAndUsageDetails(door);
    settle();
    expect(!offers(guard.root, "Abschließen"), "A machine shows no door buttons");
    door.type = 1;
    update(false, false);
    expect(!unlatchShown(), "Door after a machine hides Unlatch");
    expectDoorButtonWidths(guard.root, 48, "Door without separate unlatch after a machine");

    update(true, true);
    expect(!unlatchShown(), "Access-only door hides Unlatch even with separate unlatch");
    expect(doorButtonWidthPercent(guard.root, "Öffnen") >= 99, "Access-only Open fills the row");

    // A failed unlatch that returns after a refresh hid the button has nowhere to show its error.
    update(false, true);
    lv_obj_send_event(lv_obj_get_parent(requireObject(guard.root, &lv_label_class, "Falle öffnen")), LV_EVENT_CLICKED, nullptr);
    update(false, false);
    expect(!details.showActionError(FirmwareI18n::Message::ActionFailedTapToRetry), "A hidden Unlatch shows no error");
    lv_obj_send_event(lv_obj_get_parent(requireObject(guard.root, &lv_label_class, "Aufschließen")), LV_EVENT_CLICKED, nullptr);
    expect(details.showActionError(FirmwareI18n::Message::ActionFailedTapToRetry), "A shown Unlock still shows its error");
}

// ATT-1188: the reservations plugin splits a clause with a long holder name (16 characters) between the name and
// its times. Built by the production UI builder at the details content width, every clause stays on one line, so
// no time or half of a range is left alone; the session lines also leave room for the countdown beside them.
namespace
{
    struct TreeBuilder
    {
        ui::SlotRecord rec{};

        uint8_t add(ui::NodeType type, uint8_t parent, const char *text = nullptr)
        {
            auto &node = rec.nodes[rec.nodeCount];
            node.type = type;
            node.parent = parent;
            if (text) {
                node.textOffset = rec.poolUsed;
                node.textLen = static_cast<uint16_t>(std::strlen(text));
                std::strcpy(rec.pool + rec.poolUsed, text);
                rec.poolUsed = static_cast<uint16_t>(rec.poolUsed + node.textLen + 1);
            }
            return rec.nodeCount++;
        }
    };

    void expectOneLinePerClause(const std::string &name, ui::SlotId slot, const std::vector<const char *> &clauses)
    {
        TreeBuilder tree;
        tree.rec.slot = slot;
        const bool session = slot == ui::SlotId::DetailsSession;
        uint8_t parent = ui::NO_PARENT;
        if (session) parent = tree.add(ui::NodeType::Row, ui::NO_PARENT);
        const uint8_t col = tree.add(ui::NodeType::Col, parent);
        tree.rec.nodes[col].fill = true;
        for (const char *clause : clauses) {
            const uint8_t text = tree.add(ui::NodeType::Text, col, clause);
            tree.rec.nodes[text].style = session ? ui::TextStyle::Small : ui::TextStyle::Body;
            tree.rec.nodes[text].fill = session;
        }
        if (session) tree.rec.nodes[tree.add(ui::NodeType::Countdown, parent)].toMs = 59 * 60 * 1000;

        // The details screen content: 480 px less its 20 px padding on each side.
        lv_obj_t *screen = lv_obj_create(nullptr);
        ScreenGuard guard(screen);
        lv_obj_t *content = lv_obj_create(screen);
        lv_obj_remove_style_all(content);
        lv_obj_set_size(content, Renderer::width - 40, LV_SIZE_CONTENT);
        expect(ui::buildRecord(content, tree.rec, 0, true) != nullptr, name + ": builds");
        lv_obj_update_layout(screen);

        lv_area_t countdown{};
        if (session) {
            lv_obj_t *label = findObject(screen, &lv_label_class, "59:00");
            expect(label != nullptr, name + ": countdown label");
            if (label) lv_obj_get_coords(label, &countdown);
        }
        const lv_font_t *font = session ? &attractap_font_montserrat_latin1_14 : &attractap_font_montserrat_latin1_18;
        for (const char *clause : clauses) {
            lv_obj_t *label = requireObject(screen, &lv_label_class, clause);
            expect(lv_obj_get_height(label) == lv_font_get_line_height(font),
                   name + ": one line for '" + clause + "'");
            lv_area_t area;
            lv_obj_get_coords(label, &area);
            if (session) expect(area.x2 < countdown.x1, name + ": '" + clause + "' stays left of the countdown");
        }
    }
}

void testReaderUiClauseLines()
{
    // The plugin's longest forms: a 16-character name and weekday times on both ends of a range.
    expectOneLinePerClause("body/idle-de", ui::SlotId::DetailsBody,
                           {"Frei bis Di 13:55,", "dann reserviert von Wolfgang Mohrman", "bis Di 14:25"});
    expectOneLinePerClause("body/idle-en", ui::SlotId::DetailsBody,
                           {"Free until Tue 13:55,", "then reserved by Wolfgang Mohrman", "until Tue 14:25"});
    expectOneLinePerClause("body/running-de", ui::SlotId::DetailsBody,
                           {"Reserviert von Wolfgang Mohrman", "Mo 13:55-Di 14:25", "(Check-in bis Mo 14:10)"});
    expectOneLinePerClause("body/running-en", ui::SlotId::DetailsBody,
                           {"Reserved by Wolfgang Mohrman", "Tue 13:55-Wed 14:25", "(check in by Tue 14:10)"});
    // Up to 42 characters stay one clause (READER_LINE_CHARS in the plugin's texts.ts).
    expectOneLinePerClause("body/short-name-de", ui::SlotId::DetailsBody,
                           {"Frei bis 13:55,", "dann reserviert von Anna Mueller bis 14:25"});
    expectOneLinePerClause("session/long-name-de", ui::SlotId::DetailsSession,
                           {"Reserviert von Wolfgang Mohrman", "Mo 13:55-Di 14:25"});
    expectOneLinePerClause("session/short-name-de", ui::SlotId::DetailsSession,
                           {"Reserviert von Anna Mueller Mo 13:55-14:25"});

    // Nothing breaks after ':', ')' or ',' alone (times, decimals); names still wrap at hyphens, dots and underscores.
    for (const char c : {':', ')', ','})
        expect(!lv_text_is_break_char(c), std::string("'") + c + "' is not a break character");
    for (const char c : {' ', '-', '.', '_'})
        expect(lv_text_is_break_char(c), std::string("'") + c + "' is a break character");
}
