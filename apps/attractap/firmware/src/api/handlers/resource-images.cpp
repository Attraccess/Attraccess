// The pictures of resources at the reader (ATT-1574): one variant of one picture, in pieces.
// FEATURE: api-resource-images

#include "../api.hpp"
#include "../image_chunk_parse.hpp"

uint32_t API::requestResourceImage(uint32_t resourceId, const char *variant, const std::string &version, uint32_t offset)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["resourceId"] = resourceId;
    payload["variant"] = variant;
    payload["version"] = version;
    payload["offset"] = offset;
    return this->sendFlowRequest("GET_RESOURCE_IMAGE", payload);
}

void API::onResourceImage(JsonObjectConst payload)
{
    if (!this->resourceImageCallback) return;
    auto chunk = std::make_shared<ResourceImageChunk>();
    parseImageChunk(payload, *chunk);
    this->resourceImageCallback(std::move(chunk));
}
