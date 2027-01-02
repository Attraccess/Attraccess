#pragma once

// A fixed-size array whose elements live in PSRAM, for bulky records in objects that exist for the reader's whole
// life: as a plain member they would take internal RAM from Wi-Fi, TLS and task stacks for good. Readers without
// PSRAM and the desktop host use the normal heap. Not for keys or other secrets.

#include <cstddef>
#include <cstdlib>
#include <memory>
#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#endif

template <typename T, size_t N>
class PsramArray
{
public:
    PsramArray() : elements(allocate()) { std::uninitialized_value_construct_n(elements, N); }
    PsramArray(const PsramArray &other) : elements(allocate()) { std::uninitialized_copy_n(other.elements, N, elements); }
    PsramArray &operator=(const PsramArray &other)
    {
        for (size_t i = 0; i < N; ++i) elements[i] = other.elements[i];
        return *this;
    }
    ~PsramArray()
    {
        std::destroy_n(elements, N);
        free(elements);
    }

    T &operator[](size_t index) { return elements[index]; }
    const T &operator[](size_t index) const { return elements[index]; }
    T *begin() { return elements; }
    T *end() { return elements + N; }
    const T *begin() const { return elements; }
    const T *end() const { return elements + N; }

private:
    T *elements;

    static T *allocate()
    {
        void *memory = nullptr;
#ifdef ESP_PLATFORM
        memory = heap_caps_malloc(N * sizeof(T), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
#endif
        if (!memory) memory = malloc(N * sizeof(T));
        // C++ exceptions are off on the reader: an exhausted heap ends like operator new would.
        if (!memory) abort();
        return static_cast<T *>(memory);
    }
};
