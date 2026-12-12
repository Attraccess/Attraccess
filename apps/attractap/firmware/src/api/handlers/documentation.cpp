// Reading a resource's documentation at the reader (ATT-1568): chapters as blocks, pictures in pieces.
// FEATURE: api-documentation

#include "../api.hpp"
#include "../../ble_proxy/ble_codec.hpp"
#include <cstring>

namespace
{
// The server cuts pictures into pieces of 12 KB.
constexpr size_t MAX_IMAGE_CHUNK = 16 * 1024;
}

uint32_t API::requestDocumentation(uint32_t resourceId, int page, const std::string &version)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    if (page >= 0) payload["page"] = page;
    if (!version.empty()) payload["version"] = version;
    return this->sendFlowRequest("GET_DOCUMENTATION", payload);
}

uint32_t API::requestDocumentationImage(uint32_t resourceId, const std::string &version, uint32_t image, uint32_t offset)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    payload["version"] = version;
    payload["image"] = image;
    payload["offset"] = offset;
    return this->sendFlowRequest("GET_DOCUMENTATION_IMAGE", payload);
}

void API::onDocumentation(JsonObjectConst payload)
{
    if (!this->documentationReplyCallback) return;
    auto reply = std::make_shared<DocumentationReply>();
    reply->requestId = payload["requestId"] | 0u;
    reply->error = payload["error"] | "";
    if (reply->error.empty())
    {
        reply->payload.set(payload);
        if (reply->payload.overflowed()) reply->error = "READER_OUT_OF_MEMORY";
    }
    if (!reply->error.empty()) this->logger.infof("Documentation not loaded: %s", reply->error.c_str());
    this->documentationReplyCallback(std::move(reply));
}

void API::onDocumentationImage(JsonObjectConst payload)
{
    if (!this->documentationImageCallback) return;
    auto chunk = std::make_shared<DocumentationImageChunk>();
    chunk->requestId = payload["requestId"] | 0u;
    chunk->error = payload["error"] | "";
    chunk->offset = payload["offset"] | 0u;
    chunk->size = payload["size"] | 0u;
    const char *data = payload["data"] | "";
    if (chunk->error.empty() && !ble::base64Decode(data, strlen(data), MAX_IMAGE_CHUNK, chunk->data))
        chunk->error = "IMAGE_NOT_AVAILABLE";
    this->documentationImageCallback(std::move(chunk));
}
