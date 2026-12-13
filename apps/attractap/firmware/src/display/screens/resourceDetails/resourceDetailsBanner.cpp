// The picture of the resource behind the header and the name (ATT-1574).
// FEATURE: resource-details-banner

#include "resourceDetailsScreen.hpp"
#include "../../shared/resourcePicture.hpp"

namespace
{
constexpr int32_t ScreenPadding = 20;
}

// The picture and its shades are the first children, so all the rest is drawn over them. The shade is dark enough for
// the name and the status line on any picture; below it the picture fades into the screen colour behind the card.
void ResourceDetailsScreen::createBanner()
{
   struct Band { int32_t y, height; uint8_t from, to; };
   static constexpr Band Bands[ShadeCount] = {{0, 66, 217, 160}, {66, 66, 160, 215}, {132, 58, 215, 255}};
   this->banner = ResourcePicture::createBackdrop(this->screen, -ScreenPadding, -ScreenPadding);
   for (size_t i = 0; i < ShadeCount; ++i)
   {
      this->bannerShades[i] = ResourcePicture::createShade(this->screen, -ScreenPadding, Bands[i].y - ScreenPadding, Bands[i].height,
                                                           Bands[i].from, Bands[i].to);
      lv_obj_add_flag(this->bannerShades[i], LV_OBJ_FLAG_HIDDEN);
   }
}

void ResourceDetailsScreen::askForPictures()
{
   if (!this->resourceCacheValid) return;
   ResourcePicture::want(this->resourceCache.id, ResourcePicture::Variant::Banner);
   ResourcePicture::want(this->resourceCache.id, ResourcePicture::Variant::Badge); // for the result after the start
   this->refreshBanner();
}

void ResourceDetailsScreen::refreshBanner()
{
   if (!this->screen || !this->banner || !this->resourceCacheValid) return;
   const API::ResourceBrief &resource = this->resourceCache;
   this->shownPictures = ResourcePicture::generation();
   const lv_image_dsc_t *image = ResourcePicture::get(resource.id, ResourcePicture::Variant::Banner);
   if (image) lv_image_set_src(this->banner, image);
   lv_obj_set_flag(this->banner, LV_OBJ_FLAG_HIDDEN, !image);
   for (auto *band : this->bannerShades) lv_obj_set_flag(band, LV_OBJ_FLAG_HIDDEN, !image);
}

// From the loop, and when the screen comes back: parked under another screen its loop did not run, and a banner
// dropped meanwhile must go before the first frame.
void ResourceDetailsScreen::refreshBannerIfChanged()
{
   if (ResourcePicture::generation() != this->shownPictures) this->refreshBanner();
}
