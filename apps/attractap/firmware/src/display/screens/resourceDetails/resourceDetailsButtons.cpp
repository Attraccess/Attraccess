// Which tiles and which main buttons the page has now, in their order.
#include "resourceDetailsScreen.hpp"

#include <algorithm>

#include "../../../platform.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/personName.hpp"
#include "../../shared/sessionText.hpp"
#include "../../shared/textFit.hpp"
#include "../../ui/ui_builder.hpp"
#include "../../ui/ui_slots.hpp"

using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace
{
   using Look = PageButton::Look;

   // Its tiles stand before those of other plugins; the server sends contributions in the order of the plugin names.
   constexpr const char *FirstPlugin = "reservations";

   Text supplied(const std::string &text)
   {
      return Text::literal(text) /* i18n-data: Server-supplied name or flow caption, or a plugin text; preserve exact contents. */;
   }

   // What a plugin's button looks like. It is never as loud as the main action, whatever variant it asks for.
   PageButton::Face pluginFace(const ui::SlotRecord &rec, const ui::Node &node)
   {
      const ui::ButtonSpec &spec = node.button;
      PageButton::Face face;
      face.title = supplied(rec.text(node));
      if (spec.captionLen) face.second = supplied(rec.caption(node));
      if (spec.selected || spec.current) face.look = Look::Selected;
      else if (spec.variant == ui::ButtonVariant::Danger) face.look = Look::Destructive;
      face.disabled = spec.disabled;
      if (node.textLen) return face;
      switch (spec.icon)
      {
      case ui::ButtonIcon::Previous: face.glyph = LV_SYMBOL_LEFT; break;
      case ui::ButtonIcon::Next: face.glyph = LV_SYMBOL_RIGHT; break;
      default: face.glyph = LV_SYMBOL_LIST; break; // LVGL has no calendar glyph
      }
      return face;
   }
}

std::vector<ResourceDetailsScreen::Item> ResourceDetailsScreen::currentMainButtons() const
{
   std::vector<Item> items;
   const Access &may = this->access;
   const auto add = [&](const std::string &key, button_click_type_t type, const Text &title, Look look) {
      items.push_back({.key = key, .type = type, .face = {.title = title, .look = look}});
   };
   if (may.doorButtons)
   {
      // The same unlock action: the server treats an unlock of an access-only door as Open.
      const bool accessOnly = this->resourceCache.accessOnly;
      if (!accessOnly) add("lock", BUTTON_CLICK_TYPE_LOCK_DOOR, Message::Lock, Look::Red);
      add(accessOnly ? "open" : "unlock", BUTTON_CLICK_TYPE_UNLOCK_DOOR, accessOnly ? Message::Open : Message::Unlock, Look::Primary);
      if (!accessOnly && this->resourceCache.separateUnlockAndUnlatch)
         add("unlatch", BUTTON_CLICK_TYPE_UNLATCH_DOOR, Message::ReleaseLatch, Look::Primary);
   }
   // A start despite a maintenance is another button: a finger already on "Use resource" does not press it.
   if (may.start)
      add(may.maintenance ? "start despite maintenance" : may.fault ? "start despite fault" : "start", BUTTON_CLICK_TYPE_START_SESSION,
          may.maintenance ? Message::UseDespiteMaintenance : may.fault ? Message::UseDespiteFault : Message::UseResource, Look::Primary);
   if (may.stop) add("stop", BUTTON_CLICK_TYPE_STOP_SESSION, Message::EndSession, Look::Red);
   // The key names the session: a button for another one is another button.
   if (may.takeOver) add(this->roleOf(BUTTON_CLICK_TYPE_START_SESSION), BUTTON_CLICK_TYPE_START_SESSION, Message::TakeOver, Look::Amber);
   if (may.stopOther)
   {
      const std::string name = PersonName::shortForm(PersonName::activeUser(this->resourceCache));
      constexpr int32_t TextPadding = 24;
      const int32_t room = (may.takeOver ? PageButton::TileWidth : PageCard::Width) - TextPadding;
      add(this->roleOf(BUTTON_CLICK_TYPE_STOP_SESSION), BUTTON_CLICK_TYPE_STOP_SESSION,
          name.empty() ? Text(Message::EndOtherUserSSession)
                       : fittingText(name, &attractap_font_montserrat_latin1_16, room, 2,
                                     [](const Text &shown) { return Text::format(Message::EndSessionOf, {shown}); }),
          Look::SoftRed);
   }
   if (may.requestIsMainAction())
      add("request", BUTTON_CLICK_TYPE_REQUEST_INTRODUCTION,
          may.requestedIntroduction ? Message::RequestIntroductionAgain : Message::RequestIntroduction,
          may.requestedIntroduction ? Look::Quiet : Look::Amber);
   return items;
}

