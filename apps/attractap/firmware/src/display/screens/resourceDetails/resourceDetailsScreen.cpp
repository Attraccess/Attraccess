#include "resourceDetailsScreen.hpp"

#include "../../../platform.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/objectFlag.hpp"
#include "../../shared/resourcePicture.hpp"

namespace
{
   // The four places. The notice above the name, shown only while a session elsewhere is about to stop, moves the two
   // in the middle; the main action never moves.
   constexpr int32_t ScreenPadding = 20;
   constexpr int32_t PlaceGap = 8;
   constexpr int32_t BodyGap = 10;
   constexpr int32_t BottomWithMainAction = 24; // the button ends right above the device footer
   constexpr int32_t ScrollbarRoom = 16;        // right of the tiles, in the padding of the screen
   constexpr uint32_t RefreshMs = 500;          // durations, countdowns, and what becomes due without a new list
}

void ResourceDetailsScreen::createHeader()
{
   sessionHeader.create(this->screen, [this] { this->pressHost(BUTTON_CLICK_TYPE_LOGOUT); },
                        [this] { this->pressHost(BUTTON_CLICK_TYPE_BACK); },
                        [this] { if (!this->actionInProgress && this->billingCallbacks.onOpenBalance) this->billingCallbacks.onOpenBalance(); });
   sessionsElsewhere.showOnlyWhenDue();
   sessionsElsewhere.create(this->screen, [this] {
      if (!this->actionInProgress && this->openSessionsElsewhereCallback) this->openSessionsElsewhereCallback();
   });
}

void ResourceDetailsScreen::refreshHeader()
{
   if (!this->screen) return;
   const UserDetails &user = this->userDetailsCache;
   sessionHeader.setUser(user.displayName.empty() ? user.username : user.displayName);
   sessionHeader.setCurrency(user.billingCurrency);
}

