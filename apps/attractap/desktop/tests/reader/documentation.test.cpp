#include "introduction-fixtures.hpp"

#include "mbedtls/base64.h"

namespace
{
std::string fixture(const char *name)
{
    std::ifstream file(std::filesystem::path(__FILE__).parent_path() / "fixtures" / name, std::ios::binary);
    if (!file) throw std::runtime_error(std::string("Missing fixture ") + name);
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
}

// Reading the documentation (ATT-1568) with what the server makes of a real document
// (documentation-compiler.spec.ts checks that documentation.json is the server's output).
void ReaderWorkflow::testDocumentation()
{
    const char *type = "GET_DOCUMENTATION", *image = "GET_DOCUMENTATION_IMAGE";
    const std::string web = "https://werkstatt.example.org/resources/12/documentation";
    JsonDocument document;
    assert(!deserializeJson(document, fixture("documentation.json")));
    const auto onDetails = [] { return onScreen(Display::resourceDetailsScreen); };
    const auto reading = [] { return onScreen(Display::documentationScreen); };
    JsonDocument sent; // owns what requested() refers to
    const auto requested = [&](const char *field) -> JsonVariantConst { sent = server.last(type); return sent["data"]["payload"][field]; };
    const auto reply = [&](const std::string &body) { answer(*this, type, body); };
    // The server's answer to the request on its way; `version` like the server's.
    const auto serve = [&](bool truncated = false, bool withWeb = true) {
        const JsonDocument last = server.last(type);
        const JsonObjectConst request = last["data"]["payload"];
        JsonDocument body;
        body["requestId"] = request["requestId"];
        body["kind"] = "markdown"; body["version"] = "v1"; body["truncated"] = truncated;
        if (withWeb) body["webUrl"] = web; else body["webUrl"] = nullptr;
        if (request["page"].isNull()) {
            for (JsonObject page : document["pages"].as<JsonArray>()) {
                auto entry = body["pages"].add<JsonObject>();
                entry["title"] = page["title"]; entry["chapter"] = page["chapter"]; entry["part"] = page["part"];
            }
        } else {
            const JsonObject page = document["pages"][request["page"].as<int>()];
            body["page"] = request["page"]; body["blocks"] = page["blocks"];
            auto links = body["links"].to<JsonArray>();
            for (JsonObject link : page["links"].as<JsonArray>()) {
                auto entry = links.add<JsonObject>();
                entry["url"] = link["url"]; entry["title"] = link["title"]; entry["qrUrl"] = link["url"];
            }
        }
        std::string text; serializeJson(body, text); server.push(type, text); pump();
    };
    const auto scroller = [] { return lv_obj_get_child(lv_screen_active(), 2); };
    const auto scrollDown = [&] { lv_obj_scroll_by_bounded(scroller(), 0, -2000, LV_ANIM_OFF); pump(); };
    const std::string jpeg = fixture("picture.jpg");
    const auto servePicture = [&] {
        for (size_t offset = 0; offset < jpeg.size(); offset += 4000) {
            assert(server.last(image)["data"]["payload"]["offset"].as<size_t>() == offset);
            assert(server.last(image)["data"]["payload"]["image"].as<int>() == 0);
            answer(*this, image, "\"image\":0,\"offset\":" + std::to_string(offset) + ",\"size\":" + std::to_string(jpeg.size()) +
                                     ",\"width\":440,\"height\":239,\"data\":\"" + base64(jpeg.substr(offset, 4000)) + "\"");
        }
        pump(500);
        assert(Display::documentationScreen.pictureCount() == 1);
    };
    const auto boxOf = [](const char *text) { return lv_obj_get_parent(requireLabel(lv_screen_active(), text)); };
    const auto shownPicture = [&] {
        const std::function<lv_obj_t *(lv_obj_t *)> find = [&](lv_obj_t *object) -> lv_obj_t * {
            if (lv_obj_check_type(object, &lv_image_class)) return object;
            for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i)
                if (auto *found = find(lv_obj_get_child(object, i))) return found;
            return nullptr;
        };
        auto *picture = find(scroller());
        assert(picture);
        return picture;
    };
    // A picture is only looked at: a finger on it leaves the page as it is, at the same place.
    const auto touchDoesNothing = [&](lv_obj_t *object) {
        lv_obj_scroll_to_view_recursive(object, LV_ANIM_OFF);
        const int32_t place = lv_obj_get_scroll_y(scroller());
        touchCentre(object);
        assert(lv_obj_get_scroll_y(scroller()) == place);
        assert(reading() && shown("2. Vor dem Start") && !shown("Anleitung auf dem Handy"));
    };

