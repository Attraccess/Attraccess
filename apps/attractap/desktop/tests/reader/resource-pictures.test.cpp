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

// The default picture (ATT-1600), or its greyed copy, is what an image shows.
bool showsDefault(lv_obj_t *image)
{
    const void *src = lv_image_get_src(image);
    return src == &resource_default_72_image || src == ResourcePicture::defaultPicture(ResourcePicture::Variant::Thumb, true);
}

// The thumbnails that show a picture of the resource itself (not the default one).
std::vector<lv_obj_t *> realThumbs(lv_obj_t *screen)
{
    auto found = imagesOf(screen, 72, 72);
    found.erase(std::remove_if(found.begin(), found.end(), showsDefault), found.end());
    return found;
}

// The thumbnail of a row is the picture inside the tappable holder that is the row's first child (ATT-1599).
lv_obj_t *thumbOf(const char *name)
{
    return lv_obj_get_child(lv_obj_get_child(lv_obj_get_parent(lv_obj_get_parent(requireLabel(lv_screen_active(), name))), 0), 0);
}
bool rowShowsDefault(const char *name) { return showsDefault(thumbOf(name)); }

// Whether a pixel of the picture an image shows has no colour (red, green and blue alike, within RGB565 rounding).
bool greyAt(lv_obj_t *image, uint32_t x, uint32_t y)
{
    const auto *source = static_cast<const lv_image_dsc_t *>(lv_image_get_src(image));
    const uint16_t pixel = reinterpret_cast<const uint16_t *>(source->data)[y * source->header.w + x];
    const uint32_t red = (pixel >> 11) * 255 / 31, green = (pixel >> 5 & 0x3F) * 255 / 63, blue = (pixel & 0x1F) * 255 / 31;
    return red / 9 == green / 9 && green / 9 == blue / 9;
}

