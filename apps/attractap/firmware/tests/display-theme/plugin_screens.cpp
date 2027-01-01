// Renders every plugin screen of tests/ui-fixtures/screens (ATT-1572) with the production parser and builder and checks
// that nothing is cut off. `plugin-screens-host <directory>` also writes each screen as 480 x 480 RGBA.
#include "display/screens/pluginScreen/pluginScreen.hpp"
#include "display/theme.hpp"
#include "display/ui/ui_screen_builder.hpp"
#include "display/ui/ui_screen_geometry.hpp"
#include "esp_timer.h"
#include "state/state.hpp"

#include <algorithm>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace fs = std::filesystem;

int64_t esp_timer_get_time() { return 1000000; }
std::string State::getActiveLanguage() { return "en"; }

namespace
{
    constexpr int SIZE = 480;
    std::vector<uint16_t> pixels(SIZE * SIZE);
    unsigned checks = 0;

    void expect(bool condition, const std::string &message)
    {
        checks++;
        if (!condition) throw std::runtime_error(message);
    }

    void flush(lv_display_t *display, const lv_area_t *area, uint8_t *data)
    {
        auto *source = reinterpret_cast<uint16_t *>(data);
        for (int y = area->y1; y <= area->y2; y++)
            for (int x = area->x1; x <= area->x2; x++) pixels[y * SIZE + x] = *source++;
        lv_display_flush_ready(display);
    }

    void expectPixel(int x, int y, lv_color_t color, const std::string &message)
    {
        expect(pixels[y * SIZE + x] == lv_color_to_u16(color), message);
    }

    void write(const fs::path &directory, const std::string &name)
    {
        if (directory.empty()) return;
        fs::create_directories(directory);
        std::ofstream file(directory / (name + ".rgba"), std::ios::binary);
        for (const uint16_t pixel : pixels)
        {
            const uint8_t r = (pixel >> 11) & 31, g = (pixel >> 5) & 63, b = pixel & 31;
            const uint8_t rgba[] = {uint8_t((r << 3) | (r >> 2)), uint8_t((g << 2) | (g >> 4)), uint8_t((b << 3) | (b >> 2)), 255};
            file.write(reinterpret_cast<const char *>(rgba), 4);
        }
    }

    // No label may end in dots, or stick out of the display, or be narrower than its longest word needs.
    void expectWholeText(lv_obj_t *obj, const std::string &name, int bottom)
    {
        if (lv_obj_check_type(obj, &lv_label_class))
        {
            const std::string text = lv_label_get_text(obj);
            expect(text.size() < 3 || text.substr(text.size() - 3) != "...", name + ": cut off: " + text);
            lv_point_t size;
            lv_text_get_size(&size, text.c_str(), lv_obj_get_style_text_font(obj, LV_PART_MAIN), 0, 0,
                             lv_obj_get_content_width(obj), LV_TEXT_FLAG_NONE);
            expect(size.y <= lv_obj_get_content_height(obj) && size.x <= lv_obj_get_content_width(obj), name + ": no room: " + text);
            lv_area_t at;
            lv_obj_get_coords(obj, &at);
            expect(at.x1 >= 0 && at.x2 < SIZE && at.y1 >= 0 && at.y2 < bottom, name + ": outside: " + text);
        }
        for (uint32_t i = 0; i < lv_obj_get_child_count(obj); i++) expectWholeText(lv_obj_get_child(obj, i), name, bottom);
    }

    // What the builder had to shorten ends in dots. A button may be just the dots.
    void expectWholeShapes(const ui::ScreenRecord &record, const ui::Shape *shapes, int count, const std::string &name)
    {
        for (int i = 0; i < count; i++)
        {
            if (!shapes[i].textLen) continue;
            const std::string text = record.str(shapes[i].textOffset);
            expect(text.size() <= 3 || text.substr(text.size() - 3) != "...", name + ": cut off: " + text);
        }
    }

