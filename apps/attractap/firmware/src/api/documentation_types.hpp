#pragma once

#include <ArduinoJson.h>
#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include "psram_json.hpp"
#include "../ble_proxy/ble_types.hpp"

struct ApiDocumentation
{
    // GET_DOCUMENTATION: the server's blocks as they came. The screens show texts straight out of `payload`, so a
    // chapter exists once in PSRAM and the screen keeps the reply alive while it shows it.
    struct DocumentationReply
    {
        uint32_t requestId = 0;
        std::string error; // the server's code; empty on success
        JsonDocument payload{PsramJsonAllocator::instance()};
    };
    // GET_DOCUMENTATION_IMAGE: one piece of a picture (baseline JPEG).
    struct DocumentationImageChunk
    {
        uint32_t requestId = 0;
        std::string error;
        uint32_t offset = 0;
        uint32_t size = 0; // of the whole file
        ble::Bytes data;
    };

protected:
    std::function<void(std::shared_ptr<const DocumentationReply>)> documentationReplyCallback;
    std::function<void(std::shared_ptr<const DocumentationImageChunk>)> documentationImageCallback;
};
