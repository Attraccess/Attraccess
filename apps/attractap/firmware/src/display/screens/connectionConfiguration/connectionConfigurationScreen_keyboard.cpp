#include "connectionConfigurationScreen.hpp"

// On-screen keyboard handling + text-area focus wiring.

void ConnectionConfigurationScreen::onTextAreaEvent(lv_event_t *e)
{
   ConnectionConfigurationScreen *self = static_cast<ConnectionConfigurationScreen *>(lv_event_get_user_data(e));
   if (!self)
      return;
   lv_event_code_t code = lv_event_get_code(e);
   lv_obj_t *target = (lv_obj_t *)lv_event_get_target(e);

   if (code == LV_EVENT_CLICKED)
   {
      self->showKeyboardFor(target);
   }
   else if (code == LV_EVENT_FOCUSED || code == LV_EVENT_DEFOCUSED)
   {
      // LVGL moves the focus on every press, also when a scroll or swipe starts on a field or a switch is tapped.
      // The cursor and highlight stay on the field the keyboard writes into.
      lv_obj_set_state(target, LV_STATE_FOCUSED, self->keyboardWritesInto(target));
   }
}

// While the keyboard is open, only the field it writes into is highlighted.
void ConnectionConfigurationScreen::onWifiDropdownFocused(lv_event_t *e)
{
   ConnectionConfigurationScreen *self = static_cast<ConnectionConfigurationScreen *>(lv_event_get_user_data(e));
   if (self && self->keyboard && !lv_obj_has_flag(self->keyboard, LV_OBJ_FLAG_HIDDEN))
      lv_obj_remove_state(self->wifiSelectNetwork, LV_STATE_FOCUSED);
}

bool ConnectionConfigurationScreen::keyboardWritesInto(lv_obj_t *textArea) const
{
   return this->keyboard && !lv_obj_has_flag(this->keyboard, LV_OBJ_FLAG_HIDDEN) && lv_keyboard_get_textarea(this->keyboard) == textArea;
}

void ConnectionConfigurationScreen::onKeyboardEvent(lv_event_t *e)
{
   ConnectionConfigurationScreen *self = static_cast<ConnectionConfigurationScreen *>(lv_event_get_user_data(e));
   if (!self)
      return;

   lv_event_code_t code = lv_event_get_code(e);
   if (code == LV_EVENT_READY || code == LV_EVENT_CANCEL)
   {
      self->hideKeyboard();
   }
   else if (code == LV_EVENT_VALUE_CHANGED)
   {
      lv_obj_t *kb = (lv_obj_t *)lv_event_get_target(e);
      if (!kb)
         return;

      lv_keyboard_mode_t mode = lv_keyboard_get_mode(kb);
      if (mode == LV_KEYBOARD_MODE_TEXT_UPPER)
      {
         uint32_t btn_id = lv_keyboard_get_selected_button(kb);
         if (btn_id != LV_BUTTONMATRIX_BUTTON_NONE)
         {
            const char *btn_txt = lv_keyboard_get_button_text(kb, btn_id);
            if (btn_txt && btn_txt[0] >= 'A' && btn_txt[0] <= 'Z' && btn_txt[1] == '\0')
            {
               lv_keyboard_set_mode(kb, LV_KEYBOARD_MODE_TEXT_LOWER);
            }
         }
      }
   }
}

void ConnectionConfigurationScreen::showKeyboardFor(lv_obj_t *targetTextArea)
{
   if (!targetTextArea)
      return;

   // Retarget keyboard. The cursor and highlight follow it, also when a rejected save opens the keyboard.
   lv_obj_t *previous = lv_keyboard_get_textarea(this->keyboard);
   if (previous && previous != targetTextArea)
      lv_obj_remove_state(previous, LV_STATE_FOCUSED);
   lv_keyboard_set_textarea(this->keyboard, targetTextArea);
   lv_obj_add_state(targetTextArea, LV_STATE_FOCUSED);

   // Choose mode based on field
   if (targetTextArea == this->wifiSSID)
   {
      lv_keyboard_set_mode(this->keyboard, LV_KEYBOARD_MODE_TEXT_LOWER);
   }
   else if (targetTextArea == this->wifiPassword)
   {
      lv_keyboard_set_mode(this->keyboard, LV_KEYBOARD_MODE_TEXT_LOWER);
   }
   else if (targetTextArea == this->serverHostname)
   {
      lv_keyboard_set_mode(this->keyboard, LV_KEYBOARD_MODE_TEXT_LOWER);
   }
   else if (targetTextArea == this->devicePin)
   {
      lv_keyboard_set_mode(this->keyboard, LV_KEYBOARD_MODE_NUMBER);
   }

   // Show keyboard; the tabs shrink to the space above it
   lv_obj_clear_flag(this->keyboard, LV_OBJ_FLAG_HIDDEN);

   // Ensure focused input is visible after layout changes
   lv_obj_update_layout(this->screen);
   lv_obj_scroll_to_view_recursive(targetTextArea, LV_ANIM_ON);
}

void ConnectionConfigurationScreen::hideKeyboard()
{
   lv_obj_add_flag(this->keyboard, LV_OBJ_FLAG_HIDDEN);
   if (lv_obj_t *field = lv_keyboard_get_textarea(this->keyboard))
      lv_obj_remove_state(field, LV_STATE_FOCUSED);
}

// Closes the keyboard once its field is no longer on the active tab.
void ConnectionConfigurationScreen::onTabScrollEnd(lv_event_t *e)
{
   ConnectionConfigurationScreen *self = static_cast<ConnectionConfigurationScreen *>(lv_event_get_user_data(e));
   if (!self || !self->keyboard || lv_obj_has_flag(self->keyboard, LV_OBJ_FLAG_HIDDEN))
      return;

   lv_obj_t *field = lv_keyboard_get_textarea(self->keyboard);
   if (field && lv_obj_get_index(lv_obj_get_parent(field)) != static_cast<int32_t>(lv_tabview_get_tab_active(self->tabs)))
   {
      self->hideKeyboard();
   }
}
