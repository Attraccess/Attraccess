#pragma once

#include <ArduinoJson.h>
#include <cstdint>
#include <cstring>
#include <string>
#include "../ble_proxy/ble_codec.hpp"
#include "../ble_proxy/ble_types.hpp"

// One piece of a picture (baseline JPEG) as the server sends it, for GET_DOCUMENTATION_IMAGE and GET_RESOURCE_IMAGE:
// { offset, size, width, height, data: base64 }, or { error }.
struct ImageChunk
{
    uint32_t requestId = 0;
    std::string error; // the server's code; empty on success
    uint32_t offset = 0;
    uint32_t size = 0; // of the whole file
    ble::Bytes data;
};

// The server cuts pictures into pieces of 12 KB, which are 16 KB as base64.
constexpr size_t MAX_IMAGE_CHUNK = 16 * 1024;

inline void parseImageChunk(JsonObjectConst payload, ImageChunk &chunk)
{
    chunk.requestId = payload["requestId"] | 0u;
    chunk.error = payload["error"] | "";
    chunk.offset = payload["offset"] | 0u;
    chunk.size = payload["size"] | 0u;
    const char *data = payload["data"] | "";
    if (chunk.error.empty() && !ble::base64Decode(data, strlen(data), MAX_IMAGE_CHUNK, chunk.data))
        chunk.error = "IMAGE_NOT_AVAILABLE";
}
