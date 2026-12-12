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
    void expectWholeText(lv_obj_t *obj, const std::string &name)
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
            expect(at.x1 >= 0 && at.x2 < SIZE && at.y1 >= 0 && at.y2 < 455, name + ": outside: " + text);
        }
        for (uint32_t i = 0; i < lv_obj_get_child_count(obj); i++) expectWholeText(lv_obj_get_child(obj, i), name);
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
        expectWholeText(screen.getScreen(), name);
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

    // The buttons on the resource page, without the page.
    void renderActions(const JsonDocument &doc, const std::string &name, const fs::path &output)
    {
        static ui::SlotRecord record;
        expect(ui::parseSlotUpdate(doc["payload"], measureJson(doc["payload"]), record) == ui::Verdict::Accept, name + ": parses");
        lv_obj_t *page = lv_obj_create(nullptr);
        DisplayTheme::applyScreen(page);
        lv_obj_t *area = lv_obj_create(page);
        lv_obj_remove_style_all(area);
        lv_obj_set_pos(area, 20, 20);
        lv_obj_set_size(area, 440, LV_SIZE_CONTENT);
        lv_screen_load(page);
        lv_obj_t *root = ui::buildActions(area, record, 0, false, [](lv_event_t *) {}, nullptr);
        expect(root != nullptr, name + ": shows");
        lv_obj_update_layout(page);
        expectWholeText(page, name);
        lv_obj_t *reserve = lv_obj_get_child(lv_obj_get_child(root, 0), 0);
        const auto fill = [reserve] { return lv_obj_get_style_bg_color(reserve, LV_PART_MAIN); };
        expect(!lv_color_eq(fill(), DisplayTheme::primary()), name + ": second to the host's own button");
        ui::setAutoButtons(area, true);
        expect(lv_color_eq(fill(), DisplayTheme::primary()), name + ": the main button of the page");
        lv_refr_now(nullptr);
        write(output, name);
        lv_screen_load(lv_obj_create(nullptr));
        lv_obj_delete(page);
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
    const fs::path output = argc > 1 ? argv[1] : "";
    unsigned screens = 0;
    for (const auto &entry : fs::directory_iterator(UI_SCREEN_FIXTURE_DIR))
    {
        std::ifstream in(entry.path());
        JsonDocument doc;
        expect(!deserializeJson(doc, in, DeserializationOption::NestingLimit(32)), entry.path().string() + " parses");
        if (doc["verdict"] != "accept") continue;
        const std::string name = doc["name"].as<std::string>();
        if (doc["kind"] == "screen") renderScreen(doc, name, output);
        else renderActions(doc, name, output);
        screens++;
    }
    expect(screens >= 30, "screens rendered");
    std::cout << "PASS " << screens << " plugin screens, " << checks << " checks\n";
    return 0;
}
catch (const std::exception &error)
{
    std::cerr << "FAIL: " << error.what() << "\n";
    return 1;
}
