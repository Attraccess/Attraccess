// Plugin buttons on the resource details (slot resource.details.actions, ATT-1572): below the host's own buttons.
// FEATURE: display-plugin-actions

#include "resourceDetailsScreen.hpp"

#include "../../../platform.hpp"
#include "../../ui/ui_screen_builder.hpp"
#include "../../ui/ui_slots.hpp"

void ResourceDetailsScreen::createPluginActions()
{
   lv_obj_t *c = this->pluginActions = lv_obj_create(this->body);
   lv_obj_remove_style_all(c);
   lv_obj_remove_flag(c, static_cast<lv_obj_flag_t>(LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE));
   lv_obj_set_size(c, lv_pct(100), LV_SIZE_CONTENT);
   lv_obj_set_flex_flow(c, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_style_pad_row(c, 10, LV_PART_MAIN);
   lv_obj_add_flag(c, LV_OBJ_FLAG_HIDDEN);
}

// Start, Stop or the door buttons: what the page itself offers for this resource.
bool ResourceDetailsScreen::showsOwnAction() const
{
   if (!this->sessionControls || lv_obj_has_flag(this->sessionControls, LV_OBJ_FLAG_HIDDEN)) return false;
   for (lv_obj_t *control : {this->startSessionButton, this->stopSessionButton, this->doorControls})
      if (control && !lv_obj_has_flag(control, LV_OBJ_FLAG_HIDDEN)) return true;
   return false;
}

void ResourceDetailsScreen::rebuildPluginActions()
{
   if (!this->pluginActions || !this->resourceCacheValid) return;
   lv_obj_clean(this->pluginActions);
   this->pluginActionsPrimary = !this->showsOwnAction();
   ui::slotCache().forEach(this->resourceCache.id, ui::SlotId::DetailsActions, [this](const ui::SlotRecord &rec) {
      ui::buildActions(this->pluginActions, rec, millis(), this->pluginActionsPrimary, &ResourceDetailsScreen::onPluginAction,
                       this);
   });
   lv_obj_set_flag(this->pluginActions, LV_OBJ_FLAG_HIDDEN, lv_obj_get_child_count(this->pluginActions) == 0);
}

void ResourceDetailsScreen::updatePluginActions()
{
   const bool primary = !this->showsOwnAction();
   if (!this->pluginActions || primary == this->pluginActionsPrimary) return;
   this->pluginActionsPrimary = primary;
   ui::setAutoButtons(this->pluginActions, primary);
}

void ResourceDetailsScreen::releasePluginActions()
{
   ui::clearBusy(this->pluginActions);
}

void ResourceDetailsScreen::onPluginAction(lv_event_t *e)
{
   auto *self = static_cast<ResourceDetailsScreen *>(lv_event_get_user_data(e));
   auto *button = static_cast<lv_obj_t *>(lv_event_get_current_target(e));
   if (self->actionInProgress || !self->pluginActionCallback || !self->resourceCacheValid) return;
   lv_obj_t *root = button;
   while (root && lv_obj_get_parent(root) != self->pluginActions) root = lv_obj_get_parent(root);
   if (!root) return;
   // The contribution is looked up again: the cache may hold a newer one that this page has not drawn yet.
   const auto stamp = static_cast<uint32_t>(reinterpret_cast<uintptr_t>(lv_obj_get_user_data(root)));
   const auto index = static_cast<size_t>(reinterpret_cast<uintptr_t>(lv_obj_get_user_data(button))) - 1;
   ui::PluginTap tap;
   bool found = false;
   ui::slotCache().forEach(self->resourceCache.id, ui::SlotId::DetailsActions, [&](const ui::SlotRecord &rec) {
      if (rec.stamp != stamp || index >= rec.nodeCount) return;
      const ui::Node &node = rec.nodes[index];
      tap.actionId = rec.buttonId(node);
      tap.hasValue = node.button.hasValue;
      tap.value = node.button.value;
      tap.revision = rec.revision;
      tap.resourceId = rec.resourceId;
      tap.owner = rec.owner;
      tap.key = rec.key;
      found = true;
   });
   if (found && self->pluginActionCallback(tap)) ui::setBusy(button);
}
