// FEATURE: ui-selftest
#ifdef ATTRACTAP_UI_SELFTEST

#include "ui_selftest.hpp"

#include <ArduinoJson.h>

#include <string>

#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#include "../display/display.hpp"
#include "../logger/logger.hpp"
#include "../platform.hpp"

namespace UiSelftest
{
    namespace
    {
        Logger logger("UiSelftest");

        std::string page(const std::string &widget)
        {
            return R"({"screenId":"selftestselftestselfte","revision":1,"resourceId":1,"owner":"selftest","serverNowMs":1,)"
                   R"("title":"Lasercutter reservieren","back":"close","body":{"t":"col","c":[{"t":"row","c":[)"
                   R"({"t":"button","id":"a","icon":"previous","text":"","w":56,"variant":"secondary"},)"
                   R"({"t":"button","id":"b","icon":"calendar","text":"Mi 15. Dez.","variant":"secondary"},)"
                   R"({"t":"button","id":"c","icon":"next","text":"","w":56,"variant":"secondary"},)"
                   R"({"t":"button","id":"d","text":"Heute","w":76,"variant":"secondary"}]},)" +
                   widget + "]}}";
        }

        // Six weeks, every day bookable.
        std::string calendar()
        {
            return R"({"t":"calendar","id":"day","lead":6,"days":")" + std::string(31, 'm') +
                   R"(","today":2,"selected":31,"weekdays":["Mo","Di","Mi","Do","Fr","Sa","So"],)"
                   R"("legend":{"mostly":"Meist frei","some":"Wenig frei","today":"Heute","unavailable":"Grau: nicht buchbar"}})";
        }

        // As many cells as the contract allows, every one different from its neighbour.
        std::string timeline()
        {
            std::string cells;
            while (cells.size() < static_cast<size_t>(ui::MAX_TIMELINE_CELLS)) cells += "frmxo"[cells.size() % 5];
            std::string ticks;
            for (int i = 0; i < ui::MAX_TIMELINE_TICKS; i++)
                ticks += std::string(i ? "," : "") + R"({"at":)" + std::to_string(i * 240) + R"(,"label":"00:00"})";
            return R"({"t":"timeline","id":"bar","spanMinutes":1500,"cells":")" + cells +
                   R"(","selected":[300,420],"previous":[600,700],"ticks":[)" + ticks +
                   R"(],"legend":[{"kind":"free","label":"Frei"},{"kind":"reserved","label":"Reserviert"},)"
                   R"({"kind":"maintenance","label":"Wartung"},{"kind":"selected","label":"Sie"},{"kind":"previous","label":"Bisher"}]})";
        }

        uint32_t poolFree()
        {
            lv_mem_monitor_t m;
            lv_mem_monitor(&m);
            return m.free_size;
        }

        bool show(const JsonDocument &doc)
        {
            ui::ScreenRecord *record = ui::allocScreenRecord();
            if (!record) return false;
            if (ui::parseScreenOpen(doc.as<JsonObjectConst>(), measureJson(doc), *record) != ui::Verdict::Accept)
            {
                ui::freeScreenRecord(record);
                return false;
            }
            return Display::pluginScreen.show(record);
        }
    }

    void runPluginScreens()
    {
        lv_lock();
        Display::transitionToScreen(&Display::pluginScreen);
        lv_unlock();
        vTaskDelay(pdMS_TO_TICKS(1000));
        for (const char *name : {"calendar", "timeline"})
        {
            JsonDocument doc;
            const bool parsed = !deserializeJson(doc, page(name[0] == 'c' ? calendar() : timeline()), DeserializationOption::NestingLimit(16));
            lv_lock();
            Display::pluginScreen.init();
            Display::pluginScreen.clear();
            const uint32_t before = poolFree();
            const int64_t t0 = esp_timer_get_time();
            const bool shown = parsed && show(doc);
            const int64_t t1 = esp_timer_get_time();
            const uint32_t open = poolFree();
            for (int i = 0; i < 50 && shown; i++) show(doc);
            const uint32_t after = poolFree();
            lv_unlock();
            logger.infof("UI_SCREEN name=%s shown=%d us=%d pool=%u pool_free=%u growth=%d heap_free=%u", name, shown ? 1 : 0,
                         static_cast<int>(t1 - t0), static_cast<unsigned>(before - open), static_cast<unsigned>(open),
                         static_cast<int>(open) - static_cast<int>(after),
                         static_cast<unsigned>(heap_caps_get_free_size(MALLOC_CAP_INTERNAL)));
            logger.infof("UI_SHOT screen-%s", name); // the lab photographs the screen while it holds still
            vTaskDelay(pdMS_TO_TICKS(6000));
        }
        lv_lock();
        Display::pluginScreen.clear();
        Display::transitionToScreen(&Display::resourceDetailsScreen);
        lv_unlock();
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}
#endif
