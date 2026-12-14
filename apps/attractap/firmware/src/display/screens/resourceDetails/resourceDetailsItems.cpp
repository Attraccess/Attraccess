// Draws the tiles and the main buttons, and handles their taps. A refresh keeps every button that still does the same,
// so a press, the scroll position and an error on a button outlive it.
#include "resourceDetailsScreen.hpp"

#include <algorithm>

#include "../../../platform.hpp"
#include "../../ui/ui_builder.hpp"
#include "../../ui/ui_slots.hpp"

namespace
{
   constexpr int OBJECTS_PER_TILE = 3;
}

std::unique_ptr<ResourceDetailsScreen::ShownItem> ResourceDetailsScreen::createItem(lv_obj_t *parent, const Item &item, bool main)
{
   auto shown = std::make_unique<ShownItem>();
   shown->screen = this;
   if (item.isContent())
   {
      ui::slotCache().forEach(this->resourceCache.id, ui::SlotId::DetailsActions, [&](const ui::SlotRecord &rec) {
         if (rec.stamp == item.stamp) shown->object = ui::buildRecordWithoutButtons(parent, rec, millis());
      });
      return shown->object ? std::move(shown) : nullptr;
   }
   // Buttons of plugins never take what the page itself needs.
   if (item.type == BUTTON_CLICK_TYPE_PLUGIN && !ui::poolHasRoomFor(OBJECTS_PER_TILE)) return nullptr;
   shown->button.create(parent, main);
   shown->object = shown->button.object();
   lv_obj_add_event_cb(shown->object, &ResourceDetailsScreen::onItemClick, LV_EVENT_CLICKED, shown.get());
   return shown;
}

bool ResourceDetailsScreen::syncItems(lv_obj_t *parent, ShownItems &shown, const std::vector<Item> &items, bool main)
{
   bool moved = false;
   const int32_t count = static_cast<int32_t>(items.size());
   const int32_t width = main && count ? (PageCard::Width - (count - 1) * PageButton::Gap) / count : PageButton::TileWidth;
   for (size_t i = 0; i < shown.size();)
   {
      const bool stays = std::any_of(items.begin(), items.end(), [&](const Item &item) { return item.key == shown[i]->item.key; });
      if (stays)
      {
         ++i;
         continue;
      }
      lv_obj_delete(shown[i]->object);
      shown.erase(shown.begin() + static_cast<std::ptrdiff_t>(i));
      moved = true;
   }
   size_t at = 0;
   for (const Item &item : items)
   {
      const auto rest = shown.begin() + static_cast<std::ptrdiff_t>(at);
      const auto found = std::find_if(rest, shown.end(), [&](const auto &entry) { return entry->item.key == item.key; });
      if (found == shown.end())
      {
         auto created = this->createItem(parent, item, main);
         if (!created) continue;
         shown.insert(rest, std::move(created));
         moved = true;
      }
      else if (found != rest)
      {
         std::rotate(rest, found, found + 1);
         moved = true;
      }
      ShownItem &entry = *shown[at];
      entry.item = item;
      if (lv_obj_get_index(entry.object) != static_cast<int32_t>(at)) lv_obj_move_to_index(entry.object, static_cast<int32_t>(at));
      if (!item.isContent())
      {
         entry.button.show(item.face, width);
         if (entry.busy) lv_obj_set_style_opa(entry.object, LV_OPA_60, LV_PART_MAIN);
      }
      ++at;
   }
   // Of two buttons with the same key one can go.
   for (; shown.size() > at; moved = true)
   {
      lv_obj_delete(shown.back()->object);
      shown.pop_back();
   }
   return moved;
}

void ResourceDetailsScreen::dropRunningTouch()
{
   if (lv_screen_active() != this->screen) return; // refreshed behind another page: the finger is on that one
   for (lv_indev_t *input = lv_indev_get_next(nullptr); input; input = lv_indev_get_next(input))
      if (lv_indev_get_state(input) == LV_INDEV_STATE_PRESSED) lv_indev_wait_release(input);
}

