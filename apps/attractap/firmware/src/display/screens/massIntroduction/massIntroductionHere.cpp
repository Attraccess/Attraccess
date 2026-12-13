// The scan screen of a mass introduction started at this reader (ATT-1568): people join by phone (QR code and a
// changing number) or with their card, and its end shows who took part.
#include "massIntroductionScreen.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/qrCard.hpp"
#include "../../shared/textFit.hpp"
#include "../../theme.hpp"
#include "../../../platform.hpp"

using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace
{
constexpr int32_t QrSize = 188;
constexpr int32_t ColumnGap = 16;
constexpr int32_t StatusLines = 4;
// The server changes the number at this pace (its TOTP window).
constexpr uint32_t CodeValidMs = 15000;

lv_obj_t *createColumnText(lv_obj_t *column, const lv_font_t *font, lv_color_t color, int32_t maxLines)
{
   lv_obj_t *label = ResultLayout::createText(column, Text(), font, color, maxLines, lv_pct(100));
   lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_LEFT, 0);
   return label;
}
}

void MassIntroductionScreen::buildJoinLayout()
{
   lv_obj_set_style_pad_row(this->screen, 8, LV_PART_MAIN);
   this->createBar();
   lv_obj_t *head = FlowPanel::createBox(this->screen, LV_FLEX_FLOW_COLUMN, 0);
   const Text title = Text::format(Message::MassIntroductionNamed, {this->target()});
   // A long name takes two smaller lines.
   lv_point_t size;
   lv_text_get_size(&size, title.render(State::getActiveLanguage()).c_str(), &attractap_font_montserrat_latin1_28, 0, 0,
                    LV_COORD_MAX, LV_TEXT_FLAG_NONE);
   const bool oneLine = size.x <= ScreenChrome::ContentWidth;
   this->titleLabel = ResultLayout::createText(head, title, oneLine ? &attractap_font_montserrat_latin1_28 : &attractap_font_montserrat_latin1_20,
                                               DisplayTheme::text(), oneLine ? 1 : 2);
   this->progressLabel = ResultLayout::createText(head, Text(), &attractap_font_montserrat_latin1_18, DisplayTheme::muted(), 1);

   lv_obj_t *row = FlowPanel::createBox(this->screen, LV_FLEX_FLOW_ROW, ColumnGap);
   lv_obj_set_flex_grow(row, 1);
   lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
   QrCard::create(row, this->view.startedHere->joinUrl, QrSize);
   lv_obj_t *column = FlowPanel::createBox(row, LV_FLEX_FLOW_COLUMN, 0);
   lv_obj_set_flex_grow(column, 1);
   FirmwareI18n::setLabel(createColumnText(column, &attractap_font_montserrat_latin1_16, DisplayTheme::muted(), 4),
                          Message::ScanCodeAndEnterNumber);
   this->codeLabel = createColumnText(column, &attractap_font_montserrat_latin1_36, DisplayTheme::text(), 1);
   lv_obj_set_style_text_letter_space(this->codeLabel, 3, 0);
   lv_obj_set_style_margin_top(this->codeLabel, 4, 0);
   lv_obj_set_style_margin_bottom(this->codeLabel, 14, 0);
   FirmwareI18n::setLabel(createColumnText(column, &attractap_font_montserrat_latin1_16, DisplayTheme::muted(), 1), Message::ByCard);
   this->statusLabel = createColumnText(column, &attractap_font_montserrat_latin1_18, DisplayTheme::text(), StatusLines);
   // Room for the longest result from the start: the number does not jump when a card is tapped.
   lv_obj_set_style_min_height(this->statusLabel, StatusLines * lv_font_get_line_height(&attractap_font_montserrat_latin1_18), 0);

   this->createCancelButton(Message::EndMassIntroduction);
   lv_obj_set_size(this->cancelButton, lv_pct(100), 50);
   lv_obj_set_style_text_font(lv_obj_get_child(this->cancelButton, 0), &attractap_font_montserrat_latin1_18, 0);
}

bool MassIntroductionScreen::canJoinByPhone(const View &view)
{
   return view.startedHere && !view.startedHere->codes.empty() && QrCard::moduleSize(view.startedHere->joinUrl, QrSize) > 0;
}

