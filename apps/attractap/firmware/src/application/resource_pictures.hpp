#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include "../api/api.hpp"
#include "../display/shared/jpegPicture.hpp"
#include "../display/shared/resourcePicture.hpp"
#include "../logger/logger.hpp"

#ifdef HAS_LVGL_DISPLAY
// The pictures of resources (ATT-1574): downloads them from the server one piece at a time, decodes one picture at a
// time, and keeps them in PSRAM keyed by (resource, variant, version). The thumbnails of the listed resources stay;
// the big variants are loaded for the one resource that shows them and given back when it leaves. Nothing is stored
// across restarts. Everything runs with the LVGL lock held.
class ResourcePictures : public ResourcePicture::Source
{
public:
    ResourcePictures(API &api, Logger &logger) : api(api), logger(logger) {}

    // A new resource list: pictures whose version changed or whose resource is gone are dropped, the missing
    // thumbnails are queued in list order, and pictures that failed are tried again.
    void onResourceList(const API::ResourceList &list);
    void onChunk(const std::shared_ptr<const API::ResourceImageChunk> &chunk);
    // Starts the next request and decodes a little. Every pass of the main loop.
    void tick(uint32_t now);

    const lv_image_dsc_t *image(uint32_t resourceId, ResourcePicture::Variant variant) override;
    void want(uint32_t resourceId, ResourcePicture::Variant variant) override;
    void release(ResourcePicture::Variant variant) override;
    uint32_t generation() const override { return changes; }

    // What is kept, for the tests.
    size_t readyCount() const;
    size_t failedCount() const;
    size_t pendingGraveyard() const { return graveyard.size(); }

private:
    enum class State : uint8_t { Wanted, Loading, Decoding, Ready, Failed };
    struct Entry
    {
        uint32_t resourceId = 0;
        ResourcePicture::Variant variant = ResourcePicture::Variant::Thumb;
        std::string version;
        State state = State::Wanted;
        ble::Bytes file;
        std::unique_ptr<JpegPicture> picture;
    };
    struct Dropped
    {
        uint32_t at;
        std::unique_ptr<Entry> entry;
    };

    static constexpr uint32_t ReplyTimeoutMs = 20000;
    static constexpr uint32_t DecodeBudgetMs = 12;
    // A screen may still hold the picture it was drawn with until its next pass: dropped pictures are freed later.
    static constexpr uint32_t GraveyardMs = 1500;
    static constexpr uint32_t MaxFileBytes = 160 * 1024;

    API &api;
    Logger &logger;
    struct Listed
    {
        uint32_t id;
        std::string version;
    };
    std::vector<Listed> listed;
    std::vector<std::unique_ptr<Entry>> entries;
    std::vector<Dropped> graveyard;
    // What the screen on show wants besides the thumbnails: the lock screen its background, the details their banner
    // and the badge of the result. Only one resource's pictures are kept, and not the background with the others.
    struct Wanted
    {
        uint32_t resourceId;
        ResourcePicture::Variant variant;
    };
    std::vector<Wanted> largeWanted;
    bool isWanted(uint32_t resourceId, ResourcePicture::Variant variant) const;
    uint32_t changes = 1;

    uint32_t requestId = 0;
    Entry *requested = nullptr;
    uint32_t requestedAt = 0;

    const std::string *versionOf(uint32_t resourceId) const;
    Entry *find(uint32_t resourceId, ResourcePicture::Variant variant) const;
    void add(uint32_t resourceId, ResourcePicture::Variant variant);
    void drop(Entry *entry);
    void dropLargeNotWanted();
    void fail(Entry &entry);
    Entry *nextWanted() const;
    Entry *decoding() const;
};
#endif
