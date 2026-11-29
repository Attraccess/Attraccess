#include "freed-pointers.hpp"

#include <atomic>
#include <cassert>
#include <cstdlib>
#include <new>

namespace
{
    // A fixed array: nothing here may allocate while it runs inside operator delete.
    std::atomic<void *> watched[16];
}

void FreedPointers::reset()
{
    for (auto &slot : watched) slot = nullptr;
}

void FreedPointers::watch(void *pointer)
{
    for (auto &slot : watched)
        if (slot == pointer) return;
    for (auto &slot : watched)
        if (void *empty = nullptr; slot.compare_exchange_strong(empty, pointer)) return;
    assert(false && "too many watched pointers");
}

int FreedPointers::pending()
{
    int count = 0;
    for (auto &slot : watched) count += slot != nullptr;
    return count;
}

void *operator new(std::size_t size)
{
    if (void *pointer = std::malloc(size ? size : 1)) return pointer;
    throw std::bad_alloc();
}

void operator delete(void *pointer) noexcept
{
    if (pointer)
        for (auto &slot : watched)
        {
            void *expected = pointer;
            slot.compare_exchange_strong(expected, nullptr);
        }
    std::free(pointer);
}

void operator delete(void *pointer, std::size_t) noexcept
{
    operator delete(pointer);
}
