#include "../i18n.hpp"
#pragma once

#include "../fonts/attractap_fonts.hpp"
#include "../screens/IScreen.hpp"
#include "../theme.hpp"
#include "headerButton.hpp"
#include "../../platform.hpp"
#include <algorithm>
#include <functional>

// Shared by the list, the details and plugin screens: the reader login is independent of machine usage. Without
// `onLogout` there is no Sign out button, and the user's name may be another title.
class SessionHeader {
public:
    lv_obj_t *create(lv_obj_t *parent, std::function<void()> onLogout, std::function<void()> onBack = {},
                     std::function<void()> onBalance = {}) {
        logout = std::move(onLogout);
        back = std::move(onBack);
        balance = std::move(onBalance);
        root = lv_obj_create(parent);
        lv_obj_remove_style_all(root);
        lv_obj_set_size(root, lv_pct(100), 46);
        lv_obj_remove_flag(root, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_flex_flow(root, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(root, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(root, 12, 0);
        if (back) ReaderHeader::createBackButton(root, [](lv_event_t *e) {
            auto *self = static_cast<SessionHeader *>(lv_event_get_user_data(e));
            if (self->back) self->back();
        }, this);
        if (logout) createSignOut();
        createBalanceButton();
        auto *info = lv_obj_create(root);
        lv_obj_remove_style_all(info);
        lv_obj_set_size(info, 0, 46);
        lv_obj_set_flex_grow(info, 1);
        lv_obj_remove_flag(info, LV_OBJ_FLAG_SCROLLABLE);
        auto *identity = lv_obj_create(info);
        lv_obj_remove_style_all(identity);
        lv_obj_set_size(identity, lv_pct(100), 24);
        lv_obj_remove_flag(identity, LV_OBJ_FLAG_SCROLLABLE);
        // Reserve space so a network warning never covers the identity or countdown.
        lv_obj_set_style_pad_right(identity, 76, 0);
        lv_obj_set_style_pad_column(identity, 8, 0);
        lv_obj_set_flex_flow(identity, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(identity, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
        userLabel = lv_label_create(identity);
        lv_obj_set_width(userLabel, 0);
        lv_obj_set_flex_grow(userLabel, 1);
        lv_label_set_long_mode(userLabel, LV_LABEL_LONG_DOT);
        lv_obj_set_style_text_font(userLabel, &attractap_font_montserrat_latin1_16, 0);
        // One line: a long display name ends with dots instead of wrapping out of the header.
        lv_obj_set_height(userLabel, lv_font_get_line_height(&attractap_font_montserrat_latin1_16));
        timeLabel = lv_label_create(identity);
        lv_obj_set_style_text_font(timeLabel, &attractap_font_montserrat_latin1_14, 0);
        lv_obj_set_style_text_color(timeLabel, DisplayTheme::muted(), 0);
        bar = lv_bar_create(info);
        lv_obj_set_size(bar, lv_pct(100), 9);
        lv_obj_align(bar, LV_ALIGN_BOTTOM_MID, 0, -9);
        lv_bar_set_range(bar, 0, 30);
        lastSeconds = -1;
        lv_obj_set_style_bg_color(bar, DisplayTheme::primarySoft(), LV_PART_MAIN);
        update();
        return root;
    }
    void detach() { root = balanceButton = balanceLabel = userLabel = timeLabel = bar = nullptr; }
    // Shows the button to "My balance", with the sign or code of `currency`; empty hides it (nobody signed in, no
    // billing license, an older server). Only a header created with `onBalance` has it.
    void setCurrency(const std::string &code) {
        currency = code;
        if (!balanceButton) return;
        lv_obj_set_flag(balanceButton, LV_OBJ_FLAG_HIDDEN, currency.empty());
        const bool euro = currency == "EUR";
        lv_obj_set_style_text_font(balanceLabel, euro ? &attractap_font_montserrat_latin1_24 : &attractap_font_montserrat_latin1_14, 0);
        FirmwareI18n::setDynamicLabel(balanceLabel, euro ? "\xE2\x82\xAC" : currency.c_str()) /* i18n-data: Language-neutral currency sign or code. */;
    }
    void setUser(const std::string &value) { username = value; update(); }
    // A title in place of the user's name; a long one gets the smaller font before it ends with dots.
    void setTitle(const std::string &value) {
        setUser(value);
        if (!userLabel) return;
        lv_obj_update_layout(userLabel);
        lv_point_t size;
        lv_text_get_size(&size, value.c_str(), &attractap_font_montserrat_latin1_16, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
        lv_obj_set_style_text_font(userLabel, size.x > lv_obj_get_width(userLabel) ? &attractap_font_montserrat_latin1_14
                                                                                  : &attractap_font_montserrat_latin1_16, 0);
    }
    void setDeadline(uint32_t value) { deadline = value; update(); }
    void extend(uint32_t delta) { deadline += delta; update(); }
    void setPaused(bool value) {
        if (paused == value) return;
        paused = value;
        if (paused) frozenAt = millis();
        update();
    }
    void update() {
        if (!root) return;
        const int32_t remaining = static_cast<int32_t>(deadline - (paused ? frozenAt : millis()));
        const int seconds = std::clamp<int32_t>((std::max<int32_t>(remaining, 0) + 999) / 1000, 0, 30);
        setDynamicLabelTextIfChanged(userLabel, username.c_str()) /* i18n-data: Supplied user/resource/project/card name, form scope, description, flow caption or health reason; preserve exact data. */;
        if (paused) {
            FirmwareI18n::setLabel(timeLabel, FirmwareI18n::Message::Paused);
        } else {
            const std::string time = std::to_string(seconds) + " s";
            setDynamicLabelTextIfChanged(timeLabel, time.c_str()) /* i18n-data: Supplied number, address, timestamp, duration or numeric progress; the enclosing UI message owns its caption. */;
        }
        if (lastSeconds != seconds || lastPaused != paused) {
            lv_bar_set_value(bar, seconds, LV_ANIM_OFF);
            lv_obj_set_style_bg_color(bar, !paused && seconds <= 5 ? DisplayTheme::warning() : DisplayTheme::primary(), LV_PART_INDICATOR);
            lastSeconds = seconds;
            lastPaused = paused;
        }
    }
private:
    void createBalanceButton() {
        if (!balance) return;
        balanceButton = lv_button_create(root);
        DisplayTheme::secondaryButton(balanceButton);
        ReaderHeader::keepButtonInBounds(balanceButton);
        lv_obj_set_size(balanceButton, 46, 46);
        lv_obj_set_style_pad_all(balanceButton, 0, 0);
        balanceLabel = lv_label_create(balanceButton);
        lv_obj_center(balanceLabel);
        lv_obj_add_event_cb(balanceButton, [](lv_event_t *e) {
            auto *self = static_cast<SessionHeader *>(lv_event_get_user_data(e));
            if (self->balance) self->balance();
        }, LV_EVENT_CLICKED, this);
        setCurrency(currency);
    }
    void createSignOut() {
        auto *button = lv_button_create(root);
        DisplayTheme::button(button, DisplayTheme::danger(), DisplayTheme::onPrimary());
        ReaderHeader::keepButtonInBounds(button);
        lv_obj_set_size(button, 104, 46);
        auto *text = lv_label_create(button);
        lv_obj_set_style_text_font(text, &attractap_font_montserrat_latin1_14, 0);
        FirmwareI18n::setLabel(text, FirmwareI18n::Message::SignOut);
        lv_obj_center(text);
        lv_obj_add_event_cb(button, [](lv_event_t *e) {
            auto *self = static_cast<SessionHeader *>(lv_event_get_user_data(e));
            if (self->logout) self->logout();
        }, LV_EVENT_CLICKED, this);
    }
    lv_obj_t *balanceButton = nullptr, *balanceLabel = nullptr;
    std::function<void()> balance;
    std::string currency;
    lv_obj_t *root = nullptr, *userLabel = nullptr, *timeLabel = nullptr, *bar = nullptr;
    std::function<void()> logout, back;
    std::string username;
    uint32_t deadline = 0, frozenAt = 0;
    bool paused = false, lastPaused = false;
    int lastSeconds = -1;
};
