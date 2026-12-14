#include "resourceDetailsScreen.hpp"
#include "../../../platform.hpp"
#include <lvgl.h>

void ResourceDetailsScreen::showActionProgress(const FirmwareI18n::Text &title)
{
   this->actionInProgress = true;
   this->dropActionError();
   this->actionTitle = title.empty() ? FirmwareI18n::Text(FirmwareI18n::Message::PleaseWait) : title;
   actionOverlay.show(this->screen, this->actionTitle, FirmwareI18n::Text::literal(this->resourceCacheValid ? this->resourceCache.name : "") /* i18n-data: Server-supplied resource name in the action overlay; preserve exact contents. */);
}
void ResourceDetailsScreen::hideActionProgress()
{
   actionOverlay.hide();
   this->actionInProgress = false;
   this->applyActionError();
}

// What the button means right now: a start that became a takeover, or a stop that now ends
// another user's session (or a different session than before), is not the button that failed.
std::string ResourceDetailsScreen::roleOf(button_click_type_t type) const
{
   const bool takeOver = type == BUTTON_CLICK_TYPE_START_SESSION && this->access.takeOver;
   const bool foreignStop = type == BUTTON_CLICK_TYPE_STOP_SESSION && this->access.stopOther;
   if (!takeOver && !foreignStop) return type == BUTTON_CLICK_TYPE_STOP_SESSION ? "stop" : "";
   return std::string(takeOver ? "take over " : "stop other ") + this->resourceCache.activeUser + " #" +
          std::to_string(this->resourceCache.activeUsageId);
}

bool ResourceDetailsScreen::showActionError(const FirmwareI18n::Text &text, std::function<void()> onSwitchButtonGone)
{
   if (!this->screen || !this->findItem(this->lastActionType, this->lastActionFlowId))
   {
      return false;
   }
   this->actionErrorPending = true;
   this->actionErrorText = text;
   this->actionErrorDeadline = 0;
   this->switchButtonGoneCallback =
      this->lastActionType == BUTTON_CLICK_TYPE_SWITCH_PROJECT ? std::move(onSwitchButtonGone) : nullptr;
   this->applyActionError();
   return true;
}

void ResourceDetailsScreen::applyActionError()
{
   if (!this->actionErrorPending || !this->screen || this->actionInProgress)
   {
      return; // Nothing to show, or the status refresh still covers the screen.
   }
   const ShownItem *item = this->findItem(this->lastActionType, this->lastActionFlowId);
   lv_obj_t *button = item ? item->object : nullptr;
   if (!button || this->roleOf(this->lastActionType) != this->lastActionRole)
   {
      const std::function<void()> buttonGone = button ? nullptr : std::move(this->switchButtonGoneCallback);
      this->dropActionError();
      if (buttonGone) buttonGone(); // last: it may leave this screen
      return;
   }
   const uint32_t now = millis();
   if (!this->actionErrorDeadline)
   {
      this->actionErrorDeadline = now + ButtonError::DurationMs;
   }
   const int32_t remaining = static_cast<int32_t>(this->actionErrorDeadline - now);
   if (remaining <= 0)
   {
      this->dropActionError();
      return;
   }
   // A refresh can change the width of the button ("Take over" alone or beside another one): skin it again.
   if (this->actionError.target() == button && this->actionError.fitsTarget())
   {
      return;
   }
   this->actionError.show(button, this->actionErrorText, static_cast<uint32_t>(remaining), [this] {
      // Pressed: the click that follows is the retry.
      this->actionErrorPending = false;
   });
}

void ResourceDetailsScreen::dropActionError()
{
   this->actionErrorPending = false;
   this->actionErrorDeadline = 0;
   this->switchButtonGoneCallback = nullptr;
   this->actionError.clear();
}
