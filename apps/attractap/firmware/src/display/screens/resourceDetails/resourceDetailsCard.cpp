// The card: the one thing that matters in this state. A maintenance or a fault, else the running session, else the
// missing introduction, else the price with what plugins say about the time after.
#include "resourceDetailsScreen.hpp"

#include <ctime>

#include "../../../platform.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/labelFit.hpp"
#include "../../shared/maintenanceText.hpp"
#include "../../shared/meterText.hpp"
#include "../../shared/personName.hpp"
#include "../../shared/receiverNames.hpp"
#include "../../shared/sessionText.hpp"
#include "../../shared/wallClockText.hpp"

using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace
{
   const lv_font_t *secondFont() { return &attractap_font_montserrat_latin1_16; }

   Text supplied(const std::string &text)
   {
      return Text::literal(text) /* i18n-data: Server-supplied reason, reading or names, or a plugin text; preserve exact contents. */;
   }

   // The first sentence of a reason, or as many of its words as fit in the first line, and the rest.
   std::pair<std::string, std::string> splitReason(const std::string &reason, int32_t width)
   {
      constexpr size_t ShortestSentence = 8; // "z. B." ends none
      constexpr size_t LongestLine = 100;    // more than any line holds, so the rest of a long text is not measured
      const std::string text = SessionOccupancy::detail::oneLine(reason.c_str());
      size_t end = text.size();
      for (size_t i = ShortestSentence; i + 1 < text.size(); ++i)
         if (text[i + 1] == ' ' && std::string(".!?").find(text[i]) != std::string::npos)
         {
            end = i + 1;
            break;
         }
      if (end > LongestLine) end = text.rfind(' ', LongestLine);
      while (end != std::string::npos && end > 0 && LabelFit::widthOf(text.substr(0, end), PageCard::firstFont()) > width)
         end = text.rfind(' ', end - 1);
      // One word longer than the line ends with dots.
      if (end == std::string::npos || end == 0 || end >= text.size()) return {text, ""};
      return {text.substr(0, end), text.substr(end + 1)};
   }

   // "Angefragt heute um 14:32 Uhr", or the day.
   Text requestedText(const IntroductionRequestInfo &request)
   {
      const ApiMaintenance::ReaderTime at{static_cast<uint32_t>(request.requestedAt), static_cast<int16_t>(request.requestedAtUtcOffsetMinutes)};
      const WallClock::LocalTime asked = MaintenanceText::localTime(at), now = WallClock::now();
      if (MaintenanceText::isToday(at)) return Text::format(Message::IntroductionRequestedToday, {MaintenanceText::clock(at)});
      const Text withYear = Text::format(Message::IntroductionRequestedOn, {WallClockText::date(asked, true)});
      // Beside the title a long month leaves no room for the year.
      const std::string locale = State::getActiveLanguage();
      const int32_t title = LabelFit::widthOf(Text(Message::IntroductionRequired).render(locale), secondFont());
      constexpr int32_t Gap = 16;
      if ((!now.valid || now.year != asked.year) &&
          title + Gap + LabelFit::widthOf(withYear.render(locale), secondFont()) <= PageCard::TextWidth)
         return withYear;
      return Text::format(Message::IntroductionRequestedOn, {WallClockText::date(asked, false)});
   }
}

void ResourceDetailsScreen::onCardClick(lv_event_t *e)
{
   auto *self = static_cast<ResourceDetailsScreen *>(lv_event_get_user_data(e));
   // A refresh during the press can take away what the card opened; the tap still arrives.
   if (self->cardOpens != BUTTON_CLICK_TYPE_BACK) self->pressHost(self->cardOpens);
}

void ResourceDetailsScreen::refreshCard()
{
   this->cardOpens = BUTTON_CLICK_TYPE_BACK;
   this->cardShowsPrice = this->cardShowsCost = false;
   PageCard::Face face = this->resourceCacheValid ? this->currentCard() : PageCard::Face{};
   face.opens = this->cardOpens != BUTTON_CLICK_TYPE_BACK;
   card.show(face);
}

PageCard::Face ResourceDetailsScreen::currentCard()
{
   const Access &may = this->access;
   if (may.blocked())
   {
      this->cardOpens = BUTTON_CLICK_TYPE_SHOW_REASON;
      return this->blockedCard();
   }
   if (may.owns && !may.door) return this->sessionCard();
   // Whoever looks after the running session sees it, also without an introduction of their own.
   if (may.usedByOther && (!may.needsIntroduction || may.stopOther)) return this->sessionCard();
   if (may.needsIntroduction && this->userDetailsInitialized) return this->introductionCard();
   if (may.door) return {};
   return this->priceCard();
}

