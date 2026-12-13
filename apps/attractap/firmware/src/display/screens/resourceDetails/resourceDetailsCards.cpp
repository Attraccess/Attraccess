#include "resourceDetailsScreen.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/maintenanceCard.hpp"
#include "../../shared/screenChrome.hpp"

// Maintenance and faults of the resource as cards below its name (ATT-1567), from a server that sends them. With an
// older server the container stays empty and the red panels of createStatusPanels() show.
void ResourceDetailsScreen::createStatusCards()
{
   this->statusCards = lv_obj_create(this->body);
   lv_obj_remove_style_all(this->statusCards);
   lv_obj_set_size(this->statusCards, lv_pct(100), LV_SIZE_CONTENT);
   lv_obj_set_flex_flow(this->statusCards, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_style_pad_row(this->statusCards, 10, LV_PART_MAIN);
   lv_obj_remove_flag(this->statusCards, LV_OBJ_FLAG_CLICKABLE);
   lv_obj_remove_flag(this->statusCards, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_add_flag(this->statusCards, LV_OBJ_FLAG_HIDDEN);
   this->statusCardsShown.clear();
}

void ResourceDetailsScreen::setFaults(uint32_t resourceId, std::vector<API::ResourceFault> faults)
{
   this->faultsResourceId = resourceId;
   this->faults = std::move(faults);
   this->updateStatusCards();
}

bool ResourceDetailsScreen::showsMaintenanceCard() const
{
   return this->resourceCacheValid && this->resourceCache.maintenanceSupported && this->resourceCache.isUnderMaintenance &&
          this->resourceCache.maintenance.count > 0;
}

bool ResourceDetailsScreen::showsFaultCards() const
{
   return this->resourceCacheValid && this->resourceCache.maintenanceSupported && !this->resourceCache.isHealthy;
}

// A maintenance becomes overdue and a day ends without a new list. The loop runs many times a second, so it looks once.
void ResourceDetailsScreen::tickStatusCards()
{
   if (millis() - this->statusCardsCheckedAt < 1000) return;
   this->statusCardsCheckedAt = millis();
   this->updateStatusCards();
}

// Rebuilds the cards when they say something else, also because the time moved on.
void ResourceDetailsScreen::updateStatusCards()
{
   if (!this->statusCards) return;
   const API::ResourceBrief &resource = this->resourceCache;
   const bool maintenance = this->showsMaintenanceCard();
   const bool fault = this->showsFaultCards();
   const bool personal = this->userDetailsInitialized && this->userDetailsCache.listPersonalized;
   const bool canClear = personal && resource.maintenanceManagement.allowed;
   // Somebody who may work on the machine needs no names of others who may.
   const bool team = maintenance && personal && !resource.canManageMaintenance && !resource.introducers.empty();
   const bool loaded = fault && this->faultsResourceId == resource.id && !this->faults.empty();

   std::string contents = maintenance ? MaintenanceCard::contents(resource.maintenance) : std::string();
   std::string names = team ? this->buildIntroducersText(resource) : std::string();
   for (size_t at = names.find('\n'); at != std::string::npos; at = names.find('\n', at)) names.replace(at, 1, ", ");
   contents += '\x1e' + names + '\x1e' + (canClear ? "1" : "0");
   if (loaded) for (const auto &entry : this->faults) contents += '\x1e' + std::to_string(entry.id) + entry.text;
   else if (fault) contents += std::string("\x1e") + "?" + resource.healthReason;
   if (!maintenance && !fault) contents.clear();
   if (contents == this->statusCardsShown) return;
   this->statusCardsShown = contents;

   lv_obj_clean(this->statusCards);
   lv_obj_set_flag(this->statusCards, LV_OBJ_FLAG_HIDDEN, !maintenance && !fault);
   if (maintenance)
   {
      lv_obj_t *card = MaintenanceCard::create(this->statusCards, resource.maintenance, 3, true);
      if (!resource.maintenance.reason.empty())
      {
         lv_obj_add_flag(card, LV_OBJ_FLAG_CLICKABLE);
         bindClickEvent(card, new ButtonClickEventData{this, BUTTON_CLICK_TYPE_SHOW_REASON, {}});
      }
   }
   if (team)
   {
      lv_obj_t *label = lv_label_create(this->statusCards);
      lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_14, LV_PART_MAIN);
      lv_obj_set_style_text_color(label, DisplayTheme::muted(), LV_PART_MAIN);
      lv_obj_set_width(label, lv_pct(100));
      lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
      FirmwareI18n::setLabel(label, FirmwareI18n::Text::format(FirmwareI18n::Message::MaintenanceTeam, {FirmwareI18n::Text::literal(names) /* i18n-data: Server-supplied introducer names; preserve exact contents. */}));
   }
   if (loaded)
      for (const auto &entry : this->faults) this->createFaultCard(entry.text, this->faults.size() == 1, canClear ? entry.id : 0);
   else if (fault)
      this->createFaultCard(resource.healthReason, true, 0);
}

// `faultId` 0: without the button. Ten lines hold the 300 characters a server sends; the page scrolls.
void ResourceDetailsScreen::createFaultCard(const std::string &text, bool titled, uint32_t faultId)
{
   lv_obj_t *card = MaintenanceCard::createFrame(this->statusCards, DisplayTheme::dangerSoft(), DisplayTheme::danger());
   if (titled) MaintenanceCard::createTitle(card, FirmwareI18n::Message::OutOfOrder, DisplayTheme::danger());
   lv_obj_t *label = MaintenanceCard::createText(card, text.empty() ? FirmwareI18n::Text(FirmwareI18n::Message::NoReasonProvided)
                                                                    : FirmwareI18n::Text::literal(text) /* i18n-data: Server-supplied subsystem name and health reason; preserve exact contents. */,
                                                 DisplayTheme::text(), 10);
   if (titled) lv_obj_set_style_margin_top(label, 8, LV_PART_MAIN);
   if (!faultId) return;
   lv_obj_t *button = lv_button_create(card);
   DisplayTheme::secondaryButton(button);
   ReaderHeader::keepButtonInBounds(button);
   lv_obj_set_size(button, lv_pct(100), 50);
   lv_obj_set_style_margin_top(button, 12, LV_PART_MAIN);
   bindClickEvent(button, new ButtonClickEventData{this, BUTTON_CLICK_TYPE_CLEAR_FAULT, {}, faultId});
   lv_obj_t *caption = lv_label_create(button);
   lv_obj_set_style_text_font(caption, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
   FirmwareI18n::setLabel(caption, FirmwareI18n::Message::MarkAsHealthy);
   lv_obj_center(caption);
}