    void expectCalendar(const PluginScreen &screen, const std::string &name)
    {
        const ui::CalendarSpec &c = screen.record()->calendar;
        lv_area_t at;
        lv_obj_get_coords(screen.calendar(), &at);
        const ui::CalendarGeometry g(lv_area_get_width(&at), lv_area_get_height(&at), c.lead, c.dayCount);
        expect(g.rowHeight >= 42 && g.rowHeight <= 51, name + ": row height " + std::to_string(g.rowHeight));
        expect(at.y1 + g.daysBottom() + ui::CalendarGeometry::LEGEND_GAP + ui::CalendarGeometry::LEGEND_LINE <= 455, name + ": legend");
        if (!c.selected) return;
        const ui::Box day = g.day(c.selected);
        expectPixel(at.x1 + day.x + 8, at.y1 + day.y + 8, DisplayTheme::primary(), name + ": chosen day is filled");
        if (c.today == c.selected)
            expectPixel(at.x1 + day.x + 1, at.y1 + day.y + day.h / 2, DisplayTheme::text(), name + ": ring of today on the chosen day");
    }

    // A finger for the slide tests, read by LVGL like the touch controller.
    lv_indev_t *finger = nullptr;
    lv_point_t fingerAt{0, 0};
    bool fingerDown = false;

    void readFinger(lv_indev_t *, lv_indev_data_t *data)
    {
        data->point = fingerAt;
        data->state = fingerDown ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
    }

    void touch(int x, int y, bool down)
    {
        fingerAt = {x, y};
        fingerDown = down;
        lv_indev_read(finger);
        // As the LVGL task does between two reads: what a tap built (the blocker) gets its place.
        lv_refr_now(nullptr);
    }

    // Scroll offsets of the bar and every parent: a slide must not move the page.
    int scrolled(lv_obj_t *obj)
    {
        int sum = 0;
        for (; obj; obj = lv_obj_get_parent(obj)) sum += std::abs(lv_obj_get_scroll_x(obj)) + std::abs(lv_obj_get_scroll_y(obj));
        return sum;
    }

    bool primaryAt(int x, int y)
    {
        lv_refr_now(nullptr);
        return pixels[y * SIZE + x] == lv_color_to_u16(DisplayTheme::primary());
    }

    ui::ScreenRecord *parsed(const JsonDocument &doc)
    {
        auto *record = ui::allocScreenRecord();
        expect(ui::parseScreenOpen(doc["payload"], measureJson(doc["payload"]), *record) == ui::Verdict::Accept, "parses");
        return record;
    }

