#include "introduction-fixtures.hpp"

#include "mbedtls/base64.h"

namespace
{
std::string fixture(const std::string &name)
{
    std::ifstream file(std::filesystem::path(__FILE__).parent_path() / "fixtures" / name, std::ios::binary);
    if (!file) throw std::runtime_error("Missing fixture " + name);
    return {std::istreambuf_iterator<char>(file), {}};
}

std::string base64(const std::string &bytes)
{
    size_t length = 0;
    std::string text((bytes.size() + 2) / 3 * 4 + 1, '\0');
    mbedtls_base64_encode(reinterpret_cast<unsigned char *>(text.data()), text.size(), &length,
                          reinterpret_cast<const unsigned char *>(bytes.data()), bytes.size());
    text.resize(length);
    return text;
}

// The pictures on a screen: images of exactly this size that are not hidden.
std::vector<lv_obj_t *> imagesOf(lv_obj_t *screen, int32_t width, int32_t height)
{
    lv_obj_update_layout(screen);
    std::vector<lv_obj_t *> found;
    const std::function<void(lv_obj_t *)> visit = [&](lv_obj_t *object) {
        if (lv_obj_check_type(object, &lv_image_class) && !lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN) &&
            lv_obj_get_width(object) == width && lv_obj_get_height(object) == height)
            found.push_back(object);
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) visit(lv_obj_get_child(object, i));
    };
    visit(screen);
    return found;
}

// What the picture holds, to tell one picture from another.
uint32_t pixelsOf(lv_obj_t *image)
{
    const auto *source = static_cast<const lv_image_dsc_t *>(lv_image_get_src(image));
    uint32_t sum = 2166136261u;
    for (uint32_t i = 0; source && i < source->data_size; ++i) sum = (sum ^ source->data[i]) * 16777619u;
    return sum;
}
}

