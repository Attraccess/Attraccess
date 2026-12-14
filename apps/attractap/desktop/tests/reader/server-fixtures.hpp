#pragma once
#include "application/application.hpp"
#include "clock/wall_clock.hpp"
#include "profile_store.hpp"
#include "virtual_rfid.hpp"
#include "../layout-check.hpp"
#include <array>
#include <cassert>
#include <chrono>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <queue>
#include <thread>

// The production Application, API parser, screen router and NFC verifier run
// unchanged. Only the server transport and display hardware are substituted.
class Server : public IReaderTransport {
public:
    std::vector<std::string> sent;
    std::queue<std::string> incoming;
    std::function<void(const char *, size_t)> receive;
    bool failSends = false; // Simulates a dropped connection for outgoing messages.
    unsigned connectionDisables = 0; // The connection settings stop the connection; nothing else may.
    void setup() override {}
    void loop() override {
        while (!incoming.empty()) {
            auto message = incoming.front(); incoming.pop();
            receive(message.c_str(), message.size());
        }
    }
    bool sendMessage(const char *data, size_t size) override {
        if (failSends) return false;
        sent.emplace_back(data, size); return true;
    }
    bool sendHeartbeat(const char *, size_t) override { return true; }
    void setMessageCallbackRaw(std::function<void(const char *, size_t)> value) override { receive = std::move(value); }
    void enableConnectionAttempts() override {}
    void disableConnectionAttempts() override { ++connectionDisables; }
    void forceReconnect(const char *) override {}
    void resetCertificateTrust() override {}
    void push(const char *type, const std::string &payload, uint32_t messageId = 0) {
        incoming.push(std::string("{\"event\":\"EVENT\",\"data\":{\"type\":\"") + type + "\"" +
                      (messageId ? ",\"messageId\":" + std::to_string(messageId) : std::string()) +
                      ",\"payload\":" + payload + "}}");
    }
    size_t count(const char *type) const {
        size_t result = 0;
        for (const auto &message : sent) {
            JsonDocument doc; assert(!deserializeJson(doc, message));
            if (doc["data"]["type"].as<std::string>() == type) ++result;
        }
        return result;
    }
    JsonDocument last(const char *type) const {
        for (auto it = sent.rbegin(); it != sent.rend(); ++it) {
            JsonDocument doc; assert(!deserializeJson(doc, *it));
            if (doc["data"]["type"].as<std::string>() == type) return doc;
        }
        throw std::runtime_error(std::string("Missing request ") + type);
    }
};

class Framebuffer : public IDisplayDriver {
public:
    std::vector<uint16_t> pixels = std::vector<uint16_t>(480 * 480);
    TouchPoint touch{};
    bool begin() override { return true; }
    uint32_t width() const override { return 480; }
    uint32_t height() const override { return 480; }
    bool readTouch(TouchPoint &point) override { point = touch; return touch.pressed; }
    void flush(const lv_area_t *area, uint8_t *data) override {
        auto *source = reinterpret_cast<uint16_t *>(data);
        for (int y = area->y1; y <= area->y2; ++y)
            for (int x = area->x1; x <= area->x2; ++x) pixels[y * 480 + x] = *source++;
    }
    // Every capture is also a layout check: nothing visible may overlap, touch the chrome or leave the display.
    void expectCleanLayout(const char *name) {
        lv_refr_now(nullptr);
        const auto problems = LayoutCheck::problems();
        for (const auto &problem : problems)
            std::fprintf(stderr, "LAYOUT %s [%s]: %s\n", name, State::getActiveLanguage().c_str(), problem.c_str());
        if (!problems.empty() && !std::getenv("LAYOUT_REPORT")) throw std::runtime_error(std::string("Layout problems on ") + name);
    }
    void capture(const std::filesystem::path &directory, const char *name) {
        lv_obj_invalidate(lv_screen_active()); lv_refr_now(nullptr);
        expectCleanLayout(name);
        if (directory.empty()) return;
        std::filesystem::create_directories(directory);
        std::ofstream file(directory / (std::string(name) + ".rgba"), std::ios::binary);
        for (uint16_t pixel : pixels) {
            const uint8_t r = (pixel >> 11) & 31, g = (pixel >> 5) & 63, b = pixel & 31;
            const uint8_t rgba[] = {uint8_t((r << 3) | (r >> 2)), uint8_t((g << 2) | (g >> 4)), uint8_t((b << 3) | (b >> 2)), 255};
            file.write(reinterpret_cast<const char *>(rgba), 4);
        }
        assert(file.good());
    }
};

inline lv_obj_t *label(lv_obj_t *root, const char *text) {
    if (!root) return nullptr;
    if (lv_obj_check_type(root, &lv_label_class) && std::strcmp(lv_label_get_text(root), text) == 0) return root;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
        if (auto *found = label(lv_obj_get_child(root, i), text)) return found;
    return nullptr;
}

inline lv_area_t areaOf(lv_obj_t *object) {
    lv_obj_update_layout(lv_obj_get_screen(object));
    lv_area_t area;
    lv_obj_get_coords(object, &area);
    return area;
}

inline bool sameArea(const lv_area_t &a, const lv_area_t &b) {
    return a.x1 == b.x1 && a.y1 == b.y1 && a.x2 == b.x2 && a.y2 == b.y2;
}

// Every text the reader can see in `root`, for the message of a failed expectation.
inline std::string visibleTexts(lv_obj_t *root) {
    if (!root || lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) return "";
    if (lv_obj_check_type(root, &lv_label_class)) return *lv_label_get_text(root) ? std::string(" [") + lv_label_get_text(root) + "]" : "";
    std::string all;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i) all += visibleTexts(lv_obj_get_child(root, i));
    return all;
}

// Whether the screen shows `text` now.
inline bool showsText(const char *text) {
    auto *found = label(lv_screen_active(), text);
    return found && lv_obj_is_visible(found);
}

// Throws with what the screen shows instead when one of `texts` is missing.
inline void expectTexts(std::initializer_list<const char *> texts) {
    for (const char *text : texts)
        if (!showsText(text)) throw std::runtime_error(std::string("Not shown: ") + text + "; on screen:" + visibleTexts(lv_screen_active()));
}

// The button that carries `text`: its own caption, or the error skin lying over it.
inline lv_obj_t *buttonOf(lv_obj_t *root, const char *text) {
    lv_obj_t *found = label(root, text);
    while (found && !lv_obj_check_type(found, &lv_button_class)) found = lv_obj_get_parent(found);
    return found;
}

// Whether `button` wears its in-place error skin.
inline bool showsError(lv_obj_t *button) {
    for (uint32_t i = 0; button && i < lv_obj_get_child_count(button); ++i) {
        lv_obj_t *child = lv_obj_get_child(button, i);
        if (lv_obj_has_flag(child, LV_OBJ_FLAG_FLOATING) && !lv_obj_has_flag(child, LV_OBJ_FLAG_HIDDEN)) return true;
    }
    return false;
}

// The caption of a button in its error state: the warning sign, then the text.
inline std::string warned(const char *text) { return std::string(LV_SYMBOL_WARNING " ") + text; }

inline lv_obj_t *requireLabel(lv_obj_t *root, const char *text) {
    auto *found = label(root, text);
    if (!found)
        throw std::runtime_error(std::string("Missing label: ") + text +
                                 "; active language: " + State::getActiveLanguage());
    return found;
}
