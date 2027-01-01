// Host test for plugin screens (ATT-1572): the parser against tests/ui-fixtures/screens and hostile input, the rules for
// taps and answers (ScreenFlow), and the geometry that finds the touched day or minute.
#include <ArduinoJson.h>

#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>

#include "ui_canvas_geometry.hpp"
#include "ui_screen_flow.hpp"
#include "ui_screen_geometry.hpp"
#include "ui_screen_record.hpp"

namespace fs = std::filesystem;
static int failures = 0;

#define CHECK(cond, msg)                                                    \
    do {                                                                    \
        if (!(cond)) { std::cerr << "FAIL: " << msg << "\n"; failures++; } \
    } while (0)

static ui::ScreenRecord screen;
static const char *const ID_A = "AAAAAAAAAAAAAAAAAAAAAA";
static const char *const ID_B = "BBBBBBBBBBBBBBBBBBBBBB";

static JsonDocument load(const fs::path &path)
{
    std::ifstream in(path);
    std::stringstream ss;
    ss << in.rdbuf();
    JsonDocument doc;
    CHECK(!deserializeJson(doc, ss.str(), DeserializationOption::NestingLimit(32)), path << " parses");
    return doc;
}

static ui::Verdict parse(const JsonDocument &doc)
{
    return ui::parseScreenOpen(doc.as<JsonObjectConst>(), measureJson(doc), screen);
}

static void runFixtures()
{
    int accepted = 0, rejected = 0;
    for (const auto &entry : fs::directory_iterator(UI_SCREEN_FIXTURE_DIR))
    {
        const JsonDocument doc = load(entry.path());
        const std::string name = doc["name"].as<std::string>(), verdict = doc["verdict"].as<std::string>();
        const JsonObjectConst payload = doc["payload"];
        static ui::SlotRecord slot;
        const bool isScreen = doc["kind"] == "screen";
        const ui::Verdict got = isScreen ? ui::parseScreenOpen(payload, measureJson(payload), screen)
                                         : ui::parseSlotUpdate(payload, measureJson(payload), slot);
        const bool accept = got == ui::Verdict::Accept;
        CHECK(verdict == (accept ? "accept" : std::string("reject:") + ui::verdictName(got)),
              name << ": expected " << verdict << " got " << ui::verdictName(got));
        if (isScreen) CHECK(screen.renderable == accept, name << ": renderable");
        (accept ? accepted : rejected)++;
    }
    CHECK(accepted >= 30 && rejected >= 35, "screen fixtures run (" << accepted << "/" << rejected << ")");
}

