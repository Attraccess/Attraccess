// The pictures of resources (ATT-1574) on every screen that shows them, with and without a picture.
#include "render_harness.hpp"
#include "display/shared/resourcePicture.hpp"
#include "display/screens/status/statusScreen.hpp"

namespace
{
// A picture the test makes up: a sky-to-floor gradient with a red machine in it, `size` pixels wide and `height` high.
struct MadePicture
{
    std::vector<uint16_t> pixels;
    lv_image_dsc_t descriptor{};

    MadePicture(uint32_t width, uint32_t height, uint8_t tint)
    {
        pixels.resize(static_cast<size_t>(width) * static_cast<size_t>(height));
        for (uint32_t y = 0; y < height; ++y)
            for (uint32_t x = 0; x < width; ++x)
            {
                const bool machine = x > width / 4 && x < width * 3 / 4 && y > height / 4 && y < height * 7 / 8;
                const bool window = machine && x > width * 3 / 8 && x < width * 5 / 8 && y < height / 2;
                const uint8_t shade = static_cast<uint8_t>(60 + 120 * y / height);
                const lv_color_t color = window ? lv_color_make(30, 40, 50)
                    : machine ? lv_color_make(190 - tint, 50 + tint, 40)
                              : lv_color_make(shade, static_cast<uint8_t>(shade + 20), static_cast<uint8_t>(shade + 30));
                pixels[static_cast<size_t>(y) * static_cast<size_t>(width) + static_cast<size_t>(x)] = lv_color_to_u16(color);
            }
        descriptor.header.magic = LV_IMAGE_HEADER_MAGIC;
        descriptor.header.cf = LV_COLOR_FORMAT_RGB565;
        descriptor.header.w = width;
        descriptor.header.h = height;
        descriptor.header.stride = width * 2;
        descriptor.data_size = pixels.size() * 2;
        descriptor.data = reinterpret_cast<const uint8_t *>(pixels.data());
    }
};

// What the application's pictures hand the screens: pictures for the resources it is given.
struct FakeSource : ResourcePicture::Source
{
    std::map<std::pair<uint32_t, ResourcePicture::Variant>, std::unique_ptr<MadePicture>> pictures;
    uint32_t changes = 1;

    void add(uint32_t resourceId, uint8_t tint)
    {
        using V = ResourcePicture::Variant;
        pictures[{resourceId, V::Thumb}] = std::make_unique<MadePicture>(72, 72, tint);
        pictures[{resourceId, V::Badge}] = std::make_unique<MadePicture>(136, 136, tint);
        pictures[{resourceId, V::Banner}] = std::make_unique<MadePicture>(480, 190, tint);
        pictures[{resourceId, V::Background}] = std::make_unique<MadePicture>(480, 480, tint);
        ++changes;
    }
    void clear() { pictures.clear(); ++changes; }
    const lv_image_dsc_t *image(uint32_t resourceId, ResourcePicture::Variant variant) override
    {
        const auto found = pictures.find({resourceId, variant});
        return found == pictures.end() ? nullptr : &found->second->descriptor;
    }
    void want(uint32_t, ResourcePicture::Variant) override {}
    void release(ResourcePicture::Variant) override {}
    uint32_t generation() const override { return changes; }
};

struct SourceGuard
{
    FakeSource source;
    SourceGuard() { ResourcePicture::setSource(&source); }
    ~SourceGuard() { ResourcePicture::setSource(nullptr); }
};

API::ResourceList list(bool signedIn)
{
    API::ResourceList resources{};
    resources.count = 3;
    if (signedIn) std::strcpy(resources.authenticatedUsername, Fixtures::userName);
    const char *names[] = {"Lasercutter", "CNC Fräse", "3D Drucker"};
    for (int i = 0; i < 3; ++i)
    {
        auto &resource = resources.items[i];
        resource.id = i + 1;
        std::strcpy(resource.name, names[i]);
        resource.description = "Werkstatt";
        resource.isHealthy = true;
        resource.accessKnown = true;
        resource.hasIntroduction = true;
    }
    resources.items[1].isUnderMaintenance = true; // greyed with its picture
    return resources;
}

void captureList(Renderer &renderer, bool signedIn, const char *name)
{
    ResourceListScreen screen;
    screen.setResourceList(list(signedIn));
    if (signedIn) screen.setAuthenticatedUser(Fixtures::userName, Fixtures::userName);
    screen.init();
    ScreenGuard guard(screen.getScreen(), &screen);
    renderer.capture(name);
}
}

