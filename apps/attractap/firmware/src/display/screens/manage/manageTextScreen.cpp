#include "manageTextScreen.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/maintenanceCard.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    // Of 440 px, beside the wider main button.
    constexpr int32_t SecondaryWidth = 180;
}

void ManageTextScreen::show(Config next, Shown what)
{
    config = std::move(next);
    shown = what;
    rebuild();
}

void ManageTextScreen::configure(Config next) { show(std::move(next), Shown::Text); }
void ManageTextScreen::showLoading(Config next) { show(std::move(next), Shown::Loading); }

void ManageTextScreen::showFailure()
{
    shown = Shown::Failure;
    rebuild();
}

FirmwareI18n::Text ManageTextScreen::subtitle() const
{
    return FirmwareI18n::Text::literal(config.resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */;
}

void ManageTextScreen::goBack()
{
    if (const auto callback = config.onBack) callback();
}

void ManageTextScreen::build()
{
    if (shown == Shown::Loading) return buildLoading(config.loading);
    if (shown == Shown::Failure)
        return buildFailure(config.failure, [](lv_event_t *e) {
            auto *self = static_cast<ManageTextScreen *>(lv_event_get_user_data(e));
            if (const auto retry = self->config.onRetry) retry();
        }, this);
    buildText();
    buildButtons();
}

void ManageTextScreen::buildText()
{
    if (!config.meta.empty())
    {
        lv_obj_t *meta = ScreenChrome::createOneLineLabel(content, ContentWidth, &attractap_font_montserrat_latin1_16);
        lv_obj_set_style_text_color(meta, DisplayTheme::muted(), LV_PART_MAIN);
        FirmwareI18n::setLabel(meta, config.meta);
    }
    // Only the text scrolls; the buttons stay in sight.
    lv_obj_t *scroller = lv_obj_create(content);
    lv_obj_remove_style_all(scroller);
    lv_obj_set_size(scroller, lv_pct(100), 0);
    lv_obj_set_flex_grow(scroller, 1);
    lv_obj_set_scroll_dir(scroller, LV_DIR_VER);
    // Without the bar a text that ends between two lines looks complete.
    lv_obj_set_scrollbar_mode(scroller, LV_SCROLLBAR_MODE_AUTO);
    lv_obj_set_style_width(scroller, 4, LV_PART_SCROLLBAR);
    lv_obj_set_style_radius(scroller, 2, LV_PART_SCROLLBAR);
    lv_obj_set_style_bg_color(scroller, DisplayTheme::muted(), LV_PART_SCROLLBAR);
    lv_obj_set_style_bg_opa(scroller, LV_OPA_70, LV_PART_SCROLLBAR);
    lv_obj_set_style_pad_right(scroller, 10, LV_PART_MAIN);
    lv_obj_t *label = lv_label_create(scroller);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
    lv_obj_set_width(label, lv_pct(100));
    lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
    FirmwareI18n::setDynamicLabel(label, config.text.c_str()) /* i18n-data: User-supplied maintenance reason or problem report; preserve exact contents. */;
}

void ManageTextScreen::buildButtons()
{
    if (!config.note.empty())
    {
        lv_obj_t *note = MaintenanceCard::createFrame(content, DisplayTheme::warningSoft(), DisplayTheme::warning());
        lv_obj_set_style_pad_ver(note, 8, LV_PART_MAIN);
        lv_obj_set_style_text_font(MaintenanceCard::createText(note, config.note, DisplayTheme::warning(), 2),
                                   &attractap_font_montserrat_latin1_16, LV_PART_MAIN);
    }
    if (config.secondary.label.empty() && config.primary.label.empty()) return;
    lv_obj_t *row = lv_obj_create(content);
    lv_obj_remove_style_all(row);
    lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(row, lv_pct(100), 50);
    lv_obj_set_style_pad_column(row, 10, LV_PART_MAIN);
    lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
    const auto add = [&](const Button &button, bool primary, lv_event_cb_t onClick) {
        if (button.label.empty()) return;
        lv_obj_t *object = lv_button_create(row);
        if (primary) DisplayTheme::button(object);
        else DisplayTheme::secondaryButton(object);
        ReaderHeader::keepButtonInBounds(object);
        lv_obj_set_size(object, primary ? 0 : SecondaryWidth, 50);
        if (primary || config.primary.label.empty()) lv_obj_set_flex_grow(object, 1);
        lv_obj_t *label = lv_label_create(object);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
        FirmwareI18n::setLabel(label, button.label);
        lv_obj_center(label);
        lv_obj_add_event_cb(object, onClick, LV_EVENT_CLICKED, this);
    };
    // Copies: the action may leave this screen.
    add(config.secondary, false, [](lv_event_t *e) {
        if (const auto onTap = static_cast<ManageTextScreen *>(lv_event_get_user_data(e))->config.secondary.onTap) onTap();
    });
    add(config.primary, true, [](lv_event_t *e) {
        if (const auto onTap = static_cast<ManageTextScreen *>(lv_event_get_user_data(e))->config.primary.onTap) onTap();
    });
}
