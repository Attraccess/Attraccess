#include "introductionRequestScreen.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/receiverNames.hpp"

namespace
{
    constexpr int32_t PanelPadding = 10;

    std::string receiversText(const std::vector<std::string> &names, uint16_t count)
    {
        return fittingReceiverNames(names, count, &attractap_font_montserrat_latin1_18, ScreenChrome::ContentWidth - 2 * PanelPadding - 2,
                                    [](const std::string &text) { return text; });
    }
}

void IntroductionRequestScreen::configure(Config next)
{
    config = std::move(next);
    if (screen) build();
}

void IntroductionRequestScreen::init()
{
    if (screen) return;
    screen = FlowPanel::createScreen();
    build();
}

void IntroductionRequestScreen::build()
{
    lv_obj_clean(screen);
    overlay.detach();
    ReaderHeader::createFlowHeader(screen, [](lv_event_t *e) { call(e, &Config::onCancel); }, this);
    FlowPanel::createTitle(screen, FirmwareI18n::Message::RequestIntroduction, FirmwareI18n::Text::literal(config.resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */);

    FlowPanel::createCaption(screen, FirmwareI18n::Message::ToAllIntroducers);
    lv_obj_t *receivers = FlowPanel::createPanel(screen, PanelPadding);
    lv_obj_t *names = ResultLayout::createText(receivers, FirmwareI18n::Text::literal(receiversText(config.receivers, config.receiverCount)) /* i18n-data: Server-supplied introducer names and a language-neutral "+N". */,
                                               &attractap_font_montserrat_latin1_18, DisplayTheme::text(), ReceiverLines, lv_pct(100));
    lv_obj_set_style_text_align(names, LV_TEXT_ALIGN_LEFT, 0);

    FlowPanel::createCaption(screen, FirmwareI18n::Message::IntroductionMessage);
    lv_obj_t *message = FlowPanel::createPanel(screen, PanelPadding);
    DisplayTheme::field(message);
    lv_obj_set_flex_grow(message, 1);
    lv_obj_set_flex_flow(message, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_column(message, 10, 0);
    lv_obj_add_flag(message, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(message, [](lv_event_t *e) { call(e, &Config::onEditMessage); }, LV_EVENT_CLICKED, this);
    messageLabel = lv_label_create(message);
    lv_obj_set_style_text_font(messageLabel, &attractap_font_montserrat_latin1_18, 0);
    lv_obj_set_flex_grow(messageLabel, 1);
    lv_obj_set_height(messageLabel, lv_pct(100));
    lv_label_set_long_mode(messageLabel, LV_LABEL_LONG_DOT);
    lv_obj_t *icon = lv_label_create(message);
    lv_obj_set_style_text_font(icon, &lv_font_montserrat_18, 0);
    FirmwareI18n::setLabel(icon, FirmwareI18n::Text::literal(LV_SYMBOL_EDIT) /* i18n-data: Language-neutral LVGL icon glyph. */);

    FlowPanel::createWideButton(screen, FirmwareI18n::Message::SendIntroductionRequest, false,
                                [](lv_event_t *e) { call(e, &Config::onSend); }, this);
    lv_obj_update_layout(screen);
    setMessage(config.message);
}

void IntroductionRequestScreen::setMessage(const FirmwareI18n::Text &message)
{
    config.message = message;
    if (messageLabel) FirmwareI18n::setLabel(messageLabel, message);
}

void IntroductionRequestScreen::showSending()
{
    overlay.show(screen, FirmwareI18n::Message::SendingIntroductionRequest, FirmwareI18n::Text::literal(config.resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */);
}

void IntroductionRequestScreen::hideSending() { overlay.hide(); }

void IntroductionRequestScreen::call(lv_event_t *e, std::function<void()> Config::*callback)
{
    // A copy: the callback may leave or rebuild this screen.
    const auto run = static_cast<IntroductionRequestScreen *>(lv_event_get_user_data(e))->config.*callback;
    if (run) run();
}

void IntroductionRequestScreen::destroy()
{
    overlay.detach();
    if (screen) lv_obj_delete(screen);
    screen = messageLabel = nullptr;
}
