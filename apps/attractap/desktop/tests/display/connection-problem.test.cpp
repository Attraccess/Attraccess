#include "fixtures.hpp"

#include "connection_help/cause.hpp"
#include "display/messages.hpp"

#include <SDL3/SDL_timer.h>

// The full-screen connection error (ATT-2064): every cause in both languages fits the screen with its whole text, its
// QR code and its buttons, and "Try again" works once per press.
void testConnectionProblem(SdlDisplay &display, const std::filesystem::path &screenshots)
{
    using connection_help::Cause;
    auto &screen = Display::connectionProblemScreen;
    const auto render = [&] { Display::loop(); lv_obj_update_layout(lv_screen_active()); lv_refr_now(nullptr); assert(display.pollEvents()); };

    // SDL reads back one of several frame buffers, and LVGL redraws only what changed: fill all of them first.
    const auto capture = [&](const std::string &name) {
        if (screenshots.empty()) return;
        for (int i = 0; i < 6; ++i)
        {
            lv_obj_invalidate(lv_screen_active());
            render();
        }
        screenshotScreen(screenshots / "connection-problem", name);
    };

    int retries = 0, settings = 0, bluetooth = 0;
    screen.setOnRetryCallback([&] { ++retries; });
    screen.setOnOpenSettingsCallback([&] { ++settings; });
    screen.setOnBluetoothHelpCallback([&] { ++bluetooth; });

    ConnectionProblemScreen::Content content;
    content.server = "attraccess.makerspace-musterstadt.de:443";
    content.useSSL = true;
    content.wifi = "Makerspace Musterstadt 2.4 GHz";
    content.offerBluetooth = true;
    content.cause = Cause::ProxyWebsocket;
    screen.show(content);
    Display::transitionToScreen(&screen);
    render();
    assert(lv_screen_active() == screen.getScreen());

    for (const char *language : {"de", "en"})
    {
        State::setDefaultLanguage(language);
        for (const Cause cause : connection_help::ALL_CAUSES)
        {
            content.cause = cause;
            content.server = cause == Cause::Network || cause == Cause::ReaderModule ? "" : "attraccess.makerspace-musterstadt.de:443";
            content.offerBluetooth = cause != Cause::ReaderModule;
            screen.show(content);
            render();
            const std::string name = std::string(language) + "-" + connection_help::code(cause);
            expectCleanLayout(name.c_str());
            // The link of this cause is the one the QR code holds; nothing is shortened.
            assert(findLabel(lv_screen_active(), (std::string("docs.attraccess.com/") + language + "/attractap/connection-help").c_str()));
            assert(!findLabelContaining(lv_screen_active(), "..."));
            capture(name + ".png");
        }
        // The simulator has no Bluetooth: the text of an open window must fit the two lines it has on this screen.
        const auto open = FirmwareI18n::Text::format(FirmwareI18n::Message::HelpBluetoothOpen,
            {FirmwareI18n::Text::literal("10:00"), FirmwareI18n::Text::literal("Attractap Touch P4 71C8")}).render(language);
        lv_point_t size;
        lv_text_get_size(&size, open.c_str(), &attractap_font_montserrat_latin1_16, 0, 0, ScreenChrome::ContentWidth, LV_TEXT_FLAG_NONE);
        assert(size.y <= 2 * lv_font_get_line_height(&attractap_font_montserrat_latin1_16));
    }

    State::setDefaultLanguage("de");
    content.cause = Cause::Network;
    content.server = "";
    content.wifi = "";
    screen.show(content);
    render();
    expectCleanLayout("connection problem");
    capture("de-network-without-wifi.png");

    // The buttons report; while the reader tries, "Try again" says so and takes no further press.
    const auto press = [&](const char *caption) {
        lv_obj_t *label = findLabel(lv_screen_active(), caption);
        assert(label);
        lv_obj_send_event(lv_obj_get_parent(label), LV_EVENT_CLICKED, nullptr);
    };
    press("Erneut versuchen");
    press("Einstellungen");
    press("Hilfe per Bluetooth");
    assert(retries == 1 && settings == 1 && bluetooth == 1);
    content.retrying = true;
    screen.show(content);
    render();
    lv_obj_t *trying = findLabel(lv_screen_active(), "Wird versucht ...");
    assert(trying && lv_obj_has_state(lv_obj_get_parent(trying), LV_STATE_DISABLED));
    SDL_Delay(300); // the colours fade
    render();
    capture("de-trying.png");

    // Not enough memory for Bluetooth: the button says it.
    screen.showBluetoothError();
    render();
    expectCleanLayout("connection problem");
    capture("de-bluetooth-error.png");

    Display::transitionToScreen(&Display::initScreen);
    render();
}
