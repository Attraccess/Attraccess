#include "serialCommandHandler.hpp"

#ifdef ATTRACTAP_CRASH_TRIGGER

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <unistd.h>

// Lab builds only (-DATTRACTAP_CRASH_TRIGGER=ON, see README "Crash trigger"): panics on purpose so
// the crash report and coredump upload can be tested on hardware. stackBytes is spread over tasks
// of at most 16 KiB stack fill each; every task fills its share and blocks, the last one panics.
// The coredump keeps each used stack, so the dump grows by about stackBytes. Internal RAM often
// has no free block that large (about 31 KiB at most while the reader runs), so a task that cannot
// be created is tried again with half the fill, down to CRASH_TRIGGER_MIN_FILL_BYTES. If even that
// fails, the last task created panics with what is filled so far: the crash still comes from a
// crash_trigger task, as the HIL crash report test expects.
namespace
{
constexpr uint32_t CRASH_TRIGGER_MAX_STACK_BYTES = 64 * 1024;
constexpr uint32_t CRASH_TRIGGER_TASK_FILL_BYTES = 16 * 1024;
constexpr uint32_t CRASH_TRIGGER_MIN_FILL_BYTES = 2 * 1024;
constexpr uint32_t CRASH_TRIGGER_STACK_MARGIN_BYTES = 4096;

void crashTriggerTask(void *argument)
{
    const uint32_t bytes = static_cast<uint32_t>(reinterpret_cast<uintptr_t>(argument)) & 0x7FFFFFFFu;
    const bool last = (static_cast<uint32_t>(reinterpret_cast<uintptr_t>(argument)) & 0x80000000u) != 0;
    volatile uint8_t *fill = static_cast<volatile uint8_t *>(__builtin_alloca(bytes));
    for (uint32_t i = 0; i < bytes; ++i)
    {
        fill[i] = static_cast<uint8_t>(i * 131u + 7u);
    }
    if (last)
    {
        vTaskDelay(pdMS_TO_TICKS(200)); // the other fillers are done by now
        abort();
    }
    // A filler panics too when it is told to: no further task could be created.
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(200)); // let the task that notified block first
    abort();
}

// Starts one filler task of at most `bytes` stack fill, halving the fill while there is no memory
// for it. It is the last (panicking) filler if its fill covers all `remaining` bytes. Returns the
// fill it got (0: none) and its handle.
uint32_t startFiller(uint32_t bytes, uint32_t remaining, TaskHandle_t &handle)
{
    for (; bytes > 0; bytes = bytes > CRASH_TRIGGER_MIN_FILL_BYTES ? bytes / 2 : 0)
    {
        const uintptr_t argument = bytes | (bytes == remaining ? 0x80000000u : 0u);
        if (xTaskCreate(crashTriggerTask, "crash_trigger", bytes + CRASH_TRIGGER_STACK_MARGIN_BYTES,
                        reinterpret_cast<void *>(argument), tskIDLE_PRIORITY + 5, &handle) == pdPASS)
        {
            return bytes;
        }
    }
    return 0;
}
} // namespace

void SerialCommandHandler::triggerCrash(uint32_t stackBytes)
{
    uint32_t remaining = stackBytes > CRASH_TRIGGER_MAX_STACK_BYTES ? CRASH_TRIGGER_MAX_STACK_BYTES : stackBytes;
    logger.errorf("debug.crash received - forcing a panic with %u stack bytes (crash report test)",
                  (unsigned)remaining);
    fflush(stdout);
    fsync(fileno(stdout)); // the panic would drop what still waits in the console driver's buffer
    TaskHandle_t previous = nullptr;
    while (remaining > 0)
    {
        const uint32_t wanted = remaining > CRASH_TRIGGER_TASK_FILL_BYTES ? CRASH_TRIGGER_TASK_FILL_BYTES : remaining;
        TaskHandle_t handle = nullptr;
        const uint32_t bytes = startFiller(wanted, remaining, handle);
        if (bytes == 0)
        {
            logger.errorf("debug.crash: no memory for a filler task with %u bytes left; panicking now",
                          (unsigned)remaining);
            if (previous)
            {
                xTaskNotifyGive(previous);
                vTaskDelay(portMAX_DELAY);
            }
            break;
        }
        remaining -= bytes;
        if (remaining == 0)
        {
            vTaskDelay(portMAX_DELAY);
        }
        previous = handle;
    }
    abort();
}

#endif
