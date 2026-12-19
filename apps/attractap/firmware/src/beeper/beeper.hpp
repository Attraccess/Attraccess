#pragma once

#ifndef ATTRACTAP_HOST
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#endif
#include "../settings/settings.hpp"
#include "../logger/logger.hpp"

#ifdef HAS_IO_EXPANDER
class IOExpander;
#endif

#ifdef ATTRACTAP_HOST
void hostBeeper(const char *pattern);
#endif

class Beeper
{
public:
    Beeper() : logger("Beeper") {}

#if defined(ATTRACTAP_HOST)
    void setup() {}
#elif defined(HAS_IO_EXPANDER)
    void setup(IOExpander *expander = nullptr);
#else
    void setup();
#endif

    // All beep entry points are NON-BLOCKING: they enqueue a pattern for the
    // dedicated beeper worker and return immediately. The blocking delay()-based
    // implementation froze the UI for 100-700 ms because processState() runs
    // under lv_lock (docs/en/developer/attractap-firmware-performance.md M1/M6).
#ifdef ATTRACTAP_HOST
    void errorBeep() { log("error"); }
    void successBeep() { log("success"); }
    void singleBeep() { log("single"); }
    void indicateBeep() { log("indicate"); }
    void stopWarningBeep() { log("stop-warning"); }
    void lastStopWarningBeep() { log("last-stop-warning"); }
#else
    void errorBeep();
    void successBeep();
    void singleBeep();
    void indicateBeep();
    // A session stops by itself in 15 minutes (two long beeps), or in 5 (three).
    void stopWarningBeep();
    void lastStopWarningBeep();
#endif

private:
#ifdef ATTRACTAP_HOST
    void log(const char *pattern) { logger.debugf("Host beep: %s", pattern); hostBeeper(pattern); }
    Logger logger;
#else
    struct PatternRequest
    {
        const uint16_t *pattern;
        size_t length;
    };

    void beeperOn();
    void beeperOff();
    void schedulePattern(const uint16_t *pattern, size_t length);
    static void workerTask(void *arg);

    Logger logger;
    QueueHandle_t patternQueue = nullptr;

#ifdef HAS_IO_EXPANDER
    IOExpander *ioExpander = nullptr;
#endif
#endif
};
