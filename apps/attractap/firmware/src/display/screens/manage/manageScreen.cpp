#include "manageScreen.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/objectFlag.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    constexpr int32_t Gap = 10;
    constexpr int32_t TileHeight = 88;
    constexpr int32_t PadHorizontal = 12;
    constexpr int32_t PadVertical = 10;

    lv_color_t contextColor(const ManageTile &tile)
    {
        return tile.contextHighlighted ? DisplayTheme::warning() : DisplayTheme::muted();
    }

    // Whether `next` looks like `shown` apart from the context line, so the tile under a finger can stay.
    bool sameTile(const ManageTile &shown, const ManageTile &next)
    {
        return shown.title == next.title && shown.titleHighlighted == next.titleHighlighted && shown.count == next.count;
    }
}

lv_obj_t *ManageScreen::createCount(lv_obj_t *parent, uint32_t count)
{
    lv_obj_t *badge = lv_obj_create(parent);
    lv_obj_remove_style_all(badge);
    lv_obj_remove_flag(badge, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_remove_flag(badge, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_size(badge, LV_SIZE_CONTENT, 24);
    lv_obj_set_style_min_width(badge, 24, LV_PART_MAIN);
    lv_obj_set_style_pad_hor(badge, 7, LV_PART_MAIN);
    lv_obj_set_style_radius(badge, 12, LV_PART_MAIN);
    lv_obj_set_style_bg_color(badge, DisplayTheme::warning(), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(badge, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_t *label = lv_label_create(badge);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_14, LV_PART_MAIN);
    lv_obj_set_style_text_color(label, DisplayTheme::onPrimary(), LV_PART_MAIN);
    lv_obj_center(label);
    setCount(badge, count);
    return badge;
}

void ManageScreen::setCount(lv_obj_t *badge, uint32_t count)
{
    const std::string text = count > 99 ? "99+" : std::to_string(count);
    FirmwareI18n::setDynamicLabel(lv_obj_get_child(badge, 0), text.c_str()) /* i18n-data: Supplied number, address, timestamp, duration or numeric progress; the enclosing UI message owns its caption. */;
    setFlagIfChanged(badge, LV_OBJ_FLAG_HIDDEN, count == 0);
}

void ManageScreen::configure(std::string name, std::function<void()> back)
{
    resourceName = std::move(name);
    onBack = std::move(back);
    rebuild();
}

FirmwareI18n::Text ManageScreen::subtitle() const
{
    return FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */;
}

void ManageScreen::goBack()
{
    if (const auto callback = onBack) callback();
}

void ManageScreen::setTiles(std::vector<ManageTile> next)
{
    bool same = next.size() == tiles.size() && contexts.size() == tiles.size();
    for (size_t i = 0; same && i < next.size(); ++i) same = sameTile(tiles[i], next[i]);
    tiles = std::move(next);
    if (!same) return rebuild();
    for (size_t i = 0; i < tiles.size(); ++i)
    {
        FirmwareI18n::setLabel(contexts[i], tiles[i].context);
        lv_obj_set_style_text_color(contexts[i], contextColor(tiles[i]), LV_PART_MAIN);
    }
}

void ManageScreen::build()
{
    // More tiles than fit scroll; six do not need it.
    lv_obj_t *grid = lv_obj_create(content);
    lv_obj_remove_style_all(grid);
    lv_obj_set_size(grid, lv_pct(100), 0);
    lv_obj_set_flex_grow(grid, 1);
    lv_obj_set_flex_flow(grid, LV_FLEX_FLOW_ROW_WRAP);
    lv_obj_set_style_pad_row(grid, Gap, LV_PART_MAIN);
    lv_obj_set_style_pad_column(grid, Gap, LV_PART_MAIN);
    lv_obj_set_scroll_dir(grid, LV_DIR_VER);
    for (size_t i = 0; i < tiles.size(); ++i) addTile(grid, i);
}

void ManageScreen::addTile(lv_obj_t *grid, size_t index)
{
    const ManageTile &tile = tiles[index];
    constexpr int32_t width = (ContentWidth - Gap) / 2;
    static_assert(ContextWidth == width - 2 * PadHorizontal - 2);
    lv_obj_t *button = lv_button_create(grid);
    DisplayTheme::secondaryButton(button);
    ReaderHeader::keepButtonInBounds(button);
    lv_obj_set_size(button, width, TileHeight);
    lv_obj_set_style_pad_hor(button, PadHorizontal, LV_PART_MAIN);
    lv_obj_set_style_pad_ver(button, PadVertical, LV_PART_MAIN);
    lv_obj_remove_flag(button, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_user_data(button, reinterpret_cast<void *>(index));
    lv_obj_add_event_cb(button, &ManageScreen::onTileClick, LV_EVENT_CLICKED, this);

    const lv_font_t *titleFont = &attractap_font_montserrat_latin1_18;
    lv_obj_t *titleLabel = lv_label_create(button);
    lv_obj_set_style_text_font(titleLabel, titleFont, LV_PART_MAIN);
    if (tile.titleHighlighted) lv_obj_set_style_text_color(titleLabel, DisplayTheme::warning(), LV_PART_MAIN);
    // Up to two lines; beside a number it wraps earlier.
    lv_obj_set_width(titleLabel, width - 2 * PadHorizontal - 2 - (tile.count ? 44 : 0));
    lv_obj_set_height(titleLabel, LV_SIZE_CONTENT);
    lv_obj_set_style_max_height(titleLabel, 2 * lv_font_get_line_height(titleFont), LV_PART_MAIN);
    lv_label_set_long_mode(titleLabel, LV_LABEL_LONG_DOT);
    FirmwareI18n::setLabel(titleLabel, tile.title);
    lv_obj_align(titleLabel, LV_ALIGN_TOP_LEFT, 0, 0);

    if (tile.count) lv_obj_align(createCount(button, tile.count), LV_ALIGN_TOP_RIGHT, 0, 0);

    lv_obj_t *contextLabel = ScreenChrome::createOneLineLabel(button, ContextWidth, &attractap_font_montserrat_latin1_14);
    lv_obj_set_style_text_color(contextLabel, contextColor(tile), LV_PART_MAIN);
    FirmwareI18n::setLabel(contextLabel, tile.context);
    lv_obj_align(contextLabel, LV_ALIGN_BOTTOM_LEFT, 0, 0);
    contexts.push_back(contextLabel);
}

void ManageScreen::onTileClick(lv_event_t *e)
{
    auto *self = static_cast<ManageScreen *>(lv_event_get_user_data(e));
    const auto index = reinterpret_cast<size_t>(lv_obj_get_user_data(static_cast<lv_obj_t *>(lv_event_get_current_target(e))));
    if (index >= self->tiles.size()) return;
    // A copy: the action may leave this screen.
    if (const auto onTap = self->tiles[index].onTap) onTap();
}
