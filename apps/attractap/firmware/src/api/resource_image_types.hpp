#pragma once

#include <functional>
#include <memory>
#include "image_chunk.hpp"

// GET_RESOURCE_IMAGE: the pictures of resources (ATT-1574), in pieces like the documentation's.
struct ApiResourceImages
{
    using ResourceImageChunk = ImageChunk;

protected:
    std::function<void(std::shared_ptr<const ResourceImageChunk>)> resourceImageCallback;
};