// What the reader keeps of the pictures (the application registers it as the screens' source).
ResourcePictures &kept() { return *static_cast<ResourcePictures *>(ResourcePicture::source()); }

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
    const auto rowPictures = [&] { return realThumbs(lv_screen_active()); };
    // The thumbnail of a row is its first child; a tap on it opens the resource like a tap on the name (ATT-1599).
    const auto tapThumb = [&](const char *name) {
        lv_obj_t *const row = lv_obj_get_parent(lv_obj_get_parent(requireLabel(lv_screen_active(), name)));
        lv_obj_t *const thumb = lv_obj_get_child(row, 0);
        assert(lv_obj_get_width(thumb) == 72 && lv_obj_has_flag(thumb, LV_OBJ_FLAG_CLICKABLE));
        lv_obj_send_event(thumb, LV_EVENT_CLICKED, nullptr);
        pump();
    };

    // The list before anybody signs in: the default picture first, the pictures as they arrive, one request at a time.
    imageVersions = {{1, "v1"}, {2, "v1"}};
    list(false);
    assert(server.count(type) == 1);
    assert(requested("resourceId").as<int>() == 1 && requested("variant").as<std::string>() == "thumb" &&
           requested("version").as<std::string>() == "v1" && requested("offset").as<int>() == 0);
    assert(rowShowsDefault("Lasercutter") && rowShowsDefault("CNC Fräse") && rowPictures().empty());
    display.capture(output, "pic-01-list-default");
    // A picture that arrives replaces the thumbnail only: the rows stay (and with them a press or a scroll).
    lv_obj_t *const laserRow = lv_obj_get_parent(label(lv_screen_active(), "Lasercutter"));
    serveAll();
    assert(idle());
    assert(rowPictures().size() == 2 && !rowShowsDefault("CNC Fräse"));
    assert(lv_obj_get_parent(label(lv_screen_active(), "Lasercutter")) == laserRow);
    assert(server.count(type) == 2); // a picture that fits one piece is one request; the door has none
    display.capture(output, "pic-02-list-signed-out");

    // In maintenance the picture is greyed.
    serverStatus = "maintenance";
    list(false);
    assert(idle() && rowPictures().size() == 2);
    assert(greyAt(rowPictures()[0], 36, 36) && greyAt(rowPictures()[0], 10, 60));
    assert(!greyAt(rowPictures()[1], 36, 36) || !greyAt(rowPictures()[1], 10, 60));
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
    // The lock screen stays loaded behind the details, without the background: that may be freed meanwhile.
    assert(imagesOf(Display::lockscreen.getScreen(), 480, 480).empty());
    assert(requested("variant").as<std::string>() == "banner");
    assert(imagesOf(lv_screen_active(), 480, 190).empty());
    // The picture comes behind the name and the status; nothing moves.
    const auto places = [] {
        std::vector<lv_area_t> found;
        for (const char *text : {"CNC Fräse", "Einweisung nötig", "Einweisung fehlt"}) found.push_back(areaOf(requireLabel(lv_screen_active(), text)));
        return found;
    };
    const auto before = places();
    serveAll();
    pump(100);
    assert(imagesOf(lv_screen_active(), 480, 190).size() == 1);
    expectTexts({"CNC Fräse", "Einweisung nötig"});
    const auto after = places();
    assert(std::equal(before.begin(), before.end(), after.begin(), sameArea));
    display.capture(output, "pic-06-details-banner");
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen) && rowPictures().size() == 2 && idle());
    // Back on the list, only the thumbnails are kept; the big pictures are freed once no screen can draw them.
    assert(kept().readyCount() == 2);
    hostAdvanceMillis(1600); pump();
    assert(kept().pendingGraveyard() == 0);
    display.capture(output, "pic-07-list-signed-in");

    // The picture opens the resource like its name does.
    tapThumb("Lasercutter");
    assert(onScreen(Display::resourceDetailsScreen) && shown("Lasercutter"));
    serveAll();
    pump(100);
    click(LV_SYMBOL_LEFT);
    assert(onScreen(Display::resourceListScreen) && rowPictures().size() == 2 && idle());

    // A picture that changes while the list is shown: default picture, then the new one.
    const uint32_t oldPixels = pixelsOf(rowPictures()[0]);
    imageVersions[1] = "v2";
    list();
    assert(requested("resourceId").as<int>() == 1 && requested("version").as<std::string>() == "v2");
    assert(rowShowsDefault("Lasercutter") && rowPictures().size() == 1);
    const auto count = server.count(type);
    answer(*this, type, "\"offset\":0,\"size\":" + std::to_string(fixture("resource-b-thumb.jpg").size()) + ",\"data\":\"" +
                            base64(fixture("resource-b-thumb.jpg")) + "\"");
    pump(300);
    assert(server.count(type) == count);
    assert(rowPictures().size() == 2 && pixelsOf(rowPictures()[0]) != oldPixels);
    display.capture(output, "pic-08-list-changed");

    // A picture that is taken away; the details of a resource without one are what they were.
    imageVersions.erase(1);
    list();
    assert(rowPictures().size() == 1 && rowShowsDefault("Lasercutter") && idle());
    display.capture(output, "pic-09-list-removed");
    tapThumb("Lasercutter"); // the default picture opens it as well
    assert(onScreen(Display::resourceDetailsScreen) && idle());
    assert(imagesOf(lv_screen_active(), 480, 190).empty());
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
    testResourcePictureFailures();
}

