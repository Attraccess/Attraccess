#pragma once

#include <cstdint>
#include <cstring>
#include <string>
#include <lvgl.h>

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

    // Dimmed like a resource in maintenance on the signed-out list: grey and darker.
    inline void dim(lv_obj_t *obj)
    {
        lv_obj_set_style_image_recolor(obj, lv_color_hex(0x4D5558), 0);
        lv_obj_set_style_image_recolor_opa(obj, LV_OPA_60, 0);
    }

    // The initials on the status colour, `size` square: what stands for a picture that is not there.
    inline lv_obj_t *createInitialsTile(lv_obj_t *parent, const char *name, int32_t size, lv_color_t color, bool dimmed)
    {
        lv_obj_t *tile = lv_obj_create(parent);
        lv_obj_remove_style_all(tile);
        lv_obj_set_size(tile, size, size);
        lv_obj_remove_flag(tile, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(tile, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_style_bg_color(tile, color, 0);
        lv_obj_set_style_bg_opa(tile, dimmed ? LV_OPA_50 : LV_OPA_COVER, 0);
        lv_obj_t *label = lv_label_create(tile);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_28, 0);
        lv_obj_set_style_text_color(label, DisplayTheme::onPrimary(), 0);
        FirmwareI18n::setDynamicLabel(label, initials(name).c_str()) /* i18n-data: First letters of a server-supplied resource name; preserve exact contents. */;
        lv_obj_center(label);
        return tile;
    }

    // The picture of a resource `size` square, or its initials where it is not downloaded.
    inline lv_obj_t *createSquare(lv_obj_t *parent, uint32_t resourceId, const char *name, Variant variant, int32_t size,
                                  lv_color_t color, bool dimmed)
    {
        if (const lv_image_dsc_t *picture = get(resourceId, variant))
        {
            lv_obj_t *image = lv_image_create(parent);
            lv_image_set_src(image, picture);
            lv_obj_set_size(image, size, size);
            lv_obj_remove_flag(image, LV_OBJ_FLAG_CLICKABLE);
            if (dimmed) dim(image);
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
    // The gradient of the lock screen over the picture (CardPrompt design): 0% .92, 32% .35, 52% .35, 78% .95.
    // Four bands, `offset` is the screen's padding that floating objects are placed from.
    inline void createLockShades(lv_obj_t *parent, int32_t offset, lv_obj_t *bands[4])
    {
        bands[0] = createShade(parent, -offset, -offset, 154, 235, 89);
        bands[1] = createShade(parent, -offset, 154 - offset, 96, 89, 89);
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