void testResourcePictures(Renderer &renderer)
{
    expect(ResourcePicture::initials("Wasserstrahl Schneider") == "WS", "Two words give two letters");
    expect(ResourcePicture::initials("laser-cutter 2") == "LC", "Hyphens split words, lower case becomes a capital");
    expect(ResourcePicture::initials("X") == "X", "A single letter");
    expect(ResourcePicture::initials("  3D Drucker") == "3D", "Leading spaces and digits");
    expect(ResourcePicture::initials("\xC3\xA4tzmaschine \xC3\x96l") == "\xC3\x84\xC3\x96", "Umlauts are capitals");
    expect(ResourcePicture::initials("\xF0\x9F\x94\xA7 Tool") == "T", "An emoji is skipped, not drawn as a missing glyph");
    expect(ResourcePicture::initials("\xC3") == "", "A cut-off sequence gives nothing");
    expect(ResourcePicture::initials("---") == "" && ResourcePicture::initials(nullptr) == "", "Nothing to show");
    SourceGuard pictures;
    using V = ResourcePicture::Variant;

    // A, B: the list, signed in and out; resource 3 never has a picture, resource 2 is in maintenance.
    captureList(renderer, false, "resource-pictures-list-signed-out-none");
    captureList(renderer, true, "resource-pictures-list-signed-in-none");
    pictures.source.add(1, 0);
    pictures.source.add(2, 60);
    captureList(renderer, false, "resource-pictures-list-signed-out");
    captureList(renderer, true, "resource-pictures-list-signed-in");
    {
        ResourceListScreen screen;
        screen.setResourceList(list(false));
        screen.init();
        ScreenGuard guard(screen.getScreen(), &screen);
        lv_obj_update_layout(guard.root);
        std::vector<lv_obj_t *> thumbs;
        const std::function<void(lv_obj_t *)> visit = [&](lv_obj_t *object) {
            if (lv_obj_check_type(object, &lv_image_class) && lv_obj_get_width(object) == 72) thumbs.push_back(object);
            for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) visit(lv_obj_get_child(object, i));
        };
        visit(guard.root);
        expect(thumbs.size() == 2, "Two of the three rows show a picture; the third its initials");
        expect(lv_obj_get_style_image_recolor_opa(thumbs[0], LV_PART_MAIN) == LV_OPA_TRANSP, "A free machine keeps its colours");
        expect(lv_obj_get_style_image_recolor_opa(thumbs[1], LV_PART_MAIN) == LV_OPA_60, "A machine in maintenance is greyed");
        requireObject(guard.root, &lv_label_class, "3D"); // the initials of "3D Drucker"
    }

    // D: the lock screen keeps its built-in background until the picture is there.
    {
        pictures.source.clear();
        Lockscreen lock;
        lock.setResourceName("Lasercutter");
        lock.init();
        ScreenGuard guard(lock.getScreen(), &lock);
        API::ResourceBrief resource{};
        resource.id = 1;
        std::strcpy(resource.name, "Lasercutter");
        resource.isHealthy = true;
        lock.setUsageInfo(resource);
        expect(lv_obj_get_style_bg_image_opa(guard.root, LV_PART_MAIN) == LV_OPA_COVER, "Without a picture the background stays");
        renderer.capture("resource-pictures-lock-none");
        pictures.source.add(1, 0);
        lock.loop();
        expect(lv_obj_get_style_bg_image_opa(guard.root, LV_PART_MAIN) == LV_OPA_TRANSP, "The picture takes the background's place");
        renderer.capture("resource-pictures-lock");
    }

    // E: the details, with the picture as header and a status chip, and as they were.
    for (const bool withPicture : {false, true})
    {
        if (withPicture) pictures.source.add(1, 0); else pictures.source.clear();
        ResourceDetailsScreen details;
        API::ResourceBrief resource{};
        resource.id = 1;
        resource.isHealthy = true;
        resource.accessKnown = true;
        resource.hasIntroduction = true;
        std::strcpy(resource.name, "Lasercutter");
        resource.description = "Halle 2 · Holz und Kunststoff";
        details.setResourceAndUsageDetails(resource);
        details.setUserDetails({Fixtures::userName, false, true, false, false});
        details.init();
        ScreenGuard guard(details.getScreen(), &details);
        details.loop();
        if (withPicture) requireObject(guard.root, &lv_label_class, "Verfügbar");
        renderer.capture(withPicture ? "resource-pictures-details" : "resource-pictures-details-none");
        if (withPicture)
        {
            resource.isUnderMaintenance = true;
            details.setResourceAndUsageDetails(resource);
            requireObject(guard.root, &lv_label_class, "In Wartung");
            renderer.capture("resource-pictures-details-maintenance");
        }
    }

    // F: the result of a start, with the picture in its frame and with the check ring.
    for (const bool withPicture : {false, true})
    {
        if (withPicture) pictures.source.add(1, 0); else pictures.source.clear();
        StatusScreen status;
        auto config = StatusScreen::success(FirmwareI18n::Message::UsageStarted, FirmwareI18n::Text::literal("Lasercutter"));
        config.pictureResourceId = 1;
        status.configure(std::move(config));
        status.init();
        ScreenGuard guard(status.getScreen(), &status);
        renderer.capture(withPicture ? "resource-pictures-usage-started" : "resource-pictures-usage-started-none");
    }
    (void)V::Thumb;
}