// Prices, running cost and a top-up (ATT-1570) around the pictures: the price fits beside the thumbnail, the details
// show the banner and the billing line, and only the result of a usage shows a picture.
void ReaderWorkflow::testBillingBesidePictures()
{
    const char *type = "GET_RESOURCE_IMAGE";
    const auto serve = [&](const std::string &set) {
        const std::string variant = server.last(type)["data"]["payload"]["variant"].as<std::string>();
        const std::string jpeg = fixture("resource-" + set + "-" + variant + ".jpg");
        for (size_t offset = 0; offset < jpeg.size(); offset += 4000)
            answer(*this, type, "\"offset\":" + std::to_string(offset) + ",\"size\":" + std::to_string(jpeg.size()) + ",\"data\":\"" +
                                    base64(jpeg.substr(offset, 4000)) + "\"");
        pump(300);
    };
    imageVersions = {{1, "p1"}};
    billingCurrency = "EUR";
    prices[0] = R"({"use":"1,00 EUR","min":"0,25 EUR"})";
    active = false;
    login();
    if (server.last(type)["data"]["payload"]["version"].as<std::string>() == "p1") serve("a");
    assert(realThumbs(lv_screen_active()).size() == 1 && rowShowsDefault("CNC Fräse") && shown("€"));
    const auto insideButton = [&](const char *price) {
        auto *line = requireLabel(lv_screen_active(), price);
        const lv_area_t text = areaOf(line), button = areaOf(lv_obj_get_parent(line));
        return text.x1 >= button.x1 && text.x2 <= button.x2 && text.y1 > button.y1 && text.y2 < button.y2;
    };
    assert(insideButton("1,00 EUR\n+ 0,25 EUR/Min."));
    display.capture(output, "pic-13-list-prices");
    // A price with a factor never stands there without it.
    prices[0] = R"({"use":"1,00 EUR","min":"0,25 EUR","factor":50})"; list();
    assert(insideButton("1,00 EUR\n+ 0,25 EUR/Min. · 50 %"));
    prices[0] = R"({"items":true,"factor":50})"; list();
    assert(insideButton("Preis: siehe Details"));
    prices[0] = R"({"min":"0,25 EUR","factor":50})"; list();
    assert(insideButton("0,25 EUR/Min. · 50 %"));
    prices[0] = R"({"use":"1,00 EUR","min":"0,25 EUR"})"; list();

    click("Lasercutter");
    serve("a");
    const auto banner = [&] { return imagesOf(lv_screen_active(), 480, 190); };
    display.capture(output, "pic-14-details-price");
    assert(banner().size() == 1 && shown("Verfügbar") && shown("1,00 EUR + 0,25 EUR/Min."));
    active = true; list();
    assert(banner().size() == 1 && shown("Sitzung beenden") && shown("Laden ..."));
    display.capture(output, "pic-15-details-cost");

    // To the balance and through a payment: the picture is back on the details, and the top-up has the check ring.
    click(LV_SYMBOL_LEFT); // the balance button is on the list (ATT-1595)
    click("€");
    answer(*this, "BILLING_GET_BALANCE", R"("balance":"24,50 EUR","negative":false,"currency":"EUR","topUpAvailable":true,"runningSession":true)");
    assert(banner().empty());
    click("Guthaben aufladen");
    click("20 EUR");
    answer(*this, "BILLING_TOPUP_START", R"("topUpId":701,"amount":"20,00 EUR","terminal":"Werkstatt")");
    server.push("BILLING_TOPUP_RESULT", R"({"topUpId":701,"status":"paid","amount":"20,00 EUR","balance":"44,50 EUR"})"); pump();
    assert(shown("Aufgeladen") && imagesOf(lv_screen_active(), 136, 136).empty());
    display.capture(output, "pic-16-topped-up");
    click("OK");
    assert(onScreen(Display::resourceListScreen));
    click("Lasercutter");
    assert(onScreen(Display::resourceDetailsScreen) && shown("Sitzung beenden"));
    if (banner().empty()) serve("a");
    assert(banner().size() == 1);
    click("Abmelden");
    active = false;
    billingCurrency.clear();
    prices[0].clear();
    list(false);
}