    // The button: with a session, without an introduction and under maintenance; alone or beside "Problem melden".
    login(false);
    IntroductionScenario scenario; scenario.introduced = true;
    pushIntroductionList(*this, scenario);
    click("CNC Fräse");
    // Both are tiles of the same size, one after the other.
    const auto guide = areaOf(buttonOf(lv_screen_active(), "Anleitung")), report = areaOf(buttonOf(lv_screen_active(), "Problem melden"));
    assert(lv_area_get_width(&guide) == lv_area_get_width(&report) && lv_area_get_height(&guide) == lv_area_get_height(&report));
    assert(guide.y1 < report.y1 || (guide.y1 == report.y1 && guide.x2 < report.x1));
    display.capture(output, "docs-01-details");
    for (int state = 0; state < 3; ++state) {
        IntroductionScenario other; other.introduced = state != 0; other.underMaintenance = state == 1; other.ownSession = state == 2;
        pushIntroductionList(*this, other);
        assert(label(lv_screen_active(), "Anleitung") && !lv_obj_has_flag(buttonOf(lv_screen_active(), "Anleitung"), LV_OBJ_FLAG_HIDDEN));
        if (state == 2) display.capture(output, "docs-02-own-session");
    }
    scenario.documentation = false;
    pushIntroductionList(*this, scenario);
    assert(!shown("Anleitung"));
    scenario.documentation = true;
    pushIntroductionList(*this, scenario);

    // Nothing comes: the error, and Back.
    click("Anleitung");
    assert(reading() && shown("Anleitung wird geladen") && requested("resourceId").as<int>() == 12 && requested("page").isNull());
    display.capture(output, "docs-03-loading");
    pump(20100);
    assert(shown("Anleitung nicht geladen"));
    display.capture(output, "docs-04-not-loaded");
    click("Nochmal");
    assert(reading() && server.count(type) == 2);
    serve();

    // The chapters.
    assert(shown("Sicherheit") && shown("Vor dem Start") && shown("Störungen"));
    display.capture(output, "docs-05-contents");
    click("Sicherheit");
    assert(requested("page").as<int>() == 0 && requested("version").as<std::string>() == "v1");
    serve();
    assert(shown("1. Sicherheit") && shown("Verboten"));
    display.capture(output, "docs-06-chapter");
    scrollDown();
    display.capture(output, "docs-07-chapter-end");

    // The picture: its place is reserved, it comes in pieces, and a tap on it does nothing in any state.
    click("Weiter");
    serve();
    assert(shown("2. Vor dem Start"));
    scrollDown();
    assert(label(lv_screen_active(), "Bild wird geladen"));
    display.capture(output, "docs-08-picture-loading");
    touchDoesNothing(boxOf("Bild wird geladen"));
    servePicture();
    scrollDown();
    display.capture(output, "docs-09-picture");
    assert(lv_obj_get_child_count(boxOf("Bild: Schaltplan")) == 1); // the server has no picture for the reader: nothing but the description
    touchDoesNothing(boxOf("Bild: Schaltplan"));
    touchDoesNothing(shownPicture());
    display.capture(output, "docs-20-picture-touched");
    // A finger that starts on the picture scrolls the page.
    {
        const int32_t before = lv_obj_get_scroll_y(scroller());
        swipe(shownPicture(), 80);
        pump(500);
        assert(lv_obj_get_scroll_y(scroller()) <= before - 40);
        assert(reading() && shown("2. Vor dem Start"));
    }
    // The whole documentation opens on the phone from the header.
    click("Aufs Handy");
    assert(shown("Anleitung auf dem Handy") && shown("werkstatt.example.org/resources/12/documentation"));
    display.capture(output, "docs-10-phone");
    click("Zurück");
    assert(shown("2. Vor dem Start"));
    // A touch on a picture starts the reading time again, like one elsewhere on the page.
    scrollDown();
    servePicture();
    pump(108000);
    assert(!textStarting("Abmeldung in ").empty() && !shown("Weiter"));
    touchDoesNothing(shownPicture());
    assert(textStarting("Abmeldung in ").empty() && shown("Weiter"));
    pump(100000);
    assert(reading() && shown("Weiter"));