// The pictures of resources (ATT-1574): in the list, on the lock screen, in the details and in the result of a start.
// The pictures are what the server's own code makes of two test photographs (the four sizes, cut around the machine).
void ReaderWorkflow::testResourcePictures()
{
    const char *type = "GET_RESOURCE_IMAGE";
    JsonDocument sent; // owns what requested() refers to
    const auto requested = [&](const char *field) -> JsonVariantConst { sent = server.last(type); return sent["data"]["payload"][field]; };
    // The picture of the last request in its pieces; true when the answer's last piece brought the request for another.
    const auto serveNext = [&](const char *set) {
        const std::string variant = requested("variant").as<std::string>();
        const std::string jpeg = fixture(std::string("resource-") + set + "-" + variant + ".jpg");
        size_t offset = requested("offset").as<size_t>();
        assert(offset == 0);
        while (offset < jpeg.size()) {
            assert(requested("offset").as<size_t>() == offset);
            const std::string piece = jpeg.substr(offset, 4000);
            const auto before = server.count(type);
            answer(*this, type, "\"offset\":" + std::to_string(offset) + ",\"size\":" + std::to_string(jpeg.size()) +
                                     ",\"data\":\"" + base64(piece) + "\"");
            offset += piece.size();
            if (offset >= jpeg.size()) return server.count(type) > before;
        }
        return false;
    };
    // Every request on its way, one after the other: resource 1 is picture "a", the others "b".
    const auto serveAll = [&] {
        do { assert(server.count(type)); } while (serveNext(requested("resourceId").as<int>() == 1 ? "a" : "b"));
    };
    const auto idle = [&] { const auto count = server.count(type); pump(400); return server.count(type) == count; };
    const auto rowPictures = [&] { return imagesOf(lv_screen_active(), 72, 72); };

    // The list before anybody signs in: initials first, the pictures as they arrive, one request at a time.
    imageVersions = {{1, "v1"}, {2, "v1"}};
    list(false);
    assert(server.count(type) == 1);
    assert(requested("resourceId").as<int>() == 1 && requested("variant").as<std::string>() == "thumb" &&
           requested("version").as<std::string>() == "v1" && requested("offset").as<int>() == 0);
    assert(shown("L") && shown("CF") && rowPictures().empty());
    display.capture(output, "pic-01-list-initials");
    serveAll();
    assert(idle());
    assert(rowPictures().size() == 2 && !shown("CF"));
    assert(server.count(type) == 2); // a picture that fits one piece is one request; the door has none
    display.capture(output, "pic-02-list-signed-out");

    // In maintenance the picture is greyed.
    serverStatus = "maintenance";
    list(false);
    assert(idle() && rowPictures().size() == 2);
    assert(lv_obj_get_style_image_recolor_opa(rowPictures()[0], LV_PART_MAIN) == LV_OPA_60);
    assert(lv_obj_get_style_image_recolor_opa(rowPictures()[1], LV_PART_MAIN) == LV_OPA_TRANSP);
    display.capture(output, "pic-03-list-maintenance");
    serverStatus.clear();
    list(false);

    // The lock screen of one resource: the built-in background until the picture is there, then the picture.
    click("CNC Fräse");
    assert(onScreen(Display::lockscreen));
    assert(requested("resourceId").as<int>() == 2 && requested("variant").as<std::string>() == "background");
    assert(imagesOf(lv_screen_active(), 480, 480).empty());
    display.capture(output, "pic-04-lock-without-picture");
    serveAll();
    assert(imagesOf(lv_screen_active(), 480, 480).size() == 1);
    display.capture(output, "pic-05-lock-with-picture");

    // The details: the banner (and, for the result of a start, the badge) of the resource.
    login();
    assert(onScreen(Display::resourceDetailsScreen));
    assert(requested("variant").as<std::string>() == "banner");
    assert(imagesOf(lv_screen_active(), 480, 190).empty());
    serveAll();
    pump(100);
    assert(imagesOf(lv_screen_active(), 480, 190).size() == 1 && shown("Verfügbar"));
    display.capture(output, "pic-06-details-banner");
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen) && rowPictures().size() == 2 && idle());
    display.capture(output, "pic-07-list-signed-in");

    // A picture that changes while the list is shown: initials, then the new one.
    const uint32_t before = pixelsOf(rowPictures()[0]);
    imageVersions[1] = "v2";
    list();
    assert(requested("resourceId").as<int>() == 1 && requested("version").as<std::string>() == "v2");
    assert(shown("L") && rowPictures().size() == 1);
    const auto count = server.count(type);
    answer(*this, type, "\"offset\":0,\"size\":" + std::to_string(fixture("resource-b-thumb.jpg").size()) + ",\"data\":\"" +
                            base64(fixture("resource-b-thumb.jpg")) + "\"");
    pump(300);
    assert(server.count(type) == count);
    assert(rowPictures().size() == 2 && pixelsOf(rowPictures()[0]) != before);
    display.capture(output, "pic-08-list-changed");

    // A picture that is taken away; the details of a resource without one are what they were.
    imageVersions.erase(1);
    list();
    assert(rowPictures().size() == 1 && shown("L") && idle());
    display.capture(output, "pic-09-list-removed");
    click("Lasercutter");
    assert(onScreen(Display::resourceDetailsScreen) && idle());
    assert(imagesOf(lv_screen_active(), 480, 190).empty() && !shown("Verfügbar"));
    display.capture(output, "pic-10-details-without-picture");
    click(LV_SYMBOL_LEFT);

    // Starting from the list: the picture of the resource comes with the result.
    imageVersions[1] = "v3";
    list();
    serveAll();
    pump(300); // the thumbnail is decoded before the next picture is asked for
    assert(rowPictures().size() == 2);
    const auto starts = server.count("START_RESOURCE_USAGE_SESSION");
    click("Start");
    assert(server.count("START_RESOURCE_USAGE_SESSION") == starts + 1);
    pump(300);
    assert(requested("resourceId").as<int>() == 1 && requested("variant").as<std::string>() == "badge");
    serveAll();
    server.push("START_RESOURCE_USAGE_SESSION", R"({"success":true})"); pump();
    active = true; list();
    assert(onScreen(Display::statusScreen) && label(lv_screen_active(), "Nutzung gestartet"));
    assert(imagesOf(lv_screen_active(), 136, 136).size() == 1);
    display.capture(output, "pic-11-usage-started");
    clearStatus();
}