void ResourceDetailsScreen::init()
{
   if (this->screen) return;
   this->screen = lv_obj_create(nullptr);
   lv_obj_remove_flag(this->screen, LV_OBJ_FLAG_SCROLLABLE);
   DisplayTheme::applyScreen(this->screen);
   lv_obj_set_flex_flow(this->screen, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_style_pad_all(this->screen, ScreenPadding, LV_PART_MAIN);
   lv_obj_set_style_pad_row(this->screen, PlaceGap, LV_PART_MAIN);

   this->createBanner();
   this->createHeader();
   this->refreshHeader();
   this->createNameRow();

   this->body = FlowPanel::createBox(this->screen, LV_FLEX_FLOW_COLUMN, BodyGap);
   lv_obj_set_size(this->body, PageCard::Width + ScrollbarRoom, 0);
   lv_obj_set_flex_grow(this->body, 1);
   lv_obj_set_style_pad_right(this->body, ScrollbarRoom, LV_PART_MAIN);
   lv_obj_add_flag(this->body, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_add_flag(this->body, LV_OBJ_FLAG_CLICKABLE); // a swipe may start between the tiles or on a card that opens nothing
   lv_obj_set_scroll_dir(this->body, LV_DIR_VER);
   lv_obj_set_scrollbar_mode(this->body, LV_SCROLLBAR_MODE_AUTO);
   lv_obj_set_style_width(this->body, 4, LV_PART_SCROLLBAR);
   lv_obj_set_style_radius(this->body, 2, LV_PART_SCROLLBAR);
   lv_obj_set_style_pad_right(this->body, 5, LV_PART_SCROLLBAR);
   lv_obj_set_style_bg_color(this->body, DisplayTheme::muted(), LV_PART_SCROLLBAR);
   lv_obj_set_style_bg_opa(this->body, LV_OPA_70, LV_PART_SCROLLBAR);

   card.create(this->body, &ResourceDetailsScreen::onCardClick, this);
   this->createUiSlotContainer(UiSlotKind::Session);
   this->createUiSlotContainer(UiSlotKind::Header);
   this->createUiSlotContainer(UiSlotKind::Body);
   this->tileGrid = FlowPanel::createBox(this->body, LV_FLEX_FLOW_ROW_WRAP, PageButton::Gap);
   this->mainRow = FlowPanel::createBox(this->screen, LV_FLEX_FLOW_ROW, PageButton::Gap);

   this->askForPictures();
   this->refreshUiSlots(true);
   this->refresh();
   if (this->actionInProgress) this->showActionProgress(this->actionTitle);
   // Back from a screen shown over the details (status, forms, ...) while a request is still
   // pending: the input stays blocked, so the progress shows again.
   lv_obj_add_event_cb(this->screen, [](lv_event_t *event) {
      auto *self = static_cast<ResourceDetailsScreen *>(lv_event_get_user_data(event));
      if (self->actionInProgress) self->showActionProgress(self->actionTitle);
      self->refreshBannerIfChanged();
      self->refresh();
   }, LV_EVENT_SCREEN_LOAD_START, this);
}

void ResourceDetailsScreen::refresh()
{
   this->access = this->currentAccess();
   this->trackBilledSession();
   this->refreshedAt = millis();
   if (!this->screen) return;
   this->refreshNameRow();
   this->refreshCard(); // first: the tiles show what the card leaves out

   bool moved = this->syncItems(this->mainRow, this->mainButtons, this->currentMainButtons(), true);
   const bool hasMainAction = !this->mainButtons.empty();
   setFlagIfChanged(this->mainRow, LV_OBJ_FLAG_HIDDEN, !hasMainAction);
   const int32_t bottom = hasMainAction ? BottomWithMainAction : ScreenChrome::Bottom;
   if (lv_obj_get_style_pad_bottom(this->screen, LV_PART_MAIN) != bottom) lv_obj_set_style_pad_bottom(this->screen, bottom, LV_PART_MAIN);
   moved = this->syncItems(this->tileGrid, this->tiles, this->currentTiles(), false) || moved;
   setFlagIfChanged(this->tileGrid, LV_OBJ_FLAG_HIDDEN, this->tiles.empty());
   if (moved) this->dropRunningTouch();
   // A failure waiting for this refresh goes back on its button, if it still means the same.
   this->applyActionError();
}

void ResourceDetailsScreen::loop()
{
   this->refreshBannerIfChanged();
   sessionHeader.update();
   this->sessionsElsewhere.update();
   if (millis() - this->refreshedAt >= RefreshMs) this->refresh();
}

void ResourceDetailsScreen::setResourceAndUsageDetails(const API::ResourceBrief &resource)
{
   const bool another = !this->resourceCacheValid || this->resourceCache.id != resource.id;
   if (another || this->resourceCache.activeUsageId != resource.activeUsageId || !resource.hasActiveUsage)
      this->usageStatsValid = false;
   this->resourceCache = resource;
   this->resourceCacheValid = true;
   if (this->screen)
   {
      this->askForPictures();
      if (another) lv_obj_scroll_to_y(this->body, 0, LV_ANIM_OFF);
      this->refreshUiSlots();
   }
   this->refresh();
}

void ResourceDetailsScreen::setUserDetails(UserDetails userDetails)
{
   this->logger.debugf("Setting signed in username: %s", userDetails.username.c_str());
   this->userDetailsCache = std::move(userDetails);
   this->userDetailsInitialized = true;
   this->refreshHeader();
   this->refresh();
}

void ResourceDetailsScreen::setUsageStats(const API::UsageStats &stats)
{
   if (!this->resourceCacheValid || stats.resourceId != this->resourceCache.id ||
       (stats.usageId && stats.usageId != this->resourceCache.activeUsageId)) return;
   this->usageStats = stats;
   this->usageStatsValid = stats.usageId != 0;
   this->usageStatsReceivedAt = millis();
   this->refresh();
}

void ResourceDetailsScreen::setSelectedProject(uint32_t projectId, const char *projectName)
{
   this->selectedProjectId = projectId;
   this->selectedProjectName = projectName ? projectName : "";
   this->refresh();
}

void ResourceDetailsScreen::setManageButton(bool shown, uint32_t count)
{
   this->manageShown = shown;
   this->manageCount = count;
   this->refresh();
}

void ResourceDetailsScreen::setFaults(uint32_t resourceId, std::vector<API::ResourceFault> faults)
{
   this->faultsResourceId = resourceId;
   this->faults = std::move(faults);
   this->refresh();
}

void ResourceDetailsScreen::onScreenLeave()
{
   actionOverlay.hide();
   this->dropActionError();
}

void ResourceDetailsScreen::destroy()
{
   this->dropActionError();
   if (this->screen) lv_obj_delete(this->screen);
   this->uiBuildGeneration++;
   this->uiBuilt = false;
   this->tiles.clear();
   this->mainButtons.clear();
   sessionHeader.detach();
   sessionsElsewhere.detach();
   actionOverlay.detach();
   card.detach();
   this->screen = this->body = this->tileGrid = this->mainRow = nullptr;
   this->nameColumn = this->resourceName = this->statusDot = this->statusLabel = nullptr;
   this->manageButton = this->manageCountBadge = nullptr;
   this->shownName.clear();
   this->shownStatus.clear();
   this->uiSlotHeader = this->uiSlotBody = this->uiSlotSession = nullptr;
   this->banner = nullptr;
   for (auto *&band : this->bannerShades) band = nullptr;
}
