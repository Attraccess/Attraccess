#include "introduction-fixtures.hpp"

#include "mbedtls/base64.h"

#include <set>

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

lv_obj_t *rowOf(const char *name) { return lv_obj_get_parent(lv_obj_get_parent(requireLabel(lv_screen_active(), name))); }
// The place of the picture: the first child of the row.
lv_obj_t *thumbOf(const char *name) { return lv_obj_get_child(rowOf(name), 0); }
lv_obj_t *detailsOf(const char *name) { return lv_obj_get_parent(requireLabel(lv_screen_active(), name)); }
}

// A tap on the picture of a row opens the resource like a tap on its name (ATT-1599), through the touch driver: with a
// picture, with the default picture and greyed in maintenance, signed in and out, after the picture arrived, changed or went,
// never while the list is busy, and never at the end of a swipe that scrolled the list.
void ReaderWorkflow::testThumbnailTaps()
{
    const char *type = "GET_RESOURCE_IMAGE";
    JsonDocument sent; // owns what the last request refers to
    const auto requested = [&](const char *field) -> JsonVariantConst { sent = server.last(type); return sent["data"]["payload"][field]; };
    // Every picture request on its way, answered with the same photograph.
    size_t served = 0;
    const auto serveAll = [&] {
        while (server.count(type) > served) {
            served = server.count(type);
            const std::string jpeg = fixture(std::string("resource-a-") + requested("variant").as<std::string>() + ".jpg");
            answer(*this, type, "\"offset\":0,\"size\":" + std::to_string(jpeg.size()) + ",\"data\":\"" + base64(jpeg) + "\"");
            pump(200);
        }
    };
    // A list of `count` machines; the ids in `maintenance` are in maintenance, those in `pictures` have one in `version`.
    const auto machines = [&](bool signedIn, int count, std::set<int> maintenance, std::set<int> pictures, const char *version) {
        JsonDocument doc;
        doc["messageId"] = ++listVersion;
        doc["revision"] = listVersion;
        if (server.count("REQUEST_RESOURCE_LIST")) doc["requestId"] = requestIdOf("REQUEST_RESOURCE_LIST");
        doc["authenticatedUsername"] = signedIn ? username : "";
        auto resources = doc["resources"].to<JsonArray>();
        for (int id = 1; id <= count; ++id) {
            auto resource = resources.add<JsonObject>();
            resource["id"] = id;
            resource["name"] = "Maschine " + std::to_string(id);
            resource["type"] = "machine";
            resource["isHealthy"] = true;
            if (maintenance.count(id)) resource["status"] = "maintenance";
            if (pictures.count(id)) resource["imageVersion"] = version;
            if (signedIn) { resource["hasIntroduction"] = true; resource["requiresSupervisor"] = false; }
        }
        std::string payload;
        serializeJson(doc, payload);
        server.push("RESOURCE_LIST", payload);
        pump();
    };
    std::vector<uint32_t> opened;
    Display::resourceListScreen.setResourceSelectionCallback([&](const API::ResourceBrief &resource) { opened.push_back(resource.id); });
    const auto opens = [&](lv_obj_t *object) { opened.clear(); touchCentre(object); return opened; };
    using Ids = std::vector<uint32_t>;

    for (const bool signedIn : {false, true}) {
        if (signedIn) login(false);
        // 1 with a picture, 2 with the default picture, 3 in maintenance (greyed while signed out).
        machines(signedIn, 3, {3}, {1}, "v1");
        serveAll();
        for (const uint32_t id : {1u, 2u, 3u}) {
            const std::string name = "Maschine " + std::to_string(id);
            assert(lv_obj_get_width(thumbOf(name.c_str())) == 72);
            assert(opens(thumbOf(name.c_str())) == Ids{id});
            assert(opens(detailsOf(name.c_str())) == Ids{id});
        }
        // A busy list ignores the picture like the name.
        Display::resourceListScreen.showActionProgress(FirmwareI18n::Text(FirmwareI18n::Message::PleaseWait), FirmwareI18n::Text::literal("Maschine 2"));
        opened.clear();
        lv_obj_send_event(thumbOf("Maschine 2"), LV_EVENT_CLICKED, nullptr);
        pump();
        assert(opened.empty());
        Display::resourceListScreen.hideActionProgress();
        pump();
        assert(opens(thumbOf("Maschine 2")) == Ids{2});
    }

    // The picture arrives, changes and goes while the list is shown: the new thumbnail opens the resource as well.
    machines(true, 3, {}, {1, 2}, "v2");
    serveAll();
    assert(opens(thumbOf("Maschine 1")) == Ids{1} && opens(thumbOf("Maschine 2")) == Ids{2});
    machines(true, 3, {}, {1, 2}, "v3");
    serveAll();
    assert(opens(thumbOf("Maschine 1")) == Ids{1});
    machines(true, 3, {}, {}, "");
    pump(300);
    assert(opens(thumbOf("Maschine 1")) == Ids{1} && opens(thumbOf("Maschine 2")) == Ids{2});

    // A swipe that starts on a picture scrolls the list (nine rows overflow it) and opens nothing.
    machines(true, 9, {}, {1}, "v4");
    serveAll();
    lv_obj_t *const list = lv_obj_get_parent(rowOf("Maschine 1"));
    lv_obj_update_layout(list);
    assert(lv_obj_get_scroll_bottom(list) > 40);
    const auto swipe = [&](lv_obj_t *object, int dy) {
        const lv_area_t area = areaOf(object);
        const int16_t x = (area.x1 + area.x2) / 2, y = (area.y1 + area.y2) / 2;
        for (int step = 0; step <= 8; ++step) { display.touch = {x, static_cast<int16_t>(y + dy * step / 8), true}; pump(40); }
        display.touch.pressed = false;
        pump();
    };
    opened.clear();
    int32_t scrolled = lv_obj_get_scroll_y(list);
    swipe(thumbOf("Maschine 1"), -120);
    assert(lv_obj_get_scroll_y(list) > scrolled + 20 && opened.empty());
    scrolled = lv_obj_get_scroll_y(list);
    swipe(thumbOf("Maschine 5"), 60);
    assert(lv_obj_get_scroll_y(list) < scrolled - 10 && opened.empty());

    // A picture that arrives in the middle of a swipe that started on its row does not stop the swipe.
    lv_obj_scroll_to_y(list, 0, LV_ANIM_OFF);
    machines(true, 9, {}, {1, 2}, "v5"); // asks for the pictures; the list is built now, before the finger is down
    lv_obj_t *const holder = thumbOf("Maschine 2");
    const lv_area_t area = areaOf(holder);
    const int16_t x = (area.x1 + area.x2) / 2, y = (area.y1 + area.y2) / 2;
    const auto finger = [&](int dy) { display.touch = {x, static_cast<int16_t>(y + dy), true}; pump(40); };
    opened.clear();
    for (const int dy : {0, -20, -40, -60}) finger(dy);
    const int32_t before = lv_obj_get_scroll_y(list);
    assert(before > 0);
    const size_t servedBefore = served;
    lv_obj_t *const defaultPicture = lv_obj_get_child(holder, 0);
    serveAll(); // the finger stays down while the pictures arrive and the thumbnails are swapped
    assert(served >= servedBefore + 2 && lv_obj_get_child(holder, 0) != defaultPicture);
    for (const int dy : {-80, -100, -120}) finger(dy);
    display.touch.pressed = false;
    pump();
    assert(lv_obj_get_scroll_y(list) > before + 20 && opened.empty());
    assert(thumbOf("Maschine 2") == holder); // only the picture inside was swapped
}
