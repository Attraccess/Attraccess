#include "fixtures.hpp"

#include "settings/settings.hpp"

// The on-screen keyboard of the connection settings (ATT-2020): it opens for every field between
// the tabs and the device footer, types into the tapped field, and gives the tabs their full height
// back when it closes, also when the tab changes. Opening, typing, tab changes and swipes are real
// touches; the hide key, the check mark, Save and the PIN unlock are sent as events.
namespace
{
    constexpr uint32_t FieldCount = 4;

    struct Field
    {
        uint32_t tab;
        uint32_t index; // among the text fields of its tab
        const char *name;
        lv_keyboard_mode_t mode;
    };
    constexpr Field fields[FieldCount] = {
        {0, 0, "ssid", LV_KEYBOARD_MODE_TEXT_LOWER},
        {0, 1, "password", LV_KEYBOARD_MODE_TEXT_LOWER},
        {1, 0, "api-url", LV_KEYBOARD_MODE_TEXT_LOWER},
        {2, 0, "device-pin", LV_KEYBOARD_MODE_NUMBER},
    };

    void settle(int rounds = 5)
    {
        for (int i = 0; i < rounds; ++i)
        {
            lv_timer_handler();
            hostAdvanceMillis(20);
        }
        lv_obj_update_layout(lv_screen_active());
    }

    // Coordinates are on the 480 x 480 panel, which starts at 10,70 in the device shell.
    void touch(SdlDisplay &display, SDL_EventType type, int32_t x, int32_t y)
    {
        pointer(display, type, static_cast<float>(x + 10), static_cast<float>(y + 70));
        settle(3);
    }

    void tap(SdlDisplay &display, int32_t x, int32_t y)
    {
        touch(display, SDL_EVENT_MOUSE_BUTTON_DOWN, x, y);
        touch(display, SDL_EVENT_MOUSE_BUTTON_UP, x, y);
    }

    void tap(SdlDisplay &display, lv_obj_t *object)
    {
        const lv_area_t area = coordsOf(object);
        tap(display, (area.x1 + area.x2) / 2, (area.y1 + area.y2) / 2);
    }

    bool sameArea(const lv_area_t &a, const lv_area_t &b)
    {
        return a.x1 == b.x1 && a.y1 == b.y1 && a.x2 == b.x2 && a.y2 == b.y2;
    }

    lv_obj_t *childOfType(lv_obj_t *parent, const lv_obj_class_t *type, int32_t index = 0)
    {
        auto *child = lv_obj_get_child_by_type(parent, index, type);
        assert(child);
        return child;
    }
}