// Extending, the project and the buttons of a flow.
void ResourceDetailsScreen::addSessionTiles(std::vector<Item> &items) const
{
   const Access &may = this->access;
   const API::ResourceBrief &resource = this->resourceCache;
   if (may.extend)
   {
      const SessionDeadline deadline = resource.deadline();
      PageButton::Face face{.title = Message::ExtendSession};
      const bool due = deadline.isDue(millis());
      if (due) face.look = Look::Attention;
      // For somebody else the tile says for whom; the card above counts down, unless it is about a maintenance or a fault.
      const std::string name = may.stopOther ? PersonName::shortForm(PersonName::activeUser(resource)) : "";
      if (!name.empty() && !(due && may.blocked())) face.second = Text::format(Message::ForPerson, {supplied(name)});
      else if (due)
         face.second = Text::format(Message::StopsInTime, {Text::literal(SessionText::countdown(deadline.remaining(millis()))) /* i18n-data: Numeric countdown; the enclosing UI message owns its caption. */});
      else if (!deadline.clock().empty()) face.second = Text::format(Message::ExtendStopsAt, {SessionText::clock(deadline)});
      items.push_back({.key = "extend " + std::to_string(may.stopOther ? resource.activeUsageId : 0), .type = BUTTON_CLICK_TYPE_EXTEND, .face = face});
   }
   if (may.start)
      items.push_back({.key = "project", .type = BUTTON_CLICK_TYPE_CHOOSE_PROJECT,
                       .face = {.title = Message::ProjectCaption,
                                .second = this->selectedProjectId && !this->selectedProjectName.empty() ? supplied(this->selectedProjectName)
                                                                                                        : Text(Message::NoneChosen)}});
   if (!may.owns) return;
   // Only to readers announcing the capability (ATT-1421).
   if (resource.canSwitchProject)
      items.push_back({.key = "switch project", .type = BUTTON_CLICK_TYPE_SWITCH_PROJECT,
                       .face = {.title = Message::ChangeProject,
                                .second = resource.ownProjectId ? supplied(resource.ownProjectName) : Text(Message::NoProject)}});
   for (uint8_t i = 0; i < resource.flowButtonCount; ++i)
      items.push_back({.key = std::string("flow ") + resource.flowButtons[i].id, .type = BUTTON_CLICK_TYPE_FLOW_BUTTON,
                       .flowId = resource.flowButtons[i].id,
                       .face = {.title = supplied(resource.flowButtons[i].label), .look = Look::Tinted}});
}

