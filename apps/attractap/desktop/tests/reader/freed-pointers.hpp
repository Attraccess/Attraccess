#pragma once

// Tells whether chosen heap objects were deleted. The test binary replaces the global operator new and delete for it.
namespace FreedPointers
{
    // Forgets everything watched so far.
    void reset();
    // `pointer` is live and came from operator new.
    void watch(void *pointer);
    // How many of the watched pointers have not been deleted yet.
    int pending();
}
