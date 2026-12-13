#include "resourceDetailsScreen.hpp"

#include "../../shared/billingText.hpp"
#include "../../../platform.hpp"

// What the machine costs before a start, and what the own running session cost so far (ATT-1570): one line above the
// actions. Only on a list personalised for the signed-in card, which carries a currency only when its server bills.

namespace
{
   constexpr int32_t BodyWidth = 440;
}

void ResourceDetailsScreen::createBillingLine()
{
   billingLine.create(this->sessionControls, [](lv_event_t *e) {
      auto *self = static_cast<ResourceDetailsScreen *>(lv_event_get_user_data(e));
      if (self->actionInProgress) return;
      const auto &open = self->billingLineShowsCost ? self->billingCallbacks.onOpenCost : self->billingCallbacks.onOpenPrices;
      if (open) open();
   }, this);
}

const API::SessionCost *ResourceDetailsScreen::sessionCost(bool &fresh) const
{
   fresh = false;
   if (!this->ownsActiveUsage() || !this->resourceCache.activeUsageId || !this->usageStatsValid || !this->usageStats.cost.known)
      return nullptr;
   fresh = millis() - this->usageStatsReceivedAt < UsageStatsFreshMs;
   return &this->usageStats.cost;
}

bool ResourceDetailsScreen::costPending() const
{
   return this->billingUsageId && !this->usageStatsValid && this->resourceCache.price.known &&
          millis() - this->billingUsageSince < UsageStatsFreshMs;
}

void ResourceDetailsScreen::updateBillingLine()
{
   if (!billingLine.exists()) return;
   using FirmwareI18n::Message;
   const bool billed = this->resourceCacheValid && this->resourceCache.type == 0 && this->userDetailsInitialized &&
                       this->userDetailsCache.listPersonalized && !this->userDetailsCache.billingCurrency.empty();
   const uint32_t ownUsageId = billed && this->ownsActiveUsage() ? this->resourceCache.activeUsageId : 0;
   if (ownUsageId != this->billingUsageId)
   {
      this->billingUsageId = ownUsageId;
      this->billingUsageSince = millis();
   }
   this->billingLineShowsCost = ownUsageId != 0;
   const lv_font_t *font = &attractap_font_montserrat_latin1_18;
   if (ownUsageId)
   {
      bool fresh = false;
      if (const API::SessionCost *cost = this->sessionCost(fresh))
      {
         billingLine.show(Message::CostSoFar, BillingText::costSummary(*cost, fresh), font, BillingText::costColor(*cost, fresh));
         return;
      }
      if (!this->usageStatsValid && this->resourceCache.price.known)
      {
         // The machine costs something, but the first answer is still out: hold the place, so nothing moves later.
         const bool waiting = this->costPending();
         billingLine.show(Message::CostSoFar, waiting ? Message::LoadingAlt : Message::NotAvailable, font,
                          waiting ? DisplayTheme::muted() : DisplayTheme::warning());
         return;
      }
   }
   else if (billed && this->resourceCache.price.known && !lv_obj_has_flag(this->startSessionButton, LV_OBJ_FLAG_HIDDEN))
   {
      billingLine.show(Message::Price,
                       BillingText::shortPrice(this->resourceCache.price, font, BillingLine::valueWidth(Message::Price, BodyWidth)),
                       font, DisplayTheme::text());
      return;
   }
   billingLine.hide();
}

void ResourceDetailsScreen::forgetBilling()
{
   this->usageStats = {};
   this->usageStatsValid = false;
   this->resourceCache.price = {};
   this->userDetailsCache.billingCurrency.clear();
   this->billingUsageId = 0;
   sessionHeader.setCurrency("");
   this->updateBillingLine();
}
