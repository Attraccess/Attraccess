// The pictures of resources at the reader (ATT-1574).
// FEATURE: application-resource-pictures

#include "resource_pictures.hpp"

#include <algorithm>

#include "../platform.hpp"

#ifdef HAS_LVGL_DISPLAY
using ResourcePicture::Variant;

namespace
{
bool isLarge(Variant variant) { return variant != Variant::Thumb; }
}

const std::string *ResourcePictures::versionOf(uint32_t resourceId) const
{
    for (const auto &item : listed)
        if (item.id == resourceId) return item.version.empty() ? nullptr : &item.version;
    return nullptr;
}

ResourcePictures::Entry *ResourcePictures::find(uint32_t resourceId, Variant variant) const
{
    for (const auto &entry : entries)
        if (entry->resourceId == resourceId && entry->variant == variant) return entry.get();
    return nullptr;
}

void ResourcePictures::add(uint32_t resourceId, Variant variant)
{
    const std::string *version = versionOf(resourceId);
    if (!version || find(resourceId, variant)) return;
    auto entry = std::make_unique<Entry>();
    entry->resourceId = resourceId;
    entry->variant = variant;
    entry->version = *version;
    entries.push_back(std::move(entry));
}

void ResourcePictures::drop(Entry *entry)
{
    if (entry == requested)
    {
        requested = nullptr;
        requestId = 0;
    }
    for (auto it = entries.begin(); it != entries.end(); ++it)
    {
        if (it->get() != entry) continue;
        const bool shown = (*it)->state == State::Ready;
        // The picture a screen may still be drawing waits a moment before it is freed.
        if (shown) graveyard.push_back({millis(), std::move(*it)});
        entries.erase(it);
        if (shown) ++changes;
        return;
    }
}

bool ResourcePictures::isWanted(uint32_t resourceId, Variant variant) const
{
    for (const auto &item : largeWanted)
        if (item.resourceId == resourceId && item.variant == variant) return true;
    return false;
}

// The big variants belong to what is on screen.
void ResourcePictures::dropLargeNotWanted()
{
    for (size_t i = entries.size(); i-- > 0;)
    {
        Entry *entry = entries[i].get();
        if (isLarge(entry->variant) && !isWanted(entry->resourceId, entry->variant)) drop(entry);
    }
}

void ResourcePictures::onResourceList(const API::ResourceList &list)
{
    const uint32_t now = millis();
    listed.clear();
    for (uint16_t i = 0; i < list.count; ++i) listed.push_back({list.items[i].id, list.items[i].imageVersion});

    for (size_t i = entries.size(); i-- > 0;)
    {
        Entry *entry = entries[i].get();
        const std::string *version = versionOf(entry->resourceId);
        if (!version || *version != entry->version)
        {
            drop(entry); // gone, or its picture changed
            continue;
        }
        // Failed pictures are tried again, but not before a while has passed.
        if (entry->state == State::Failed && now - entry->failedAt >= RetryAfterMs)
        {
            entry->state = State::Wanted;
            entry->file.clear();
            entry->size = 0;
        }
    }
    // Thumbnails in list order; the entries of a version that changed come back with the new one.
    for (const auto &item : listed) add(item.id, Variant::Thumb);
    for (const auto &item : largeWanted) add(item.resourceId, item.variant);
}

const lv_image_dsc_t *ResourcePictures::image(uint32_t resourceId, Variant variant)
{
    const Entry *entry = find(resourceId, variant);
    return entry && entry->state == State::Ready ? entry->picture->image() : nullptr;
}

const lv_image_dsc_t *ResourcePictures::greyed(uint32_t resourceId, Variant variant)
{
    Entry *entry = find(resourceId, variant);
    if (!entry || entry->state != State::Ready) return nullptr;
    if (!entry->grey) entry->grey = std::make_unique<ResourcePicture::GreyCopy>(*entry->picture->image());
    return entry->grey->image();
}

void ResourcePictures::want(uint32_t resourceId, Variant variant)
{
    if (!isLarge(variant) || isWanted(resourceId, variant)) return;
    // The details keep their banner and badge together; anything else of another screen goes.
    const bool detailsPart = variant == Variant::Banner || variant == Variant::Badge;
    largeWanted.erase(std::remove_if(largeWanted.begin(), largeWanted.end(), [&](const Wanted &item) {
        const bool itemDetails = item.variant == Variant::Banner || item.variant == Variant::Badge;
        return !(detailsPart && itemDetails && item.resourceId == resourceId);
    }), largeWanted.end());
    largeWanted.push_back({resourceId, variant});
    dropLargeNotWanted();
    add(resourceId, variant);
}

