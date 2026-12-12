#pragma once

#include <vector>

#include "managePage.hpp"

// One action of the "Manage" screen. A person who may not do it has no tile.
struct ManageTile
{
    FirmwareI18n::Text title;
    // One 14 px line below the title; it may change while the screen is open.
    FirmwareI18n::Text context;
    std::function<void()> onTap;
    // Amber instead of the normal colour.
    bool titleHighlighted = false;
    bool contextHighlighted = false;
    // Shown as an amber number when it is not 0.
    uint32_t count = 0;
};

// What the signed-in person may manage on the selected resource, as tiles in two columns.
class ManageScreen : public ManagePage
{
public:
    // What the context line of a tile has room for.
    static constexpr int32_t ContextWidth = 189;

    std::string getName() override { return "ManageScreen"; }
    void configure(std::string resourceName, std::function<void()> onBack);
    void setTiles(std::vector<ManageTile> tiles);
    // The amber number, also on the "Manage" button: "99+" from 100 on.
    static lv_obj_t *createCount(lv_obj_t *parent, uint32_t count);
    static void setCount(lv_obj_t *badge, uint32_t count);

protected:
    void build() override;
    void forget() override { contexts.clear(); }
    FirmwareI18n::Text title() const override { return FirmwareI18n::Message::Manage; }
    FirmwareI18n::Text subtitle() const override;
    void goBack() override;

private:
    std::string resourceName;
    std::function<void()> onBack;
    std::vector<ManageTile> tiles;
    std::vector<lv_obj_t *> contexts;

    void addTile(lv_obj_t *grid, size_t index);
    static void onTileClick(lv_event_t *e);
};
