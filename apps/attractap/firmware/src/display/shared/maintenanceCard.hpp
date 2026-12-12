#pragma once

#include <lvgl.h>

#include "../../api/maintenance_types.hpp"
#include "../i18n.hpp"

// The amber card of a maintenance (ATT-1567), the same on the resource details and on the lock screen, and the card
// frame it shares with the red card of a fault.
namespace MaintenanceCard
{
    constexpr int32_t Width = 440;
    constexpr int32_t PadHorizontal = 16;
    constexpr int32_t TextWidth = Width - 2 * PadHorizontal - 2; // inside the border

    // An empty card with a soft background and a border in `color`, for texts one below the other.
    lv_obj_t *createFrame(lv_obj_t *parent, lv_color_t background, lv_color_t color);
    // Warning sign and title; returns the row, which has room for a chip at its right.
    lv_obj_t *createTitle(lv_obj_t *card, const FirmwareI18n::Text &title, lv_color_t color);
    // A text of at most `maxLines` lines, 18 px; longer text ends in dots.
    lv_obj_t *createText(lv_obj_t *card, const FirmwareI18n::Text &text, lv_color_t color, int32_t maxLines);
    // Whether `text` needs more than `maxLines` lines in a card.
    bool isCut(const std::string &text, int32_t maxLines);

    // Reason, start and expected end. `offerMore` adds "Show more" below a reason that is cut.
    lv_obj_t *create(lv_obj_t *parent, const ApiMaintenance::ListedMaintenance &maintenance, int32_t reasonLines, bool offerMore);
    // What the card says now, also when only the clock moved on; a different value needs a new card.
    std::string contents(const ApiMaintenance::ListedMaintenance &maintenance);
}
