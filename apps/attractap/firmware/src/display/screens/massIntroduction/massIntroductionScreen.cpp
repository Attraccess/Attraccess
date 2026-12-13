#include "display/i18n.hpp"
#include "massIntroductionScreen.hpp"
#include "../../theme.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/screenChrome.hpp"
#include "../../shared/textFit.hpp"
#include <cstdio>
#include <string>
#include <functional>

#include "../../../platform.hpp"

namespace
{
// Centred text that ends in dots after `maxLines` lines, so long names never push the layout
// past the chrome.
lv_obj_t *createWrappedLabel(lv_obj_t *parent, const lv_font_t *font, lv_color_t color, int32_t maxLines)
{
   return ResultLayout::createText(parent, FirmwareI18n::Text(), font, color, maxLines);
}
}

void MassIntroductionScreen::init()
{
   if (this->screen)
   {
      return;
   }

   this->screen = lv_obj_create(NULL);
   lv_obj_remove_flag(this->screen, LV_OBJ_FLAG_SCROLLABLE);
   DisplayTheme::applyScreen(this->screen);
   ScreenChrome::applyInsets(this->screen);
   if (this->layout != Layout::Summary) this->layout = canJoinByPhone(this->view) ? Layout::Join : Layout::Scan;
   this->build();
}

