#include "resourceDetailsScreen.hpp"

#include "../../../platform.hpp"
#include "../../shared/billingText.hpp"

// What the machine costs before a start, and what the own running session cost so far (ATT-1570). Only on a list
// personalised for the signed-in card, which carries a currency only when its server bills.

const API::SessionCost *ResourceDetailsScreen::sessionCost(bool &fresh) const
{
   fresh = false;
   if (!this->ownsActiveUsage() || !this->resourceCache.activeUsageId || !this->usageStatsValid || !this->usageStats.cost.known)
      return nullptr;
   fresh = millis() - this->usageStatsReceivedAt < UsageStatsFreshMs;
   return &this->usageStats.cost;
}

const API::UsageStats *ResourceDetailsScreen::sessionConsumption(bool &fresh) const
{
   fresh = false;
   if (!this->ownsActiveUsage() || !this->resourceCache.activeUsageId || !this->usageStatsValid ||
       (this->usageStats.meters.empty() && this->usageStats.operatingDurationMs < 0))
      return nullptr;
   fresh = millis() - this->usageStatsReceivedAt < UsageStatsFreshMs;
   return &this->usageStats;
}

bool ResourceDetailsScreen::costPending() const
{
   return this->billingUsageId && !this->usageStatsValid && this->resourceCache.price.known &&
          millis() - this->billingUsageSince < UsageStatsFreshMs;
}

void ResourceDetailsScreen::trackBilledSession()
{
   const uint32_t ownUsageId = this->access.billed && this->access.owns ? this->resourceCache.activeUsageId : 0;
   if (ownUsageId == this->billingUsageId) return;
   this->billingUsageId = ownUsageId;
   this->billingUsageSince = millis();
}

bool ResourceDetailsScreen::currentCost(Cost &cost) const
{
   if (!this->billingUsageId) return false;
   bool fresh = false;
   if (const API::SessionCost *known = this->sessionCost(fresh))
   {
      cost = {BillingText::costSummary(*known, fresh), BillingText::costColor(*known, fresh)};
      return true;
   }
   if (this->usageStatsValid || !this->resourceCache.price.known) return false;
   // The machine costs something, but the first answer is still out: hold the place, so nothing moves later.
   if (this->costPending()) cost = {Message::LoadingAlt, DisplayTheme::muted()};
   else cost = {Message::NotAvailable, DisplayTheme::warning()};
   return true;
}

// Empty for a machine without a price.
ResourceDetailsScreen::Text ResourceDetailsScreen::priceText(const lv_font_t *font, int32_t width) const
{
   if (!this->access.billed || !this->resourceCache.price.known) return {};
   return BillingText::shortPrice(this->resourceCache.price, font, width);
}

void ResourceDetailsScreen::forgetBilling()
{
   this->usageStats = {};
   this->usageStatsValid = false;
   this->resourceCache.price = {};
   this->userDetailsCache.billingCurrency.clear();
   this->billingUsageId = 0;
   this->refreshHeader();
   this->refresh();
}
