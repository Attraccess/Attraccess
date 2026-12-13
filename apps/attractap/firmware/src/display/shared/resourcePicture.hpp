#pragma once

#include <cstdint>
#include <cstring>
#include <string>
#include <lvgl.h>

#include "../../ble_proxy/ble_types.hpp"
#include "../fonts/attractap_fonts.hpp"
#include "../i18n.hpp"
#include "../theme.hpp"

// What the screens know of the pictures of resources (ATT-1574): they ask for a downloaded picture and draw it, or
// draw the initials of the resource where it is not there (yet). Downloading and decoding live in the application
// (application/resource_pictures.*), which registers itself here; without one (the host tests, Lite) nothing is shown.
namespace ResourcePicture
{
    // thumb 72 x 72 (list rows), badge 136 x 136 (usage started, shown round), banner 480 x 190 (details header),
    // background 480 x 480 (lock screen). The server makes them in exactly these sizes.
    enum class Variant : uint8_t { Thumb, Badge, Banner, Background };

    inline constexpr int32_t ThumbSize = 72;
    inline constexpr int32_t BadgeSize = 136;
    inline constexpr int32_t BannerWidth = 480;
    inline constexpr int32_t BannerHeight = 190;
    inline constexpr int32_t BackgroundSize = 480;

    inline const char *variantName(Variant variant)
    {
        switch (variant)
        {
        case Variant::Thumb: return "thumb";
        case Variant::Badge: return "badge";
        case Variant::Banner: return "banner";
        default: return "background";
        }
    }

    class Source
    {
    public:
        virtual ~Source() = default;
        // The decoded picture of the resource's current version, or nullptr until it is downloaded.
        virtual const lv_image_dsc_t *image(uint32_t resourceId, Variant variant) = 0;
        // The same picture greyed and darkened (a resource in maintenance on the signed-out list), made once when first
        // asked for and freed with the picture; nullptr while the picture is not there.
        virtual const lv_image_dsc_t *greyed(uint32_t resourceId, Variant variant) = 0;
        // The big variants (badge, banner, background) are loaded for the one resource that shows them, and given
        // back by release(). Only one at a time: wanting another gives the first back.
        virtual void want(uint32_t resourceId, Variant variant) = 0;
        virtual void release(Variant variant) = 0;
        // Changes whenever a picture arrived or was dropped; screens look at it in their loop.
        virtual uint32_t generation() const = 0;
    };

    inline Source *&source()
    {
        static Source *registered = nullptr;
        return registered;
    }
    inline void setSource(Source *value) { source() = value; }

    inline const lv_image_dsc_t *get(uint32_t resourceId, Variant variant)
    {
        return source() ? source()->image(resourceId, variant) : nullptr;
    }
    inline const lv_image_dsc_t *getGreyed(uint32_t resourceId, Variant variant)
    {
        return source() ? source()->greyed(resourceId, variant) : nullptr;
    }
    inline void want(uint32_t resourceId, Variant variant)
    {
        if (source()) source()->want(resourceId, variant);
    }
    inline void release(Variant variant)
    {
        if (source()) source()->release(variant);
    }
    // Back on the list: nothing but the thumbnails is needed any more.
    inline void releaseLarge()
    {
        release(Variant::Background);
        release(Variant::Banner);
        release(Variant::Badge);
    }

    inline uint32_t generation() { return source() ? source()->generation() : 0; }