static void runFields()
{
    const fs::path dir = UI_SCREEN_FIXTURE_DIR;
    JsonDocument doc = load(dir / "suggestions-en.json");
    CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept, "suggestions parse");
    CHECK(std::string(screen.title()) == "Reserve Laser cutter" && !screen.backIsAction && screen.revision == 1 &&
              screen.resourceId == 1 && std::string(screen.owner) == "reservations",
          "screen fields");
    CHECK(screen.actionCount == 2 && screen.nodeCount() == screen.tree.nodeCount + 2, "actions are counted");
    const ui::Node &reserve = screen.actions[1];
    CHECK(std::string(screen.tree.buttonId(reserve)) == "reserve" && reserve.button.grow == 2 && !reserve.button.hasValue &&
              reserve.button.variant == ui::ButtonVariant::Primary && std::string(screen.tree.text(reserve)) == "Reserve 18:00",
          "action button");
    bool caption = false;
    for (int i = 0; i < screen.tree.nodeCount; i++)
        caption |= screen.tree.nodes[i].type == ui::NodeType::Button &&
                   std::string(screen.tree.caption(screen.tree.nodes[i])) == "Later today" && screen.tree.nodes[i].button.selected;
    CHECK(caption, "caption of the selected card");

    doc = load(dir / "time-change-en.json");
    CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept && screen.backIsAction, "time parses");
    const ui::TimelineSpec &t = screen.timeline;
    CHECK(screen.hasTimeline && !screen.hasCalendar && t.spanMinutes == 720 && t.cellCount == 48 && t.tickCount == 5 &&
              t.legendCount == 5 && t.selected.set && t.selected.from == 450 && t.previous.to == 420 &&
              t.drag == ui::TimelineDrag::Move,
          "timeline fields");
    {
        // Slides a newer server may know, and none at all, are taps only: the screen still shows.
        JsonVariant bar;
        for (JsonVariant node : doc["payload"]["body"]["c"].as<JsonArray>())
            if (node["t"] == "timeline") bar = node;
        bar["drag"] = "end";
        CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept &&
                  screen.timeline.drag == ui::TimelineDrag::End,
              "drag end");
        bar["drag"] = "resize";
        CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept &&
                  screen.timeline.drag == ui::TimelineDrag::None,
              "an unknown drag is taps only");
        bar["drag"] = 7;
        CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept &&
                  screen.timeline.drag == ui::TimelineDrag::None,
              "a drag that is no text is taps only");
        bar.remove("drag");
        CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept &&
                  screen.timeline.drag == ui::TimelineDrag::None,
              "no drag, taps only");
    }
    doc = load(dir / "calendar-six-weeks-en.json");
    CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept, "calendar parses");
    CHECK(screen.hasCalendar && screen.calendar.lead == 5 && screen.calendar.dayCount == 31 && screen.calendar.today == 1 &&
              screen.calendar.selected == 31 && std::string(screen.str(screen.calendar.weekdays[6])) == "Su",
          "calendar fields");

    // Too large as a whole, and attributes a newer server may send.
    CHECK(ui::parseScreenOpen(doc["payload"], ui::MAX_SCREEN_PAYLOAD_BYTES + 1, screen) == ui::Verdict::PayloadTooLarge &&
              !screen.renderable && std::strlen(screen.screenId) == 22 && screen.revision == 1,
          "an oversized screen keeps its id, so the server can be told");
    doc["payload"]["sparkle"] = true;
    doc["payload"]["body"]["c"][1]["glow"] = 3;
    CHECK(ui::parseScreenOpen(doc["payload"], 1000, screen) == ui::Verdict::Accept, "unknown attributes are ignored");
}

// Replaces every value of an accepted screen by values of other types: the parser may refuse, never read past its record.
static void mutate(const JsonDocument &base, JsonVariant at, int &runs)
{
    static const char *const HOSTILE[] = {"null", "true", "-1", "0", "4294967295", "1e300", "\"\"", "[]", "{}",
                                          "[[[[[[]]]]]]", "{\"t\":\"calendar\"}", "\"\\u0000\\uffff\\u20ac\""};
    const auto tryAll = [&](JsonVariant slot) {
        JsonDocument keep;
        keep.set(slot);
        for (const char *value : HOSTILE)
        {
            JsonDocument bad;
            deserializeJson(bad, value);
            slot.set(bad.as<JsonVariant>());
            parse(base);
            CHECK(screen.tree.nodeCount <= ui::MAX_NODES && screen.tree.poolUsed <= ui::POOL_BYTES &&
                      screen.actionCount <= ui::MAX_SCREEN_ACTIONS,
                  "hostile value stays in bounds");
            runs++;
        }
        slot.set(keep.as<JsonVariant>());
    };
    if (at.is<JsonObject>())
        for (JsonPair p : at.as<JsonObject>()) { mutate(base, p.value(), runs); tryAll(p.value()); }
    else if (at.is<JsonArray>())
        for (JsonVariant v : at.as<JsonArray>()) { mutate(base, v, runs); tryAll(v); }
}

static void runHostile()
{
    int runs = 0;
    for (const char *name : {"suggestions-en.json", "time-change-de.json", "calendar-today-en.json", "printer-heat-en.json"})
    {
        const JsonDocument fixture = load(fs::path(UI_SCREEN_FIXTURE_DIR) / name);
        JsonDocument doc;
        doc.set(fixture["payload"]);
        mutate(doc, doc.as<JsonVariant>(), runs);
        CHECK(parse(doc) == ui::Verdict::Accept, name << " is whole again");
    }
    CHECK(runs > 1000, "hostile values run");
    JsonDocument empty;
    CHECK(parse(empty) != ui::Verdict::Accept && screen.screenId[0] == '\0', "no payload");

    // The string pool: 30 texts of 160 two-byte characters do not fit.
    JsonDocument doc;
    deserializeJson(doc, R"({"screenId":"AAAAAAAAAAAAAAAAAAAAAA","revision":1,"resourceId":1,"owner":"p","serverNowMs":1,"title":"x"})");
    JsonArray c = doc["body"]["c"].to<JsonArray>();
    doc["body"]["t"] = "col";
    std::string umlauts;
    for (int i = 0; i < 160; i++) umlauts += "\xC3\xBC";
    for (int i = 0; i < 30; i++) { JsonObject o = c.add<JsonObject>(); o["t"] = "text"; o["text"] = umlauts; }
    CHECK(ui::parseScreenOpen(doc.as<JsonObjectConst>(), 100, screen) == ui::Verdict::PayloadTooLarge, "string pool is full");
}