    // A finger slides along the bar of a time screen: the chosen hour follows it, the page stays, and only letting
    // go sends one minute. A tap still sends its minute, a lost press or a new page sends nothing.
    void slideScreen(const JsonDocument &doc, const std::string &name, const fs::path &output)
    {
        PluginScreen screen;
        screen.init();
        lv_screen_load(screen.getScreen());
        screen.setSessionTimeoutTime(millis() + 28000);
        std::vector<int32_t> sent;
        bool answer = true;
        screen.setOnTap([&](const char *id, bool hasValue, int32_t value) {
            expect(std::string(id) == "bar" && hasValue, name + ": the bar sends a minute");
            sent.push_back(value);
            return answer;
        });
        const auto open = [&] {
            expect(screen.show(parsed(doc)), name + ": shows");
            screen.loop();
            lv_obj_update_layout(screen.getScreen());
            lv_refr_now(nullptr);
        };
        open();
        lv_area_t at;
        lv_obj_get_coords(screen.timeline(), &at);
        const ui::TimelineSpec &t = screen.record()->timeline;
        const ui::TimelineGeometry g{lv_area_get_width(&at), t.spanMinutes};
        expect(t.drag == ui::TimelineDrag::Move && t.selected.set, name + ": slides");
        const int y = at.y1 + 20, chosen = at.x1 + g.xAt((t.selected.from + t.selected.to) / 2);
        const int before = scrolled(screen.timeline());
        expect(primaryAt(chosen, y), name + ": the chosen hour before the slide");

        // Slide to the left, a little up and down on the way, past the start of the bar and back.
        touch(chosen, y, true);
        for (int x = chosen; x >= at.x1 + 100; x -= 15) touch(x, y + (x % 2 ? 6 : -6), true);
        touch(at.x1 - 30, y, true);
        expect(primaryAt(at.x1 + 4, y), name + ": stops at the start of the bar");
        touch(at.x1 + 100, y + 30, true);
        expect(sent.empty(), name + ": nothing is sent while sliding");
        expect(primaryAt(at.x1 + 100, y) && !primaryAt(chosen, y), name + ": the chosen hour follows the finger");
        expect(scrolled(screen.timeline()) == before, name + ": the page does not scroll");
        write(output, name + "-slide");
        // One pixel on, where the block does not move: letting go still sends the minute under the finger.
        int last = 101;
        while (last < 200 && g.xAt(g.slideMinute(last)) != g.xAt(g.slideMinute(last - 1))) last++;
        expect(last < 200 && g.slideMinute(last) != g.slideMinute(last - 1), name + ": a pixel where the block stays");
        touch(at.x1 + last - 1, y + 30, true);
        touch(at.x1 + last, y + 30, true);
        touch(at.x1 + last, y + 30, false);
        lv_refr_now(nullptr);
        expect(sent.size() == 1 && sent[0] == g.slideMinute(last), name + ": one minute when the finger lets go");
        expect(primaryAt(at.x1 + 100, y) && !primaryAt(chosen, y), name + ": the slid hour stays until the answer");

        // A tap, and a slide that is cancelled or outlived by a new page.
        answer = false;
        open();
        touch(at.x1 + 220, y, true);
        touch(at.x1 + 222, y, true);
        touch(at.x1 + 222, y, false);
        expect(sent.size() == 2 && sent[1] == g.hit(222, 20), name + ": a tap sends its minute");
        open();
        touch(chosen, y, true);
        touch(at.x1 + 100, y, true);
        touch(at.x1 + 100, y, false);
        expect(sent.size() == 3 && primaryAt(chosen, y) && !primaryAt(at.x1 + 100, y),
               name + ": a slide that does not count shows the chosen hour again");
        open();
        touch(chosen, y, true);
        touch(at.x1 + 100, y, true);
        lv_indev_wait_release(finger); // the press is lost: LVGL tells the bar when the finger lets go
        touch(at.x1 + 100, y, false);
        expect(sent.size() == 3 && primaryAt(chosen, y), name + ": a lost press sends nothing and shows the chosen hour");
        touch(chosen, y, true);
        touch(at.x1 + 100, y, true);
        open();
        touch(at.x1 + 100, y, false);
        expect(sent.size() == 3 && primaryAt(chosen, y), name + ": a new page ends the slide");
        // The answer to a slide is awaited: the next one sends nothing.
        answer = true;
        touch(chosen, y, true);
        touch(at.x1 + 100, y, true);
        touch(at.x1 + 100, y, false);
        touch(chosen, y, true);
        touch(at.x1 + 300, y, true);
        touch(at.x1 + 300, y, false);
        expect(sent.size() == 4, name + ": no slide while the answer is awaited, sent " + std::to_string(sent.size()));
        expect(primaryAt(at.x1 + 100, y) && !primaryAt(at.x1 + 300, y), name + ": the first slid hour stays");
        lv_screen_load(lv_obj_create(nullptr));
        screen.destroy();
    }

    // Taps on a drawn page: what is under the finger when it lets go, and nothing that is switched off.
    void tapPage(const JsonDocument &doc, const std::string &name)
    {
        PluginScreen screen;
        screen.init();
        lv_screen_load(screen.getScreen());
        screen.setSessionTimeoutTime(millis() + 28000);
        std::vector<std::string> sent;
        screen.setOnTap([&](const char *id, bool hasValue, int32_t value) {
            sent.push_back(std::string(id) + (hasValue ? " " + std::to_string(value) : ""));
            return false; // not sent: the page stays free for the next tap
        });
        expect(screen.show(parsed(doc)), name + ": shows");
        screen.loop();
        lv_obj_update_layout(screen.getScreen());
        lv_refr_now(nullptr);
        const auto tap = [&](int x, int y, const std::string &expected) {
            touch(x, y, true);
            touch(x, y, false);
            const std::string got = sent.empty() ? "" : sent.back();
            sent.clear();
            expect(got == expected, name + ": a tap at " + std::to_string(x) + "," + std::to_string(y) + " sends '" + got + "'");
        };
        constexpr int LEFT = ui::TabBar::BODY_LEFT, TOP = ui::TabBar::BODY_TOP;
        tap(LEFT + 45, TOP + 95, "edit 0");   // anywhere on the spool
        tap(LEFT + 76, TOP + 78, "edit 0");   // and on its pencil
        tap(LEFT + 45, TOP + 192, "load 0");
        tap(LEFT + 137, TOP + 192, "");       // "Loaded" is no button
        tap(LEFT + 228, TOP + 95, "");        // an empty slot
        tap(LEFT + 400, TOP + 310, "unload");
        tap(300, 445, "tab-heat");
        tap(380, 30, "light");
        // A finger that slides off takes its tap back.
        touch(LEFT + 45, TOP + 192, true);
        touch(LEFT + 200, TOP + 300, true);
        touch(LEFT + 200, TOP + 300, false);
        expect(sent.empty(), name + ": a finger that slid off sends nothing");
        // A refreshed page waits for the finger wherever it is, or the tap would be lost with the old page.
        const auto isNoticed = [&](int x, int y) {
            touch(x, y, true);
            const bool pressed = screen.isTouched();
            touch(x, y, false);
            return pressed && !screen.isTouched();
        };
        expect(isNoticed(LEFT + 45, TOP + 192), name + ": a finger on the page is noticed");
        expect(isNoticed(300, 445), name + ": a finger on a tab is noticed");
        expect(isNoticed(380, 30), name + ": a finger on the button in the header is noticed");
        expect(isNoticed(30, 30), name + ": a finger on Back is noticed");
        lv_screen_load(lv_obj_create(nullptr));
        screen.destroy();
    }

