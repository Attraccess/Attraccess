#pragma once

// Builds plugin screens and plugin buttons (ATT-1572) from their records. Must run with lv_lock() held.

#include <lvgl.h>

#include "ui_screen_record.hpp"
#include "ui_screen_widgets.hpp"

namespace ui
{
    // Upper bound of LVGL pool bytes the content of a screen takes, measured by tests/lvgl-memory.
    uint32_t screenPoolCost(const ScreenRecord &rec);
    // True when the pool holds `rec` above the reserve of the core screens.
    bool poolHasRoomForScreen(const ScreenRecord &rec);

    // Builds the body of `view->record` into `body` (an empty object with a fixed size) and its buttons into
    // `actions`. Returns false when an object could not be created; the caller then cleans both.
    bool buildScreen(lv_obj_t *body, lv_obj_t *actions, ScreenView *view, uint32_t nowMillis);

    // Builds a contribution to the actions slot of the resource page, without a frame. `onClick` gets `context` as user
    // data; the button's user data is its node index + 1, that of the returned root is SlotRecord::stamp.
    lv_obj_t *buildActions(lv_obj_t *parent, const SlotRecord &rec, uint32_t nowMillis, bool autoIsPrimary,
                           lv_event_cb_t onClick, void *context);

    // One plugin button under `parent` (screens and the actions slot). `height` is that of a button without caption.
    // The caller adds the click handler, and calls fitButton() once the button has its final width.
    lv_obj_t *createPluginButton(lv_obj_t *parent, const SlotRecord &rec, const Node &node, int32_t height,
                                 bool autoIsPrimary);
    // Takes the largest font that shows the whole text; a text that is too long for one line gets two.
    void fitButton(lv_obj_t *button, const Node &node, const lv_font_t *largest);
    // Follows the state of the page: buttons with the variant `auto` under `container` become primary or secondary.
    void setAutoButtons(lv_obj_t *container, bool primary);
    // The tapped button until its answer arrives, and back.
    void setBusy(lv_obj_t *button);
    void clearBusy(lv_obj_t *container);
}