// Pictures that do not come: the default picture stays, and the reader asks again with a list a minute later, not with every
// list. The CNC Fräse (resource 2) changes its picture each time, so each case starts with a fresh request.
void ReaderWorkflow::testResourcePictureFailures()
{
    const char *type = "GET_RESOURCE_IMAGE";
    JsonDocument sent;
    const auto requested = [&](const char *field) -> JsonVariantConst { sent = server.last(type); return sent["data"]["payload"][field]; };
    const auto idle = [&] { const auto count = server.count(type); pump(400); return server.count(type) == count; };
    // A new list that asks for nothing.
    const auto quietList = [&] { const auto count = server.count(type); list(false); pump(400); return server.count(type) == count; };
    const auto piece = [&](size_t offset, const std::string &bytes, size_t size) {
        answer(*this, type, "\"offset\":" + std::to_string(offset) + ",\"size\":" + std::to_string(size) + ",\"data\":\"" +
                                base64(bytes) + "\"");
    };
    const std::string thumb = fixture("resource-b-thumb.jpg");
    const auto change = [&](const char *version) {
        const auto before = server.count(type);
        imageVersions[2] = version;
        list(false);
        assert(server.count(type) == before + 1 && requested("resourceId").as<int>() == 2 &&
               requested("version").as<std::string>() == version && requested("offset").as<int>() == 0);
    };
    click("Abmelden");
    list(false);
    assert(onScreen(Display::resourceListScreen) && idle());

    // Not available: the default picture stays and no list within the minute asks again.
    change("f1");
    answer(*this, type, "\"error\":\"IMAGE_NOT_AVAILABLE\"");
    assert(idle() && rowShowsDefault("CNC Fräse") && kept().failedCount() == 1);
    assert(quietList() && rowShowsDefault("CNC Fräse"));
    hostAdvanceMillis(30000);
    assert(quietList() && rowShowsDefault("CNC Fräse"));

    // A file that is no JPEG: it cannot be shown.
    change("f2");
    piece(0, std::string(600, 'x'), 600);
    assert(idle() && rowShowsDefault("CNC Fräse") && kept().failedCount() == 1);

    // The server made the picture again between two pieces: the second says another size and is not taken.
    change("f3");
    piece(0, thumb.substr(0, 700), thumb.size());
    assert(requested("offset").as<size_t>() == 700);
    piece(700, thumb.substr(700), thumb.size() + 1);
    assert(idle() && rowShowsDefault("CNC Fräse") && kept().failedCount() == 1);

    // No answer at all.
    change("f4");
    hostAdvanceMillis(21000); pump();
    assert(idle() && rowShowsDefault("CNC Fräse") && kept().failedCount() == 1);

    // The connection drops while a piece is on its way: back online, the rest is asked for from where it stopped.
    change("f5");
    piece(0, thumb.substr(0, 700), thumb.size());
    assert(requested("offset").as<size_t>() == 700);
    const auto lost = requestIdOf(type);
    State::setWebsocketState(false, "reader.test", 80, false); pump();
    State::setWebsocketState(true, "reader.test", 80, false);
    State::setApiState(true, "Test reader"); list(false); pump();
    assert(requestIdOf(type) != lost && requested("resourceId").as<int>() == 2 && requested("offset").as<size_t>() == 700);
    piece(700, thumb.substr(700), thumb.size());
    pump(300);
    assert(onScreen(Display::resourceListScreen) && !rowShowsDefault("CNC Fräse") && realThumbs(lv_screen_active()).size() == 2);

    // A picture that failed is fetched again with the first list a minute after the failure.
    change("f6");
    answer(*this, type, "\"error\":\"IMAGE_NOT_AVAILABLE\"");
    assert(idle() && rowShowsDefault("CNC Fräse"));
    hostAdvanceMillis(61000);
    const auto before = server.count(type);
    list(false);
    assert(server.count(type) == before + 1 && requested("resourceId").as<int>() == 2 && requested("version").as<std::string>() == "f6");
    piece(0, thumb, thumb.size());
    pump(300);
    assert(idle() && !rowShowsDefault("CNC Fräse") && kept().failedCount() == 0);
    display.capture(output, "pic-12-list-after-retry");
}