    void renderScreen(const JsonDocument &doc, const std::string &name, const fs::path &output)
    {
        PluginScreen screen;
        screen.init();
        lv_screen_load(screen.getScreen());
        screen.setSessionTimeoutTime(millis() + 28000);
        auto *record = ui::allocScreenRecord();
        expect(ui::parseScreenOpen(doc["payload"], measureJson(doc["payload"]), *record) == ui::Verdict::Accept, name + ": parses");
        expect(screen.show(record), name + ": shows");
        screen.loop();
        lv_obj_update_layout(screen.getScreen());
        lv_refr_now(nullptr);
        write(output, name);
        expectWholeText(screen.getScreen(), name, record->tabs.count ? SIZE : 455);
        expectWholeShapes(*record, record->canvas.shapes, record->canvas.count, name);
        expectWholeShapes(*record, record->tabs.shapes, record->tabs.shapeCount, name);
        if (screen.calendar()) expectCalendar(screen, name);
        if (screen.timeline())
        {
            lv_area_t at;
            lv_obj_get_coords(screen.timeline(), &at);
            const ui::TimelineRange &chosen = record->timeline.selected;
            const int x = at.x1 + (chosen.from + chosen.to) / 2 * 440 / record->timeline.spanMinutes;
            expectPixel(x, at.y1 + 20, DisplayTheme::primary(), name + ": chosen time is filled");
        }
        lv_screen_load(lv_obj_create(nullptr));
        screen.destroy();
    }
}

int main(int argc, char **argv)
try
{
    lv_init();
    lv_display_t *display = lv_display_create(SIZE, SIZE);
    static std::vector<uint16_t> buffer(SIZE * 60);
    lv_display_set_buffers(display, buffer.data(), nullptr, buffer.size() * 2, LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(display, flush);
    DisplayTheme::init(display);
    finger = lv_indev_create();
    lv_indev_set_type(finger, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(finger, readFinger);
    const fs::path output = argc > 1 ? argv[1] : "";
    unsigned screens = 0;
    for (const auto &entry : fs::directory_iterator(UI_SCREEN_FIXTURE_DIR))
    {
        std::ifstream in(entry.path());
        JsonDocument doc;
        expect(!deserializeJson(doc, in, DeserializationOption::NestingLimit(32)), entry.path().string() + " parses");
        if (doc["verdict"] != "accept") continue;
        const std::string name = doc["name"].as<std::string>();
        // The buttons on the resource page belong to that page: tests/display/resource-details.test.cpp in the simulator.
        if (doc["kind"] != "screen") continue;
        renderScreen(doc, name, output);
        if (name == "time-en" || name == "time-de") slideScreen(doc, name, output);
        if (name == "printer-filament-en") tapPage(doc, name);
        screens++;
    }
    expect(screens >= 28, "screens rendered");
    std::cout << "PASS " << screens << " plugin screens, " << checks << " checks\n";
    return 0;
}
catch (const std::exception &error)
{
    std::cerr << "FAIL: " << error.what() << "\n";
    return 1;
}
