#include "resourceDetailsScreen.hpp"
#include "../../shared/screenChrome.hpp"
#include "../../shared/sessionOccupancy.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include <string>
#include <functional>
#include <lvgl.h>
#include <time.h>
#include <stdio.h>
#include <string.h>

#include "resourceDetailsCopy.hpp"

void ResourceDetailsScreen::init()
{
   if (this->screen)
   {
      return;
   }
   this->screen = lv_obj_create(NULL);
   lv_obj_remove_flag(this->screen, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_set_flex_flow(this->screen, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_flex_align(this->screen, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
   DisplayTheme::applyScreen(this->screen);
   lv_obj_set_style_pad_left(this->screen, 20, LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_pad_right(this->screen, 20, LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_pad_top(this->screen, 20, LV_PART_MAIN | LV_STATE_DEFAULT);
   // The body scrolls above the device footer on the top layer, never under it.
   lv_obj_set_style_pad_bottom(this->screen, ScreenChrome::Bottom, LV_PART_MAIN | LV_STATE_DEFAULT);

   sessionHeader.create(this->screen, [this] {
      if (!this->actionInProgress && this->buttonClickCallback)
         this->buttonClickCallback({this, BUTTON_CLICK_TYPE_LOGOUT, {}});
   }, [this] {
      if (!this->actionInProgress && this->buttonClickCallback)
         this->buttonClickCallback({this, BUTTON_CLICK_TYPE_BACK, {}});
   });
   sessionHeader.setUser(this->loginDisplayNameCache.empty() ? this->loginUsernameCache : this->loginDisplayNameCache);

   // Detail panels can exceed the display height, especially with many tutors: they scroll in the body.
   this->body = lv_obj_create(this->screen);
   lv_obj_remove_style_all(this->body);
   lv_obj_set_size(this->body, lv_pct(100), 0);
   lv_obj_set_flex_grow(this->body, 1);
   lv_obj_add_flag(this->body, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_set_scroll_dir(this->body, LV_DIR_VER);
   lv_obj_set_scrollbar_mode(this->body, LV_SCROLLBAR_MODE_AUTO);
   lv_obj_set_flex_flow(this->body, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_flex_align(this->body, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
   // The sections keep the screen's row gap, as when they sat on the screen itself.
   lv_obj_set_style_pad_row(this->body, lv_obj_get_style_pad_row(this->screen, LV_PART_MAIN), LV_PART_MAIN);

   this->createResourceHeader();
   this->createUiSlotContainer(UiSlotKind::Header);

   this->createSessionDetails();
   this->createUiSlotContainer(UiSlotKind::Session);

   this->createSessionControls();

   this->createDoorControls();

   this->createStatusPanels();
   this->createReportProblemButton();
   this->createUiSlotContainer(UiSlotKind::Body);

   // Slots first, deferred: applyCachedState() then finds them current and does not build them a second time.
   this->refreshUiSlots(true);
   this->applyCachedState();
   if (this->actionInProgress) this->showActionProgress(this->actionTitle);
   // Back from a screen shown over the details (status, forms, ...) while a request is still
   // pending: the input stays blocked, so the progress shows again.
   lv_obj_add_event_cb(this->screen, [](lv_event_t *event) {
      auto *self = static_cast<ResourceDetailsScreen *>(lv_event_get_user_data(event));
      if (self->actionInProgress) self->showActionProgress(self->actionTitle);
   }, LV_EVENT_SCREEN_LOAD_START, this);
}
void ResourceDetailsScreen::loop()
{
   this->updateUsageStatsDisplay();
   this->updateElapsedTimeDisplay();
   this->updateSessionTimeoutIndicator();
   this->updateAutoEnd();
}
lv_obj_t *ResourceDetailsScreen::getScreen()
{
   return this->screen;
}
void ResourceDetailsScreen::setButtonClickCallback(std::function<void(ButtonClickEventData)> callback)
{
   this->buttonClickCallback = callback;
}
void ResourceDetailsScreen::onButtonClick(lv_event_t *e)
{
   ButtonClickEventData *evt = static_cast<ButtonClickEventData *>(lv_event_get_user_data(e));
   if (!evt->self || evt->self->actionInProgress)
      return;

   if (!evt->self->buttonClickCallback)
      return;

   if (evt->buttonClickType != BUTTON_CLICK_TYPE_LOGOUT && evt->buttonClickType != BUTTON_CLICK_TYPE_BACK)
   {
      // Remember the button by role: a failure is shown on it even after a refresh rebuilt it.
      // A tap on a button in its error state is a retry: ButtonError took the error away on
      // LV_EVENT_PRESSED, which LVGL sends before this LV_EVENT_CLICKED.
      evt->self->dropActionError();
      evt->self->lastActionType = evt->buttonClickType;
      // A force-stop picked from the list of other sessions is its own button, named by the session.
      evt->self->lastActionUsageId = evt->buttonClickType == BUTTON_CLICK_TYPE_STOP_SESSION &&
                                             lv_event_get_current_target(e) != evt->self->stopSessionButton
                                         ? evt->usageId
                                         : 0;
      evt->self->lastActionFlowId = evt->buttonClickType == BUTTON_CLICK_TYPE_FLOW_BUTTON ? evt->flowButtonId : "";
      evt->self->lastActionRole = evt->self->roleOf(evt->buttonClickType);
   }
   ButtonClickEventData data = *evt;
   if (data.buttonClickType == BUTTON_CLICK_TYPE_STOP_SESSION && data.usageId == 0 &&
       lv_event_get_current_target(e) == evt->self->stopSessionButton)
   {
      data.usageId = evt->self->stopSessionUsageId;
   }
   evt->self->buttonClickCallback(data);
}
void ResourceDetailsScreen::onContainerDelete(lv_event_t *e)
{
   delete static_cast<ButtonClickEventData *>(lv_event_get_user_data(e));
}
std::string ResourceDetailsScreen::getName()
{
   return "ResourceDetailsScreen";
}
void ResourceDetailsScreen::setUserDetails(UserDetails userDetails)
{
   this->logger.debugf("Setting signed in username: %s", userDetails.username.c_str());
   this->loginUsernameCache = userDetails.username;
   this->loginDisplayNameCache = userDetails.displayName;
   this->userDetailsCache = userDetails;
   this->userDetailsInitialized = true;

   sessionHeader.setUser(userDetails.displayName.empty() ? userDetails.username : userDetails.displayName);

   this->refreshAccessState();
   this->updateUsageStatsDisplay();
}
void ResourceDetailsScreen::onScreenLeave()
{
   this->hideActionProgressVisual();
   this->dropActionError();
}

void ResourceDetailsScreen::destroy()
{
   this->dropActionError();

   if (this->screen)
   {
      lv_obj_del(this->screen);
   }

   this->uiBuildGeneration++;
   this->uiBuilt = false;
   this->screen = nullptr;
   this->body = nullptr;
   sessionHeader.detach();
   actionOverlay.detach();
   this->sessionDetailsContainer = nullptr;
   this->uiSlotHeader = nullptr;
   this->uiSlotBody = nullptr;
   this->uiSlotSession = nullptr;
   this->resourceName = nullptr;
   this->resourceDescription = nullptr;
   this->sessionStartTimeLabel = nullptr;
   this->currentUser = nullptr;
   this->sessionControls = nullptr;
   this->projectSelectionRow = nullptr;
   this->projectsButton = nullptr;
   this->projectsButtonLabel = nullptr;
   this->clearProjectButton = nullptr;
   this->startSessionButton = nullptr;
   this->startSessionButtonLabel = nullptr;
   this->stopSessionRow = this->stopSessionButton = nullptr;
   this->stopSessionButtonLabel = nullptr;
   this->stopOtherUserNote = nullptr;
   this->autoEndLabel = this->extendButton = nullptr;
   this->sessionProjectLabel = this->switchProjectButton = nullptr;
   this->occupancyLabel = nullptr;
   this->otherSessionsContainer = nullptr;
   this->doorControls = nullptr;
   this->flowButtonsContainer = nullptr;
   this->elapsedTime = nullptr;
   this->usageStatsContainer = nullptr;
   this->meterValue = nullptr;
   this->operatingValue = nullptr;

   this->noIntroductionPanel = nullptr;
   this->introducersListLabel = nullptr;
   this->maintenancePanel = nullptr;
   this->maintenanceIntroducersLabel = nullptr;
   this->healthPanel = nullptr;
   this->healthReasonLabel = nullptr;
   this->lockDoorButton = nullptr;
   this->unlockDoorButton = nullptr;
   this->unlatchDoorButton = nullptr;
   this->flowButtons.clear();
   this->reportProblemButton = nullptr;
}
void ResourceDetailsScreen::applyCachedState()
{
   if (!this->screen)
   {
      return;
   }

   sessionHeader.setUser(this->loginDisplayNameCache.empty() ? this->loginUsernameCache : this->loginDisplayNameCache);

   if (this->resourceCacheValid)
   {
      this->setResourceAndUsageDetails(this->resourceCache);
   }

   if (this->userDetailsInitialized)
   {
      this->setUserDetails(this->userDetailsCache);
   }

   this->refreshProjectsButtonLabel();
   this->updateClearProjectButtonState();
   this->updateSessionTimeoutIndicator();
   this->updateElapsedTimeDisplay();
}

void ResourceDetailsScreen::setResourceAndUsageDetails(const API::ResourceBrief &resource)
{
   if (!this->resourceCacheValid || this->resourceCache.id != resource.id ||
       this->resourceCache.activeUsageId != resource.activeUsageId || !resource.hasActiveUsage)
      this->usageStatsValid = false;
   this->resourceCache = resource;
   this->resourceCacheValid = true;

   if (!this->screen || !this->resourceName || !this->resourceDescription || !this->flowButtonsContainer)
   {
      return;
   }
   FirmwareI18n::setDynamicLabel(this->resourceName, resource.name) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;
   FirmwareI18n::setDynamicLabel(this->resourceDescription, resource.description.c_str()) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;

   // Update introducer/maintainer panel lists (same set of allowed users)
   std::string introducersText = this->buildIntroducersText(resource);
   if (this->introducersListLabel)
   {
      if (resource.introducers.empty()) FirmwareI18n::setLabel(this->introducersListLabel, FirmwareI18n::Message::NoIntroducerAvailable);
      else FirmwareI18n::setDynamicLabel(this->introducersListLabel, introducersText.c_str()) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;
   }
   if (this->maintenanceIntroducersLabel)
   {
      if (resource.introducers.empty()) FirmwareI18n::setLabel(this->maintenanceIntroducersLabel, FirmwareI18n::Message::NoIntroducerAvailable);
      else FirmwareI18n::setDynamicLabel(this->maintenanceIntroducersLabel, introducersText.c_str()) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;
   }

   // Update health banner reason text
   if (this->healthReasonLabel)
   {
      if (resource.healthReason[0] != '\0')
         FirmwareI18n::setDynamicLabel(this->healthReasonLabel, resource.healthReason) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;
      else
         FirmwareI18n::setLabel(this->healthReasonLabel, FirmwareI18n::Message::NoReasonProvided);
   }

   // Toggle sections based on type and usage
   resource_type_t resourceType = (resource.type == 1) ? RESOURCE_TYPE_DOOR : RESOURCE_TYPE_MACHINE;

   if (resource.hasActiveUsage)
   {
      // Persist the session start time so periodic updates can compute elapsed time correctly
      this->sessionStartTime = (time_t)resource.activeStartEpoch;
      FirmwareI18n::setDynamicLabel(this->sessionStartTimeLabel, timeToTimeString(this->sessionStartTime, resource.activeStartUtcOffsetMinutes).c_str()) /* i18n-data: Supplied number, address, timestamp, duration or numeric progress; the enclosing UI message owns its caption. */;
      FirmwareI18n::setDynamicLabel(this->currentUser, resource.activeUser) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;
   }

   const bool multi = resource.isMultiSession();
   this->updateOccupancy();
   this->refreshUiSlots();
   // ponytail: always hide here; refreshAccessState() reveals it only to the session owner
   lv_obj_add_flag(this->flowButtonsContainer, LV_OBJ_FLAG_HIDDEN);

   switch (resourceType)
   {
   case RESOURCE_TYPE_MACHINE:
      // Start/stop button visibility is determined in refreshAccessState() with full user context
      lv_obj_add_flag(this->doorControls, LV_OBJ_FLAG_HIDDEN);
      break;
   case RESOURCE_TYPE_DOOR:
      lv_obj_add_flag(this->startSessionButton, LV_OBJ_FLAG_HIDDEN);
      lv_obj_add_flag(this->stopSessionButton, LV_OBJ_FLAG_HIDDEN);
      lv_obj_remove_flag(this->doorControls, LV_OBJ_FLAG_HIDDEN);
      this->showDoorButtons(resource.accessOnly, resource.separateUnlockAndUnlatch);
      break;
   }

   bool hideProjectSelection = (multi ? !resource.canStart : resource.hasActiveUsage) || resourceType == RESOURCE_TYPE_DOOR;
   if (this->projectSelectionRow)
   {
      if (hideProjectSelection)
      {
         lv_obj_add_flag(this->projectSelectionRow, LV_OBJ_FLAG_HIDDEN);
      }
      else
      {
         lv_obj_clear_flag(this->projectSelectionRow, LV_OBJ_FLAG_HIDDEN);
      }
   }

   // Rebuild flow buttons
   lv_obj_clean(this->flowButtonsContainer);
   this->flowButtons.clear();
   for (uint8_t i = 0; i < resource.flowButtonCount; ++i)
   {
      const API::FlowButton &fb = resource.flowButtons[i];
      lv_obj_t *flowButton = lv_button_create(this->flowButtonsContainer);
      lv_obj_set_height(flowButton, 50);
      lv_obj_set_width(flowButton, lv_pct(100));
      lv_obj_set_align(flowButton, LV_ALIGN_CENTER);
      lv_obj_add_flag(flowButton, LV_OBJ_FLAG_SCROLL_ON_FOCUS);
      lv_obj_remove_flag(flowButton, LV_OBJ_FLAG_SCROLLABLE);
      DisplayTheme::button(flowButton);

      ButtonClickEventData *evt = new ButtonClickEventData{this, BUTTON_CLICK_TYPE_FLOW_BUTTON, {}};
      strlcpy(evt->flowButtonId, fb.id, API::MAX_FLOW_BUTTON_ID_LEN);
      this->flowButtons.emplace_back(fb.id, flowButton);
      lv_obj_add_event_cb(flowButton, &ResourceDetailsScreen::onButtonClick, LV_EVENT_CLICKED, evt);
      lv_obj_add_event_cb(flowButton, &ResourceDetailsScreen::onContainerDelete, LV_EVENT_DELETE, evt);

      lv_obj_t *labelForFlowButton = lv_label_create(flowButton);
      lv_obj_set_width(labelForFlowButton, LV_SIZE_CONTENT);
      lv_obj_set_height(labelForFlowButton, LV_SIZE_CONTENT);
       lv_obj_set_align(labelForFlowButton, LV_ALIGN_CENTER);
       FirmwareI18n::setDynamicLabel(labelForFlowButton, fb.label) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */;
       lv_obj_set_style_text_font(labelForFlowButton, &attractap_font_montserrat_latin1_18, LV_PART_MAIN | LV_STATE_DEFAULT);
   }


   this->updateElapsedTimeDisplay();
   this->updateUsageStatsDisplay();
   this->refreshAccessState();
   this->autoEndShownSeconds = UINT32_MAX;
   this->updateAutoEnd();
}

std::string ResourceDetailsScreen::buildIntroducersText(const API::ResourceBrief &resource)
{
   std::string list;
   // Display names come in the same order; an older server sends none, then the usernames are shown.
   const bool hasDisplayNames = resource.introducerDisplayNames.size() == resource.introducers.size();
   const auto &shown = hasDisplayNames ? resource.introducerDisplayNames : resource.introducers;
   for (size_t i = 0; i < shown.size(); ++i)
   {
      if (i > 0)
      {
         list += "\n";
      }
      list += shown[i];
   }
   if (list.length() == 0)
   {
      list = "-- kein Einweiser verfügbar --";
   }
   return list;
}
bool ResourceDetailsScreen::ownsActiveUsage() const
{
   return this->resourceCacheValid && this->userDetailsInitialized &&
          this->resourceCache.isOwnedBy(this->userDetailsCache.username, this->userDetailsCache.listPersonalized);
}

void ResourceDetailsScreen::updateOccupancy()
{
   if (!this->resourceCacheValid || !this->sessionDetailsContainer)
   {
      return;
   }
   const API::ResourceBrief &resource = this->resourceCache;
   const bool multi = resource.isMultiSession();
   const bool owns = this->ownsActiveUsage();
   // With parallel sessions the panel describes the user's own session only; others appear in the occupancy caption.
   lv_obj_set_flag(this->sessionDetailsContainer, LV_OBJ_FLAG_HIDDEN, !(multi ? owns : resource.hasActiveUsage));
   if (this->occupancyLabel)
   {
      const auto caption = multi ? SessionOccupancy::caption(resource, owns) : FirmwareI18n::Text();
      lv_obj_set_flag(this->occupancyLabel, LV_OBJ_FLAG_HIDDEN, caption.empty());
      if (!caption.empty())
      {
         FirmwareI18n::setLabel(this->occupancyLabel, caption);
         lv_obj_set_style_text_color(this->occupancyLabel, SessionOccupancy::color(SessionOccupancy::level(resource)),
                                     LV_PART_MAIN | LV_STATE_DEFAULT);
      }
   }
}

void ResourceDetailsScreen::refreshAccessState()
{
   this->updateOccupancy();
   bool underMaintenance = this->resourceCacheValid && this->resourceCache.isUnderMaintenance;
   bool isUnhealthy = this->resourceCacheValid && !this->resourceCache.isHealthy;

   if (this->maintenancePanel)
   {
      lv_obj_set_flag(this->maintenancePanel, LV_OBJ_FLAG_HIDDEN, !underMaintenance);
   }

   if (this->healthPanel)
   {
      lv_obj_set_flag(this->healthPanel, LV_OBJ_FLAG_HIDDEN, !isUnhealthy);
   }

   if (!this->userDetailsInitialized)
   {
      return;
   }

   const UserDetails &user = this->userDetailsCache;
   bool isMaintainer = this->resourceCache.accessKnown ? this->resourceCache.canManageMaintenance
                                                        : user.isIntroducer || user.canManageResource;

   // Resource is blocked when it is under maintenance or reporting an unhealthy state.
   bool blocked = underMaintenance || isUnhealthy;

   const bool ownsActiveUsage = this->ownsActiveUsage();
   const bool multi = this->resourceCacheValid && this->resourceCache.isMultiSession();
   bool supervisedStartAvailable = user.requiresSupervisor && this->resourceCacheValid &&
                                   (multi ? this->resourceCache.canStart : !this->resourceCache.hasActiveUsage);
   // Keep the introduction guidance visible alongside any available session action.
   if (this->noIntroductionPanel)
   {
      lv_obj_set_flag(this->noIntroductionPanel, LV_OBJ_FLAG_HIDDEN,
                       user.hasIntroduction || blocked);
   }

   // Session controls require access, an available supervised start, or ownership of the active
   // supervised session; while blocked only maintainers may use the resource.
   bool canUse = user.hasIntroduction || user.isIntroducer || user.canManageResource ||
                 supervisedStartAvailable || ownsActiveUsage;
   if (blocked)
   {
      canUse = isMaintainer || ownsActiveUsage;
   }
   if (this->sessionControls)
   {
      lv_obj_set_flag(this->sessionControls, LV_OBJ_FLAG_HIDDEN, !canUse);
   }

   // Machine-type: determine which action buttons to show based on user permissions and session owner
   if (this->resourceCacheValid)
   {
      resource_type_t resourceType = (this->resourceCache.type == 1) ? RESOURCE_TYPE_DOOR : RESOURCE_TYPE_MACHINE;
      if (resourceType == RESOURCE_TYPE_MACHINE && this->startSessionButton && this->stopSessionButton)
      {
         bool showStart = false;
         bool showStop = false;
         bool isTakeover = false;

         if (multi)
         {
            // Parallel sessions: start needs a free slot and no session of one's own; there is no takeover.
            showStart = this->resourceCache.canStart;
            showStop = ownsActiveUsage;
         }
         else if (!this->resourceCache.hasActiveUsage)
         {
            // No active session: show start button
            showStart = true;
         }
         else if (ownsActiveUsage)
         {
            // Current user owns the session: show stop button
            showStop = true;
         }
         else
         {
            // Another user has an active session
            bool canTakeOver = this->resourceCache.allowTakeOver &&
                               (user.hasIntroduction || user.isIntroducer || user.canManageResource);
            if (canTakeOver)
            {
               showStart = true;
               isTakeover = true;
            }
            // Introducers and resource managers can force-stop another user's session
            // (mirrors the web frontend's canStopOtherUserSession). Not gated on allowTakeOver:
            // an introducer can both take over and force-stop.
            showStop = user.isIntroducer || user.canManageResource;
         }

         lv_obj_set_flag(this->startSessionButton, LV_OBJ_FLAG_HIDDEN, !showStart);
         lv_obj_set_flag(this->stopSessionButton, LV_OBJ_FLAG_HIDDEN, !showStop);

         // Differentiate stopping your own session from force-stopping someone else's:
         // - own session: solid danger red, full prominence, plain label, no note
         // - foreign session: soft danger surface, warning label + amber note
         bool isForeignStop = showStop && !ownsActiveUsage;
         this->startIsTakeover = isTakeover;
         this->stopIsForeign = isForeignStop;
         // A force-stop names the session on screen, so it cannot end one that started in the meantime.
         this->stopSessionUsageId = isForeignStop ? this->resourceCache.activeUsageId : 0;
         if (this->stopOtherUserNote)
         {
            lv_obj_set_flag(this->stopOtherUserNote, LV_OBJ_FLAG_HIDDEN, !isForeignStop);
         }
         lv_color_t stopBgColor = isForeignStop ? DisplayTheme::dangerSoft() : DisplayTheme::danger();
         DisplayTheme::button(this->stopSessionButton, stopBgColor,
                              isForeignStop ? DisplayTheme::danger() : DisplayTheme::onPrimary());
         if (this->stopSessionButtonLabel)
         {
            FirmwareI18n::setLabel(this->stopSessionButtonLabel,
                              isForeignStop ? FirmwareI18n::Message::EndOtherUserSSession : FirmwareI18n::Message::EndSession);
         }

         if (this->startSessionButtonLabel)
         {
            FirmwareI18n::setLabel(this->startSessionButtonLabel,
                              isTakeover ? FirmwareI18n::Message::TakeOver : FirmwareI18n::Message::UseResource);
         }
         // Takeover retains its warning role; starting is a primary action.
         lv_color_t startBgColor = isTakeover ? DisplayTheme::warning() : DisplayTheme::primary();
         DisplayTheme::button(this->startSessionButton, startBgColor, DisplayTheme::onPrimary());
      }
   }

   this->rebuildOtherSessions(multi && (user.isIntroducer || user.canManageResource || user.canEndOtherSessions));

   // Flow node buttons are only relevant to the person who owns the active session.
   if (this->flowButtonsContainer)
   {
      lv_obj_set_flag(this->flowButtonsContainer, LV_OBJ_FLAG_HIDDEN, !ownsActiveUsage);
   }
   // The countdown and Extend follow who may stop the session (the own one, or a manager's force-stop).
   this->updateAutoEnd();
   this->updateProjectSwitch();
   // Last: it follows which controls show.
   this->updateReportProblemButton();
   // A failure waiting for this refresh goes back on its button, if it still means the same.
   this->applyActionError();
}

void ResourceDetailsScreen::rebuildOtherSessions(bool visible)
{
   if (!this->otherSessionsContainer)
   {
      return;
   }
   // The picker lists every session that is not the viewer's own, so each button force-stops exactly one.
   std::vector<const API::ActiveSession *> others;
   if (visible && this->resourceCacheValid)
   {
      for (const auto &session : this->resourceCache.activeSessions)
      {
         if (session.id != this->resourceCache.ownUsageId)
         {
            others.push_back(&session);
         }
      }
   }
   lv_obj_set_flag(this->otherSessionsContainer, LV_OBJ_FLAG_HIDDEN, others.empty());
   // Rebuilding on every refresh would drop a pending inline spinner; only rebuild on change.
   std::vector<uint32_t> ids;
   for (const auto *session : others) ids.push_back(session->id);
   if (ids == this->otherSessionIds && lv_obj_get_child_count(this->otherSessionsContainer) == ids.size() + (ids.empty() ? 0 : 1))
   {
      return;
   }
   this->otherSessionIds = ids;
   lv_obj_clean(this->otherSessionsContainer);
   if (others.empty())
   {
      return;
   }
   lv_obj_t *title = lv_label_create(this->otherSessionsContainer);
   FirmwareI18n::setLabel(title, FirmwareI18n::Message::EndOtherSessionsTitle);
   lv_obj_set_style_text_color(title, DisplayTheme::warning(), LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_text_font(title, &attractap_font_montserrat_latin1_18, LV_PART_MAIN | LV_STATE_DEFAULT);
   for (const auto *session : others)
   {
      lv_obj_t *button = lv_button_create(this->otherSessionsContainer);
      lv_obj_set_height(button, 50);
      lv_obj_set_width(button, lv_pct(100));
      lv_obj_add_flag(button, LV_OBJ_FLAG_SCROLL_ON_FOCUS);
      lv_obj_remove_flag(button, LV_OBJ_FLAG_SCROLLABLE);
      DisplayTheme::button(button, DisplayTheme::dangerSoft(), DisplayTheme::danger());
      ButtonClickEventData *evt = new ButtonClickEventData{this, BUTTON_CLICK_TYPE_STOP_SESSION, {}, session->id};
      lv_obj_add_event_cb(button, &ResourceDetailsScreen::onButtonClick, LV_EVENT_CLICKED, evt);
      lv_obj_add_event_cb(button, &ResourceDetailsScreen::onContainerDelete, LV_EVENT_DELETE, evt);
      lv_obj_t *label = lv_label_create(button);
      lv_obj_set_width(label, lv_pct(100));
      lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
      lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN | LV_STATE_DEFAULT);
      lv_obj_set_align(label, LV_ALIGN_CENTER);
      lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN | LV_STATE_DEFAULT);
      FirmwareI18n::setLabel(label, FirmwareI18n::Text::format(FirmwareI18n::Message::EndNamedSession, {FirmwareI18n::Text::literal(session->displayName[0] != '\0' ? session->displayName : session->username) /* i18n-data: Server-supplied resource/user/introducer name, description, health reason or flow caption; preserve exact contents. */}));
   }
}
