#pragma once
#include <lvgl.h>

// The default picture of a resource without an uploaded one (ATT-1600): the Attraccess logo mark on a neutral square,
// as opaque RGB565. Made from apps/frontend/public/logo.png by scripts/generate-default-resource-picture.mjs, the same
// composition the web app shows (resource-no-picture.png). 72 px for the list, 136 px for the "usage started" badge.
extern const uint8_t resource_default_72_map[] asm("_binary_resource_default_72_rgb565_start");
extern const uint8_t resource_default_136_map[] asm("_binary_resource_default_136_rgb565_start");

#define ATTRACTAP_DEFAULT_PICTURE(size, map) {                                   \
    .header = {                                                                  \
        .magic = LV_IMAGE_HEADER_MAGIC,                                          \
        .cf = LV_COLOR_FORMAT_RGB565,                                            \
        .flags = 0,                                                              \
        .w = size,                                                               \
        .h = size,                                                               \
        .stride = size * 2,                                                      \
        .reserved_2 = 0,                                                         \
    },                                                                           \
    .data_size = size * size * 2,                                                \
    .data = map,                                                                 \
    .reserved = nullptr,                                                         \
    .reserved_2 = nullptr,                                                       \
}

inline const lv_image_dsc_t resource_default_72_image = ATTRACTAP_DEFAULT_PICTURE(72, resource_default_72_map);
inline const lv_image_dsc_t resource_default_136_image = ATTRACTAP_DEFAULT_PICTURE(136, resource_default_136_map);
#undef ATTRACTAP_DEFAULT_PICTURE
