#include "otherSessionsScreen.hpp"

#include <algorithm>
#include <cstring>

#include "../../../platform.hpp"
#include "../../shared/screenChrome.hpp"
#include "../../shared/sessionText.hpp"

namespace
{
    constexpr uint32_t ExtendedMs = 5000;
    constexpr uint32_t NoticeMs = 6000;
    // From this long before the stop on, the row names the clock time only.
    constexpr uint32_t ClockOnlyMinutes = 60;

    // What the rows are built from; everything else in them follows the time.
    bool sameRows(const std::vector<API::ActiveSession> &a, const std::vector<API::ActiveSession> &b)
    {
        return std::equal(a.begin(), a.end(), b.begin(), b.end(), [](const API::ActiveSession &x, const API::ActiveSession &y) {
            return x.id == y.id && x.deadline.hasAutoEnd == y.deadline.hasAutoEnd && !strcmp(x.shownName(), y.shownName());
        });
    }
}

void OtherSessionsScreen::setCallbacks(std::function<void(uint32_t)> extend, std::function<void(uint32_t)> end)
{
    onExtend = std::move(extend);
    onEnd = std::move(end);
}

void OtherSessionsScreen::setSessions(const std::string &name, std::vector<API::ActiveSession> value)
{
    const uint32_t now = millis();
    std::stable_sort(value.begin(), value.end(), [now](const API::ActiveSession &a, const API::ActiveSession &b) {
        return a.deadline.before(b.deadline, now);
    });
    resourceName = name;
    // A list comes every few seconds: building the same rows again would swallow a tap that has begun.
    const bool same = sameRows(sessions, value);
    sessions = std::move(value);
    if (resourceLabel) setLabelTextIfChanged(resourceLabel, SessionText::name(resourceName));
    if (same) return refreshRows();
    rows.clear();
    rebuildRows();
}

void OtherSessionsScreen::markExtended(uint32_t usageId)
{
    extendedUsageId = usageId;
    extendedAt = millis();
    refreshRows();
    // The later stop may have moved the row down, out of sight.
    for (size_t i = 0; i < rows.size(); ++i)
        if (sessions[i].id == usageId) lv_obj_scroll_to_view(lv_obj_get_parent(lv_obj_get_parent(rows[i].line)), LV_ANIM_OFF);
}

void OtherSessionsScreen::showNotice(const FirmwareI18n::Text &text)
{
    noticeText = text;
    noticeShownAt = millis();
    refreshNotice();
}

void OtherSessionsScreen::reset()
{
    extendedUsageId = 0;
    noticeText.clear();
    refreshNotice();
}