// A maintenance leads; a fault beside it is named in the second line. The page behind it has everything.
PageCard::Face ResourceDetailsScreen::blockedCard() const
{
   const API::ResourceBrief &resource = this->resourceCache;
   const bool loaded = this->access.fault && this->faultsResourceId == resource.id && !this->faults.empty();
   const std::string fault = loaded ? this->faults.front().text : resource.healthReason;
   const auto &maintenance = resource.maintenance;
   const bool listed = this->access.maintenance && resource.maintenanceSupported && maintenance.count > 0;

   PageCard::Face face;
   face.tone = this->access.maintenance ? PageCard::Tone::Attention : PageCard::Tone::Danger;
   const std::string reason = this->access.maintenance ? (listed ? maintenance.reason : "") : fault;
   auto [first, rest] = splitReason(reason, PageCard::TextWidth - PageCard::ArrowWidth);
   // A reason that does not go on in the second line ends in dots in the first.
   const bool secondLineIsTaken = this->access.maintenance ? this->access.fault : loaded && this->faults.size() > 1;
   if (secondLineIsTaken && !rest.empty() && std::string(".!?").find(first.back()) == std::string::npos) first += ' ' + rest;
   if (!first.empty()) face.first = supplied(first);
   // An older server sends no reason of a maintenance.
   else face.first = !this->access.maintenance ? Message::NoReasonProvided : listed ? Message::MaintenanceNoReason : Message::InMaintenanceNow;

   if (this->access.maintenance && this->access.fault)
      face.second = fault.empty() ? Text(Message::OutOfOrder)
                                  : Text::format(Message::AlsoFaulty, {supplied(SessionOccupancy::detail::oneLine(fault.c_str()))});
   else if (loaded && this->faults.size() > 1)
      face.second = this->faults.size() == 2 ? Text(Message::FurtherFault)
                                             : Text::format(Message::FurtherFaults, {MaintenanceText::number(this->faults.size() - 1)});
   else if (!rest.empty()) face.second = supplied(rest);
   else if (listed && maintenance.start.known()) face.second = Text::format(Message::StartedAt, {MaintenanceText::dayAndTime(maintenance.start, true)});

   if (const Text elapsed = this->access.owns || this->access.usedByOther ? this->elapsedTime() : Text(); !elapsed.empty())
   {
      // The running session goes on: its time stays in sight, with the name of somebody else. The own cost is a tile.
      const std::string name = this->access.usedByOther ? PersonName::shortForm(PersonName::activeUser(resource)) : "";
      face.secondRight = name.empty() ? Text::format(Message::SessionLasts, {elapsed}) : Text::format(Message::StatusPair, {supplied(name), elapsed});
      face.secondRightFirst = true;
   }
   return face;
}

// "23:46 min", "1:23:46 h". A reader that does not know the time tells the start instead.
ResourceDetailsScreen::Text ResourceDetailsScreen::elapsedTime() const
{
   const API::ResourceBrief &resource = this->resourceCache;
   if (!resource.activeStartEpoch) return {};
   const int64_t seconds = static_cast<int64_t>(time(nullptr)) - static_cast<int64_t>(resource.activeStartEpoch);
   constexpr int64_t ClockWasNeverSet = -60 * 60;
   if (seconds < ClockWasNeverSet)
      return Text::format(Message::StartedAt, {MaintenanceText::clock({resource.activeStartEpoch, resource.activeStartUtcOffsetMinutes})});
   const uint32_t shown = seconds > 0 ? static_cast<uint32_t>(seconds) : 0;
   const Text digits = Text::literal(SessionText::countdown(shown)) /* i18n-data: Numeric duration; the enclosing UI message owns its unit. */;
   return Text::format(shown < 3600 ? Message::DurationMinutes : Message::DurationHours, {digits});
}

// "Stoppt in 2:00:00 (um 15:00)". The countdown runs on the monotonic clock from the seconds the server sent with the
// list, so a reader without a clock shows it too.
ResourceDetailsScreen::Text ResourceDetailsScreen::automaticStop(uint32_t remaining) const
{
   const Text left = Text::literal(SessionText::countdown(remaining)) /* i18n-data: Numeric countdown; the enclosing UI message owns its caption. */;
   const SessionDeadline deadline = this->resourceCache.deadline();
   return deadline.clock().empty() ? Text::format(Message::StopsInTime, {left})
                                   : Text::format(Message::StopsInAt, {left, SessionText::clock(deadline)});
}