static void runFlow()
{
    using Open = ui::ScreenFlow::Open;
    using Close = ui::ScreenFlow::Close;
    ui::ScreenFlow flow;
    CHECK(flow.onOpen(ID_A, 1) == Open::Unwanted && !flow.isOpen(), "nobody asked for a screen");
    CHECK(flow.beginTap(1000) == 1 && flow.isPending(), "the first tap is number 1");
    CHECK(flow.beginTap(1001) == 0 && flow.lastSeq() == 1, "never two taps in flight");
    CHECK(flow.onOpen(ID_A, 1) == Open::Show && flow.isOpen() && !flow.isPending(), "the answer opens and unlocks");
    CHECK(flow.onOpen(ID_A, 1) == Open::Ignore, "a repeated revision");
    CHECK(flow.beginTap(2000) == 2, "numbers go up");
    CHECK(flow.onOpen(ID_A, 1) == Open::Ignore && flow.isPending(), "an old revision does not unlock");
    CHECK(flow.onOpen(ID_A, 3) == Open::Replace && !flow.isPending() && flow.revision() == 3, "a new revision unlocks");
    CHECK(flow.onOpen(ID_A, 4) == Open::Replace && flow.revision() == 4, "the server may refresh an open screen");
    CHECK(flow.onOpen(ID_B, 1) == Open::Unwanted && !std::strcmp(flow.screenId(), ID_A), "another screen only after a tap");
    flow.beginTap(3000);
    CHECK(flow.onOpen(ID_B, 1) == Open::Show && !std::strcmp(flow.screenId(), ID_B), "a new id replaces the screen");
    CHECK(flow.onClose(ID_A) == Close::Ignore && flow.onClose(nullptr) == Close::Ignore && flow.isOpen(),
          "closing another screen changes nothing");
    CHECK(flow.onClose(ID_B) == Close::CloseScreen && !flow.isOpen(), "closing this one does");
    flow.beginTap(4000);
    CHECK(flow.onClose(nullptr) == Close::Unlock && !flow.isPending() && flow.onClose(nullptr) == Close::Ignore,
          "a button on the resource page is answered without a screen");

    // No answer: exactly at the limit, also when millis() wraps.
    flow.beginTap(0xFFFFFF00u);
    CHECK(!flow.answerOverdue(0xFFFFFF00u + 5999u) && flow.answerOverdue(0xFFFFFF00u + 6000u), "answer timeout");
    flow.closeLocally();
    CHECK(!flow.answerOverdue(0xFFFFFF00u + 9000u) && flow.onOpen(ID_A, 1) == Open::Unwanted, "a late answer is unwanted");
    flow.beginTap(1);
    flow.cancelTap();
    CHECK(!flow.isPending() && flow.beginTap(2) == 7, "a tap that was not sent uses up its number");
    flow.resetConnection();
    CHECK(!flow.isPending() && !flow.isOpen() && flow.beginTap(3) == 1, "a new connection counts from 1");
    CHECK(!std::strcmp(ui::dismissName(ui::ScreenDismiss::NoAnswer), "no-answer") &&
              !std::strcmp(ui::dismissName(ui::ScreenDismiss::SignedOut), "signed-out"),
          "reasons on the wire");
}

