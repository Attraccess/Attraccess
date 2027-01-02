#ifdef ATTRACTAP_BOARD_TOUCH_P4

#include "update_notice.hpp"

#include <lvgl.h>

#include "../../display/messages.hpp"
#include "../../state/state.hpp"

namespace board
{
    void showRadioUpdateNotice(bool visible)
    {
        static lv_obj_t *panel = nullptr;
        lv_lock();
        if (panel)
        {
            lv_obj_delete(panel);
            panel = nullptr;
        }
        if (visible)
        {
            panel = lv_obj_create(lv_layer_top());
            lv_obj_set_size(panel, LV_PCT(100), LV_PCT(100));
            lv_obj_set_style_radius(panel, 0, 0);
            lv_obj_t *label = lv_label_create(panel);
            lv_obj_set_width(label, LV_PCT(90));
            lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
            lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_CENTER, 0);
            const auto text = FirmwareI18n::Text(FirmwareI18n::Message::UpdatingRadioChip)
                                  .render(State::getActiveLanguage());
            lv_label_set_text(label, text.c_str());
            lv_obj_center(label);
        }
        lv_unlock();
    }
}

#endif
