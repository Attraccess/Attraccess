#include "sessionPage.hpp"

#include "../../../platform.hpp"
#include "../../shared/screenChrome.hpp"
#include "../../shared/sessionText.hpp"

void SessionPage::setNavigation(std::function<void()> onBack, std::function<void()> onLogout)
{
    back = std::move(onBack);
    logout = std::move(onLogout);
}

void SessionPage::init()
{
    if (screen) return;
    screen = lv_obj_create(nullptr);
    DisplayTheme::applyScreen(screen);
    lv_obj_remove_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_pad_all(screen, 20, 0);
    lv_obj_set_style_pad_bottom(screen, ScreenChrome::Bottom, 0);
    lv_obj_set_style_pad_row(screen, 12, 0);
    lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);
    header.create(screen, [this] { if (!busy && logout) logout(); }, [this] { if (!busy && back) back(); });
    buildTop(screen);
    list = lv_obj_create(screen);
    lv_obj_remove_style_all(list);
    lv_obj_set_size(list, lv_pct(100), 0);
    lv_obj_set_flex_grow(list, 1);
    lv_obj_set_flex_flow(list, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(list, 10, 0);
    lv_obj_set_scroll_dir(list, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(list, LV_SCROLLBAR_MODE_AUTO);
    rebuildRows();
    if (busy) overlay.show(screen, progressTitle, progressResource);
    // Back from a screen shown over this page while a request is pending: the progress shows again.
    lv_obj_add_event_cb(screen, [](lv_event_t *event) {
        auto *self = static_cast<SessionPage *>(lv_event_get_user_data(event));
        if (self->busy) self->overlay.show(self->screen, self->progressTitle, self->progressResource);
    }, LV_EVENT_SCREEN_LOAD_START, this);
}

void SessionPage::rebuildRows()
{
    if (!list) return;
    lv_obj_update_layout(list);
    const auto scroll = lv_obj_get_scroll_y(list);
    buttons.clear();
    lv_obj_clean(list);
    buildRows();
    refreshRows();
    lv_obj_update_layout(list);
    lv_obj_scroll_to_y(list, scroll, LV_ANIM_OFF);
    applyError();
}

lv_obj_t *SessionPage::addRow(int32_t height)
{
    lv_obj_t *row = lv_obj_create(list);
    lv_obj_remove_style_all(row);
    lv_obj_set_size(row, lv_pct(100), height);
    lv_obj_set_style_radius(row, DisplayTheme::Radius, 0);
    lv_obj_set_style_clip_corner(row, true, 0);
    lv_obj_set_style_bg_color(row, DisplayTheme::surfaceSecondary(), 0);
    lv_obj_set_style_bg_opa(row, LV_OPA_COVER, 0);
    lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    return row;
}

lv_obj_t *SessionPage::addTexts(lv_obj_t *row, const std::string &name, int32_t padRight)
{
    lv_obj_t *texts = lv_obj_create(row);
    lv_obj_remove_style_all(texts);
    lv_obj_set_size(texts, 0, LV_SIZE_CONTENT);
    lv_obj_set_flex_grow(texts, 1);
    lv_obj_set_style_pad_left(texts, 12, 0);
    lv_obj_set_style_pad_right(texts, padRight, 0);
    lv_obj_remove_flag(texts, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_flow(texts, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(texts, 4, 0);
    const auto line = [texts](const lv_font_t *font) {
        lv_obj_t *label = lv_label_create(texts);
        lv_obj_set_style_text_font(label, font, 0);
        lv_obj_set_size(label, lv_pct(100), lv_font_get_line_height(font));
        lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
        return label;
    };
    lv_obj_t *nameLabel = line(&attractap_font_montserrat_latin1_20);
    lv_obj_update_layout(nameLabel);
    FirmwareI18n::setLabel(nameLabel, SessionText::name(name));
    return line(&attractap_font_montserrat_latin1_14);
}

lv_obj_t *SessionPage::addButton(lv_obj_t *row, uint32_t usageId, Action action, const FirmwareI18n::Text &caption,
                                 int32_t width, int32_t height, lv_color_t bg, lv_color_t fg)
{
    lv_obj_t *button = lv_button_create(row);
    DisplayTheme::button(button, bg, fg);
    ReaderHeader::keepButtonInBounds(button);
    lv_obj_set_size(button, width, height);
    lv_obj_set_style_pad_all(button, 0, 0);
    lv_obj_t *label = lv_label_create(button);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_16, 0);
    FirmwareI18n::setLabel(label, caption);
    lv_obj_center(label);
    auto *data = new EventData{this, usageId, action};
    lv_obj_add_event_cb(button, &SessionPage::onClicked, LV_EVENT_CLICKED, data);
    lv_obj_add_event_cb(button, [](lv_event_t *event) { delete static_cast<EventData *>(lv_event_get_user_data(event)); },
                        LV_EVENT_DELETE, data);
    buttons.push_back({button, usageId, action});
    return button;
}

void SessionPage::addNote(const FirmwareI18n::Text &text, const lv_font_t *font)
{
    lv_obj_t *label = lv_label_create(list);
    lv_obj_set_width(label, lv_pct(100));
    lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
    lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_text_font(label, font, 0);
    lv_obj_set_style_text_color(label, DisplayTheme::muted(), 0);
    lv_obj_set_style_pad_ver(label, 6, 0);
    FirmwareI18n::setLabel(label, text);
}

void SessionPage::showSecondLine(lv_obj_t *line, const FirmwareI18n::Text &text, lv_color_t color)
{
    setLabelTextIfChanged(line, text);
    if (!lv_color_eq(lv_obj_get_style_text_color(line, LV_PART_MAIN), color)) lv_obj_set_style_text_color(line, color, 0);
}

void SessionPage::onClicked(lv_event_t *event)
{
    const auto data = *static_cast<EventData *>(lv_event_get_user_data(event));
    if (data.self->busy) return;
    data.self->dropError();
    data.self->lastUsageId = data.usageId;
    data.self->lastAction = data.action;
    data.self->onAction(data.usageId, data.action); // last: it may rebuild the rows or leave the page
}

void SessionPage::showActionProgress(const FirmwareI18n::Text &title, const FirmwareI18n::Text &resource)
{
    busy = true;
    dropError();
    progressTitle = title;
    progressResource = resource;
    overlay.show(screen, title, resource);
}

void SessionPage::hideActionProgress()
{
    busy = false;
    overlay.hide();
    applyError();
}

lv_obj_t *SessionPage::lastButton() const
{
    for (const auto &button : buttons)
        if (button.usageId == lastUsageId && button.action == lastAction) return button.object;
    return nullptr;
}

bool SessionPage::showActionError(const FirmwareI18n::Text &text)
{
    if (!screen || !lastButton()) return false;
    errorPending = true;
    errorText = text;
    errorUntil = 0;
    applyError();
    return true;
}

void SessionPage::applyError()
{
    if (!errorPending || busy || !screen) return;
    lv_obj_t *button = lastButton();
    if (!errorUntil) errorUntil = millis() + ButtonError::DurationMs;
    const int32_t remaining = static_cast<int32_t>(errorUntil - millis());
    if (!button || remaining <= 0)
    {
        dropError();
        return;
    }
    if (buttonError.target() != button)
        buttonError.show(button, errorText, static_cast<uint32_t>(remaining), [this] { errorPending = false; });
}

void SessionPage::dropError()
{
    errorPending = false;
    errorUntil = 0;
    buttonError.clear();
}

void SessionPage::onScreenLeave()
{
    overlay.hide();
    dropError();
}

void SessionPage::loop()
{
    header.update();
    if (list) refreshRows();
}

void SessionPage::destroy()
{
    dropError();
    buttons.clear();
    if (screen) lv_obj_delete(screen);
    screen = list = nullptr;
    header.detach();
    overlay.detach();
}
