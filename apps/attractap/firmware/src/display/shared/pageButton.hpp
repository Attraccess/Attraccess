#pragma once

#include <string>

#include <lvgl.h>

#include "../i18n.hpp"

// The two kinds of buttons of the resource page (ATT-1581): tiles in two columns, with an optional second line, and
// the main action at the bottom. A tile never looks like a main action.
class PageButton
{
public:
    enum class Look : uint8_t
    {
        // Tiles
        Plain,
        Tinted,    // the buttons of a flow
        Attention, // amber border and second line
        Selected,
        Destructive, // red title
        // Main actions
        Primary,
        Amber,
        Red,
        SoftRed,
        Quiet,
    };
    static constexpr int32_t Height = 60;
    static constexpr int32_t Gap = 10;
    static constexpr int32_t TileWidth = 215;

    struct Face
    {
        FirmwareI18n::Text title{};
        FirmwareI18n::Text second{}; // tiles only
        Look look = Look::Plain;
        bool disabled = false;
        // An LVGL icon in place of the title.
        const char *glyph = nullptr;
    };

    // A main action is `width` wide and reads from the middle.
    void create(lv_obj_t *parent, bool isMain);
    // Draws only what changed, so it may be called again and again.
    void show(const Face &face, int32_t width = TileWidth);
    lv_obj_t *object() const { return button; }

private:
    lv_obj_t *button = nullptr, *title = nullptr, *second = nullptr;
    bool main = false;
    std::string shown;

    void dress(Look look);
};
