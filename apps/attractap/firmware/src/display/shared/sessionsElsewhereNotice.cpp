#include "sessionsElsewhereNotice.hpp"

#include "../../platform.hpp"
#include "headerButton.hpp"
#include "sessionText.hpp"

namespace
{
    constexpr int32_t Height = 46;
}

void SessionsElsewhereNotice::create(lv_obj_t *parent, std::function<void()> onOpen)
{
    open = std::move(onOpen);
    root = lv_button_create(parent);
    DisplayTheme::button(root, DisplayTheme::primarySoft(), DisplayTheme::onPrimarySoft());
    ReaderHeader::keepButtonInBounds(root);
    lv_obj_set_size(root, lv_pct(100), Height);
    lv_obj_set_style_pad_ver(root, 0, 0);
    lv_obj_set_style_pad_hor(root, 12, 0);
    lv_obj_set_style_pad_column(root, 10, 0);
    lv_obj_set_style_border_width(root, 1, 0);
    lv_obj_remove_flag(root, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_flow(root, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(root, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    playIcon = SessionText::createIcon(root, LV_SYMBOL_PLAY, &lv_font_montserrat_16, DisplayTheme::onPrimarySoft());
    warnIcon = SessionText::createIcon(root, LV_SYMBOL_WARNING, &lv_font_montserrat_18, DisplayTheme::warning());
    text = lv_label_create(root);
    lv_obj_set_style_text_font(text, &attractap_font_montserrat_latin1_16, 0);
    lv_obj_set_width(text, 0);
    lv_obj_set_flex_grow(text, 1);
    lv_obj_set_height(text, lv_font_get_line_height(&attractap_font_montserrat_latin1_16));
    lv_label_set_long_mode(text, LV_LABEL_LONG_DOT);
    more = lv_label_create(root);
    lv_obj_set_style_text_font(more, &attractap_font_montserrat_latin1_16, 0);
    chevron = SessionText::createIcon(root, LV_SYMBOL_RIGHT, &lv_font_montserrat_16, DisplayTheme::onPrimarySoft());
    lv_obj_add_event_cb(root, [](lv_event_t *event) {
        auto *self = static_cast<SessionsElsewhereNotice *>(lv_event_get_user_data(event));
        if (self->open) self->open();
    }, LV_EVENT_CLICKED, this);
    render();
}

void SessionsElsewhereNotice::set(const std::vector<API::SessionElsewhere> &value, uint16_t count)
{
    sessions = value;
    total = std::max<uint16_t>(count, value.size());
    render();
}

void SessionsElsewhereNotice::update()
{
    if (!root || sessions.empty()) return;
    const uint32_t now = millis();
    const auto &first = sessions.front();
    const uint32_t minutes = first.deadline.isDue(now) ? first.deadline.remainingMinutes(now)
                             : total == 1              ? 1000 + first.runningMinutes(now)
                                                       : 0;
    // A hidden notice waits for the last minutes of the first session.
    if (onlyWhenDue && !first.deadline.isDue(now) && shownMinutes == UINT32_MAX) return;
    if (minutes != shownMinutes) render();
}

void SessionsElsewhereNotice::render()
{
    if (!root) return;
    const uint32_t now = millis();
    const bool due = !sessions.empty() && sessions.front().deadline.isDue(now);
    const bool hidden = sessions.empty() || (onlyWhenDue && !due);
    lv_obj_set_flag(root, LV_OBJ_FLAG_HIDDEN, hidden);
    if (hidden)
    {
        shownMinutes = UINT32_MAX;
        return;
    }
    const auto &first = sessions.front();
    const lv_color_t color = due ? DisplayTheme::warning() : DisplayTheme::onPrimarySoft();
    lv_obj_set_style_bg_color(root, due ? DisplayTheme::warningSoft() : DisplayTheme::primarySoft(), 0);
    lv_obj_set_style_border_color(root, due ? DisplayTheme::warning() : DisplayTheme::primary(), 0);
    for (auto *label : {text, more, chevron}) lv_obj_set_style_text_color(label, color, 0);
    lv_obj_set_flag(playIcon, LV_OBJ_FLAG_HIDDEN, due);
    lv_obj_set_flag(warnIcon, LV_OBJ_FLAG_HIDDEN, !due);
    const bool counted = due && total > 1;
    lv_obj_set_flag(more, LV_OBJ_FLAG_HIDDEN, !counted);
    if (counted)
        FirmwareI18n::setDynamicLabel(more, ("+" + std::to_string(total - 1)).c_str()) /* i18n-data: Supplied number of further sessions, language-neutral. */;
    if (due)
    {
        shownMinutes = first.deadline.remainingMinutes(now);
        SessionText::setFitted(text, first.resourceName, [&](const FirmwareI18n::Text &name) {
            return FirmwareI18n::Text::format(FirmwareI18n::Message::ElsewhereStopsIn, {name, DurationText::minutes(shownMinutes)});
        });
    }
    else if (total == 1)
    {
        const uint32_t running = first.runningMinutes(now);
        shownMinutes = 1000 + running;
        SessionText::setFitted(text, first.resourceName, [&](const FirmwareI18n::Text &name) {
            return FirmwareI18n::Text::format(FirmwareI18n::Message::ElsewhereRunning, {name, DurationText::minutes(running)});
        });
    }
    else
    {
        shownMinutes = 0;
        setLabelTextIfChanged(text, FirmwareI18n::Text::format(FirmwareI18n::Message::ElsewhereCount, {DurationText::number(total)}));
    }
}