// "2,4 kWh · läuft": the first meter and whether the machine works. The page "Verbrauch" has all of it.
ResourceDetailsScreen::Text ResourceDetailsScreen::consumptionSummary() const
{
   bool fresh = false;
   const API::UsageStats *stats = this->sessionConsumption(fresh);
   if (!stats || !fresh) return {};
   Text reading;
   if (!stats->meters.empty() && !stats->meters.front().value.empty()) reading = supplied(MeterText::withUnit(stats->meters.front()));
   // Beside the cost, which waits for the same reading, once is enough.
   else if (!stats->meters.empty() && !this->cardShowsCost) reading = Message::WaitForReading;
   if (stats->operatingDurationMs < 0 || stats->isOperating < 0) return reading;
   const Text state = stats->isOperating ? Message::RunningInText : Message::IdleInText;
   return reading.empty() ? state : Text::format(Message::StatusPair, {reading, state});
}

PageCard::Face ResourceDetailsScreen::sessionCard()
{
   PageCard::Face face;
   face.first = this->elapsedTime();
   if (this->access.owns)
   {
      Cost cost;
      if (this->currentCost(cost))
      {
         face.firstRight = cost.text;
         face.firstRightColor = cost.color;
         face.hasFirstRightColor = true;
         this->cardShowsCost = true;
         this->cardOpens = BUTTON_CLICK_TYPE_COST;
      }
      face.secondRight = this->consumptionSummary();
   }
   else
   {
      constexpr int32_t Gap = 14;
      const int32_t used = LabelFit::widthOf(face.first.render(State::getActiveLanguage()), PageCard::firstFont()) + Gap;
      face.firstRight = this->priceText(PageCard::firstFont(), PageCard::TextWidth - PageCard::ArrowWidth - used);
      this->cardShowsPrice = !face.firstRight.empty();
      if (this->cardShowsPrice) this->cardOpens = BUTTON_CLICK_TYPE_PRICE;
   }
   const std::string next = this->pluginText(ui::SlotId::DetailsCard).text;
   if (!next.empty()) face.secondRight = supplied(next);

   const SessionDeadline deadline = this->resourceCache.deadline();
   if (deadline.hasAutoEnd)
   {
      face.second = this->automaticStop(deadline.remaining(millis()));
      if (deadline.isDue(millis())) face.tone = PageCard::Tone::Attention;
   }
   return face;
}

PageCard::Face ResourceDetailsScreen::introductionCard() const
{
   const API::ResourceBrief &resource = this->resourceCache;
   const IntroductionRequestInfo &request = resource.introductionRequest;
   using State = IntroductionRequestInfo::State;
   const State state = this->userDetailsCache.listPersonalized ? request.state : State::Unsupported;
   const bool receivers = state == State::Allowed;
   // Display names come in the same order; an older server sends none, then the usernames are shown.
   const bool named = resource.introducerDisplayNames.size() == resource.introducers.size();
   const std::vector<std::string> &names = receivers ? request.receivers : named ? resource.introducerDisplayNames : resource.introducers;
   const uint16_t count = receivers ? request.receiverCount : static_cast<uint16_t>(names.size());

   PageCard::Face face;
   face.tone = PageCard::Tone::Attention;
   face.first = Message::IntroductionRequired;
   if (this->access.requestedIntroduction) face.firstRight = requestedText(request);
   if (state == State::Nobody || names.empty()) face.second = Message::NoIntroducerAskTeamShort;
   else
   {
      const auto line = [](const std::string &shown) { return Text::format(Message::IntroducersLine, {supplied(shown)}); };
      face.second = line(fittingReceiverNames(names, count, secondFont(), PageCard::TextWidth, [&](const std::string &shown) {
         return line(shown).render(::State::getActiveLanguage());
      }, 1));
   }
   return face;
}

PageCard::Face ResourceDetailsScreen::priceCard()
{
   PageCard::Face face;
   face.first = this->priceText(PageCard::firstFont(), PageCard::TextWidth - PageCard::ArrowWidth);
   this->cardShowsPrice = !face.first.empty();
   if (this->cardShowsPrice) this->cardOpens = BUTTON_CLICK_TYPE_PRICE;
   const std::string next = this->pluginText(ui::SlotId::DetailsCard).text;
   if (next.empty()) return face;
   (this->cardShowsPrice ? face.second : face.first) = supplied(next);
   return face;
}
