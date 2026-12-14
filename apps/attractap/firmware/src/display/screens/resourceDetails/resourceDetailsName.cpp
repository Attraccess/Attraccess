// The name of the resource with one status line below it, and the gear ("Manage", ATT-1567) at its right: the same
// place in every state. A tap on the name shows the description.
#include "resourceDetailsScreen.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/labelFit.hpp"
#include "../../shared/objectFlag.hpp"
#include "../../shared/sessionOccupancy.hpp"
#include "../manage/manageScreen.hpp"

namespace
{
   constexpr int32_t RowHeight = 58;
   constexpr int32_t RowMarginBottom = 2; // the card keeps 10 px distance
   constexpr int32_t GearSize = 48;
   constexpr int32_t GearGap = 12;
   constexpr int32_t DotSize = 8;
   constexpr int32_t DotGap = 8;
   constexpr int32_t StatusCenter = 46; // from the top of the row

   // The number sits on the corner of the gear and reaches out of it.
   constexpr int32_t BadgeOut = 8;
   void letBadgeOut(lv_obj_t *object)
   {
      lv_obj_add_flag(object, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
      lv_obj_add_event_cb(object, [](lv_event_t *e) { lv_event_set_ext_draw_size(e, BadgeOut); }, LV_EVENT_REFR_EXT_DRAW_SIZE, nullptr);
      lv_obj_refresh_ext_draw_size(object);
   }

   const lv_font_t *nameFont() { return &attractap_font_montserrat_latin1_28; }
   const lv_font_t *statusFont() { return &attractap_font_montserrat_latin1_16; }
}

void ResourceDetailsScreen::createNameRow()
{
   lv_obj_t *row = FlowPanel::createBox(this->screen, LV_FLEX_FLOW_ROW, GearGap);
   lv_obj_set_height(row, RowHeight);
   lv_obj_set_style_margin_bottom(row, RowMarginBottom, LV_PART_MAIN);
   lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
   letBadgeOut(row);

   this->nameColumn = lv_obj_create(row);
   lv_obj_remove_style_all(this->nameColumn);
   lv_obj_remove_flag(this->nameColumn, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_set_size(this->nameColumn, 0, RowHeight);
   lv_obj_set_flex_grow(this->nameColumn, 1);
   lv_obj_add_event_cb(this->nameColumn, [](lv_event_t *e) {
      static_cast<ResourceDetailsScreen *>(lv_event_get_user_data(e))->pressHost(BUTTON_CLICK_TYPE_DESCRIPTION);
   }, LV_EVENT_CLICKED, this);

   this->resourceName = lv_label_create(this->nameColumn);
   lv_obj_set_style_text_color(this->resourceName, DisplayTheme::text(), LV_PART_MAIN);
   this->statusDot = lv_obj_create(this->nameColumn);
   lv_obj_remove_style_all(this->statusDot);
   lv_obj_remove_flag(this->statusDot, LV_OBJ_FLAG_CLICKABLE);
   lv_obj_set_size(this->statusDot, DotSize, DotSize);
   lv_obj_set_pos(this->statusDot, 0, StatusCenter - DotSize / 2);
   lv_obj_set_style_radius(this->statusDot, LV_RADIUS_CIRCLE, LV_PART_MAIN);
   lv_obj_set_style_bg_opa(this->statusDot, LV_OPA_COVER, LV_PART_MAIN);
   this->statusLabel = lv_label_create(this->nameColumn);
   lv_obj_set_pos(this->statusLabel, DotSize + DotGap, StatusCenter - lv_font_get_line_height(statusFont()) / 2);

   this->manageButton = lv_button_create(row);
   DisplayTheme::secondaryButton(this->manageButton);
   ReaderHeader::keepButtonInBounds(this->manageButton);
   lv_obj_set_size(this->manageButton, GearSize, GearSize);
   lv_obj_set_style_pad_all(this->manageButton, 0, LV_PART_MAIN);
   letBadgeOut(this->manageButton);
   lv_obj_add_event_cb(this->manageButton, [](lv_event_t *e) {
      static_cast<ResourceDetailsScreen *>(lv_event_get_user_data(e))->pressHost(BUTTON_CLICK_TYPE_MANAGE);
   }, LV_EVENT_CLICKED, this);
   lv_obj_t *icon = lv_label_create(this->manageButton);
   lv_obj_set_style_text_font(icon, &lv_font_montserrat_20, LV_PART_MAIN);
   FirmwareI18n::setLabel(icon, Text::literal(LV_SYMBOL_SETTINGS) /* i18n-data: Language-neutral LVGL icon glyph. */);
   lv_obj_center(icon);
   this->manageCountBadge = ManageScreen::createCount(this->manageButton, 0);
   lv_obj_align(this->manageCountBadge, LV_ALIGN_TOP_RIGHT, BadgeOut, -BadgeOut);
}

// The room for the status text, also before the row has its layout.
int32_t ResourceDetailsScreen::statusWidth() const
{
   return PageCard::Width - (this->manageShown ? GearSize + GearGap : 0) - DotSize - DotGap;
}

bool ResourceDetailsScreen::statusFits(const Text &text) const
{
   return LabelFit::widthOf(text.render(State::getActiveLanguage()), statusFont()) <= this->statusWidth();
}

void ResourceDetailsScreen::refreshNameRow()
{
   setFlagIfChanged(this->manageButton, LV_OBJ_FLAG_HIDDEN, !this->manageShown);
   ManageScreen::setCount(this->manageCountBadge, this->manageCount);
   if (!this->resourceCacheValid) return;

   const std::string width = std::to_string(this->statusWidth());
   const std::string name = SessionOccupancy::detail::oneLine(this->resourceCache.name);
   if (this->shownName != width + name)
   {
      this->shownName = width + name;
      const int32_t room = this->statusWidth() + DotSize + DotGap;
      this->nameShortened = LabelFit::widthOf(name, nameFont()) > room;
      LabelFit::set(this->resourceName, Text::literal(name) /* i18n-data: Server-supplied resource name; preserve exact contents. */, {nameFont()}, room);
   }
   setFlagIfChanged(this->nameColumn, LV_OBJ_FLAG_CLICKABLE, this->nameShortened || !this->resourceCache.description.empty());

   const Status status = this->currentStatus();
   const std::string key = State::getActiveLanguage() + width + status.text.render(State::getActiveLanguage()) +
                           std::to_string(lv_color_to_u32(status.color));
   if (this->shownStatus == key) return;
   this->shownStatus = key;
   lv_obj_set_style_bg_color(this->statusDot, status.color, LV_PART_MAIN);
   lv_obj_set_style_text_color(this->statusLabel, status.color, LV_PART_MAIN);
   LabelFit::set(this->statusLabel, status.text, {statusFont()}, this->statusWidth());
}