static void runCalendarGeometry()
{
    const std::string marks(31, 'm');
    for (int lead = 0; lead < 7; lead++)
        for (int days = 28; days <= 31; days++)
        {
            // Nav row (46) and a gap leave 320 px of the body.
            const ui::CalendarGeometry g(440, 320, lead, days);
            CHECK(g.rows >= 4 && g.rows <= 6 && g.rowHeight >= 40 && g.rowHeight <= 51, "row height " << g.rowHeight);
            CHECK(g.daysBottom() + ui::CalendarGeometry::LEGEND_GAP + ui::CalendarGeometry::LEGEND_LINE <= 320, "legend fits");
            int previousRight = -1, previousY = -1;
            for (int day = 1; day <= days; day++)
            {
                const ui::Box b = g.day(day);
                CHECK(b.x >= 0 && b.x + b.w <= 440 && b.y + b.h <= g.daysBottom(), "day inside");
                if (b.y == previousY) CHECK(b.x > previousRight, "days do not overlap");
                previousRight = b.x + b.w - 1;
                previousY = b.y;
                for (int x : {b.x, b.x + b.w / 2, b.x + b.w - 1})
                    for (int y : {b.y, b.y + b.h / 2, b.y + b.h - 1})
                        CHECK(g.hit(x, y) == day, "day " << day << " hit at " << x << "," << y << " = " << g.hit(x, y));
            }
            if (lead) CHECK(g.hit(5, ui::CalendarGeometry::HEADER_HEIGHT + 5) == 0, "before the 1st");
            CHECK(g.hit(5, 5) == 0 && g.hit(5, g.daysBottom() + 10) == 0 && g.hit(-1, 50) == 0 && g.hit(440, 50) == 0,
                  "outside the days");
        }
    const ui::CalendarGeometry g(440, 320, 0, 31);
    std::string some = marks;
    some[4] = '-';
    const ui::Box fifth = g.day(5);
    CHECK(ui::calendarHit(g, some.c_str(), fifth.x + 5, fifth.y + 5) == 0, "a day that cannot be chosen");
    CHECK(ui::calendarHit(g, marks.c_str(), fifth.x + 5, fifth.y + 5) == 5, "a day that can");
}

static void runTimelineGeometry()
{
    const ui::TimelineGeometry g{440, 720};
    CHECK(g.hit(0, 0) == 0 && g.hit(220, 20) == 360 && g.hit(439, 45) == 718, "minutes along the bar");
    CHECK(g.hit(-5, 20) == 0 && g.hit(444, 20) == 718, "a finger just past the ends");
    CHECK(g.hit(-9, 20) == -1 && g.hit(448, 20) == -1 && g.hit(10, 46) == -1 && g.hit(10, -1) == -1, "outside");
    CHECK(ui::TimelineGeometry::TOUCH_HEIGHT >= 46, "touch height");
    const ui::TimelineGeometry longest{440, ui::MAX_TIMELINE_MINUTES};
    for (int x = 0; x < 440; x++)
        CHECK(longest.hit(x, 10) >= 0 && longest.hit(x, 10) < ui::MAX_TIMELINE_MINUTES, "minute in range");
    int x[5], line[5];
    const int wide[] = {200, 200, 200, 50, 500};
    CHECK(ui::layoutLegend(wide, 5, 10, 440, false, x, line) == 3 && line[1] == 0 && x[1] == 210 && line[2] == 1 &&
              x[2] == 0 && line[3] == 1 && line[4] == 2,
          "legend wraps");
    CHECK(ui::layoutLegend(wide, 1, 10, 440, true, x, line) == 1 && x[0] == 120, "legend centred");
}

static void runTimelineSlide()
{
    using ui::TimelineDrag;
    const ui::TimelineGeometry g{440, 720};
    CHECK(!ui::TimelineGeometry::startsSlide(5, 0) && ui::TimelineGeometry::startsSlide(6, 0) &&
              ui::TimelineGeometry::startsSlide(-6, 2),
          "a slide starts after a few pixels sideways");
    CHECK(!ui::TimelineGeometry::startsSlide(8, 8) && !ui::TimelineGeometry::startsSlide(3, 20), "up or down is no slide");
    CHECK(g.slideMinute(0) == 0 && g.slideMinute(220) == 360 && g.slideMinute(440) == 720, "minutes along the bar");
    CHECK(g.slideMinute(-50) == 0 && g.slideMinute(900) == 720, "beside the bar counts as its ends");

    const ui::TimelineRange hour{true, 120, 180};
    ui::SlideBlock b = ui::slidePreview(TimelineDrag::Move, hour, 720, 400);
    CHECK(b.shown && b.from == 370 && b.to == 430, "move: the middle under the finger, the length kept");
    b = ui::slidePreview(TimelineDrag::Move, hour, 720, 10);
    CHECK(b.shown && b.from == 0 && b.to == 60, "move: stops at the start of the bar");
    b = ui::slidePreview(TimelineDrag::Move, hour, 720, 715);
    CHECK(b.shown && b.from == 660 && b.to == 720, "move: stops at the end of the bar");
    b = ui::slidePreview(TimelineDrag::Move, hour, 720, -40);
    CHECK(b.shown && b.from == 0 && b.to == 60, "move: a minute before the bar");
    b = ui::slidePreview(TimelineDrag::End, hour, 720, 300);
    CHECK(b.shown && b.from == 120 && b.to == 300, "end: the start stays, the end follows");
    b = ui::slidePreview(TimelineDrag::End, hour, 720, 60);
    CHECK(b.shown && b.from == 120 && b.to == 120, "end: never before the start");
    b = ui::slidePreview(TimelineDrag::End, hour, 720, 900);
    CHECK(b.shown && b.to == 720, "end: stops at the end of the bar");
    CHECK(!ui::slidePreview(TimelineDrag::Move, ui::TimelineRange{false, 0, 0}, 720, 300).shown,
          "nothing chosen: only the line under the finger");
    CHECK(!ui::slidePreview(TimelineDrag::None, hour, 720, 300).shown, "taps only: no block moves");
}