// The buttons of the slot resource.details.actions (ATT-1572). Whatever else a contribution shows goes above them,
// across both columns. Reservations come first, then the others as the server sends them.
void ResourceDetailsScreen::addPluginTiles(std::vector<Item> &items) const
{
   std::vector<std::pair<bool, std::vector<Item>>> contributions;
   const PluginText status = this->pluginText(ui::SlotId::DetailsStatus);
   const Access &may = this->access;
   // A free window that has no place in the status line belongs on the button for booking.
   bool statusIsMissing = !status.text.empty() && !this->currentStatus().showsPluginText && !may.blocked() && !may.owns && !may.usedByOther;

   ui::slotCache().forEach(this->resourceCache.id, ui::SlotId::DetailsActions, [&](const ui::SlotRecord &rec) {
      if (rec.removal) return;
      std::vector<Item> own;
      const std::string origin = std::string("plugin ") + rec.owner + '/' + rec.key + '/';
      if (ui::hasContentBesideButtons(rec))
         own.push_back({.key = origin + '#' + std::to_string(rec.stamp), .type = BUTTON_CLICK_TYPE_PLUGIN, .stamp = rec.stamp});
      for (int i = 0; i < rec.nodeCount; ++i)
      {
         const ui::Node &node = rec.nodes[i];
         if (node.type != ui::NodeType::Button) continue;
         Item item{.key = origin + rec.buttonId(node) + (node.button.hasValue ? " " + std::to_string(node.button.value) : ""),
                   .type = BUTTON_CLICK_TYPE_PLUGIN, .stamp = rec.stamp, .node = i, .face = pluginFace(rec, node)};
         if (statusIsMissing && status.owner == rec.owner && item.face.second.empty())
         {
            item.face.second = supplied(status.capitalized());
            statusIsMissing = false;
         }
         own.push_back(std::move(item));
      }
      contributions.emplace_back(std::string(rec.owner) == FirstPlugin, std::move(own));
   });
   std::stable_sort(contributions.begin(), contributions.end(), [](const auto &a, const auto &b) { return a.first && !b.first; });
   for (auto &contribution : contributions)
      for (Item &item : contribution.second) items.push_back(std::move(item));
}

std::vector<ResourceDetailsScreen::Item> ResourceDetailsScreen::currentTiles() const
{
   std::vector<Item> items;
   if (!this->resourceCacheValid) return items;
   const Access &may = this->access;
   const auto add = [&](const char *key, button_click_type_t type, const Text &title, const Text &second = {}) {
      items.push_back({.key = key, .type = type, .face = {.title = title, .second = second}});
   };
   constexpr int32_t SecondWidth = PageButton::TileWidth - 26;
   const lv_font_t *secondFont = &attractap_font_montserrat_latin1_14;
   // Who takes over pays this price, too.
   if ((may.start || may.takeOver) && !this->cardShowsPrice)
   {
      const Text price = this->priceText(secondFont, SecondWidth);
      if (!price.empty()) add("price", BUTTON_CLICK_TYPE_PRICE, Message::Price, price);
   }
   Cost cost;
   if (may.owns && !this->cardShowsCost && this->currentCost(cost)) add("cost", BUTTON_CLICK_TYPE_COST, Message::CostSoFar, cost.text);
   this->addSessionTiles(items);
   if (may.mayRequestIntroduction && !may.requestIsMainAction())
      add("request", BUTTON_CLICK_TYPE_REQUEST_INTRODUCTION,
          may.requestedIntroduction ? Message::RequestIntroductionAgain : Message::RequestIntroduction);
   this->addPluginTiles(items);
   bool fresh = false;
   if (this->sessionConsumption(fresh)) add("consumption", BUTTON_CLICK_TYPE_CONSUMPTION, Message::Consumption);
   // Both flags only mean something in a list personalised for the signed-in card.
   const bool personal = this->userDetailsInitialized && this->userDetailsCache.listPersonalized;
   if (personal && this->resourceCache.hasDocumentation) add("documentation", BUTTON_CLICK_TYPE_DOCUMENTATION, Message::Documentation);
   // Whether or not they may use the resource, a session runs or it is in maintenance.
   if (personal && this->resourceCache.canRequestMaintenance) add("report", BUTTON_CLICK_TYPE_REPORT_PROBLEM, Message::ReportProblem);
   return items;
}
