#pragma once

#include <lvgl.h>

// Sets or clears a flag only when that changes it: LVGL draws an object again on every call, and a page that brings
// itself up to date twice a second would never rest (ATT-554).
inline void setFlagIfChanged(lv_obj_t *object, lv_obj_flag_t flag, bool value)
{
    if (lv_obj_has_flag(object, flag) != value) lv_obj_set_flag(object, flag, value);
}
