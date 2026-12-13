#pragma once

#include <ArduinoJson.h>
#include <cstdlib>
#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#endif

// Keeps JSON documents in PSRAM. A documentation chapter is hundreds of short strings, which malloc would all place
// in the scarce internal RAM. Readers without PSRAM and the desktop host use the normal heap.
class PsramJsonAllocator final : public ArduinoJson::Allocator
{
public:
    void *allocate(size_t size) override
    {
#ifdef ESP_PLATFORM
        if (void *memory = heap_caps_malloc(size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)) return memory;
#endif
        return malloc(size);
    }
    void deallocate(void *memory) override { free(memory); }
    void *reallocate(void *memory, size_t size) override
    {
#ifdef ESP_PLATFORM
        if (void *moved = heap_caps_realloc(memory, size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)) return moved;
#endif
        return realloc(memory, size);
    }

    static PsramJsonAllocator *instance()
    {
        static PsramJsonAllocator allocator;
        return &allocator;
    }
};
