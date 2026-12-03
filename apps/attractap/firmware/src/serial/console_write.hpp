#pragma once

#include <algorithm>
#include <cstddef>

namespace console_io
{
    // Larger writes than the console driver's TX ring are refused outright, so long replies go out in pieces.
    constexpr size_t WRITE_CHUNK_BYTES = 256;

    // Hands all of data to send(chunk, length), which returns the bytes it took (0 while its buffer stays full).
    // Gives up after maxStalls calls in a row without progress, so a host that stopped reading cannot block forever.
    template <typename Send>
    bool writeAll(const char *data, size_t size, Send send, unsigned maxStalls)
    {
        unsigned stalls = 0;
        for (size_t sent = 0; sent < size;)
        {
            const int taken = send(data + sent, std::min(size - sent, WRITE_CHUNK_BYTES));
            if (taken > 0)
            {
                sent += static_cast<size_t>(taken);
                stalls = 0;
            }
            else if (++stalls >= maxStalls)
            {
                return false;
            }
        }
        return true;
    }
}