void MassIntroductionScreen::updateCode()
{
   if (!this->codeLabel) return;
   const auto &start = *this->view.startedHere;
   const uint32_t shownFor = millis() - this->view.receivedAtMs;
   size_t index = shownFor < start.codeChangesInMs ? 0 : 1 + (shownFor - start.codeChangesInMs) / CodeValidMs;
   if (index >= start.codes.size()) index = start.codes.size() - 1;
   if (index == this->shownCode) return;
   this->shownCode = index;
   std::string code = start.codes[index];
   if (code.size() == 6) code.insert(3, " ");
   FirmwareI18n::setDynamicLabel(this->codeLabel, code.c_str()) /* i18n-data: Language-neutral join number. */;
}

void MassIntroductionScreen::showEnding()
{
   if (this->screen && this->layout != Layout::Summary)
      this->overlay.show(this->screen, Message::EndingMassIntroduction, this->target());
}

void MassIntroductionScreen::showSummary(Summary next)
{
   this->summary = std::move(next);
   this->layout = Layout::Summary;
   if (this->screen) this->build();
}

void MassIntroductionScreen::buildSummary()
{
   constexpr size_t Rows = 5;
   lv_obj_set_flex_align(this->screen, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
   lv_obj_t *head = FlowPanel::createBox(this->screen, LV_FLEX_FLOW_COLUMN, 0);
   FlowPanel::createLine(head, this->summary.title, &attractap_font_montserrat_latin1_28, DisplayTheme::text());
   const uint32_t count = this->summary.count;
   const bool timeUp = this->summary.timeUp;
   const Text line = fittingText(this->summary.targetName, &attractap_font_montserrat_latin1_18, ScreenChrome::ContentWidth, 1, [&](const Text &target) {
      if (count == 1) return Text::format(timeUp ? Message::MassSummaryOneIntroduced : Message::MassSummaryOnePerson, {target});
      return Text::format(timeUp ? Message::MassSummaryIntroduced : Message::MassSummaryPeople,
                          {target, FirmwareI18n::Text::literal(std::to_string(count)) /* i18n-data: Language-neutral number. */});
   });
   FlowPanel::createLine(head, line, &attractap_font_montserrat_latin1_18, DisplayTheme::muted());

   lv_obj_t *list = FlowPanel::createBox(this->screen, LV_FLEX_FLOW_COLUMN, 6);
   lv_obj_set_flex_grow(list, 1);
   size_t shown = std::min(this->summary.names.size(), Rows);
   // The last line is needed for "and N more".
   if (count > shown && shown == Rows) --shown;
   for (size_t i = 0; i < shown; ++i)
   {
      const auto &person = this->summary.names[i];
      lv_obj_t *row = FlowPanel::createPanel(list);
      lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
      lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
      lv_obj_set_style_pad_hor(row, 14, 0);
      lv_obj_set_style_pad_ver(row, 9, 0);
      lv_obj_set_style_pad_column(row, 12, 0);
      lv_obj_t *check = lv_label_create(row);
      lv_obj_set_style_text_font(check, &lv_font_montserrat_18, 0);
      lv_obj_set_style_text_color(check, DisplayTheme::success(), 0);
      FirmwareI18n::setLabel(check, FirmwareI18n::Text::literal(LV_SYMBOL_OK) /* i18n-data: Language-neutral LVGL icon glyph. */);
      lv_obj_t *name = ScreenChrome::createOneLineLabel(row, 200, &attractap_font_montserrat_latin1_18);
      lv_obj_set_flex_grow(name, 1);
      if (person.alreadyIntroduced)
      {
         lv_obj_t *already = lv_label_create(row);
         lv_obj_set_style_text_font(already, &attractap_font_montserrat_latin1_14, 0);
         lv_obj_set_style_text_color(already, DisplayTheme::muted(), 0);
         FirmwareI18n::setLabel(already, Message::WasAlreadyIntroduced);
      }
      lv_obj_update_layout(row);
      FirmwareI18n::setLabel(name, FirmwareI18n::Text::literal(person.name) /* i18n-data: Server-supplied participant display name; preserve exact contents. */);
   }
   if (count > shown)
   {
      lv_obj_t *more = FlowPanel::createLine(list, Text::format(Message::AndMorePeople, {FirmwareI18n::Text::literal(std::to_string(count - shown)) /* i18n-data: Language-neutral number. */}),
                                             &attractap_font_montserrat_latin1_18, DisplayTheme::muted());
      lv_obj_set_style_margin_left(more, 14, 0);
   }
   FlowPanel::createWideButton(this->screen, Message::Finished, false, [](lv_event_t *e) {
      const auto done = static_cast<MassIntroductionScreen *>(lv_event_get_user_data(e))->onCancelCallback;
      if (done) done();
   }, this);
   lv_obj_update_layout(this->screen);
}