    // Code, and a link that opens its own code.
    click("Weiter");
    serve();
    display.capture(output, "docs-11-code-and-link");
    {
        lv_obj_t *link = nullptr;
        const std::function<void(lv_obj_t *)> find = [&](lv_obj_t *object) {
            if (lv_obj_check_type(object, &lv_spangroup_class) && lv_obj_has_flag(object, LV_OBJ_FLAG_CLICKABLE)) link = object;
            for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) find(lv_obj_get_child(object, i));
        };
        find(lv_screen_active());
        assert(link);
        // The linked words are in the last line.
        const auto area = areaOf(link);
        display.touch = {static_cast<int16_t>(area.x1 + 50), static_cast<int16_t>(area.y2 - 10), true}; pump();
        display.touch.pressed = false; pump();
    }
    assert(shown("Anleitung des Herstellers") && shown("Link aus der Anleitung"));
    display.capture(output, "docs-12-link");
    click("Zurück");

    // Tables, and the last page with the end of a document that is too long.
    click("Weiter");
    serve();
    display.capture(output, "docs-13-tables");
    scrollDown();
    display.capture(output, "docs-14-wide-table");
    click("Weiter");
    serve(true);
    assert(shown("5. Störungen") && shown("Fertig"));
    scrollDown();
    display.capture(output, "docs-15-too-long");
    click("Auf dem Handy weiterlesen");
    assert(shown("Anleitung auf dem Handy"));
    click("Zurück");
    click("Inhalt");
    assert(shown("Vor dem Start"));

    // Edited while it is read: the new document from its beginning.
    click("Bedienung");
    reply(R"("error":"DOCUMENTATION_CHANGED")");
    assert(requested("page").isNull() && requested("version").isNull());
    serve(false, false);
    assert(shown("Sicherheit") && !shown("Aufs Handy")); // without a public address there is nothing to scan

    // Two minutes to read; the last 15 seconds are announced and a touch starts the time again.
    click("Sicherheit");
    serve(false, false);
    pump(100000);
    assert(reading() && !label(lv_screen_active(), "Abmeldung in 15 s. Zum Weiterlesen tippen."));
    pump(8000);
    assert(shown("Abmeldung in 12 s. Zum Weiterlesen tippen.") && !shown("Weiter"));
    display.capture(output, "docs-16-sign-out-warning");
    display.touch = {240, 250, true}; pump(); display.touch.pressed = false; pump();
    assert(shown("Weiter"));
    pump(121000);
    assert(!State::getApiState().userAuthenticated && onScreen(Display::resourceListScreen));

    // "Next" fails: back to the page that was read, or the chapters. The error screen has the usual half minute.
    login(false);
    pushIntroductionList(*this, scenario);
    click("CNC Fräse"); click("Anleitung");
    serve();
    click("Sicherheit");
    pump(20100);
    assert(shown("Anleitung nicht geladen"));
    click("Zurück");
    assert(reading() && shown("Vor dem Start"));
    click("Sicherheit");
    serve();
    click("Weiter");
    reply(R"("error":"REQUEST_FAILED")");
    click("Zurück");
    assert(reading() && shown("1. Sicherheit"));
    click("Weiter");
    reply(R"("error":"RESOURCE_NOT_ASSOCIATED_WITH_READER")");
    assert(shown("Die Anleitung ist hier nicht mehr verfügbar.") && !shown("Nochmal"));
    click("OK");
    assert(onDetails());

    // A page that is too much for the reader opens on the phone; the chapters are still there.
    click("Anleitung"); serve();
    click("Sicherheit");
    reply("\"kind\":\"url\",\"url\":\"" + web + "\",\"webUrl\":\"" + web + "\",\"qrUrl\":\"" + web + "\"");
    assert(shown("werkstatt.example.org/resources/12/documentation"));
    click("Zurück");
    assert(reading() && shown("Vor dem Start"));
    click("Zurück");
    assert(onDetails());

    // A picture that cannot be shown shows its description and a tap on it does nothing: refused, no answer, the wrong piece, no JPEG.
    const std::string noJpeg(100, 'x');
    for (int failure = 0; failure < 4; ++failure) {
        click("Anleitung"); serve();
        click("Vor dem Start"); serve();
        scrollDown();
        assert(requested("page").as<int>() == 1 && label(lv_screen_active(), "Bild wird geladen"));
        if (failure == 0) answer(*this, image, R"("image":0,"offset":0,"error":"IMAGE_NOT_AVAILABLE")");
        else if (failure == 1) pump(20100);
        else answer(*this, image, "\"image\":0,\"offset\":" + std::string(failure == 2 ? "7" : "0") +
                                      ",\"size\":100,\"width\":440,\"height\":239,\"data\":\"" + base64(noJpeg) + "\"");
        pump(500);
        assert(Display::documentationScreen.pictureCount() == 0 && !label(lv_screen_active(), "Bild wird geladen"));
        auto *failed = boxOf("Bild: Nullpunkt-Taster auf dem Werkstück");
        assert(lv_obj_get_child_count(failed) == 1); // nothing but the description
        if (failure == 0) display.capture(output, "docs-19-picture-refused");
        touchDoesNothing(failed);
        click("Inhalt"); click("Zurück");
        assert(onDetails());
    }
    click("Anleitung");
    pump(20100);
    assert(shown("Anleitung nicht geladen"));
    pump(30500);
    assert(!State::getApiState().userAuthenticated);

    // Elsewhere it is still half a minute.
    login(false);
    pushIntroductionList(*this, scenario);
    click("CNC Fräse"); click("Anleitung");
    reply("\"kind\":\"url\",\"url\":\"https://www.hersteller.example.com/cnc.pdf\",\"webUrl\":\"" + web + "\",\"qrUrl\":\"https://www.hersteller.example.com/cnc.pdf\"");
    assert(shown("Anleitung") && shown("www.hersteller.example.com/cnc.pdf"));
    display.capture(output, "docs-17-url");
    click("Zurück");
    assert(onDetails());
    pump(30500);
    assert(!State::getApiState().userAuthenticated);

    // A document of one page opens right away and has nothing to leaf through.
    login(false);
    pushIntroductionList(*this, scenario);
    click("CNC Fräse"); click("Anleitung");
    reply("\"kind\":\"markdown\",\"version\":\"v2\",\"webUrl\":\"" + web +
          R"(","truncated":false,"pages":[{"title":"","chapter":1,"part":1}],"page":0,"blocks":[{"t":"p","r":["Nur ein Satz."]}],"links":[])");
    assert(shown("Nur ein Satz.") && shown("Anleitung") && !shown("Inhalt") && !shown("Fertig"));
    display.capture(output, "docs-18-single-page");
    click("Zurück");
    assert(onDetails());

    // A page that fits once its picture failed has no scrollbar any more, and nothing of it is left on the screen.
    click("Anleitung");
    reply(R"("kind":"markdown","version":"v4","truncated":false,"pages":[{"title":"Fehlt","chapter":1,"part":1},{"title":"Ende","chapter":2,"part":1}])");
    const auto openFailing = [&] {
        click("Fehlt");
        reply(R"("kind":"markdown","version":"v4","truncated":false,"page":0,"blocks":[{"t":"p","r":["Vor dem Fräsen die Späne absaugen )"
              R"(und den Schraubstock mit der Hand prüfen."]},{"t":"i","n":0,"a":"Taster"}],"links":[])");
    };
    // It stands at its top, also when the picture fails under a finger that is scrolling.
    for (const int direction : {-1, 1}) {
        openFailing();
        for (int step = 0; step <= 12; ++step) {
            if (step == 6) {
                assert(lv_obj_get_scroll_y(scroller()) * direction < 0); // on its way
                server.push(image, "{\"requestId\":" + std::to_string(requestIdOf(image)) + R"(,"image":0,"offset":0,"error":"IMAGE_NOT_AVAILABLE"})");
            }
            display.touch = {240, static_cast<int16_t>(260 + direction * 10 * step), true};
            pump(40);
        }
        display.touch.pressed = false;
        pump(1500);
        assert(shown("Bild: Taster") && lv_obj_get_scroll_y(scroller()) == 0);
        click("Inhalt");
    }
    openFailing();
    {
        auto *page = scroller();
        assert(lv_obj_get_scroll_bottom(page) > 0);
        // Only the caption is below the visible part: that is when LVGL leaves the old scrollbar.
        assert(areaOf(boxOf("Bild wird geladen")).y2 <= areaOf(page).y2);
        answer(*this, image, R"("image":0,"offset":0,"error":"IMAGE_NOT_AVAILABLE")");
        pump(500);
        assert(shown("Bild: Taster") && lv_obj_get_scroll_bottom(page) <= 0);
        const auto drawn = display.pixels;
        lv_obj_invalidate(lv_screen_active());
        pump();
        assert(display.pixels == drawn);
    }
    // A picture that fails at the end of a page read to the end: the page ends with it, without a gap below.
    click("Weiter");
    {
        std::string lines;
        for (int i = 1; i <= 8; ++i) lines += R"({"t":"p","r":["Zeile )" + std::to_string(i) + "\"]},";
        reply(R"("kind":"markdown","version":"v4","truncated":false,"page":1,"blocks":[{"t":"x","a":""},)" + lines +
              R"({"t":"i","n":0,"a":"Taster"}],"links":[])");
        assert(lv_obj_get_child_count(boxOf("Bild")) == 1); // no description
        scrollDown();
        assert(lv_obj_get_scroll_y(scroller()) > 0 && lv_obj_get_scroll_bottom(scroller()) == 0);
        answer(*this, image, R"("image":0,"offset":0,"error":"IMAGE_NOT_AVAILABLE")");
        pump(500);
        display.capture(output, "docs-21-picture-refused-at-end");
        assert(shown("Bild: Taster") && lv_obj_get_scroll_y(scroller()) > 0 && lv_obj_get_scroll_bottom(scroller()) == 0);
    }
    click("Inhalt"); click("Zurück");
    assert(onDetails());

    // Many chapters: back from one, the list stands where it was left.
    click("Anleitung");
    std::string many;
    for (int i = 1; i <= 20; ++i)
        many += std::string(i > 1 ? "," : "") + "{\"title\":\"Kapitel " + std::to_string(i) + "\",\"chapter\":" + std::to_string(i) + ",\"part\":1}";
    reply(R"("kind":"markdown","version":"v3","truncated":false,"pages":[)" + many + "]");
    lv_obj_scroll_to_y(scroller(), 300, LV_ANIM_OFF); pump();
    click("Kapitel 8");
    reply(R"("kind":"markdown","version":"v3","truncated":false,"page":7,"blocks":[{"t":"p","r":["Text"]}],"links":[])");
    click("Inhalt");
    assert(lv_obj_get_scroll_y(scroller()) == 300 && shown("Kapitel 8"));
    click("Zurück");
    assert(onDetails());

    // Gone meanwhile.
    click("Anleitung");
    reply(R"("error":"NO_DOCUMENTATION")");
    assert(shown("Die Anleitung ist hier nicht mehr verfügbar."));
    click("OK");
    assert(onDetails());
    click(LV_SYMBOL_LEFT); click("Abmelden");
    std::cout << "PASS reading the documentation" << std::endl;
}
