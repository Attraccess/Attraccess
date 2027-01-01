// LVGL pool use of plugin screens (ATT-1572) with the production builder and the 128 KiB pool of the readers: opening
// and closing must not leak, and the largest pages must leave room. The host is 64-bit, so the reader needs less.
#include "display/screens/pluginScreen/pluginScreen.hpp"
#include "display/theme.hpp"
#include "display/ui/ui_builder.hpp"
#include "display/ui/ui_screen_builder.hpp"
#include "esp_timer.h"
#include "state/state.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>
#include <vector>

int64_t esp_timer_get_time() { return 1000000; }
std::string State::getActiveLanguage() { return "en"; }
extern "C" void *heap_caps_malloc(size_t size, uint32_t) { return std::malloc(size); }

namespace
{
    constexpr int ROUNDS = 50;

    size_t poolFree()
    {
        lv_mem_monitor_t monitor;
        lv_mem_monitor(&monitor);
        return monitor.free_size;
    }

    void flush(lv_display_t *display, const lv_area_t *, uint8_t *) { lv_display_flush_ready(display); }

    [[noreturn]] void fail(const std::string &message)
    {
        std::fprintf(stderr, "FAIL: %s\n", message.c_str());
        std::exit(1);
    }

    ui::ScreenRecord *load(const std::string &name)
    {
        std::ifstream in(std::string(UI_SCREEN_FIXTURE_DIR) + "/" + name + ".json");
        JsonDocument doc;
        ui::ScreenRecord *record = ui::allocScreenRecord();
        if (deserializeJson(doc, in, DeserializationOption::NestingLimit(32)) || !record ||
            ui::parseScreenOpen(doc["payload"], measureJson(doc["payload"]), *record) != ui::Verdict::Accept)
            fail(name + " does not parse");
        return record;
    }

    // Opens `name` as a page of its own and closes it. Returns what it took from the pool.
    size_t openAndClose(const std::string &name, size_t &lowest)
    {
        const size_t before = poolFree();
        PluginScreen screen;
        screen.init();
        lv_obj_t *home = lv_screen_active();
        lv_screen_load(screen.getScreen());
        ui::ScreenRecord *record = load(name);
        const size_t header = poolFree();
        const uint32_t estimate = ui::screenPoolCost(*record);
        if (!screen.show(record)) fail(name + " does not fit");
        lv_refr_now(nullptr);
        const size_t after = poolFree();
        if (header - after > estimate)
            fail(name + " takes " + std::to_string(header - after) + " B, estimated " + std::to_string(estimate));
        lowest = std::min(lowest, after);
        lv_screen_load(home);
        screen.destroy();
        return before - after;
    }

    void replaceInPlace(const std::vector<std::string> &names)
    {
        PluginScreen screen;
        screen.init();
        lv_obj_t *home = lv_screen_active();
        lv_screen_load(screen.getScreen());
        size_t settled = 0;
        for (int round = 0; round < ROUNDS; round++)
        {
            for (const std::string &name : names)
            {
                if (!screen.show(load(name))) fail(name + " does not replace");
                lv_refr_now(nullptr);
            }
            if (round == 1) settled = poolFree();
        }
        if (poolFree() + 512 < settled) fail("replacing a page leaks");
        lv_screen_load(home);
        screen.destroy();
    }

    lv_point_t fingerAt{0, 0};
    bool fingerDown = false;

    void readFinger(lv_indev_t *, lv_indev_data_t *data)
    {
        data->point = fingerAt;
        data->state = fingerDown ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
    }

    // Sliding along the day bar draws the preview without objects of its own: many slides take nothing from the pool.
    void slideWithoutGrowth()
    {
        lv_indev_t *finger = lv_indev_create();
        lv_indev_set_type(finger, LV_INDEV_TYPE_POINTER);
        lv_indev_set_read_cb(finger, readFinger);
        const auto touch = [&](int x, int y, bool down) {
            fingerAt = {x, y};
            fingerDown = down;
            lv_indev_read(finger);
            lv_refr_now(nullptr);
        };
        PluginScreen screen;
        screen.init();
        lv_obj_t *home = lv_screen_active();
        lv_screen_load(screen.getScreen());
        int sent = 0;
        // Not sent, so the page takes the next slide too.
        screen.setOnTap([&](const char *, bool, int32_t) {
            sent++;
            return false;
        });
        if (!screen.show(load("time-de"))) fail("time-de does not show");
        lv_obj_update_layout(screen.getScreen());
        lv_area_t at;
        lv_obj_get_coords(screen.timeline(), &at);
        const int y = at.y1 + 20;
        size_t settled = 0;
        for (int round = 0; round < ROUNDS; round++)
        {
            touch(at.x1 + 380, y, true);
            for (int x = 380; x >= 0; x -= 20) touch(at.x1 + x, y, true);
            touch(at.x1 - 40, y, false);
            if (round == 1) settled = poolFree();
        }
        if (sent != ROUNDS) fail("a slide sends once: " + std::to_string(sent) + " for " + std::to_string(ROUNDS));
        if (poolFree() + 256 < settled) fail("sliding leaks: " + std::to_string(settled) + " -> " + std::to_string(poolFree()));
        lv_screen_load(home);
        screen.destroy();
        lv_indev_delete(finger);
    }

    // A nearly full pool: the page is refused, and the reader goes on.
    void refuseWhenFull()
    {
        lv_obj_t *ballast = lv_obj_create(lv_screen_active());
        while (poolFree() > ui::POOL_FLOOR_BYTES + 4096) lv_label_set_text(lv_label_create(ballast), "ballast");
        PluginScreen screen;
        screen.init();
        if (screen.show(load("limit-de"))) fail("a page was built although the pool is nearly full");
        screen.destroy();
        lv_obj_delete(ballast);
    }
}

int main()
{
    lv_init();
    lv_display_t *display = lv_display_create(480, 480);
    static std::vector<uint16_t> buffer(480 * 60);
    lv_display_set_buffers(display, buffer.data(), nullptr, buffer.size() * 2, LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(display, flush);
    DisplayTheme::init(display);
    lv_refr_now(nullptr);

    const size_t start = poolFree();
    size_t lowest = start;
    for (const char *name : {"calendar-six-weeks-de", "time-change-de", "time-taken-de", "suggestions-de", "months-de",
                             "booking-de", "limit-de", "result-de", "printer-filament-two-de", "printer-filament-help-de"})
        std::printf("INFO: %-22s %6zu B of the LVGL pool\n", name, openAndClose(name, lowest));
    const size_t settled = poolFree();
    for (int round = 0; round < ROUNDS; round++)
    {
        openAndClose("calendar-six-weeks-de", lowest);
        openAndClose("time-change-de", lowest);
    }
    if (poolFree() + 512 < settled) fail("opening and closing leaks: " + std::to_string(settled) + " -> " + std::to_string(poolFree()));
    replaceInPlace({"suggestions-de", "time-de", "calendar-today-de", "months-de", "result-de"});
    replaceInPlace({"printer-filament-two-de", "printer-filament-help-de", "printer-edit-de", "printer-move-de"});
    slideWithoutGrowth();
    refuseWhenFull();
    if (lv_mem_test() != LV_RESULT_OK) fail("LVGL memory pool integrity");
    if (poolFree() + 1024 < settled) fail("pool memory is missing at the end");
    if (lowest < ui::POOL_FLOOR_BYTES) fail("less than the reserve is left");
    std::printf("PASS: plugin screens, %d rounds without growth; pool free %zu B, %zu B left at the peak\n", ROUNDS, start, lowest);
    return 0;
}
