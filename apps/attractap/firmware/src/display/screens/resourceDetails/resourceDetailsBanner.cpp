// The picture of the resource over the top of its details, with a status chip (ATT-1574).
// FEATURE: resource-details-banner

#include "resourceDetailsScreen.hpp"
#include "display/i18n.hpp"
#include "../../shared/resourcePicture.hpp"
#include "../../theme.hpp"
#include "../../fonts/attractap_fonts.hpp"

namespace
{
constexpr int32_t ScreenPadding = 20;
}

// The picture and its shade are the first children, so all the rest is drawn over them. The shade follows the
// Details design: 85% at the top, 10% at 40%, 20% at 60%, solid screen colour at the foot.
void ResourceDetailsScreen::createBanner()
{
   this->banner = ResourcePicture::createBackdrop(this->screen, -ScreenPadding, -ScreenPadding);
   const int32_t x = -ScreenPadding, y = -ScreenPadding;
   this->bannerShades[0] = ResourcePicture::createShade(this->screen, x, y, 76, 217, 26);
   this->bannerShades[1] = ResourcePicture::createShade(this->screen, x, y + 76, 38, 26, 51);
   this->bannerShades[2] = ResourcePicture::createShade(this->screen, x, y + 114, 76, 51, 255);
   for (auto *band : this->bannerShades) lv_obj_add_flag(band, LV_OBJ_FLAG_HIDDEN);
}

lv_obj_t *ResourceDetailsScreen::createStatusChip(lv_obj_t *parent)
{
   this->statusChip = lv_obj_create(parent);
   lv_obj_remove_style_all(this->statusChip);
   lv_obj_set_size(this->statusChip, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
   lv_obj_remove_flag(this->statusChip, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_remove_flag(this->statusChip, LV_OBJ_FLAG_CLICKABLE);
   lv_obj_set_style_radius(this->statusChip, 14, 0);
   lv_obj_set_style_bg_opa(this->statusChip, LV_OPA_COVER, 0);
   lv_obj_set_style_pad_hor(this->statusChip, 12, 0);
   lv_obj_set_style_pad_ver(this->statusChip, 3, 0);
   lv_obj_add_flag(this->statusChip, LV_OBJ_FLAG_HIDDEN);
   this->statusChipLabel = lv_label_create(this->statusChip);
   lv_obj_set_style_text_font(this->statusChipLabel, &attractap_font_montserrat_latin1_14, 0);
   return this->statusChip;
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
   // Without a picture the layout is what it always was: no chip, no extra room.
   lv_obj_set_flag(this->statusChip, LV_OBJ_FLAG_HIDDEN, !image);
   if (!image) return;
   lv_color_t background = DisplayTheme::primarySoft(), foreground = DisplayTheme::onPrimarySoft();
   FirmwareI18n::Text caption = FirmwareI18n::Message::InUse;
   switch (API::statusOf(resource))
   {
   case API::ResourceStatus::Free:
      background = DisplayTheme::successSoft(); foreground = DisplayTheme::success();
      caption = FirmwareI18n::Message::Available;
      break;
   case API::ResourceStatus::Maintenance:
      background = DisplayTheme::warningSoft(); foreground = DisplayTheme::warning();
      caption = FirmwareI18n::Message::UnderMaintenance;
      break;
   case API::ResourceStatus::OutOfOrder:
      background = DisplayTheme::dangerSoft(); foreground = DisplayTheme::danger();
      caption = FirmwareI18n::Message::OutOfOrder;
      break;
   case API::ResourceStatus::InUse: break;
   }
   lv_obj_set_style_bg_color(this->statusChip, background, 0);
   lv_obj_set_style_text_color(this->statusChipLabel, foreground, 0);
   FirmwareI18n::setLabel(this->statusChipLabel, caption);
}