void MassIntroductionScreen::build()
{
   this->overlay.detach();
   lv_obj_clean(this->screen);
   this->forgetWidgets();
   lv_obj_set_flex_flow(this->screen, LV_FLEX_FLOW_COLUMN);
   lv_obj_set_flex_align(this->screen, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
   lv_obj_set_style_pad_row(this->screen, 10, LV_PART_MAIN | LV_STATE_DEFAULT);
   if (this->layout == Layout::Summary) return this->buildSummary();
   if (this->layout == Layout::Join) this->buildJoinLayout();
   else this->buildScanLayout();
   this->updateView();
}

void MassIntroductionScreen::buildScanLayout()
{
   this->createBar();
   this->titleLabel = createWrappedLabel(this->screen, &attractap_font_montserrat_latin1_28, DisplayTheme::muted(), 1);
   FirmwareI18n::setLabel(this->titleLabel, FirmwareI18n::Message::MassIntroduction);

   // Target resource or group — what everyone gets introduced to. Most prominent line.
   this->targetNameLabel = createWrappedLabel(this->screen, &attractap_font_montserrat_latin1_36, DisplayTheme::text(), 2);

   // "N introduced · m:ss left"
   this->progressLabel = createWrappedLabel(this->screen, &attractap_font_montserrat_latin1_18, DisplayTheme::muted(), 1);

   // Status line — colour + text reflect the current card.
   this->statusLabel = createWrappedLabel(this->screen, &attractap_font_montserrat_latin1_28, DisplayTheme::text(), 2);

   this->hintLabel = createWrappedLabel(this->screen, &attractap_font_montserrat_latin1_18, DisplayTheme::muted(), 2);

   // Cancel only takes this reader out of the session; the web QR code keeps working. One started here ends.
   this->createCancelButton(this->view.startedHere ? FirmwareI18n::Message::EndMassIntroduction : FirmwareI18n::Message::Cancel);
}

// Full width, scaled to the whole session.
void MassIntroductionScreen::createBar()
{
   this->timeoutBar = lv_bar_create(this->screen);
   lv_obj_set_height(this->timeoutBar, 12);
   lv_obj_set_width(this->timeoutBar, lv_pct(100));
   lv_obj_set_style_radius(this->timeoutBar, 6, LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_bg_color(this->timeoutBar, DisplayTheme::surfaceSecondary(), LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_bg_opa(this->timeoutBar, 255, LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_bg_color(this->timeoutBar, DisplayTheme::primary(), LV_PART_INDICATOR | LV_STATE_DEFAULT);
   lv_obj_set_style_bg_opa(this->timeoutBar, 255, LV_PART_INDICATOR | LV_STATE_DEFAULT);
   lv_obj_set_style_radius(this->timeoutBar, 6, LV_PART_INDICATOR | LV_STATE_DEFAULT);
}

void MassIntroductionScreen::createCancelButton(const FirmwareI18n::Text &text)
{
   this->cancelButton = lv_button_create(this->screen);
   lv_obj_set_width(this->cancelButton, lv_pct(80));
   lv_obj_set_height(this->cancelButton, 56);
   lv_obj_remove_flag(this->cancelButton, LV_OBJ_FLAG_SCROLLABLE);
   DisplayTheme::secondaryButton(this->cancelButton);
   lv_obj_add_event_cb(this->cancelButton, &MassIntroductionScreen::onCancelButtonEvent, LV_EVENT_PRESSED, this);
   lv_obj_add_event_cb(this->cancelButton, &MassIntroductionScreen::onCancelButtonEvent, LV_EVENT_CLICKED, this);

   lv_obj_t *cancelLabel = lv_label_create(this->cancelButton);
   lv_obj_set_align(cancelLabel, LV_ALIGN_CENTER);
   FirmwareI18n::setLabel(cancelLabel, text);
   lv_obj_set_style_text_color(cancelLabel, DisplayTheme::onPrimarySoft(), LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_set_style_text_font(cancelLabel, &attractap_font_montserrat_latin1_24, LV_PART_MAIN | LV_STATE_DEFAULT);
}

lv_obj_t *MassIntroductionScreen::getScreen()
{
   return this->screen;
}

void MassIntroductionScreen::render(const View &view)
{
   const bool sameSession = this->view.startedHere == view.startedHere;
   this->view = view;
   const Layout wanted = canJoinByPhone(view) ? Layout::Join : Layout::Scan;
   if (wanted != this->layout || !sameSession)
   {
      this->layout = wanted;
      if (this->screen) this->build();
      return;
   }
   this->updateView();
}

FirmwareI18n::Text MassIntroductionScreen::target() const
{
   return FirmwareI18n::Text::literal(this->view.targetName.empty() ? "..." : this->view.targetName) /* i18n-data: Supplied resource or resource-group name (including the neutral empty-name display); preserve exact contents. */;
}

void MassIntroductionScreen::updateView()
{
   if (!this->timeoutBar)
   {
      return;
   }
   if (this->targetNameLabel) FirmwareI18n::setLabel(this->targetNameLabel, this->target());
   FirmwareI18n::Text hint = FirmwareI18n::Message::TapYourCardToGetIntroduced;
   if (!this->view.introducerName.empty())
   {
      hint = FirmwareI18n::Text::format(FirmwareI18n::Message::Breadcrumb, {
         hint, FirmwareI18n::Text::format(FirmwareI18n::Message::MassIntroductionIntroducer,
                                          {FirmwareI18n::Text::literal(this->view.introducerName) /* i18n-data: Server-supplied introducer display name; preserve exact contents. */})});
   }
   if (this->hintLabel) FirmwareI18n::setLabel(this->hintLabel, hint);
   const uint32_t durationSeconds = this->view.durationMs / 1000;
   lv_bar_set_range(this->timeoutBar, 0, durationSeconds > 0 ? (int32_t)durationSeconds : 1);
   this->updateCountdown(true);
   this->updateCode();
   this->applyStatus();
   // Size the texts now: their dot truncation needs the laid-out height.
   if (this->screen) lv_obj_update_layout(this->screen);
}

void MassIntroductionScreen::setOnCancelCallback(std::function<void()> callback)
{
   this->onCancelCallback = callback;
}

void MassIntroductionScreen::armCancelGuard()
{
   this->cancelGuardStartedMs = millis();
   this->cancelPressAccepted = false;
}

void MassIntroductionScreen::onCancelButtonEvent(lv_event_t *e)
{
   MassIntroductionScreen *self = static_cast<MassIntroductionScreen *>(lv_event_get_user_data(e));
   if (!self)
   {
      return;
   }

   if (lv_event_get_code(e) == LV_EVENT_PRESSED)
   {
      self->cancelPressAccepted = millis() - self->cancelGuardStartedMs >= CANCEL_GUARD_MS;
      return;
   }

   if (lv_event_get_code(e) != LV_EVENT_CLICKED)
   {
      return;
   }
   if (!self->cancelPressAccepted)
   {
      self->logger.debug("Ignoring cancel click from a press that began before this screen");
      return;
   }
   if (self->onCancelCallback)
   {
      self->onCancelCallback();
   }
}

std::string MassIntroductionScreen::getName()
{
   return "MassIntroductionScreen";
}

void MassIntroductionScreen::onScreenLeave()
{
}

void MassIntroductionScreen::destroy()
{
   if (!this->screen)
   {
      return;
   }
   lv_obj_del(this->screen);
   this->screen = nullptr;
   this->overlay.detach();
   this->forgetWidgets();
}

void MassIntroductionScreen::forgetWidgets()
{
   this->timeoutBar = nullptr;
   this->titleLabel = nullptr;
   this->targetNameLabel = nullptr;
   this->progressLabel = nullptr;
   this->statusLabel = nullptr;
   this->hintLabel = nullptr;
   this->cancelButton = nullptr;
   this->codeLabel = nullptr;
   this->byCardLabel = nullptr;
   this->shownCode = SIZE_MAX;
}

void MassIntroductionScreen::loop()
{
   this->updateCode();
   this->updateCountdown(false);
}

void MassIntroductionScreen::updateCountdown(bool force)
{
   if (!this->timeoutBar || !this->progressLabel)
   {
      return;
   }
   const uint32_t now = millis();
   int32_t remainingSeconds = 0;
   if (static_cast<int32_t>(this->view.deadlineMs - now) > 0)
   {
      // Round up so the display reaches 0:00 exactly when the session expires.
      remainingSeconds = (int32_t)((this->view.deadlineMs - now + 999) / 1000);
   }
   if (!force && remainingSeconds == this->shownRemainingSeconds &&
       this->view.participantCount == this->shownParticipantCount)
   {
      return;
   }
   this->shownRemainingSeconds = remainingSeconds;
   this->shownParticipantCount = this->view.participantCount;
   lv_bar_set_value(this->timeoutBar, remainingSeconds, LV_ANIM_OFF);

   char remaining[16];
   snprintf(remaining, sizeof(remaining), "%u:%02u", (unsigned)(remainingSeconds / 60), (unsigned)(remainingSeconds % 60));
   FirmwareI18n::setLabel(this->progressLabel, FirmwareI18n::Text::format(FirmwareI18n::Message::MassIntroductionProgress, {
      FirmwareI18n::Text::literal(std::to_string(this->view.participantCount)) /* i18n-data: Language-neutral participant count. */,
      FirmwareI18n::Text::literal(remaining) /* i18n-data: Language-neutral m:ss countdown. */}));
}

void MassIntroductionScreen::applyStatus()
{
   if (!this->statusLabel)
   {
      return;
   }

   // The name makes room for what happened to the person.
   const auto named = [this](FirmwareI18n::Message message) {
      lv_obj_update_layout(this->screen);
      const lv_font_t *font = lv_obj_get_style_text_font(this->statusLabel, LV_PART_MAIN);
      const int32_t lines = lv_obj_get_style_max_height(this->statusLabel, LV_PART_MAIN) / lv_font_get_line_height(font);
      return fittingText(this->view.participantName, font, lv_obj_get_content_width(this->statusLabel), lines,
                         [message](const FirmwareI18n::Text &name) { return FirmwareI18n::Text::format(message, {name}); });
   };
   FirmwareI18n::Text text;
   lv_color_t color = DisplayTheme::text();
   switch (this->view.status)
   {
   case STATUS_WAITING:
      text = FirmwareI18n::Message::MassIntroductionReady;
      color = DisplayTheme::text();
      break;
   case STATUS_VERIFYING:
      text = FirmwareI18n::Message::CardReadPleaseKeepItStill;
      color = DisplayTheme::warning();
      break;
   case STATUS_INTRODUCED:
      text = named(FirmwareI18n::Message::MassIntroductionIntroduced);
      color = DisplayTheme::success();
      break;
   case STATUS_ALREADY_INTRODUCED:
      text = named(FirmwareI18n::Message::MassIntroductionAlreadyIntroduced);
      color = DisplayTheme::primary();
      break;
   case STATUS_ERROR:
      text = !this->view.statusMessage.empty() ? this->view.statusMessage : FirmwareI18n::Text(FirmwareI18n::Message::Error);
      color = DisplayTheme::danger();
      break;
   }

   // "By card:" stands over what the reader says about cards, not over a person who may have joined by phone.
   const bool aboutPerson = this->view.status == STATUS_INTRODUCED || this->view.status == STATUS_ALREADY_INTRODUCED;
   if (this->byCardLabel) lv_obj_set_style_text_opa(this->byCardLabel, aboutPerson ? LV_OPA_TRANSP : LV_OPA_COVER, LV_PART_MAIN);

   FirmwareI18n::setLabel(this->statusLabel, text);
   lv_obj_set_style_text_color(this->statusLabel, color, LV_PART_MAIN | LV_STATE_DEFAULT);
}
