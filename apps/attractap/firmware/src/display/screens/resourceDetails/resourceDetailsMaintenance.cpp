#include "resourceDetailsScreen.hpp"
#include "../../fonts/attractap_fonts.hpp"

// The row of the stop button; on a machine "Report a problem" joins it there.
lv_obj_t *ResourceDetailsScreen::createStopSessionRow()
{
   lv_obj_t *row = lv_obj_create(this->sessionControls);
   lv_obj_remove_style_all(row);
   lv_obj_set_size(row, lv_pct(100), LV_SIZE_CONTENT);
   lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
   lv_obj_set_style_pad_column(row, 10, LV_PART_MAIN | LV_STATE_DEFAULT);
   lv_obj_remove_flag(row, LV_OBJ_FLAG_CLICKABLE);
   lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
   lv_obj_add_flag(row, LV_OBJ_FLAG_HIDDEN);
   return row;
}

// "Report a problem": for a signed-in card holder who may request maintenance here, whether or not they may use the
// resource, a session runs or it is under maintenance (the web hides its button while a maintenance is active).
void ResourceDetailsScreen::createReportProblemButton()
{
   this->reportProblemButton = lv_button_create(this->helpRow);
   // Shares its row equally with whatever else shows there.
   lv_obj_set_flex_grow(this->reportProblemButton, 1);
   lv_obj_set_height(this->reportProblemButton, 50);
   lv_obj_remove_flag(this->reportProblemButton, LV_OBJ_FLAG_SCROLLABLE);
   DisplayTheme::secondaryButton(this->reportProblemButton);
   lv_obj_add_flag(this->reportProblemButton, LV_OBJ_FLAG_HIDDEN);
   bindClickEvent(this->reportProblemButton, new ButtonClickEventData{this, BUTTON_CLICK_TYPE_REPORT_PROBLEM, {}});

   lv_obj_t *label = lv_label_create(this->reportProblemButton);
   FirmwareI18n::setLabel(label, FirmwareI18n::Message::ReportProblem);
   lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
   lv_obj_center(label);
}

void ResourceDetailsScreen::updateReportProblemButton()
{
   if (!this->reportProblemButton) return;
   // The row only takes space while the stop button in it shows.
   const bool stopShown = !lv_obj_has_flag(this->stopSessionButton, LV_OBJ_FLAG_HIDDEN);
   lv_obj_set_flag(this->stopSessionRow, LV_OBJ_FLAG_HIDDEN, !stopShown);
   // The flag only means something in a list personalised for the signed-in card.
   const bool shown = this->userDetailsInitialized && this->userDetailsCache.listPersonalized &&
                      this->resourceCacheValid && this->resourceCache.canRequestMaintenance;
   lv_obj_set_flag(this->reportProblemButton, LV_OBJ_FLAG_HIDDEN, !shown);
   this->placeReportProblemButton(stopShown);
   this->updatePluginActions();
}

// On a machine whose stop button shows: beside it, in one row. Otherwise in the help row, which stands directly below
// the action buttons of a door, or at the end of the details, before
// the texts of plugins.
void ResourceDetailsScreen::placeReportProblemButton(bool stopShown)
{
   const bool controlsShown = !lv_obj_has_flag(this->sessionControls, LV_OBJ_FLAG_HIDDEN);
   const bool door = this->resourceCacheValid && this->resourceCache.type == 1;
   lv_obj_t *rowParent = controlsShown && door ? this->sessionControls : this->body;
   if (lv_obj_get_parent(this->helpRow) != rowParent) {
      lv_obj_set_parent(this->helpRow, rowParent);
      // Back in the details it goes before the texts of plugins, which close them.
      if (rowParent == this->body && this->uiSlotBody) lv_obj_move_to_index(this->helpRow, lv_obj_get_index(this->uiSlotBody));
   }
   if (rowParent == this->sessionControls) lv_obj_move_to_index(this->helpRow, lv_obj_get_index(this->doorControls) + 1);

   lv_obj_t *parent = controlsShown && !door && stopShown ? this->stopSessionRow : this->helpRow;
   if (lv_obj_get_parent(this->reportProblemButton) != parent) lv_obj_set_parent(this->reportProblemButton, parent);

   // Only for somebody the server lets see the resource; it names the documentation in their own list.
   const bool documentation = this->userDetailsInitialized && this->userDetailsCache.listPersonalized &&
                              this->resourceCacheValid && this->resourceCache.hasDocumentation;
   lv_obj_set_flag(this->documentationButton, LV_OBJ_FLAG_HIDDEN, !documentation);
   const bool reportInRow = parent == this->helpRow && !lv_obj_has_flag(this->reportProblemButton, LV_OBJ_FLAG_HIDDEN);
   lv_obj_set_flag(this->helpRow, LV_OBJ_FLAG_HIDDEN, !documentation && !reportInRow);
   // LVGL keeps the gap beside a hidden button; one alone takes the whole width.
   lv_obj_set_style_pad_column(this->helpRow, documentation && reportInRow ? 10 : 0, LV_PART_MAIN);
}
