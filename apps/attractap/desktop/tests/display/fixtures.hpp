#pragma once
#include "sdl_display.hpp"
#include "display/display.hpp"

#include "../layout-check.hpp"

#include <cassert>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <utility>
#include <vector>

inline SDL_Window *window = nullptr;
inline SDL_Renderer *renderer = nullptr;

inline void pointer(SdlDisplay &display, SDL_EventType type, float x, float y, Uint8 button = SDL_BUTTON_LEFT)
{
    float windowX, windowY;
    assert(SDL_RenderCoordinatesToWindow(renderer, x, y, &windowX, &windowY));
    SDL_Event event{};
    event.type = type;
    if (type == SDL_EVENT_MOUSE_MOTION)
    {
        event.motion.windowID = SDL_GetWindowID(window);
        event.motion.x = windowX;
        event.motion.y = windowY;
    }
    else
    {
        event.button.windowID = SDL_GetWindowID(window);
        event.button.button = button;
        event.button.x = windowX;
        event.button.y = windowY;
    }
    assert(SDL_PushEvent(&event));
    assert(display.pollEvents());
}

inline void click(SdlDisplay &display, float x, float y)
{
    pointer(display, SDL_EVENT_MOUSE_BUTTON_DOWN, x, y);
    pointer(display, SDL_EVENT_MOUSE_BUTTON_UP, x, y);
}

inline bool signal(SdlDisplay &display, SDL_EventType type)
{
    SDL_Event event{};
    event.type = type;
    if (type == SDL_EVENT_KEY_DOWN)
        event.key.key = SDLK_ESCAPE;
    else
        event.window.windowID = SDL_GetWindowID(window);
    assert(SDL_PushEvent(&event));
    return display.pollEvents();
}

inline void screenshot(const std::filesystem::path &directory, const char *name)
{
    if (directory.empty()) return;
    // CTest uses SDL's software renderer, whose presented frame remains readable.
    SDL_Surface *frame = SDL_RenderReadPixels(renderer, nullptr);
    assert(frame);
    assert(SDL_SavePNG(frame, (directory / name).c_str()));
    SDL_DestroySurface(frame);
}

// The 480 x 480 panel only, without the device shell around it.
inline void screenshotScreen(const std::filesystem::path &directory, const std::string &name)
{
    if (directory.empty()) return;
    std::filesystem::create_directories(directory);
    const SDL_Rect panel{10, 70, 480, 480};
    SDL_Surface *frame = SDL_RenderReadPixels(renderer, &panel);
    assert(frame);
    assert(SDL_SavePNG(frame, (directory / name).c_str()));
    SDL_DestroySurface(frame);
}

inline lv_obj_t *findLabel(lv_obj_t *root, const char *text)
{
    if (lv_obj_check_type(root, &lv_label_class) && std::strcmp(lv_label_get_text(root), text) == 0)
        return root;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
        if (auto *label = findLabel(lv_obj_get_child(root, i), text)) return label;
    return nullptr;
}

inline lv_obj_t *findLabelContaining(lv_obj_t *root, const std::string &text)
{
    if (lv_obj_check_type(root, &lv_label_class) && std::string(lv_label_get_text(root)).find(text) != std::string::npos)
        return root;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
        if (auto *label = findLabelContaining(lv_obj_get_child(root, i), text)) return label;
    return nullptr;
}

inline void expectUmlaut(lv_obj_t *label)
{
    assert(label);
    lv_font_glyph_dsc_t glyph{};
    assert(lv_font_get_glyph_dsc(lv_obj_get_style_text_font(label, LV_PART_MAIN), &glyph, 0xFC, 'n'));
    assert(!glyph.is_placeholder);
    assert(glyph.box_w > 0 && glyph.box_h > 0);
}

// The caption of a button in its error state: the warning sign, then the text.
inline std::string warned(const char *text) { return std::string(LV_SYMBOL_WARNING " ") + text; }

inline lv_obj_t *findWidget(lv_obj_t *root, const lv_obj_class_t *type)
{
    if (lv_obj_check_type(root, type)) return root;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
        if (auto *widget = findWidget(lv_obj_get_child(root, i), type)) return widget;
    return nullptr;
}

inline void expectReadableOption(lv_obj_t *label)
{
    const auto luminance = [](lv_color_t color) {
        const auto linear = [](uint8_t channel) {
            const double value = channel / 255.0;
            return value <= 0.04045 ? value / 12.92 : std::pow((value + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * linear(color.red) + 0.7152 * linear(color.green) + 0.0722 * linear(color.blue);
    };
    const double foreground = luminance(lv_obj_get_style_text_color(label, LV_PART_MAIN));
    const double background = luminance(lv_obj_get_style_bg_color(lv_obj_get_parent(label), LV_PART_MAIN));
    const double ratio = foreground > background ? (foreground + 0.05) / (background + 0.05)
                                               : (background + 0.05) / (foreground + 0.05);
    assert(ratio >= 4.5);
}

inline lv_area_t coordsOf(lv_obj_t *object)
{
    lv_obj_update_layout(lv_obj_get_screen(object));
    lv_area_t area;
    lv_obj_get_coords(object, &area);
    return area;
}

// Fails with a readable list when anything on the active screen overlaps, leaves the display
// or touches the chrome on the top layer (see layout-check.hpp).
inline void expectCleanLayout(const char *what)
{
    const auto problems = LayoutCheck::problems();
    for (const auto &problem : problems) std::fprintf(stderr, "LAYOUT %s [%s]: %s\n", what, State::getActiveLanguage().c_str(), problem.c_str());
    // LAYOUT_REPORT lists every problem of a run instead of stopping at the first screen.
    assert(problems.empty() || std::getenv("LAYOUT_REPORT"));
}

void testSessionSummaryLifecycle();
void testFormScreens(SdlDisplay &display, const std::filesystem::path &screenshots);
void testTopUpScreen(SdlDisplay &display, const std::filesystem::path &screenshots);
void testScreenLayouts(SdlDisplay &display, const std::filesystem::path &screenshots);
void testGallery(SdlDisplay &display, const std::filesystem::path &screenshots);
void testConnectionSettingsKeyboard(SdlDisplay &display, const std::filesystem::path &screenshots);
void testBillingScreens(SdlDisplay &display, const std::filesystem::path &screenshots);
void testResourceDetails(SdlDisplay &display, const std::filesystem::path &screenshots);
void testSessionScreens(SdlDisplay &display, const std::filesystem::path &screenshots);
void testStatusScreens(SdlDisplay &display, const std::filesystem::path &screenshots);
void testConfirmScreen(SdlDisplay &display, const std::filesystem::path &screenshots);
void testConnectionProblem(SdlDisplay &display, const std::filesystem::path &screenshots);
void testPendingApproval(SdlDisplay &display, const std::filesystem::path &screenshots);
void testReaderUiFixtures(SdlDisplay &display, const std::filesystem::path &screenshots);
void testReaderUiTextWrapping();
void testReaderUiStepModal(SdlDisplay &display, const std::filesystem::path &screenshots);
void testLockscreen(SdlDisplay &display, const std::filesystem::path &screenshots);
