#include "resourceListScreen.hpp"

#include "../../../platform.hpp"
#include "../../shared/sessionText.hpp"

// The status line of a machine whose session stops by itself soon: "Stops in 15 min \u00B7 Alex" in the warning colour,
// also on the stripe of the signed-out list. It stays until the session stops or is extended, which a fresh list says.

void ResourceListScreen::showStopLine(StopLine &line) {
    const auto &resource = cachedResourceList.items[line.index];
    const uint32_t now = millis();
    const auto *session = resource.soonestStop(now);
    line.minutes = session && session->deadline.isDue(now) ? session->deadline.remainingMinutes(now) : 0;
    if (!line.minutes) return;
    const bool own = !username.empty() && username == cachedResourceList.authenticatedUsername && resource.hasOwnUsage &&
                     session->id == resource.ownUsageId;
    const FirmwareI18n::Text minutes = DurationText::minutes(line.minutes);
    const auto text = [&](const FirmwareI18n::Text &who) {
        if (!resource.isMultiSession()) return FirmwareI18n::Text::format(FirmwareI18n::Message::RowStopsIn, {minutes, who});
        const auto count = FirmwareI18n::Text::format(FirmwareI18n::Message::SessionCountOf,
                                                      {DurationText::number(resource.activeSessionCount), DurationText::number(resource.maxParallelSessions)});
        return FirmwareI18n::Text::format(FirmwareI18n::Message::RowSharedStopsIn, {who, minutes, count});
    };
    if (own) setLabelTextIfChanged(line.description, text(FirmwareI18n::Message::SessionYou));
    else SessionText::setFitted(line.description, session->shownName(), text);
    lv_obj_set_style_text_color(line.description, DisplayTheme::warning(), 0);
    if (username.empty()) lv_obj_set_style_border_color(line.details, DisplayTheme::warning(), 0);
}

void ResourceListScreen::updateStopLines() {
    const uint32_t now = millis();
    for (auto &line : stopLines) {
        const auto *session = cachedResourceList.items[line.index].soonestStop(now);
        const uint32_t minutes = session && session->deadline.isDue(now) ? session->deadline.remainingMinutes(now) : 0;
        if (minutes != line.minutes) showStopLine(line);
    }
}

// Only a list personalised for the signed-in card says anything about their sessions.
void ResourceListScreen::showSessionsElsewhere() {
    const bool mine = !username.empty() && username == cachedResourceList.authenticatedUsername;
    if (mine) sessionsElsewhere.set(cachedResourceList.sessionsElsewhere, cachedResourceList.sessionsElsewhereTotal);
    else sessionsElsewhere.set({}, 0);
}
