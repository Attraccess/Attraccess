// The panel for somebody without an introduction, with the button that asks for one, and the "Documentation" button
// (ATT-1568).
#include "resourceDetailsScreen.hpp"

#include <ctime>

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/receiverNames.hpp"
#include "../../shared/wallClockText.hpp"
#include "../../../state/state.hpp"

using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace
{
   constexpr int32_t PanelPadding = 14;
   constexpr int32_t PanelTextWidth = 440 - 2 * PanelPadding - 2;
}

void ResourceDetailsScreen::createIntroductionPanel()
{
   this->noIntroductionPanel = FlowPanel::createPanel(this->body, PanelPadding);
   FlowPanel::makeNotice(this->noIntroductionPanel);
   lv_obj_set_style_pad_row(this->noIntroductionPanel, 10, LV_PART_MAIN);

   this->introductionNeededLabel = FlowPanel::createWrapped(this->noIntroductionPanel, Text(), &attractap_font_montserrat_latin1_18, DisplayTheme::warning());
   this->introducersListLabel = FlowPanel::createWrapped(this->noIntroductionPanel, Text(), &attractap_font_montserrat_latin1_16, DisplayTheme::warning());
   this->introductionRequestedLabel = FlowPanel::createWrapped(this->noIntroductionPanel, Text(), &attractap_font_montserrat_latin1_16, DisplayTheme::text());

   this->requestIntroductionButton = lv_button_create(this->noIntroductionPanel);
   lv_obj_set_size(this->requestIntroductionButton, lv_pct(100), 50);
   lv_obj_remove_flag(this->requestIntroductionButton, LV_OBJ_FLAG_SCROLLABLE);
   bindClickEvent(this->requestIntroductionButton, new ButtonClickEventData{this, BUTTON_CLICK_TYPE_REQUEST_INTRODUCTION, {}});
   this->requestIntroductionLabel = lv_label_create(this->requestIntroductionButton);
   lv_obj_set_style_text_font(this->requestIntroductionLabel, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
   lv_obj_center(this->requestIntroductionLabel);
}

namespace
{
   // "Introducers: Jana Beck, Sam Okoye +4", in at most two lines: the buttons below stay in reach.
   Text introducersText(const IntroductionRequestInfo &request)
   {
      const auto line = [](const std::string &names) {
         return Text::format(Message::IntroducersLine, {FirmwareI18n::Text::literal(names) /* i18n-data: Server-supplied introducer names and a language-neutral "+N". */});
      };
      return line(fittingReceiverNames(request.receivers, request.receiverCount, &attractap_font_montserrat_latin1_16, PanelTextWidth,
                                       [&](const std::string &names) { return line(names).render(State::getActiveLanguage()); }));
   }

   // "Requested today at 14:32", or the day.
   Text requestedText(const IntroductionRequestInfo &request)
   {
      const time_t local = request.requestedAt + request.requestedAtUtcOffsetMinutes * 60;
      tm parts{};
      gmtime_r(&local, &parts);
      const WallClock::LocalTime asked{true, parts.tm_year + 1900, parts.tm_mon + 1, parts.tm_mday, parts.tm_wday, parts.tm_hour, parts.tm_min};
      const WallClock::LocalTime now = WallClock::now();
      const bool sameYear = now.valid && now.year == asked.year;
      if (sameYear && now.month == asked.month && now.day == asked.day)
         return Text::format(Message::IntroductionRequestedToday, {FirmwareI18n::Text::literal(WallClockText::clock(asked)) /* i18n-data: Language-neutral time of day. */});
      return Text::format(Message::IntroductionRequestedOn, {WallClockText::date(asked, !sameYear)});
   }
}

void ResourceDetailsScreen::updateIntroductionPanel(bool blocked)
{
   if (!this->noIntroductionPanel) return;
   lv_obj_set_flag(this->noIntroductionPanel, LV_OBJ_FLAG_HIDDEN, this->userDetailsCache.hasIntroduction || blocked);

   using State = IntroductionRequestInfo::State;
   const IntroductionRequestInfo &request = this->resourceCache.introductionRequest;
   // Only a list for the signed-in person says whether they may ask. Without it, or where the server refuses: as ever,
   // whom to turn to.
   const State state = this->resourceCacheValid && this->userDetailsCache.listPersonalized ? request.state : State::Unsupported;
   const bool known = state == State::Allowed || state == State::Nobody;
   const bool asked = state == State::Allowed && request.requestedAt > 0;

   FirmwareI18n::setLabel(this->introductionNeededLabel,
                          known ? Message::IntroductionNeeded
                                : Message::YouNeedAnIntroductionBeforeUsingThisResourcePleaseContactOneOfTheIntroducersList);
   if (state == State::Nobody) FirmwareI18n::setLabel(this->introducersListLabel, Message::NoIntroducerAskTeam);
   else if (state == State::Allowed)
      FirmwareI18n::setLabel(this->introducersListLabel, introducersText(request));
   else if (this->resourceCache.introducers.empty()) FirmwareI18n::setLabel(this->introducersListLabel, Message::NoIntroducerAvailable);
   else FirmwareI18n::setDynamicLabel(this->introducersListLabel, this->buildIntroducersText(this->resourceCache).c_str()) /* i18n-data: Server-supplied introducer names; preserve exact contents. */;

   lv_obj_set_flag(this->introductionRequestedLabel, LV_OBJ_FLAG_HIDDEN, !asked);
   if (asked) FirmwareI18n::setLabel(this->introductionRequestedLabel, requestedText(request));

   lv_obj_set_flag(this->requestIntroductionButton, LV_OBJ_FLAG_HIDDEN, state != State::Allowed);
   if (asked) DisplayTheme::secondaryButton(this->requestIntroductionButton);
   else DisplayTheme::button(this->requestIntroductionButton, DisplayTheme::warning());
   FirmwareI18n::setLabel(this->requestIntroductionLabel, asked ? Message::RequestIntroductionAgain : Message::RequestIntroduction);
}

void ResourceDetailsScreen::createHelpRow()
{
   this->helpRow = FlowPanel::createBox(this->body, LV_FLEX_FLOW_ROW, 10);
   this->documentationButton = lv_button_create(this->helpRow);
   lv_obj_set_flex_grow(this->documentationButton, 1);
   lv_obj_set_height(this->documentationButton, 50);
   lv_obj_remove_flag(this->documentationButton, LV_OBJ_FLAG_SCROLLABLE);
   DisplayTheme::secondaryButton(this->documentationButton);
   bindClickEvent(this->documentationButton, new ButtonClickEventData{this, BUTTON_CLICK_TYPE_DOCUMENTATION, {}});
   lv_obj_t *label = lv_label_create(this->documentationButton);
   FirmwareI18n::setLabel(label, Message::Documentation);
   lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
   lv_obj_center(label);
}