void testConnectionSettingsKeyboard(SdlDisplay &display, const std::filesystem::path &screenshots)
{
    auto &settings = Display::connectionConfigurationScreen;
    for (const char *language : {"de", "en"})
    {
        State::setDefaultLanguage(language);
        const std::filesystem::path directory = screenshots.empty() ? std::filesystem::path() : screenshots / "gallery" / language;
        settings.disablePinLock();
        Display::transitionToScreen(&settings);
        settle();
        // Direct children: the PIN lock overlay has a keyboard of its own.
        auto *tabs = childOfType(settings.getScreen(), &lv_tabview_class);
        auto *keyboard = childOfType(settings.getScreen(), &lv_keyboard_class);
        auto *overlay = childOfType(settings.getScreen(), &lv_obj_class);
        const auto open = [&] { return !lv_obj_has_flag(keyboard, LV_OBJ_FLAG_HIDDEN); };
        const auto fieldOf = [&](const Field &field) {
            return childOfType(lv_obj_get_child(lv_tabview_get_content(tabs), field.tab), &lv_textarea_class, field.index);
        };
        const auto tapTab = [&](uint32_t tab) { tap(display, childOfType(lv_tabview_get_tab_bar(tabs), &lv_button_class, tab)); };
        const auto capture = [&](const std::string &name) {
            expectCleanLayout(name.c_str());
            lv_refr_now(nullptr);
            assert(display.pollEvents());
            screenshotScreen(directory, name + ".png");
        };

        const lv_area_t closed = coordsOf(tabs);
        assert(!open() && closed.x1 == 0 && closed.x2 == 479 && closed.y1 == ScreenChrome::Top && closed.y2 == 479);
        const auto expectClosed = [&] {
            assert(!open() && sameArea(coordsOf(tabs), closed));
            for (const Field &field : fields) assert(!lv_obj_has_state(fieldOf(field), LV_STATE_FOCUSED));
            // Nothing stays scrolled past the end of the content.
            for (uint32_t tab = 0; tab < 3; ++tab)
            {
                auto *page = lv_obj_get_child(lv_tabview_get_content(tabs), tab);
                assert(lv_obj_get_scroll_y(page) == 0 || lv_obj_get_scroll_bottom(page) >= 0);
            }
        };
        const auto tapKey = [&] {
            // The second key of the first row on the letters, the first one on the number pad.
            const lv_area_t keys = coordsOf(keyboard);
            tap(display, 64, keys.y1 + lv_area_get_height(&keys) / 8);
        };
        const auto expectOpenFor = [&](const Field &field) {
            settle(22); // the field scrolls into view with an animation
            auto *input = fieldOf(field);
            assert(open() && lv_keyboard_get_textarea(keyboard) == input && lv_keyboard_get_mode(keyboard) == field.mode);
            const lv_area_t keys = coordsOf(keyboard), area = coordsOf(tabs), box = coordsOf(input);
            assert(keys.x1 == 0 && keys.x2 == 479 && keys.y1 > area.y2 && keys.y2 < 480 - ScreenChrome::Bottom);
            assert(area.y1 == closed.y1);
            // The whole field is visible, between the tab bar and the keyboard.
            const lv_area_t page = coordsOf(lv_obj_get_parent(input));
            assert(LayoutCheck::inside(box, page) && LayoutCheck::inside(box, area));
            // The cursor and highlight are on this field and on no other.
            for (const Field &other : fields) assert(lv_obj_has_state(fieldOf(other), LV_STATE_FOCUSED) == (fieldOf(other) == input));
        };

        for (const Field &field : fields)
        {
            tapTab(field.tab);
            auto *input = fieldOf(field);
            const std::string before = lv_textarea_get_text(input);
            std::string typed = before;
            // The hide key and the check mark both close it, again and again.
            for (const lv_event_code_t close : {LV_EVENT_CANCEL, LV_EVENT_READY, LV_EVENT_CANCEL})
            {
                tap(display, input);
                expectOpenFor(field);
                capture(std::string("settings-keyboard-") + field.name);
                tapKey();
                typed += field.mode == LV_KEYBOARD_MODE_NUMBER ? "1" : "q";
                assert(lv_textarea_get_text(input) == typed);
                lv_obj_send_event(keyboard, close, nullptr);
                settle();
                expectClosed();
                assert(lv_textarea_get_text(input) == typed);
            }
            lv_textarea_set_text(input, before.c_str());
        }

        tapTab(0);
        // Another field on the same tab: the keyboard stays and types there.
        tap(display, fieldOf(fields[0]));
        expectOpenFor(fields[0]);
        lv_obj_scroll_to_view(fieldOf(fields[1]), LV_ANIM_OFF);
        settle();
        tap(display, fieldOf(fields[1]));
        expectOpenFor(fields[1]);
        const std::string ssid = lv_textarea_get_text(fieldOf(fields[0])), password = lv_textarea_get_text(fieldOf(fields[1]));
        tapKey();
        assert(lv_textarea_get_text(fieldOf(fields[0])) == ssid && lv_textarea_get_text(fieldOf(fields[1])) == password + "q");
        lv_textarea_set_text(fieldOf(fields[1]), password.c_str());

        // A scroll that starts on another field moves neither the keyboard nor the highlight.
        auto *wifiPage = lv_obj_get_parent(fieldOf(fields[1]));
        lv_obj_scroll_to_view(fieldOf(fields[0]), LV_ANIM_OFF);
        settle();
        const lv_area_t pressed = coordsOf(fieldOf(fields[0]));
        const int32_t pressedY = (pressed.y1 + pressed.y2) / 2, scrolled = lv_obj_get_scroll_y(wifiPage);
        touch(display, SDL_EVENT_MOUSE_BUTTON_DOWN, 240, pressedY);
        for (int32_t dy = 15; dy <= 60; dy += 15) touch(display, SDL_EVENT_MOUSE_MOTION, 240, pressedY - dy);
        touch(display, SDL_EVENT_MOUSE_BUTTON_UP, 240, pressedY - 60);
        settle(40);
        assert(lv_obj_get_scroll_y(wifiPage) != scrolled);
        lv_obj_scroll_to_view(fieldOf(fields[1]), LV_ANIM_OFF);
        expectOpenFor(fields[1]);

        // A rejected save jumps to the field to correct and opens the keyboard there, also from another field's keyboard.
        const auto save = [&](uint32_t tab) {
            auto *page = lv_obj_get_child(lv_tabview_get_content(tabs), tab);
            lv_obj_send_event(findWidget(lv_obj_get_child(page, -1), &lv_button_class), LV_EVENT_CLICKED, nullptr);
        };
        const std::string url = lv_textarea_get_text(fieldOf(fields[2])), pin = lv_textarea_get_text(fieldOf(fields[3]));
        lv_textarea_set_text(fieldOf(fields[2]), "");
        save(0);
        expectOpenFor(fields[2]);
        assert(lv_tabview_get_tab_active(tabs) == 1);
        capture("settings-keyboard-rejected-url");

        // A switch tapped meanwhile does not take the cursor and highlight away from the field.
        tap(display, fieldOf(fields[2]));
        expectOpenFor(fields[2]);
        auto *ssl = findWidget(lv_obj_get_child(lv_tabview_get_content(tabs), 1), &lv_switch_class);
        const bool useSsl = lv_obj_has_state(ssl, LV_STATE_CHECKED);
        lv_obj_scroll_to_view(ssl, LV_ANIM_OFF);
        settle();
        tap(display, ssl);
        assert(lv_obj_has_state(ssl, LV_STATE_CHECKED) != useSsl);
        lv_obj_set_state(ssl, LV_STATE_CHECKED, useSsl);
        lv_obj_scroll_to_view(fieldOf(fields[2]), LV_ANIM_OFF);
        expectOpenFor(fields[2]);

        // The same rejected save from a closed keyboard, whose opening resizes the tabs during the jump.
        tapTab(0);
        expectClosed();
        save(0);
        expectOpenFor(fields[2]);
        assert(lv_tabview_get_tab_active(tabs) == 1);
        lv_textarea_set_text(fieldOf(fields[2]), "reader.test");
        lv_textarea_set_text(fieldOf(fields[3]), "12");
        save(1);
        expectOpenFor(fields[3]);
        assert(lv_tabview_get_tab_active(tabs) == 2);
        capture("settings-keyboard-rejected-pin");
        lv_textarea_set_text(fieldOf(fields[2]), url.c_str());
        lv_textarea_set_text(fieldOf(fields[3]), pin.c_str());
        tapTab(0);
        settle(22);
        expectClosed();

        tap(display, fieldOf(fields[1]));
        expectOpenFor(fields[1]);

        // Another tab, by its button: closed, full height, text kept.
        lv_textarea_add_text(fieldOf(fields[1]), "kept");
        const std::string kept = lv_textarea_get_text(fieldOf(fields[1]));
        tapTab(1);
        assert(lv_tabview_get_tab_active(tabs) == 1);
        expectClosed();
        capture("settings-keyboard-closed-by-tab");
        assert(lv_textarea_get_text(fieldOf(fields[1])) == kept);

        // Another tab, by a swipe over the shrunken page.
        tap(display, fieldOf(fields[2]));
        expectOpenFor(fields[2]);
        const int32_t y = coordsOf(tabs).y2 - 6;
        touch(display, SDL_EVENT_MOUSE_BUTTON_DOWN, 420, y);
        for (int32_t x = 380; x >= 60; x -= 40) touch(display, SDL_EVENT_MOUSE_MOTION, x, y);
        touch(display, SDL_EVENT_MOUSE_BUTTON_UP, 60, y);
        settle(40);
        assert(lv_tabview_get_tab_active(tabs) == 2);
        expectClosed();
        capture("settings-keyboard-closed-by-swipe");

        // The PIN lock covers the settings, also over an open keyboard, and still unlocks.
        tap(display, fieldOf(fields[3]));
        expectOpenFor(fields[3]);
        settings.enablePinLock();
        settle();
        assert(lv_obj_is_visible(overlay) && lv_obj_get_index(overlay) > lv_obj_get_index(keyboard) && sameArea(coordsOf(overlay), closed));
        capture("settings-keyboard-pin-lock");
        lv_textarea_set_text(findWidget(overlay, &lv_textarea_class), Settings::getDeviceConfig().passCode.c_str());
        lv_obj_send_event(findWidget(overlay, &lv_keyboard_class), LV_EVENT_READY, nullptr);
        settle();
        assert(lv_obj_has_flag(overlay, LV_OBJ_FLAG_HIDDEN));
        lv_obj_send_event(keyboard, LV_EVENT_CANCEL, nullptr);
        settle();
        expectClosed();

        // The rows of the opened Wi-Fi list are readable: dark text on the brand color, chosen or pressed.
        tapTab(0);
        auto *networks = findWidget(lv_obj_get_child(lv_tabview_get_content(tabs), 0), &lv_dropdown_class);
        tap(display, networks);
        assert(lv_dropdown_is_open(networks));
        auto *list = lv_dropdown_get_list(networks);
        const std::pair<lv_state_t, lv_color_t> rows[] = {
            {LV_STATE_CHECKED, DisplayTheme::primary()},
            {LV_STATE_PRESSED, DisplayTheme::primaryPressed()},
            {LV_STATE_CHECKED | LV_STATE_PRESSED, DisplayTheme::primaryPressed()},
        };
        for (const auto &[state, color] : rows)
        {
            lv_obj_add_state(list, state);
            assert(lv_color_eq(lv_obj_get_style_bg_color(list, LV_PART_SELECTED), color));
            assert(lv_color_eq(lv_obj_get_style_text_color(list, LV_PART_SELECTED), DisplayTheme::onPrimary()));
            if (state & LV_STATE_PRESSED) assert(lv_obj_get_style_recolor_opa(list, LV_PART_SELECTED) == LV_OPA_TRANSP);
            lv_obj_remove_state(list, state);
        }
        // A tap on a field closes the list and opens the keyboard.
        tap(display, fieldOf(fields[1]));
        assert(!lv_dropdown_is_open(networks));
        expectOpenFor(fields[1]);
        // The list opened over the keyboard leaves the highlight on the field.
        lv_obj_scroll_to_view(networks, LV_ANIM_OFF);
        settle();
        tap(display, networks);
        assert(lv_dropdown_is_open(networks) && !lv_obj_has_state(networks, LV_STATE_FOCUSED));
        assert(lv_obj_has_state(fieldOf(fields[1]), LV_STATE_FOCUSED));
        lv_refr_now(nullptr);
        assert(display.pollEvents());
        screenshotScreen(directory, "settings-keyboard-wifi-list.png"); // the list covers the page on purpose
        lv_dropdown_close(networks);
        lv_obj_send_event(keyboard, LV_EVENT_CANCEL, nullptr);
        settle();
        expectClosed();

        Display::transitionToScreen(&Display::initScreen);
        settle();
        settings.enablePinLock();
    }
    State::setDefaultLanguage("de");
}
