// Every esp_restart() of the firmware runs on core 0 (main/CMakeLists.txt links it through -Wl,--wrap=esp_restart).
//
// ESP-IDF's esp_restart_noos() resets the other core and then stalls it. Called on core 1, where the main task and
// the display run, it often never gets past stalling core 0, which has just started over in the boot ROM. The chip
// then hangs until the 1 s RTC watchdog of the same function resets it: a planned restart comes up as ESP_RST_WDT and
// was reported to the server as a crash. Called on core 0, the function never stalls the core the ROM boots on.

#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

extern "C" [[noreturn]] void __real_esp_restart(void);

namespace
{
    // The shutdown handlers run on this stack: stopping Wi-Fi, draining the console.
    constexpr uint32_t STACK_BYTES = 4096;

    void restartTask(void *) { __real_esp_restart(); }
}

extern "C" [[noreturn]] void __wrap_esp_restart(void)
{
    if (xTaskGetSchedulerState() == taskSCHEDULER_RUNNING && xTaskGetCoreID(nullptr) != 0 &&
        xTaskCreatePinnedToCore(restartTask, "restart", STACK_BYTES, nullptr, configMAX_PRIORITIES - 1, nullptr, 0) ==
            pdPASS)
    {
        for (;;) vTaskDelay(portMAX_DELAY);
    }
    // Already on core 0, before the scheduler runs, or no memory for the task: restart from here.
    __real_esp_restart();
}
