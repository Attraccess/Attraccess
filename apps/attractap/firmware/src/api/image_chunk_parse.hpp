#pragma once

#include <ArduinoJson.h>
#include <cstring>
#include "../ble_proxy/ble_codec.hpp"
#include "image_chunk.hpp"

// Reads one piece of a picture from a reply's payload; the data is base64.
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