ResourceDetailsScreen::ShownItem *ResourceDetailsScreen::findItem(button_click_type_t type, const std::string &flowId) const
{
   for (const ShownItems *items : {&this->mainButtons, &this->tiles})
      for (const auto &entry : *items)
         if (entry->item.type == type && entry->item.flowId == flowId) return entry.get();
   return nullptr;
}

void ResourceDetailsScreen::onItemClick(lv_event_t *e)
{
   const auto *entry = static_cast<ShownItem *>(lv_event_get_user_data(e));
   ResourceDetailsScreen *self = entry->screen;
   const Item item = entry->item; // a copy: the action may take the button away
   self->press(item);
}

void ResourceDetailsScreen::press(const Item &item)
{
   if (item.type == BUTTON_CLICK_TYPE_PLUGIN) this->pressPlugin(item);
   else this->pressHost(item.type, item.flowId);
}

void ResourceDetailsScreen::pressHost(button_click_type_t type, const std::string &flowId)
{
   if (this->actionInProgress) return;
   const uint32_t otherUsageId = this->access.stopOther ? this->resourceCache.activeUsageId : 0;
   const auto call = [](const std::function<void()> &callback) { if (callback) callback(); };
   switch (type)
   {
   case BUTTON_CLICK_TYPE_EXTEND:
      if (this->openExtendCallback) this->openExtendCallback(otherUsageId);
      return;
   case BUTTON_CLICK_TYPE_CHOOSE_PROJECT: return call(this->openProjectsCallback);
   case BUTTON_CLICK_TYPE_PRICE: return call(this->billingCallbacks.onOpenPrices);
   case BUTTON_CLICK_TYPE_COST: return call(this->billingCallbacks.onOpenCost);
   default: break;
   }
   if (!this->buttonClickCallback) return;
   if (type != BUTTON_CLICK_TYPE_LOGOUT && type != BUTTON_CLICK_TYPE_BACK)
   {
      // Remember the button by role: a failure is shown on it even after a refresh rebuilt it.
      // A tap on a button in its error state is a retry: ButtonError took the error away on
      // LV_EVENT_PRESSED, which LVGL sends before this LV_EVENT_CLICKED.
      this->dropActionError();
      this->lastActionType = type;
      this->lastActionFlowId = flowId;
      this->lastActionRole = this->roleOf(type);
   }
   ButtonClickEventData data{this, type, {}};
   strlcpy(data.flowButtonId, flowId.c_str(), API::MAX_FLOW_BUTTON_ID_LEN);
   // A force-stop names the session on screen, so it cannot end one that started in the meantime.
   if (type == BUTTON_CLICK_TYPE_STOP_SESSION) data.usageId = otherUsageId;
   this->buttonClickCallback(data);
}

void ResourceDetailsScreen::pressPlugin(const Item &item)
{
   if (this->actionInProgress || !this->pluginActionCallback || !this->resourceCacheValid) return;
   // The contribution is looked up again: the cache may hold a newer one that this page has not drawn yet.
   ui::PluginTap tap;
   bool found = false;
   ui::slotCache().forEach(this->resourceCache.id, ui::SlotId::DetailsActions, [&](const ui::SlotRecord &rec) {
      if (rec.stamp != item.stamp || item.node >= rec.nodeCount) return;
      const ui::Node &node = rec.nodes[item.node];
      tap.actionId = rec.buttonId(node);
      tap.hasValue = node.button.hasValue;
      tap.value = node.button.value;
      tap.revision = rec.revision;
      tap.resourceId = rec.resourceId;
      tap.owner = rec.owner;
      tap.key = rec.key;
      found = true;
   });
   if (!found || !this->pluginActionCallback(tap)) return;
   for (auto &entry : this->tiles)
      if (entry->item.key == item.key)
      {
         entry->busy = true;
         lv_obj_set_style_opa(entry->object, LV_OPA_60, LV_PART_MAIN);
      }
}

void ResourceDetailsScreen::releasePluginActions()
{
   for (auto &entry : this->tiles)
   {
      if (!entry->busy) continue;
      entry->busy = false;
      lv_obj_set_style_opa(entry->object, entry->item.face.disabled ? LV_OPA_50 : LV_OPA_COVER, LV_PART_MAIN);
   }
}