void OtherSessionsScreen::buildTop(lv_obj_t *parent)
{
    lv_obj_t *titles = lv_obj_create(parent);
    lv_obj_remove_style_all(titles);
    lv_obj_set_size(titles, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_remove_flag(titles, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_flow(titles, LV_FLEX_FLOW_COLUMN);
    lv_obj_t *title = ScreenChrome::createOneLineLabel(titles, 440, &attractap_font_montserrat_latin1_24);
    FirmwareI18n::setLabel(title, FirmwareI18n::Message::OtherSessionsTitle);
    resourceLabel = ScreenChrome::createOneLineLabel(titles, 440, &attractap_font_montserrat_latin1_16);
    lv_obj_set_style_text_color(resourceLabel, DisplayTheme::muted(), 0);
    FirmwareI18n::setLabel(resourceLabel, SessionText::name(resourceName));

    notice = lv_obj_create(parent);
    lv_obj_remove_style_all(notice);
    lv_obj_set_size(notice, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_set_style_radius(notice, DisplayTheme::Radius, 0);
    lv_obj_set_style_bg_color(notice, DisplayTheme::warningSoft(), 0);
    lv_obj_set_style_bg_opa(notice, LV_OPA_COVER, 0);
    lv_obj_set_style_border_color(notice, DisplayTheme::warning(), 0);
    lv_obj_set_style_border_width(notice, 1, 0);
    lv_obj_set_style_pad_all(notice, 10, 0);
    lv_obj_remove_flag(notice, LV_OBJ_FLAG_SCROLLABLE);
    noticeLabel = lv_label_create(notice);
    lv_obj_set_width(noticeLabel, lv_pct(100));
    lv_label_set_long_mode(noticeLabel, LV_LABEL_LONG_WRAP);
    lv_obj_set_style_text_font(noticeLabel, &attractap_font_montserrat_latin1_16, 0);
    lv_obj_set_style_text_color(noticeLabel, DisplayTheme::warning(), 0);
    refreshNotice();
}

void OtherSessionsScreen::refreshNotice()
{
    // Its time starts when it can be read: not behind the progress of a refresh.
    if (isBusy()) noticeShownAt = millis();
    if (!noticeText.empty() && millis() - noticeShownAt >= NoticeMs) noticeText.clear();
    if (!notice) return;
    if (!noticeText.empty()) setLabelTextIfChanged(noticeLabel, noticeText);
    if (lv_obj_has_flag(notice, LV_OBJ_FLAG_HIDDEN) != noticeText.empty())
        lv_obj_set_flag(notice, LV_OBJ_FLAG_HIDDEN, noticeText.empty());
}

void OtherSessionsScreen::buildRows()
{
    rows.clear();
    for (const auto &session : sessions)
    {
        lv_obj_t *row = addRow(72);
        lv_obj_set_style_pad_right(row, 10, 0);
        lv_obj_set_style_pad_column(row, 8, 0);
        // "Stoppt 00:00 (Maximum)" needs the width.
        Row entry{addTexts(row, session.shownName(), 0), nullptr};
        if (session.deadline.hasAutoEnd)
            entry.extendButton = addButton(row, session.id, Action::Extend, FirmwareI18n::Message::ExtendSession, 116, 50,
                                           DisplayTheme::primary(), DisplayTheme::onPrimary());
        addButton(row, session.id, Action::End, FirmwareI18n::Message::EndNow, 96, 50, DisplayTheme::dangerSoft(),
                  DisplayTheme::danger());
        rows.push_back(entry);
    }
    if (sessions.empty()) addNote(FirmwareI18n::Message::OtherSessionsNone, &attractap_font_montserrat_latin1_18);
}

void OtherSessionsScreen::showDeadline(const Row &row, const API::ActiveSession &session, uint32_t now)
{
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;
    const auto &deadline = session.deadline;
    if (!deadline.hasAutoEnd)
    {
        showSecondLine(row.line, Message::OtherNoAutoEnd, DisplayTheme::muted());
        return;
    }
    const bool otherDay = deadline.stopsOnAnotherDay(now);
    const lv_color_t color = deadline.isDue(now) ? DisplayTheme::warning() : DisplayTheme::muted();
    if (deadline.epoch == 0)
        showSecondLine(row.line, Text::format(Message::AutoEndLine, {DurationText::minutes(deadline.remainingMinutes(now))}), color);
    else if (deadline.maximumReached(now))
        showSecondLine(row.line, Text::format(Message::OtherStopsAtMaximum, {otherDay ? SessionText::day(deadline) : SessionText::clock(deadline)}), color);
    else if (deadline.remainingMinutes(now) >= ClockOnlyMinutes)
        showSecondLine(row.line, otherDay ? Text::format(Message::OtherStopsOn, {SessionText::dayAndClock(deadline)})
                                          : Text::format(Message::ExtendStopsAt, {SessionText::clock(deadline)}), color);
    else
        showSecondLine(row.line, Text::format(Message::OtherStopsIn, {DurationText::minutes(deadline.remainingMinutes(now)), SessionText::clock(deadline)}), color);
}

void OtherSessionsScreen::refreshRows()
{
    refreshNotice();
    const uint32_t now = millis();
    if (extendedUsageId && now - extendedAt >= ExtendedMs) extendedUsageId = 0;
    for (size_t i = 0; i < rows.size(); ++i)
    {
        const auto &session = sessions[i];
        if (session.id == extendedUsageId && session.deadline.epoch)
            showSecondLine(rows[i].line, FirmwareI18n::Text::format(FirmwareI18n::Message::OtherExtendedUntil,
                                                                    {session.deadline.stopsOnAnotherDay(now) ? SessionText::dayAndClock(session.deadline)
                                                                                                             : SessionText::clock(session.deadline)}),
                           DisplayTheme::success());
        else showDeadline(rows[i], session, now);
        if (!rows[i].extendButton) continue;
        const bool disabled = session.deadline.maximumReached(now);
        if (disabled != lv_obj_has_state(rows[i].extendButton, LV_STATE_DISABLED))
            lv_obj_set_state(rows[i].extendButton, LV_STATE_DISABLED, disabled);
    }
}

void OtherSessionsScreen::onAction(uint32_t usageId, Action action)
{
    noticeText.clear(); // about the action before this one
    refreshNotice();
    const auto &callback = action == Action::Extend ? onExtend : onEnd;
    if (callback) callback(usageId);
}

void OtherSessionsScreen::destroy()
{
    SessionPage::destroy();
    rows.clear();
    resourceLabel = notice = noticeLabel = nullptr;
}