// The shapes of a drawn page, and the one under a finger.
static void runCanvas()
{
    const fs::path dir = UI_SCREEN_FIXTURE_DIR;
    const JsonDocument doc = load(dir / "printer-move-en.json");
    CHECK(ui::parseScreenOpen(doc["payload"], 3000, screen) == ui::Verdict::Accept && screen.canvas.count > 20, "drawn page parses");
    const ui::CanvasSpec &canvas = screen.canvas;
    const auto hit = [&](int x, int y) -> std::string {
        const int at = ui::shapeHit(canvas.shapes, canvas.count, x, y);
        return at < 0 ? "-" : std::string(screen.str(canvas.shapes[at].idOffset)) + " " + std::to_string(canvas.shapes[at].value);
    };
    // The pad is round its middle at 126, 148: Home, a ring of 1 mm, a ring of 10 mm.
    CHECK(hit(126, 148) == "home 0", "home in the middle: " << hit(126, 148));
    CHECK(hit(126 + 55, 148) == "mv-right 1" && hit(126 + 100, 148) == "mv-right 10", "right, across the start of the circle");
    CHECK(hit(126, 148 + 55) == "mv-front 1" && hit(126 - 100, 148) == "mv-left 10" && hit(126, 148 - 100) == "mv-back 10",
          "the other directions");
    CHECK(hit(126 + 89, 148 + 84) == "-" && hit(0, 30) == "-", "the corners beside the pad");
    CHECK(hit(126 + 100, 148 - 40) == "mv-right 10" && hit(126 + 100, 148 + 40) == "mv-right 10", "both sides of the start");

    CHECK(screen.tabs.count == 4 && screen.tabs.hasStatus && screen.tabs.hasHeaderButton, "frame of the page");
    const int tab = ui::shapeHit(screen.tabs.shapes, screen.tabs.shapeCount, 479, 69);
    CHECK(tab >= 0 && std::string(screen.str(screen.tabs.shapes[tab].idOffset)) == "tab-move", "the last tab reaches the edge");
    for (int x = 0; x < ui::TabBar::WIDTH; x++)
        CHECK(ui::shapeHit(screen.tabs.shapes, screen.tabs.shapeCount, x, 30) >= 0, "no gap between the tabs at " << x);

    ui::Shape shapes[2] = {};
    for (ui::Shape &shape : shapes) { shape.at[2] = shape.at[3] = 50; shape.tappable = true; }
    CHECK(ui::shapeHit(shapes, 2, 10, 10) == 1, "the topmost shape is meant");
    shapes[1].disabled = true;
    CHECK(ui::shapeHit(shapes, 2, 10, 10) == -1, "one that is switched off lets nothing through");
    shapes[1].tappable = false;
    CHECK(ui::shapeHit(shapes, 2, 10, 10) == 0 && ui::shapeHit(shapes, 2, 50, 10) == -1, "a plain shape lets a tap through");
}

int main()
{
    runFixtures();
    runFields();
    runHostile();
    runCanvas();
    runFlow();
    runCalendarGeometry();
    runTimelineGeometry();
    runTimelineSlide();
    if (failures) { std::cerr << failures << " failure(s)\n"; return 1; }
    std::cout << "ui-screen ok (ScreenRecord " << sizeof(ui::ScreenRecord) << " B, SlotRecord " << sizeof(ui::SlotRecord)
              << " B)\n";
    return 0;
}
