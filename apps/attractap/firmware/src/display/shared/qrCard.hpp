#pragma once

#include <lvgl.h>

#include <string>

extern "C" {
#include "src/libs/qrcode/qrcodegen.h"
}

// A QR code on a white card with the four quiet modules a phone needs around it: dark modules on white whatever the
// theme. The card is `cardPx` wide and high; the modules get the largest whole size that fits.
namespace QrCard
{
    constexpr int32_t QuietModules = 4;
    // Below three pixels per module phones have trouble reading the panel.
    constexpr int32_t MinModulePx = 3;

    // Pixels per module of the symbol for `text`, 0 when it is too long for a readable code.
    inline int32_t moduleSize(const std::string &text, int32_t cardPx)
    {
        const int version = text.empty() ? 0 : qrcodegen_getMinFitVersion(qrcodegen_Ecc_MEDIUM, text.size());
        if (version == 0) return 0;
        const int32_t size = cardPx / (qrcodegen_version2size(version) + 2 * QuietModules);
        return size < MinModulePx ? 0 : size;
    }

    // Null when the text cannot be shown as a readable code; nothing is left in `parent` then.
    inline lv_obj_t *create(lv_obj_t *parent, const std::string &text, int32_t cardPx)
    {
        const int32_t module = moduleSize(text, cardPx);
        if (module == 0) return nullptr;
        const int32_t codePx = module * qrcodegen_version2size(qrcodegen_getMinFitVersion(qrcodegen_Ecc_MEDIUM, text.size()));
        lv_obj_t *card = lv_obj_create(parent);
        lv_obj_remove_style_all(card);
        lv_obj_remove_flag(card, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(card, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_size(card, cardPx, cardPx);
        lv_obj_set_style_bg_color(card, lv_color_white(), 0);
        lv_obj_set_style_bg_opa(card, LV_OPA_COVER, 0);
        lv_obj_set_style_radius(card, 8, 0);
        lv_obj_t *code = lv_qrcode_create(card);
        lv_qrcode_set_size(code, codePx);
        lv_qrcode_set_dark_color(code, lv_color_black());
        lv_qrcode_set_light_color(code, lv_color_white());
        if (lv_qrcode_update(code, text.c_str(), text.size()) != LV_RESULT_OK)
        {
            lv_obj_delete(card);
            return nullptr;
        }
        lv_obj_center(code);
        return card;
    }
}
