#include "serial/console_write.hpp"

#include <cstdio>
#include <cstdlib>
#include <string>

#define CHECK(condition)                                                    \
    do                                                                      \
    {                                                                       \
        if (!(condition))                                                   \
        {                                                                   \
            std::fprintf(stderr, "line %d: %s\n", __LINE__, #condition);    \
            std::exit(1);                                                   \
        }                                                                   \
    } while (0)

int main()
{
    // Longer than one chunk, like a widgets reply.
    std::string reply;
    for (int i = 0; reply.size() < 1000; i++)
    {
        reply += std::to_string(i) + ",";
    }

    // A buffer that is full on most calls: nothing is lost, repeated or reordered.
    std::string wire;
    int calls = 0;
    auto busy = [&](const char *data, size_t size) -> int
    {
        CHECK(size <= console_io::WRITE_CHUNK_BYTES);
        if (++calls % 4 != 0)
        {
            return 0;
        }
        wire.append(data, size);
        return static_cast<int>(size);
    };
    CHECK(console_io::writeAll(reply.data(), reply.size(), busy, 4));
    CHECK(wire == reply);

    // A send that takes only part of a chunk.
    wire.clear();
    auto partial = [&](const char *data, size_t size) -> int
    {
        size_t taken = size < 7 ? size : 7;
        wire.append(data, taken);
        return static_cast<int>(taken);
    };
    CHECK(console_io::writeAll(reply.data(), reply.size(), partial, 1));
    CHECK(wire == reply);

    // Nobody reads: it gives up after maxStalls calls instead of blocking.
    calls = 0;
    auto stuck = [&](const char *, size_t) -> int
    {
        calls++;
        return 0;
    };
    CHECK(!console_io::writeAll(reply.data(), reply.size(), stuck, 10));
    CHECK(calls == 10);

    CHECK(console_io::writeAll("", 0, stuck, 1));
    return 0;
}