    // Up to two letters: the first of the first two words of the name ("Laser cutter" gives "LC", "CNC" gives "C").
    // Only what the tile's font draws counts (ASCII and Latin-1): a word that starts with an emoji or another script,
    // or with a cut-off UTF-8 sequence, gives no letter. Lower-case a-z and the Latin-1 letters (ä gives Ä) are capitals.
    inline std::string initials(const char *name)
    {
        std::string result;
        bool wordStart = true;
        size_t letters = 0;
        for (const unsigned char *c = reinterpret_cast<const unsigned char *>(name ? name : ""); *c; ++c)
        {
            if (*c == ' ' || *c == '-' || *c == '_' || *c == '.' || *c == '/')
            {
                wordStart = true;
                continue;
            }
            if (!wordStart) continue; // inside a word, or a continuation byte of its first letter
            wordStart = false;
            std::string letter;
            if (*c < 0x80)
            {
                letter.assign(1, static_cast<char>(*c >= 'a' && *c <= 'z' ? *c - 'a' + 'A' : *c));
            }
            else if (*c == 0xC2 || *c == 0xC3)
            {
                const unsigned char second = c[1];
                if ((second & 0xC0) != 0x80) continue; // cut off
                // U+00E0..U+00FE (without the division sign) are the lower-case twins of U+00C0..U+00DE.
                const bool lower = *c == 0xC3 && second >= 0xA0 && second <= 0xBE && second != 0xB7;
                letter.push_back(static_cast<char>(*c));
                letter.push_back(static_cast<char>(lower ? second - 0x20 : second));
                ++c;
            }
            else
            {
                continue; // beyond Latin-1: the font has no glyph for it
            }
            result += letter;
            if (++letters == 2) break;
        }
        return result;
    }

    // Greyed and darkened like a resource in maintenance on the signed-out list: the design's
    // `grayscale(1) brightness(.7)`, the luma (with the weights of CSS grayscale) at 70%.
    inline uint8_t greyLevel(uint8_t red, uint8_t green, uint8_t blue)
    {
        return static_cast<uint8_t>((54u * red + 183u * green + 19u * blue) / 256u * 7u / 10u);
    }
    inline lv_color_t greyed(lv_color_t color)
    {
        const uint8_t level = greyLevel(color.red, color.green, color.blue);
        return lv_color_make(level, level, level);
    }
    inline uint16_t greyedPixel(uint16_t rgb565)
    {
        const uint8_t red = static_cast<uint8_t>((rgb565 >> 11 & 0x1F) * 255 / 31);
        const uint8_t green = static_cast<uint8_t>((rgb565 >> 5 & 0x3F) * 255 / 63);
        const uint8_t blue = static_cast<uint8_t>((rgb565 & 0x1F) * 255 / 31);
        const uint8_t level = greyLevel(red, green, blue);
        return static_cast<uint16_t>((level >> 3) << 11 | (level >> 2) << 5 | level >> 3);
    }

    // A greyed copy of an RGB565 picture, in PSRAM; an empty descriptor (data nullptr) for any other format.
    struct GreyCopy
    {
        ble::PsVector<uint16_t> pixels;
        lv_image_dsc_t descriptor{};

        explicit GreyCopy(const lv_image_dsc_t &source)
        {
            const uint32_t width = source.header.w, height = source.header.h;
            if (source.header.cf != LV_COLOR_FORMAT_RGB565 || !source.data || source.header.stride != width * 2 ||
                source.data_size < static_cast<size_t>(width) * height * 2)
                return;
            pixels.resize(static_cast<size_t>(width) * height);
            const auto *in = reinterpret_cast<const uint16_t *>(source.data);
            for (size_t i = 0; i < pixels.size(); ++i) pixels[i] = greyedPixel(in[i]);
            descriptor.header = source.header;
            descriptor.data = reinterpret_cast<const uint8_t *>(pixels.data());
            descriptor.data_size = pixels.size() * sizeof(uint16_t);
        }
        ~GreyCopy()
        {
            if (descriptor.data) lv_image_cache_drop(&descriptor);
        }
        GreyCopy(const GreyCopy &) = delete;
        GreyCopy &operator=(const GreyCopy &) = delete;
        const lv_image_dsc_t *image() const { return descriptor.data ? &descriptor : nullptr; }
    };

