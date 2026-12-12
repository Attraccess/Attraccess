#include "sessionsElsewhereScreen.hpp"

#include "../../../platform.hpp"
#include "../../shared/screenChrome.hpp"
#include "../../shared/sessionText.hpp"

void SessionsElsewhereScreen::setSessions(const std::vector<API::SessionElsewhere> &value, uint16_t count)
{
    sessions = value;
    total = std::max<uint16_t>(count, value.size());
    lines.clear();
    rebuildRows();
}

void SessionsElsewhereScreen::buildTop(lv_obj_t *parent)
{
    lv_obj_t *title = ScreenChrome::createOneLineLabel(parent, 440, &attractap_font_montserrat_latin1_24);
    FirmwareI18n::setLabel(title, FirmwareI18n::Message::ElsewhereTitle);
}

void SessionsElsewhereScreen::buildRows()
{
    lines.clear();
    for (const auto &session : sessions)
    {
        lv_obj_t *row = addRow(78);
        lines.push_back(addTexts(row, session.resourceName));
        addButton(row, session.id, Action::End, FirmwareI18n::Message::Stop, 140, lv_pct(100), DisplayTheme::danger(),
                  DisplayTheme::onPrimary());
    }
    if (sessions.empty()) addNote(FirmwareI18n::Message::ElsewhereNone, &attractap_font_montserrat_latin1_18);
    else if (total > sessions.size())
        addNote(FirmwareI18n::Text::format(FirmwareI18n::Message::ElsewhereMore, {DurationText::number(total - sessions.size())}),
                &attractap_font_montserrat_latin1_14);
}

void SessionsElsewhereScreen::refreshRows()
{
    const uint32_t now = millis();
    for (size_t i = 0; i < lines.size(); ++i)
    {
        const auto &session = sessions[i];
        const auto &deadline = session.deadline;
        if (deadline.hasAutoEnd)
        {
            // Without a clock time (an unknown stop) the minutes left say the same.
            const bool due = deadline.isDue(now);
            showSecondLine(lines[i],
                           deadline.epoch ? FirmwareI18n::Text::format(FirmwareI18n::Message::StopsAutomaticallyAt, {SessionText::clock(deadline)})
                                          : FirmwareI18n::Text::format(FirmwareI18n::Message::AutoEndLine, {DurationText::minutes(deadline.remainingMinutes(now))}),
                           due ? DisplayTheme::warning() : DisplayTheme::muted());
            continue;
        }
        const std::string start = SessionDuration::clockString(session.startEpoch, session.startUtcOffsetMinutes);
        showSecondLine(lines[i],
                       FirmwareI18n::Text::format(FirmwareI18n::Message::ElsewhereSince,
                                                  {FirmwareI18n::Text::literal(start) /* i18n-data: Supplied clock time of the session start. */,
                                                   DurationText::minutes(session.runningMinutes(now))}),
                       DisplayTheme::muted());
    }
}

void SessionsElsewhereScreen::onAction(uint32_t usageId, Action)
{
    if (onStop) onStop(usageId);
}