void ResourcePictures::release(Variant variant)
{
    largeWanted.erase(std::remove_if(largeWanted.begin(), largeWanted.end(), [&](const Wanted &item) { return item.variant == variant; }), largeWanted.end());
    dropLargeNotWanted();
}

void ResourcePictures::fail(Entry &entry)
{
    entry.state = State::Failed;
    entry.failedAt = millis();
    entry.file.clear();
    entry.file.shrink_to_fit();
    entry.size = 0;
    entry.picture.reset();
    if (&entry == requested)
    {
        requested = nullptr;
        requestId = 0;
    }
}

ResourcePictures::Entry *ResourcePictures::nextWanted() const
{
    // What is on screen first, then the thumbnails in the order the list shows them.
    for (const auto &item : largeWanted)
        if (Entry *large = find(item.resourceId, item.variant); large && large->state == State::Wanted) return large;
    for (const auto &item : listed)
        if (Entry *thumb = find(item.id, Variant::Thumb); thumb && thumb->state == State::Wanted) return thumb;
    return nullptr;
}

ResourcePictures::Entry *ResourcePictures::decoding() const
{
    for (const auto &entry : entries)
        if (entry->state == State::Decoding) return entry.get();
    return nullptr;
}

void ResourcePictures::onChunk(const std::shared_ptr<const API::ResourceImageChunk> &chunk)
{
    if (!requestId || chunk->requestId != requestId || !requested) return;
    Entry &entry = *requested;
    requested = nullptr;
    requestId = 0;
    if (!chunk->error.empty())
    {
        logger.debugf("Picture %u/%s not loaded: %s", static_cast<unsigned>(entry.resourceId),
                      ResourcePicture::variantName(entry.variant), chunk->error.c_str());
        return fail(entry);
    }
    // Every piece must belong to the same file: the server may have made the picture again in between.
    if (chunk->offset != entry.file.size() || !chunk->size || chunk->size > MaxFileBytes ||
        chunk->offset + chunk->data.size() > chunk->size || chunk->data.empty() ||
        (!entry.file.empty() && chunk->size != entry.size))
        return fail(entry);
    if (entry.file.empty())
    {
        entry.size = chunk->size;
        entry.file.reserve(chunk->size);
    }
    entry.file.insert(entry.file.end(), chunk->data.begin(), chunk->data.end());
    if (entry.file.size() < chunk->size)
    {
        entry.state = State::Wanted; // the next piece
        return;
    }
    entry.state = State::Decoding;
    entry.picture = std::make_unique<JpegPicture>(std::move(entry.file), JpegPicture::Resource);
}

void ResourcePictures::onDisconnect()
{
    if (!requested) return;
    // What arrived stays: the next request asks for the rest from there. A late answer carries the old request id.
    requested->state = State::Wanted;
    requested = nullptr;
    requestId = 0;
}

void ResourcePictures::tick(uint32_t now)
{
    for (size_t i = graveyard.size(); i-- > 0;)
        if (now - graveyard[i].at >= GraveyardMs) graveyard.erase(graveyard.begin() + i);

    // One picture is decoded at a time, and nothing is downloaded meanwhile.
    if (Entry *entry = decoding())
    {
        const auto state = entry->picture->decode(DecodeBudgetMs);
        if (state == JpegPicture::State::Ready)
        {
            entry->state = State::Ready;
            ++changes;
        }
        else if (state == JpegPicture::State::Failed)
        {
            logger.infof("Picture %u/%s cannot be shown", static_cast<unsigned>(entry->resourceId),
                         ResourcePicture::variantName(entry->variant));
            fail(*entry);
        }
        return;
    }
    if (requestId)
    {
        if (now - requestedAt >= ReplyTimeoutMs && requested) fail(*requested);
        return;
    }
    Entry *entry = nextWanted();
    if (!entry) return;
    requestId = api.requestResourceImage(entry->resourceId, ResourcePicture::variantName(entry->variant), entry->version,
                                         static_cast<uint32_t>(entry->file.size()));
    if (!requestId) return fail(*entry); // not sent: the next list tries again
    entry->state = State::Loading;
    requested = entry;
    requestedAt = now;
}

size_t ResourcePictures::readyCount() const
{
    return static_cast<size_t>(std::count_if(entries.begin(), entries.end(), [](const auto &e) { return e->state == State::Ready; }));
}

size_t ResourcePictures::failedCount() const
{
    return static_cast<size_t>(std::count_if(entries.begin(), entries.end(), [](const auto &e) { return e->state == State::Failed; }));
}
#endif
