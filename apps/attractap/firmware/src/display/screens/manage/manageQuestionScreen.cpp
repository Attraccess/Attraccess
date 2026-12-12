#include "manageQuestionScreen.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    lv_color_t colorOf(ManageQuestionScreen::Line::Color color)
    {
        using Color = ManageQuestionScreen::Line::Color;
        switch (color)
        {
        case Color::Text: return DisplayTheme::text();
        case Color::Warning: return DisplayTheme::warning();
        case Color::Danger: return DisplayTheme::danger();
        default: return DisplayTheme::muted();
        }
    }
}

void ManageQuestionScreen::configure(Config next)
{
    config = std::move(next);
    if (screen) build();
}

void ManageQuestionScreen::init()
{
    if (screen) return;
    screen = ScreenChrome::createScreen();
    build();
}

void ManageQuestionScreen::build()
{
    error.clear();
    lv_obj_clean(screen);
    overlay.detach();
    lv_obj_t *column = ResultLayout::createColumn(screen);
    ResultLayout::createText(column, config.about, &attractap_font_montserrat_latin1_20, DisplayTheme::muted(), 1);
    ResultLayout::createText(column, config.title, &attractap_font_montserrat_latin1_28, DisplayTheme::text(), 2);
    for (const Line &line : config.lines)
        ResultLayout::createText(column, line.text, line.small ? &attractap_font_montserrat_latin1_16 : &attractap_font_montserrat_latin1_18,
                                 colorOf(line.color), line.maxLines);
    lv_obj_t *row = ResultLayout::createButtonRow(column);
    lv_obj_set_width(row, lv_pct(100));
    // Copies: the callbacks may leave this screen.
    lv_obj_t *cancel = ResultLayout::createButton(row, FirmwareI18n::Message::Cancel, DisplayTheme::primary(), true, [](lv_event_t *e) {
        if (const auto callback = static_cast<ManageQuestionScreen *>(lv_event_get_user_data(e))->config.onCancel) callback();
    }, this);
    confirmButton = ResultLayout::createButton(row, config.confirmLabel, config.destructive ? DisplayTheme::danger() : DisplayTheme::primary(), false, [](lv_event_t *e) {
        if (const auto callback = static_cast<ManageQuestionScreen *>(lv_event_get_user_data(e))->config.onConfirm) callback();
    }, this);
    lv_obj_set_flex_grow(cancel, 1);
    lv_obj_set_flex_grow(confirmButton, 1);
    // Size the texts now: their dot truncation needs the laid-out height.
    lv_obj_update_layout(screen);
}

void ManageQuestionScreen::showProgress(const FirmwareI18n::Text &text)
{
    error.clear();
    overlay.show(screen, text, config.about);
}

void ManageQuestionScreen::showError(const FirmwareI18n::Text &text)
{
    overlay.hide();
    if (confirmButton) error.show(confirmButton, text);
}

void ManageQuestionScreen::destroy()
{
    error.clear();
    if (screen) lv_obj_delete(screen);
    screen = confirmButton = nullptr;
    overlay.detach();
}
