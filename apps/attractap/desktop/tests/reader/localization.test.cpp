#include "workflow.hpp"
void ReaderWorkflow::testLocalization()
{
    const auto cachedLanguage = [] {
        KVStore settings;
        settings.begin("settings", true);
        const auto language = settings.getString("api.language");
        settings.end();
        return language;
    };
    // Real API parser, NFC verification, application callbacks and display loop.
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"en"})"); pump();
    assert(State::getActiveLanguage() == "en" && !State::getApiState().userAuthenticated);
    assert(cachedLanguage() == "en");
    assert(label(lv_screen_active(), "Tap RFID card or open a resource"));
    assert(label(lv_layer_top(), "Attractap vdesktop"));
    // Finish the preceding journey's screen retirement before testing new
    // overlays. Writing capture files must not decide when that cleanup runs.
    pump(1100);
    display.capture(output, "i18n-default-english");
    const auto defaultLanguage = [&](const char *language) {
        server.push("READER_LANGUAGE", std::string("{\"language\":\"") + language + "\"}");
        pump(0); // Exercise API-to-display settling without relying on elapsed time.
    };
    // Exercise the API parser and application error callback for a tapped card, then refresh
    // the status screen.
    tapCard();
    server.push("CARD_AUTHENTICATION_DATA", R"({"error":"CARD_REMOVED"})");
    pump();
    assert(lv_screen_active() == Display::statusScreen.getScreen());
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Card removed too early")));
    defaultLanguage("de");
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Karte zu früh entfernt")));
    display.capture(output, "i18n-status-german");
    clearStatus();
    tapCard();
    server.push("CARD_AUTHENTICATION_DATA", R"({"error":"CARD_REMOVED"})"); pump();
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Karte zu früh entfernt")));
    defaultLanguage("en");
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Card removed too early")));
    display.capture(output, "i18n-status-english");
    clearStatus();
    tapCard();
    server.push("CARD_AUTHENTICATION_DATA", R"({"error":"UNKNOWN_READER_ERROR"})"); pump();
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Something went wrong. Please try again.")));
    defaultLanguage("de");
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Something went wrong. Please try again.")));
    defaultLanguage("en");
    clearStatus();
    nfc.setPresent(0, false); pump();
    // A real driver touch sequence opens the maintenance drawer.
    display.touch = {240, 10, true}; pump();
    display.touch = {240, 150, true}; pump();
    display.touch.pressed = false; pump();
    assert(lv_obj_is_visible(requireLabel(lv_layer_top(), "Maintenance")));
    defaultLanguage("de");
    assert(lv_obj_is_visible(requireLabel(lv_layer_top(), "Wartung")));
    display.capture(output, "i18n-drawer-german");
    defaultLanguage("en");
    assert(lv_obj_is_visible(requireLabel(lv_layer_top(), "Maintenance")));
    display.capture(output, "i18n-drawer-english");
    // Reboot is confirmed on a full-screen ConfirmScreen over the screen it was asked on.
    click("Reboot", true);
    assert(lv_screen_active() == Display::confirmScreen.getScreen());
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Reboot device?")));
    defaultLanguage("de");
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Gerät neu starten?")));
    for (const char *caption : {"Gerät neu starten?", "Das Lesegerät wird jetzt neu gestartet."}) {
        lv_font_glyph_dsc_t glyph{};
        const auto *font = lv_obj_get_style_text_font(requireLabel(lv_screen_active(), caption), LV_PART_MAIN);
        assert(lv_font_get_glyph_dsc(font, &glyph, 0x00E4, 0) && !glyph.is_placeholder);
    }
    display.capture(output, "i18n-reboot-german");
    defaultLanguage("en");
    assert(lv_obj_is_visible(requireLabel(lv_screen_active(), "Reboot device?")));
    display.capture(output, "i18n-reboot-english");
    click("Cancel");
    assert(lv_screen_active() != Display::confirmScreen.getScreen());
    assert(!lv_obj_is_visible(requireLabel(lv_layer_top(), "Maintenance")));
    // Display-module fixtures keep the project and form screens open while real API locale
    // messages drive the normal display loop. Authentication itself is exercised below.
    {
        ResourceDetailsScreen origin;
        API::ResourceBrief resource{};
        resource.id = 1; resource.isHealthy = true;
        std::strcpy(resource.name, "Maintenance");
        origin.setResourceAndUsageDetails(resource);
        origin.setUserDetails({"Fixture user", true, true, true, false});
        Display::transitionToScreen(&origin);
        API::ProjectsOfUserResponse projects{};
        projects.page = 2; projects.limit = 10; projects.total = 50; projects.count = 1;
        projects.items[0] = {42, "Maintenance %s"};
        Display::projectSelectScreen.setProjects(projects);
        Display::projectSelectScreen.begin();
        Display::transitionToScreen(&Display::projectSelectScreen);
        const auto refreshScreens = [&](const char *language) {
            server.push("READER_LANGUAGE", std::string("{\"language\":\"") + language + "\"}");
            api.loop(); Display::loop(); lv_timer_handler();
        };
        refreshScreens("de");
        assert(label(lv_screen_active(), "Seite 2 von 5"));
        assert(label(lv_screen_active(), "Maintenance %s"));
        display.capture(output, "i18n-project-screen-german");
        refreshScreens("en");
        assert(label(lv_screen_active(), "Page 2 of 5"));
        assert(label(lv_screen_active(), "Maintenance %s"));
        display.capture(output, "i18n-project-screen-english");
        lv_obj_send_event(lv_obj_get_parent(label(lv_screen_active(), "Cancel")), LV_EVENT_CLICKED, nullptr);
        assert(lv_screen_active() == origin.getScreen());
        API::ResourceUsageFormRequest request{};
        request.resourceId = 1; request.action = API::ResourceUsageFormActionType::START;
        request.resourceName = "Maintenance"; request.formCount = 1;
        request.forms[0] = {1, "Notes %s", 1};
        Display::formsScreen.showForm(request);
        API::ResourceUsageFormFieldsPage page{};
        page.formId = 1; page.fieldCount = 1;
        page.fields[0].id = 5; page.fields[0].name = "Maintenance";
        page.fields[0].type = API::ResourceUsageFormFieldType::TEXT;
        page.fields[0].isRequired = true;
        Display::formsScreen.renderFormField(page, false, true, 2, 3);
        Display::transitionToScreen(&Display::formsScreen);
        auto *submit = lv_obj_get_parent(label(lv_screen_active(), "Submit"));
        lv_obj_send_event(submit, LV_EVENT_CLICKED, nullptr);
        refreshScreens("de");
        assert(label(lv_screen_active(), "Pflichtfeld"));
        display.capture(output, "i18n-form-screen-german");
        refreshScreens("en");
        assert(label(lv_screen_active(), "Required field"));
        assert(label(lv_screen_active(), "Please complete before starting") && label(lv_screen_active(), "Maintenance \xE2\x80\x93 Notes %s"));
        display.capture(output, "i18n-form-screen-english");
        // The image field's instruction and live count follow the language without a rebuild.
        page.fields[0].id = 6; page.fields[0].name = "Photos"; page.fields[0].type = API::ResourceUsageFormFieldType::IMAGE;
        page.fields[0].handoffUrl = "https://att.example/form-photo/AAAAAAAAAAAAAAAAAAAAAAAA";
        page.fields[0].imageCount = 1; page.fields[0].maxImages = 4;
        Display::formsScreen.renderFormField(page, false, true, 2, 3);
        auto *photoCount = label(lv_screen_active(), "1 of 4 photos");
        assert(photoCount && label(lv_screen_active(), "Scan with your phone to add photos"));
        refreshScreens("de");
        assert(label(lv_screen_active(), "1 von 4 Fotos") == photoCount && label(lv_screen_active(), "Mit dem Handy scannen, um Fotos hinzuzufügen"));
        display.capture(output, "i18n-form-image-german");
        refreshScreens("en");
        assert(label(lv_screen_active(), "1 of 4 photos") == photoCount);
        display.capture(output, "i18n-form-image-english");
        Display::formsScreen.resetForm();
        Display::transitionToScreen(&Display::resourceListScreen);
        pump(1100); // Retire the fixture through the production screen router.
        origin.destroy();
    }
    userLocale = "de"; login();
    assert(State::getActiveLanguage() == "de" && State::getApiState().userAuthenticated);
    defaultLanguage("de");
    server.push("READER_LANGUAGE", R"({"language":"de-!!!"})"); pump();
    assert(State::getApiState().defaultLanguage == "en" && State::getActiveLanguage() == "de");
    assert(cachedLanguage() == "de");
    click("Abmelden");
    assert(State::getActiveLanguage() == "en" && label(lv_screen_active(), "Tap RFID card or open a resource"));
    for (const auto *malformed : {"de-u-12", "de-t-12", "de-US-u-ca-ca-12"}) {
        defaultLanguage("de");
        defaultLanguage(malformed);
        assert(State::getApiState().defaultLanguage == "en" && State::getActiveLanguage() == "en");
        assert(cachedLanguage() == "de");
        assert(label(lv_screen_active(), "Tap RFID card or open a resource"));
    }
    defaultLanguage("de");
    userLocale = "de"; userLanguageFallback = true; login();
    assert(State::getActiveLanguage() == "de" && State::getApiState().userAuthenticated);
    assert(label(lv_screen_active(), "Abmelden"));
    display.capture(output, "i18n-user-unsupported-default-german");
    defaultLanguage("en");
    assert(State::getActiveLanguage() == "en" && label(lv_screen_active(), "Sign out"));
    click("Sign out");
    userLanguageFallback = false;
    defaultLanguage("de");
    userLocale = "en-!!!"; login();
    assert(State::getActiveLanguage() == "de");
    click("Abmelden");
    userLocale = "en"; username = "Robin"; login();
    assert(State::getActiveLanguage() == "en");
    server.push("READER_LANGUAGE", R"({"language":"de"})"); pump();
    assert(State::getActiveLanguage() == "en");
    display.capture(output, "i18n-user-english-default-german");
    Display::resourceListScreen.setSessionTimeoutPaused(true);
    pump();
    auto *pausedLabel = requireLabel(lv_screen_active(), "Paused");
    assert(FirmwareI18n::isLocalizedLabel(pausedLabel));
    display.capture(output, "i18n-paused-english");
    // Change the active user locale without rebuilding the header.
    State::setUserLanguage(true, "de"); pump();
    assert(label(lv_screen_active(), "Pausiert") == pausedLabel);
    display.capture(output, "i18n-paused-german");
    State::setUserLanguage(true, "en"); pump();
    assert(label(lv_screen_active(), "Paused") == pausedLabel);
    Display::resourceListScreen.setSessionTimeoutPaused(false);
    pump();
    assert(!FirmwareI18n::isLocalizedLabel(pausedLabel));
    const std::string countdown = lv_label_get_text(pausedLabel);
    assert(countdown.ends_with(" s") && std::stoi(countdown) <= 30);
    assert(!label(lv_screen_active(), "Paused") && !label(lv_screen_active(), "Pausiert"));
    click("Sign out");
    assert(State::getActiveLanguage() == "de");
    username = "Alex"; userLocale = ""; login();
    assert(State::getApiState().userAuthenticated && State::getActiveLanguage() == "de");
    click("Abmelden");
    // Resource-first authentication uses the verified cardholder locale.
    list(false); click("Lasercutter"); userLocale = "en"; login(false);
    assert(State::getActiveLanguage() == "en" && lv_screen_active() == Display::resourceDetailsScreen.getScreen());
    assert(showsText("End session") && label(lv_screen_active(), "Lasercutter"));
    display.capture(output, "i18n-resource-first-english");
    State::setWebsocketState(false, "reader.test", 80, false); pump();
    assert(!State::getApiState().userAuthenticated && State::getActiveLanguage() == "de");
    State::setWebsocketState(true, "reader.test", 80, false);
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"en"})"); list(false); pump();
    assert(State::getActiveLanguage() == "en");
    // A card the server could not verify cannot activate the advertised language.
    nfc.setPresent(0, false); pump(); nfc.setPresent(0, true); pump();
    server.push("CARD_AUTHENTICATION_DATA", R"({"error":"CARD_AUTHENTICATION_FAILED","username":"Wrong card","language":"de"})"); pump();
    assert(!State::getApiState().userAuthenticated && State::getActiveLanguage() == "en");
    assert(label(lv_screen_active(), "Sign-in failed"));
    display.capture(output, "i18n-failed-verification-default");
    clearStatus(); nfc.setPresent(0, false); pump(2100); // away long enough for the refused card to be checked again
    server.push("READER_LANGUAGE", R"({"language":"de"})"); pump();
    // Losing the API session (the link dropped or the pairing was removed) clears it and keeps the most recent default.
    userLocale = "en"; login();
    State::setApiState(false, ""); pump();
    assert(!State::getApiState().authenticated && !State::getApiState().userAuthenticated);
    assert(State::getActiveLanguage() == "de");
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":""})"); list(false); pump();
    assert(State::getActiveLanguage() == "en");
    // A rolled-back server omits the additive language field entirely.
    const auto cachedBeforeLegacy = cachedLanguage();
    server.push("READER_AUTHENTICATED", R"({"name":"Legacy server"})"); list(false); pump();
    assert(State::getApiState().authenticated && State::getActiveLanguage() == "en");
    assert(cachedLanguage() == cachedBeforeLegacy);
    Settings::saveNetworkConfig("Maintenance %s", "test-password");
    Display::transitionToScreen(&Display::connectionConfigurationScreen);
    Display::loop();
    assert(label(lv_screen_active(), "Device"));
    display.capture(output, "i18n-configuration-pin-english");
    // The PIN prompt is covered separately; inspect the actual configuration
    // controls after unlocking, including retained data and the selected tab.
    Display::connectionConfigurationScreen.disablePinLock();
    auto *configurationTabs = lv_obj_get_child(lv_screen_active(), 0);
    assert(lv_obj_check_type(configurationTabs, &lv_tabview_class));
    const auto captureConfiguration = [&](const char *language) {
        for (uint32_t tab = 0; tab < 3; ++tab) {
            lv_tabview_set_active(configurationTabs, tab, LV_ANIM_OFF);
            Display::loop();
            const std::string name = std::string("i18n-configuration-") + language + "-" + std::to_string(tab);
            display.capture(output, name.c_str());
        }
    };
    captureConfiguration("english");
    assert(lv_tabview_get_tab_active(configurationTabs) == 2);
    server.push("READER_LANGUAGE", R"({"language":"de"})"); api.loop(); Display::loop();
    assert(cachedLanguage() == "de");
    assert(label(lv_screen_active(), "Gerät"));
    assert(label(lv_screen_active(), "Maintenance %s"));
    assert(lv_tabview_get_tab_active(configurationTabs) == 2);
    captureConfiguration("german");
    server.push("READER_LANGUAGE", R"({"language":"en"})"); api.loop(); Display::loop();
    assert(cachedLanguage() == "en");
    assert(label(lv_screen_active(), "Device"));
    assert(label(lv_screen_active(), "Maintenance %s"));
    assert(lv_tabview_get_tab_active(configurationTabs) == 2);
    captureConfiguration("english");
    server.push("READER_LANGUAGE", R"({"language":"de"})"); api.loop(); Display::loop();
    State::setUserLanguage(true, "en");
    assert(cachedLanguage() == "de");
    State::setApiState(false, "");
    // Reopen the on-disk profile to simulate an offline reboot.
    ProfileStore rebooted("http://reader.test", 880, storage);
    KVStore::setHostProfile(&rebooted);
    Settings::setup();
    Display::loop();
    assert(State::getActiveLanguage() == "de" && !State::getApiState().userAuthenticated);
    assert(label(lv_screen_active(), "Gerät"));
    server.push("READER_AUTHENTICATED", R"({"name":"Test reader","language":"en"})"); api.loop(); Display::loop();
    assert(State::getActiveLanguage() == "en");
    assert(cachedLanguage() == "en");
    KVStore::setHostProfile(&profile);
    Settings::setup();
    State::setApiState(true, "Test reader");
    Display::transitionToScreen(&Display::resourceListScreen); pump();
    userLocale = "de"; username = "Alex"; list(false);
}
