// The pictures of resources (ATT-1574) on every screen that shows them, with and without a picture.
#include "render_harness.hpp"
#include "display/shared/resourcePicture.hpp"
#include "display/screens/status/statusScreen.hpp"
#include "display/shared/statusGlyph.hpp"

#include <cmath>

namespace
{
// A picture the test makes up: a sky-to-floor gradient with a red machine in it, `size` pixels wide and `height` high.
struct MadePicture
{
    std::vector<uint16_t> pixels;
    lv_image_dsc_t descriptor{};

    // `bright`: a near-white picture (a white wall, an overexposed photo), the hardest case for white text over it.
    MadePicture(uint32_t width, uint32_t height, uint8_t tint, bool bright = false)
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
                pixels[static_cast<size_t>(y) * static_cast<size_t>(width) + static_cast<size_t>(x)] =
                    lv_color_to_u16(bright ? lv_color_make(250, 250, 245) : color);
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
    using Key = std::pair<uint32_t, ResourcePicture::Variant>;
    std::map<Key, std::unique_ptr<MadePicture>> pictures;
    std::map<Key, std::unique_ptr<ResourcePicture::GreyCopy>> greys;
    uint32_t changes = 1;

    void add(uint32_t resourceId, uint8_t tint, bool bright = false)
    {
        using V = ResourcePicture::Variant;
        pictures[{resourceId, V::Thumb}] = std::make_unique<MadePicture>(72, 72, tint, bright);
        pictures[{resourceId, V::Badge}] = std::make_unique<MadePicture>(136, 136, tint, bright);
        pictures[{resourceId, V::Banner}] = std::make_unique<MadePicture>(480, 190, tint, bright);
        pictures[{resourceId, V::Background}] = std::make_unique<MadePicture>(480, 480, tint, bright);
        ++changes;
    }
    void clear() { greys.clear(); pictures.clear(); ++changes; }
    const lv_image_dsc_t *image(uint32_t resourceId, ResourcePicture::Variant variant) override
    {
        const auto found = pictures.find({resourceId, variant});
        return found == pictures.end() ? nullptr : &found->second->descriptor;
    }
    const lv_image_dsc_t *greyed(uint32_t resourceId, ResourcePicture::Variant variant) override
    {
        const lv_image_dsc_t *picture = image(resourceId, variant);
        if (!picture) return nullptr;
        auto &grey = greys[{resourceId, variant}];
        if (!grey) grey = std::make_unique<ResourcePicture::GreyCopy>(*picture);
        return grey->image();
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

// The images of the tree of `root` that are `width` x `height` and not hidden.
std::vector<lv_obj_t *> imagesOf(lv_obj_t *root, int32_t width, int32_t height)
{
    lv_obj_update_layout(root);
    std::vector<lv_obj_t *> found;
    const std::function<void(lv_obj_t *)> visit = [&](lv_obj_t *object) {
        if (lv_obj_check_type(object, &lv_image_class) && !lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN) &&
            lv_obj_get_width(object) == width && lv_obj_get_height(object) == height)
            found.push_back(object);
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) visit(lv_obj_get_child(object, i));
    };
    visit(root);
    return found;
}

// Whether a pixel of the RGB565 picture an image shows has no colour (red, green and blue alike).
bool greyAt(lv_obj_t *image, uint32_t x, uint32_t y)
{
    const auto *source = static_cast<const lv_image_dsc_t *>(lv_image_get_src(image));
    const uint16_t pixel = reinterpret_cast<const uint16_t *>(source->data)[y * source->header.w + x];
    const uint32_t red = (pixel >> 11) * 255 / 31, green = (pixel >> 5 & 0x3F) * 255 / 63, blue = (pixel & 0x1F) * 255 / 31;
    return red / 9 == green / 9 && green / 9 == blue / 9; // equal within what RGB565 rounds away
}

// Relative luminance (WCAG) of an RGB565 pixel of the frame, and the contrast of two of them.
double luminance(uint16_t pixel)
{
    const auto channel = [](double value) {
        value /= 255.0;
        return value <= 0.03928 ? value / 12.92 : std::pow((value + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel((pixel >> 11) * 255.0 / 31) + 0.7152 * channel((pixel >> 5 & 0x3F) * 255.0 / 63) +
           0.0722 * channel((pixel & 0x1F) * 255.0 / 31);
}
double contrast(uint16_t a, uint16_t b)
{
    const double la = luminance(a), lb = luminance(b);
    return (std::max(la, lb) + 0.05) / (std::min(la, lb) + 0.05);
}

lv_obj_t *checkRing(lv_obj_t *root)
{
    const std::function<lv_obj_t *(lv_obj_t *)> visit = [&](lv_obj_t *object) -> lv_obj_t * {
        if (lv_obj_get_width(object) == StatusGlyph::Diameter && lv_obj_get_height(object) == StatusGlyph::Diameter &&
            lv_obj_get_style_border_width(object, LV_PART_MAIN) == StatusGlyph::Ring)
            return object;
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i)
            if (auto *found = visit(lv_obj_get_child(object, i))) return found;
        return nullptr;
    };
    lv_obj_update_layout(root);
    return visit(root);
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
    {
        // In maintenance the initials tile is grey and opaque: the status colour's luma at 70%.
        ResourceListScreen screen;
        screen.setResourceList(list(false));
        screen.init();
        ScreenGuard guard(screen.getScreen(), &screen);
        lv_obj_t *tile = lv_obj_get_parent(requireObject(guard.root, &lv_label_class, "CF"));
        const lv_color_t color = lv_obj_get_style_bg_color(tile, LV_PART_MAIN);
        expect(color.red == color.green && color.green == color.blue && color.red < DisplayTheme::warning().green,
               "The initials of a resource in maintenance are on grey, darker than the warning colour");
        expectColor(color, ResourcePicture::greyed(DisplayTheme::warning()), "The tile is the warning colour greyed");
        expect(lv_obj_get_style_bg_opa(tile, LV_PART_MAIN) == LV_OPA_COVER, "The greyed tile is opaque");
        const lv_color_t free = lv_obj_get_style_bg_color(lv_obj_get_parent(requireObject(guard.root, &lv_label_class, "L")), LV_PART_MAIN);
        expectColor(free, DisplayTheme::success(), "A free resource keeps its status colour");
    }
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
        // The red machine in the middle of the made-up picture.
        expect(!greyAt(thumbs[0], 36, 50), "A free machine keeps its colours");
        expect(greyAt(thumbs[1], 36, 50) && greyAt(thumbs[1], 2, 2), "A machine in maintenance is greyed");
        const auto *original = pictures.source.image(2, V::Thumb);
        const auto *greyed = static_cast<const lv_image_dsc_t *>(lv_image_get_src(thumbs[1]));
        expect(greyed != original && greyed->header.w == 72 && greyed->header.h == 72, "A greyed copy, the picture stays as it is");
        const uint16_t before = reinterpret_cast<const uint16_t *>(original->data)[50 * 72 + 36];
        const uint16_t after = reinterpret_cast<const uint16_t *>(greyed->data)[50 * 72 + 36];
        expect(luminance(after) < luminance(before), "and darker than the picture");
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
        // Away to another screen and back: the picture is not kept referenced meanwhile, and is back before the first frame.
        lock.onScreenLeave(); // also for a transition to the lock screen itself, which LVGL does not carry out
        expect(imagesOf(guard.root, 480, 480).size() == 1, "Leaving for the same screen keeps the picture");
        lv_obj_send_event(guard.root, LV_EVENT_SCREEN_UNLOAD_START, nullptr);
        expect(imagesOf(guard.root, 480, 480).empty(), "A lock screen left behind holds no picture");
        expect(lv_obj_get_style_bg_image_opa(guard.root, LV_PART_MAIN) == LV_OPA_COVER, "and has its own background again");
        lv_obj_send_event(guard.root, LV_EVENT_SCREEN_LOAD_START, nullptr);
        expect(imagesOf(guard.root, 480, 480).size() == 1, "Back on the lock screen, the picture shows at once");
    }
    {
        // A near-white picture behind the wall clock: the shade keeps the clock and the date readable.
        pictures.source.clear();
        pictures.source.add(1, 0, true);
        Fixtures::wallClock = {true, 2026, 12, 12, 6, 15, 30};
        Lockscreen lock;
        lock.setResourceName("Lasercutter");
        lock.init();
        ScreenGuard guard(lock.getScreen(), &lock);
        API::ResourceBrief resource{};
        resource.id = 1;
        std::strcpy(resource.name, "Lasercutter");
        resource.isHealthy = true;
        lock.setUsageInfo(resource);
        lock.loop();
        lv_obj_t *date = nullptr;
        const std::function<void(lv_obj_t *)> findDate = [&](lv_obj_t *object) {
            if (lv_obj_check_type(object, &lv_label_class) && std::strstr(lv_label_get_text(object), "12. Dezember")) date = object;
            for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) findDate(lv_obj_get_child(object, i));
        };
        lv_obj_update_layout(guard.root);
        findDate(guard.root);
        expect(date != nullptr, "The lock screen shows the date");
        expectColor(lv_obj_get_style_text_color(date, LV_PART_MAIN), DisplayTheme::text(), "Over a picture the date is in the text colour");
        lv_area_t dateArea;
        lv_obj_get_coords(date, &dateArea);
        expect(dateArea.y2 <= ResourcePicture::LockClockShadeBottom, "The darkest band reaches below the date");
        renderer.capture("resource-pictures-lock-bright");
        // The background behind the clock, left of it, against white text: at least 4.5:1 (WCAG AA).
        for (int y = 80; y <= dateArea.y2; y += 10)
        {
            const uint16_t shade = renderer.pixels[y * Renderer::width + 30];
            expect(contrast(shade, lv_color_to_u16(DisplayTheme::text())) >= 4.5,
                   "The shade behind the clock at y " + std::to_string(y) + " keeps white text readable");
        }
        Fixtures::wallClock = {};
    }

    // E: the details, with and without the picture behind the name and the status. Everything stays where it is.
    int32_t nameY[2] = {}, statusY[2] = {};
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
        lv_obj_update_layout(guard.root);
        lv_area_t status;
        lv_obj_get_coords(requireObject(guard.root, &lv_label_class, "Verfügbar"), &status);
        statusY[withPicture] = status.y1;
        lv_area_t name;
        lv_obj_get_coords(requireObject(guard.root, &lv_label_class, "Lasercutter"), &name);
        nameY[withPicture] = name.y1;
        renderer.capture(withPicture ? "resource-pictures-details" : "resource-pictures-details-none");
        if (withPicture)
        {
            resource.isUnderMaintenance = true;
            details.setResourceAndUsageDetails(resource);
            requireObject(guard.root, &lv_label_class, "In Wartung");
            renderer.capture("resource-pictures-details-maintenance");
            // In use by somebody: below the name, in the list's colour (full, danger), with the dot beside it.
            resource.isUnderMaintenance = false;
            resource.hasActiveUsage = true;
            std::strcpy(resource.activeUser, "sam");
            details.setResourceAndUsageDetails(resource);
            lv_obj_update_layout(guard.root);
            lv_obj_t *line = requireObject(guard.root, &lv_label_class, "Belegt von sam");
            expectColor(lv_obj_get_style_text_color(line, LV_PART_MAIN), DisplayTheme::danger(), "In use is in the list's colour");
            lv_area_t lineArea;
            lv_obj_get_coords(line, &lineArea);
            expect(lineArea.y1 > name.y2 && lineArea.y1 == statusY[1], "The status stands below the name, where it always is");
            renderer.capture("resource-pictures-details-in-use");
        }
    }
    expect(statusY[0] == statusY[1], "The status is at the same height with and without the picture");
    expect(nameY[0] == nameY[1], "The name is at the same height with and without the picture (" + std::to_string(nameY[0]) +
                                     ", " + std::to_string(nameY[1]) + ")");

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
        expect(imagesOf(guard.root, 136, 136).size() == (withPicture ? 1u : 0u), "One picture in the frame, or none");
        expect((checkRing(guard.root) != nullptr) == !withPicture, "The check ring only without the picture");
        renderer.capture(withPicture ? "resource-pictures-usage-started" : "resource-pictures-usage-started-none");
        if (withPicture)
        {
            // The picture is dropped (a list with a new version) while the result is up: it is not drawn any more.
            pictures.source.clear();
            status.loop();
            expect(imagesOf(guard.root, 136, 136).empty(), "A dropped picture leaves the frame");
            pictures.source.add(1, 30);
            status.loop();
            expect(imagesOf(guard.root, 136, 136).size() == 1 &&
                       lv_image_get_src(imagesOf(guard.root, 136, 136)[0]) == pictures.source.image(1, V::Badge),
                   "The new picture takes its place");
        }
    }
}
