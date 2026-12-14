// The status line: one short sentence about the state of the resource. Facts that do not fit are left out whole, so
// only a long name of a person ever ends with dots.
#include "resourceDetailsScreen.hpp"

#include "../../shared/maintenanceText.hpp"
#include "../../shared/personName.hpp"
#include "../../shared/sessionOccupancy.hpp"
#include "../../ui/ui_builder.hpp"
#include "../../ui/ui_slots.hpp"

#include <cctype>

using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace
{
   Text pair(const Text &first, const Text &second) { return Text::format(Message::StatusPair, {first, second}); }

   Text taken(const API::ResourceBrief &resource, bool withWords)
   {
      const Text active = SessionOccupancy::detail::number(resource.activeSessionCount);
      const Text limit = SessionOccupancy::detail::number(resource.maxParallelSessions);
      return withWords ? Text::format(Message::InUseCount, {active, limit})
                       : Text::literal(std::to_string(resource.activeSessionCount) + "/" + std::to_string(resource.maxParallelSessions)) /* i18n-data: Numbers of used and available places, language-neutral. */;
   }

   // "18:30"; a session from another day names that day.
   Text startOf(const API::ResourceBrief &resource)
   {
      const ApiMaintenance::ReaderTime start{resource.activeStartEpoch, resource.activeStartUtcOffsetMinutes};
      int64_t days = 0;
      return MaintenanceText::daysAgo(start, days) && days != 0 ? MaintenanceText::dayAndTime(start, true) : MaintenanceText::clock(start);
   }

   // "18:00" today, "Do 18:00" within the next six days, else the date.
   Text endOf(const ApiMaintenance::ReaderTime &end)
   {
      static constexpr Message weekdays[] = {Message::ShortSunday, Message::ShortMonday, Message::ShortTuesday, Message::ShortWednesday,
                                             Message::ShortThursday, Message::ShortFriday, Message::ShortSaturday};
      int64_t days = 0;
      if (!MaintenanceText::daysAgo(end, days) || days > 0 || days < -6) return MaintenanceText::timeOrDate(end);
      if (days == 0) return MaintenanceText::clock(end);
      return Text::format(Message::WeekdayAndTime, {weekdays[MaintenanceText::localTime(end).weekday % 7], MaintenanceText::clock(end)});
   }
}

std::string ResourceDetailsScreen::PluginText::capitalized() const
{
   std::string line = text;
   if (!line.empty()) line[0] = static_cast<char>(std::toupper(static_cast<unsigned char>(line[0])));
   return line;
}

ResourceDetailsScreen::PluginText ResourceDetailsScreen::pluginText(ui::SlotId slot) const
{
   PluginText found;
   ui::slotCache().forEach(this->resourceCache.id, slot, [&](const ui::SlotRecord &rec) {
      if (!found.text.empty() || rec.removal || rec.nodeCount == 0) return;
      found = {.text = rec.text(rec.nodes[0]), .owner = rec.owner, .tone = rec.nodes[0].tone};
   });
   return found;
}

ResourceDetailsScreen::Status ResourceDetailsScreen::maintenanceStatus() const
{
   const auto &maintenance = this->resourceCache.maintenance;
   const bool known = this->resourceCache.maintenanceSupported && maintenance.count > 0;
   if (!known) return {Message::InMaintenanceNow, DisplayTheme::warning()};
   const Text end = !maintenance.end.known()                                            ? Text(Message::EndStillOpen)
                    : MaintenanceText::isOverdue(maintenance.overdue, maintenance.end) ? Text(Message::EndOverdue)
                                                                                        : Text::format(Message::UntilTime, {endOf(maintenance.end)});
   return {pair(Message::InMaintenanceNow, end), DisplayTheme::warning()};
}

ResourceDetailsScreen::Status ResourceDetailsScreen::ownSessionStatus() const
{
   Text text = Message::OccupiedByYou;
   if (this->resourceCache.activeStartEpoch) text = pair(text, Text::format(Message::SinceTime, {startOf(this->resourceCache)}));
   if (this->access.multi)
   {
      const Text withPlaces = pair(text, taken(this->resourceCache, false));
      if (this->statusFits(withPlaces)) text = withPlaces;
   }
   return {text, DisplayTheme::primary()};
}

ResourceDetailsScreen::Status ResourceDetailsScreen::foreignSessionStatus() const
{
   const std::string name = PersonName::activeUser(this->resourceCache);
   Text text = name.empty() ? Text(Message::InUseAlt)
                            : Text::format(Message::OccupiedBy, {Text::literal(name) /* i18n-data: Server-supplied user name; preserve exact contents. */});
   // The card then shows the missing introduction instead of the session.
   if (this->access.needsIntroduction && !this->access.stopOther)
   {
      const std::string stop = this->resourceCache.hasAutoEnd ? this->resourceCache.deadline().clock() : "";
      const Text more = stop.empty() ? Text::format(Message::SinceTime, {startOf(this->resourceCache)})
                                     : Text::format(Message::UntilTime, {Text::literal(stop) /* i18n-data: Supplied clock time; the enclosing UI message owns its caption. */});
      if (this->statusFits(pair(text, more))) text = pair(text, more);
   }
   return {text, DisplayTheme::danger()};
}

ResourceDetailsScreen::Status ResourceDetailsScreen::currentStatus() const
{
   const Access &may = this->access;
   if (may.maintenance) return this->maintenanceStatus();
   if (may.fault) return {Message::OutOfOrder, DisplayTheme::danger()};
   if (may.owns && !may.door) return this->ownSessionStatus();
   if (may.usedByOther) return this->foreignSessionStatus();
   if (may.multi && this->resourceCache.isFull()) return {pair(Message::ResourceFull, taken(this->resourceCache, false)), DisplayTheme::danger()};
   if (may.needsIntroduction && this->userDetailsInitialized) return {Message::IntroductionIsNeeded, DisplayTheme::warning()};

   const PluginText more = this->pluginText(ui::SlotId::DetailsStatus);
   const bool warns = !more.text.empty() && (more.tone == ui::Tone::Warning || more.tone == ui::Tone::Danger);
   if (may.door)
   {
      // A door has no card: a running booking of somebody else has no other place.
      const Text both = pair(Message::DoorCaption, Text::literal(more.text) /* i18n-data: Plugin text, localized by the plugin and sanitized to Latin-1 by the host. */);
      if (warns && this->statusFits(both)) return {both, ui::toneColor(more.tone), true};
      return {Message::DoorCaption, DisplayTheme::primary()};
   }
   // A warning, such as the running booking of somebody else, does not go with "available". On a shared machine that
   // booking can hold the last free place.
   if (warns)
   {
      const Text warning = Text::literal(more.capitalized()) /* i18n-data: Plugin text, localized by the plugin and sanitized to Latin-1 by the host. */;
      const Text withPlaces = pair(warning, taken(this->resourceCache, false));
      const bool counts = may.multi && this->resourceCache.activeSessionCount && this->statusFits(withPlaces);
      return {counts ? withPlaces : warning, ui::toneColor(more.tone), true};
   }
   if (may.multi && this->resourceCache.activeSessionCount) return {pair(Message::Available, taken(this->resourceCache, true)), DisplayTheme::success()};

   const Status status{Message::Available, DisplayTheme::success()};
   if (more.text.empty()) return status;
   const Text both = pair(status.text, Text::literal(more.text) /* i18n-data: Plugin text, localized by the plugin and sanitized to Latin-1 by the host. */);
   if (!this->statusFits(both)) return status;
   return {both, status.color, true};
}
