#include "sessionEndFailureScreen.hpp"

#include "../../../state/state.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/deviceFailureText.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;

    constexpr int32_t RowGap = 8;
    constexpr int32_t ButtonHeight = 50;
    const lv_font_t *const SmallFont = &attractap_font_montserrat_latin1_16;

    // An invisible container for texts or buttons one below the other, or side by side.
    lv_obj_t *createBox(lv_obj_t *parent, lv_flex_flow_t flow, int32_t gap)
    {
        lv_obj_t *box = lv_obj_create(parent);
        lv_obj_remove_style_all(box);
        lv_obj_set_size(box, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(box, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_flex_flow(box, flow);
        lv_obj_set_flex_align(box, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_gap(box, gap, LV_PART_MAIN);
        return box;
    }
}

void SessionEndFailureScreen::configure(Config next)
{
    config = std::move(next);
    notice.clear();
    if (screen) build();
}

void SessionEndFailureScreen::reset()
{
    contact = Contact::Idle;
    notice.clear();
}

void SessionEndFailureScreen::init()
{
    if (screen) return;
    screen = ScreenChrome::createScreen();
    lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(screen, RowGap, LV_PART_MAIN);
    build();
}

void SessionEndFailureScreen::build()
{
    lv_obj_clean(screen);
    overlay.detach();
    contactButton = contactLabel = nullptr;
    language = State::getActiveLanguage();

    // The texts share what the buttons leave.
    lv_obj_t *texts = createBox(screen, LV_FLEX_FLOW_COLUMN, 4);
    lv_obj_set_flex_grow(texts, 1);
    ResultLayout::createText(texts, Text::literal(config.machine) /* i18n-data: Server-supplied resource name; preserve exact contents. */,
                             &attractap_font_montserrat_latin1_18, DisplayTheme::muted(), 1);
    ResultLayout::createText(texts, Message::SessionNotEnded, &attractap_font_montserrat_latin1_28, DisplayTheme::warning(), 1);
    ResultLayout::createText(texts, DeviceFailureText::notEnded(config.failure.kind), &attractap_font_montserrat_latin1_18,
                             DisplayTheme::text(), 3);
    if (const Text device = DeviceFailureText::device(config.failure); !device.empty())
        ResultLayout::createText(texts, device, SmallFont, DisplayTheme::muted(), 1);
    if (const Text reason = DeviceFailureText::reason(config.failure, language); !reason.empty())
        ResultLayout::createText(texts, reason, SmallFont, DisplayTheme::muted(), 2);
    noticeLabel = ResultLayout::createText(texts, Text(), SmallFont, DisplayTheme::danger(), 2);

    // Copies of the callbacks run: they may configure this screen again or leave it.
    addButton(screen, Message::TryAgain, DisplayTheme::primary(), false, [](lv_event_t *e) {
        if (const auto callback = static_cast<SessionEndFailureScreen *>(lv_event_get_user_data(e))->config.onRetry) callback();
    });
    if (config.failure.canContactManager)
    {
        contactButton = addButton(screen, Message::ContactManager, DisplayTheme::primary(), true, [](lv_event_t *e) {
            auto *self = static_cast<SessionEndFailureScreen *>(lv_event_get_user_data(e));
            if (self->contact != Contact::Idle) return;
            if (const auto callback = self->config.onContact) callback();
        });
        contactLabel = lv_obj_get_child(contactButton, 0);
    }
    lv_obj_t *row = createBox(screen, LV_FLEX_FLOW_ROW, RowGap);
    lv_obj_t *back = addButton(row, Message::Back, DisplayTheme::primary(), true, [](lv_event_t *e) {
        if (const auto callback = static_cast<SessionEndFailureScreen *>(lv_event_get_user_data(e))->config.onBack) callback();
    });
    lv_obj_set_flex_grow(back, 1);
    if (config.failure.canForceEnd)
    {
        lv_obj_t *force = addButton(row, Message::ForceEnd, DisplayTheme::danger(), false, [](lv_event_t *e) {
            if (const auto callback = static_cast<SessionEndFailureScreen *>(lv_event_get_user_data(e))->config.onForceEnd) callback();
        });
        lv_obj_set_flex_grow(force, 1);
    }
    refreshContact();
    refreshNotice();
    // Size the texts now: their dot truncation needs the laid-out height.
    lv_obj_update_layout(screen);
}

lv_obj_t *SessionEndFailureScreen::addButton(lv_obj_t *parent, const Text &text, lv_color_t color, bool secondary,
                                             lv_event_cb_t onClick)
{
    lv_obj_t *button = lv_button_create(parent);
    if (secondary) DisplayTheme::secondaryButton(button);
    else DisplayTheme::button(button, color);
    lv_obj_set_size(button, lv_pct(100), ButtonHeight);
    lv_obj_set_style_pad_hor(button, 8, LV_PART_MAIN);
    lv_obj_t *label = lv_label_create(button);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_20, LV_PART_MAIN);
    FirmwareI18n::setLabel(label, text);
    lv_obj_center(label);
    lv_obj_add_event_cb(button, onClick, LV_EVENT_CLICKED, this);
    return button;
}

void SessionEndFailureScreen::setContact(Contact next)
{
    contact = next;
    refreshContact();
}

void SessionEndFailureScreen::refreshContact()
{
    if (!contactButton) return;
    FirmwareI18n::setLabel(contactLabel, contact == Contact::Idle      ? Message::ContactManager
                                         : contact == Contact::Sending ? Message::ContactingManager
                                                                       : Message::ManagerContacted);
    if (contact == Contact::Idle) lv_obj_remove_state(contactButton, LV_STATE_DISABLED);
    else lv_obj_add_state(contactButton, LV_STATE_DISABLED);
}

void SessionEndFailureScreen::showNotice(const Text &text)
{
    notice = text;
    refreshNotice();
}

void SessionEndFailureScreen::refreshNotice()
{
    if (!screen) return;
    FirmwareI18n::setLabel(noticeLabel, notice);
    if (notice.empty()) lv_obj_add_flag(noticeLabel, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_remove_flag(noticeLabel, LV_OBJ_FLAG_HIDDEN);
    lv_obj_update_layout(screen);
}

void SessionEndFailureScreen::showProgress(const Text &title)
{
    showNotice(Text());
    overlay.show(screen, title, Text::literal(config.machine) /* i18n-data: Server-supplied resource name; preserve exact contents. */);
}

void SessionEndFailureScreen::loop()
{
    // The other texts follow the language by themselves; the reason has to be chosen again.
    if (screen && language != State::getActiveLanguage()) build();
}

void SessionEndFailureScreen::destroy()
{
    if (screen) lv_obj_delete(screen);
    screen = contactButton = contactLabel = noticeLabel = nullptr;
    overlay.detach();
}