    // The initials on the status colour, `size` square: what stands for a picture that is not there. Dimmed, both are
    // greyed and darkened like a picture (opaque: the wallpaper does not show through).
    inline lv_obj_t *createInitialsTile(lv_obj_t *parent, const char *name, int32_t size, lv_color_t color, bool dimmed)
    {
        lv_obj_t *tile = lv_obj_create(parent);
        lv_obj_remove_style_all(tile);
        lv_obj_set_size(tile, size, size);
        lv_obj_remove_flag(tile, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(tile, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_style_bg_color(tile, dimmed ? greyed(color) : color, 0);
        lv_obj_set_style_bg_opa(tile, LV_OPA_COVER, 0);
        lv_obj_t *label = lv_label_create(tile);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_28, 0);
        lv_obj_set_style_text_color(label, dimmed ? greyed(DisplayTheme::onPrimary()) : DisplayTheme::onPrimary(), 0);
        FirmwareI18n::setDynamicLabel(label, initials(name).c_str()) /* i18n-data: First letters of a server-supplied resource name; preserve exact contents. */;
        lv_obj_center(label);
        return tile;
    }

    // The picture a square shows: the downloaded one, greyed when dimmed; nullptr for the initials.
    inline const lv_image_dsc_t *squarePicture(uint32_t resourceId, Variant variant, bool dimmed)
    {
        return dimmed ? getGreyed(resourceId, variant) : get(resourceId, variant);
    }

    // `picture` (from squarePicture) `size` square, or the initials where there is none.
    inline lv_obj_t *createSquare(lv_obj_t *parent, const lv_image_dsc_t *picture, const char *name, int32_t size,
                                  lv_color_t color, bool dimmed)
    {
        if (picture)
        {
            lv_obj_t *image = lv_image_create(parent);
            lv_image_set_src(image, picture);
            lv_obj_set_size(image, size, size);
            lv_obj_remove_flag(image, LV_OBJ_FLAG_CLICKABLE);
            return image;
        }
        return createInitialsTile(parent, name, size, color, dimmed);
    }

    // A band of the dark screen colour whose opacity runs from `from` to `to` down its height: the shade that keeps
    // text readable over a picture. Pass opacities as 0..255; x and y are from the parent's padded corner.
    inline lv_obj_t *createShade(lv_obj_t *parent, int32_t x, int32_t y, int32_t height, lv_opa_t from, lv_opa_t to)
    {
        lv_obj_t *band = lv_obj_create(parent);
        lv_obj_remove_style_all(band);
        lv_obj_add_flag(band, LV_OBJ_FLAG_FLOATING);
        lv_obj_remove_flag(band, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_remove_flag(band, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_pos(band, x, y);
        lv_obj_set_size(band, BannerWidth, height);
        lv_obj_set_style_bg_color(band, DisplayTheme::background(), 0);
        lv_obj_set_style_bg_grad_color(band, DisplayTheme::background(), 0);
        lv_obj_set_style_bg_grad_dir(band, LV_GRAD_DIR_VER, 0);
        lv_obj_set_style_bg_main_opa(band, from, 0);
        lv_obj_set_style_bg_grad_opa(band, to, 0);
        lv_obj_set_style_bg_opa(band, LV_OPA_COVER, 0);
        return band;
    }
}

namespace ResourcePicture
{
    // The gradient of the lock screen over the picture, after the CardPrompt design (0% .92, 32% .35, 52% .35, 78% .95)
    // but dark enough behind the big clock and its date (y 72..190) to read over a bright picture: .92 to .82 down to
    // the date, a fade to .35 by 52%, up to .95 by 78%, solid below. `offset` is the screen's padding that floating
    // objects are placed from.
    inline constexpr int32_t LockClockShadeBottom = 190;
    inline void createLockShades(lv_obj_t *parent, int32_t offset, lv_obj_t *bands[4])
    {
        bands[0] = createShade(parent, -offset, -offset, LockClockShadeBottom, 235, 210);
        bands[1] = createShade(parent, -offset, LockClockShadeBottom - offset, 250 - LockClockShadeBottom, 210, 89);
        bands[2] = createShade(parent, -offset, 250 - offset, 124, 89, 242);
        bands[3] = createShade(parent, -offset, 374 - offset, 106, 242, 242);
    }

    // A floating picture of the whole screen, behind everything made after it.
    inline lv_obj_t *createBackdrop(lv_obj_t *parent, int32_t x, int32_t y)
    {
        lv_obj_t *image = lv_image_create(parent);
        lv_obj_add_flag(image, LV_OBJ_FLAG_FLOATING);
        lv_obj_remove_flag(image, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_pos(image, x, y);
        lv_obj_add_flag(image, LV_OBJ_FLAG_HIDDEN);
        return image;
    }
}
