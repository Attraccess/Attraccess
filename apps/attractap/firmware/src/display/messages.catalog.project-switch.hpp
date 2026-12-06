#pragma once

#include "messages.catalog.maintenance.hpp"

// Texts for switching the project of a running session (ATT-1421). They follow the maintenance request texts in the
// Message enum, in this order, and close it; the stop refusal texts of ATT-1459 come last.
namespace FirmwareI18n {
inline constexpr Entry projectSwitchCatalog[] = {
    {Message::ChangeProject, "Projekt wechseln", "Change project"},
    {Message::NoProject, "Kein Projekt", "No project"},
    // {0}: the project the running session is booked to.
    {Message::CurrentProjectLine, "Projekt: {0}", "Project: {0}"},
    {Message::SwitchingProject, "Projekt wird gewechselt", "Switching project"},
    {Message::ProjectChanged, "Projekt gewechselt", "Project changed"},
    // The forms title of both project change choices (whole session and from now on). One line of 448 px: longer
    // wordings ("Please complete before changing the project") are cut.
    {Message::PleaseCompleteBeforeSwitchingProject, "Vor der Projektänderung ausfüllen", "Fill in before changing the project"},
    {Message::ErrorMeterSwitchFailed, "Zähler nicht lesbar. Projekt unverändert.", "Meter not readable. Project unchanged."},
    {Message::ProjectNotChanged, "Projekt nicht gewechselt", "Project not changed"},
    // A switch refused because the card holder's session ended meanwhile.
    {Message::ErrorSwitchSessionGone, "Ihre Sitzung läuft nicht mehr.", "Your session is no longer running."},
    // The choice of what a project change applies to, and under each choice where the usage goes. {0}: a project.
    {Message::WholeSession, "Ganze Sitzung", "Whole session"},
    {Message::FromNowOn, "Ab jetzt", "From now on"},
    {Message::EverythingGoesTo, "Alles bisher wird {0} zugeordnet", "Everything so far goes to {0}"},
    {Message::EverythingGoesToNoProject, "Alles bisher wird keinem Projekt zugeordnet", "Everything so far is no longer booked to a project"},
    {Message::SinceLastSplitGoesTo, "Alles seit der letzten Aufteilung wird {0} zugeordnet", "Everything since the last split goes to {0}"},
    {Message::SinceLastSplitGoesToNoProject, "Alles seit der letzten Aufteilung wird keinem Projekt zugeordnet", "Everything since the last split is no longer booked to a project"},
    {Message::TimeSoFarStaysOn, "Bisherige Zeit bleibt bei {0}", "Time so far stays on {0}"},
    {Message::TimeSoFarStaysWithoutProject, "Bisherige Zeit bleibt ohne Projekt", "Time so far stays without a project"},
    // Refusals of a stop (and of other actions with the same code), ATT-1459. A project switch, start or stop holds
    // the session or the machine. Tapping the in-place error retries, so it is all the person reads: these fit two lines
    // on the half-width End session button (stop_refusals.cpp checks it).
    {Message::ErrorSessionChangeInProgress, "Sitzung wird geändert. Gleich erneut versuchen.", "Session is being changed. Try again shortly."},
    {Message::ErrorSessionChangeInterrupted, "Server-Neustart, nichts erfasst. Erneut versuchen.", "Server restart, nothing recorded. Try again."},
    {Message::ErrorSessionNotActive, "Diese Sitzung läuft nicht mehr.", "This session is no longer running."},
    {Message::ErrorNotAllowedToEndSession, "Sie dürfen diese Sitzung nicht beenden.", "You may not end this session."},
    // A project switch whose session was changed elsewhere before its forms were sent.
    {Message::ErrorSwitchSessionChanged, "Ihre Sitzung wurde inzwischen geändert.", "Your session was changed meanwhile."},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n
