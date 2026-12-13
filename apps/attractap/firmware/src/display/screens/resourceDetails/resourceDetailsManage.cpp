#include "resourceDetailsScreen.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../manage/manageScreen.hpp"

// The resource name and, for somebody who may manage something here, "Manage" beside it (ATT-1567): the same place in
// every state of the resource. The name keeps the rest of the line and scrolls when it is longer.
lv_obj_t *ResourceDetailsScreen::createNameRow(lv_obj_t *parent)
{
   lv_obj_t *row = lv_obj_create(parent);
   lv_obj_remove_style_all(row);
   lv_obj_set_size(row, lv_pct(100), LV_SIZE_CONTENT);
   lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
   lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
   lv_obj_set_style_pad_column(row, 12, LV_PART_MAIN);
   lv_obj_remove_flag(row, LV_OBJ_FLAG_CLICKABLE);
   lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
   return row;
}

void ResourceDetailsScreen::createManageButton(lv_obj_t *row)
{
   this->manageButton = lv_button_create(row);
   DisplayTheme::secondaryButton(this->manageButton);
   ReaderHeader::keepButtonInBounds(this->manageButton);
   lv_obj_set_size(this->manageButton, LV_SIZE_CONTENT, 46);
   lv_obj_set_style_pad_hor(this->manageButton, 12, LV_PART_MAIN);
   lv_obj_set_style_pad_ver(this->manageButton, 0, LV_PART_MAIN);
   lv_obj_set_style_pad_column(this->manageButton, 8, LV_PART_MAIN);
   lv_obj_set_flex_flow(this->manageButton, LV_FLEX_FLOW_ROW);
   lv_obj_set_flex_align(this->manageButton, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
   lv_obj_remove_flag(this->manageButton, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_t *icon = lv_label_create(this->manageButton);
   lv_obj_set_style_text_font(icon, &lv_font_montserrat_16, LV_PART_MAIN);
   FirmwareI18n::setLabel(icon, FirmwareI18n::Text::literal(LV_SYMBOL_SETTINGS) /* i18n-data: Language-neutral LVGL icon glyph. */);
   lv_obj_t *label = lv_label_create(this->manageButton);
   lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_16, LV_PART_MAIN);
   FirmwareI18n::setLabel(label, FirmwareI18n::Message::Manage);
   this->manageCountBadge = ManageScreen::createCount(this->manageButton, 0);
   bindClickEvent(this->manageButton, new ButtonClickEventData{this, BUTTON_CLICK_TYPE_MANAGE, {}});
   this->applyManageButton();
}

void ResourceDetailsScreen::setManageButton(bool shown, uint32_t count)
{
   this->manageShown = shown;
   this->manageCount = count;
   this->applyManageButton();
}

void ResourceDetailsScreen::applyManageButton()
{
   if (!this->manageButton) return;
   lv_obj_set_flag(this->manageButton, LV_OBJ_FLAG_HIDDEN, !this->manageShown);
   ManageScreen::setCount(this->manageCountBadge, this->manageCount);
}
