#pragma once

#include "messages.catalog.sessions.hpp"

// Texts of the resource page (ATT-1581): its status line, card, tiles and main action, and the pages behind them. They
// follow the session texts in the Message enum, in this order, and close it.
namespace FirmwareI18n {
inline constexpr Entry resourcePageCatalog[] = {
    // The status line below the name. {0} and {1}: two facts ("Verfügbar", "frei bis 14:00").
    {Message::StatusPair, "{0} · {1}", "{0} · {1}"},
    {Message::OccupiedByYou, "Von dir belegt", "In use by you"},
    // {0}: a person.
    {Message::OccupiedBy, "Belegt von {0}", "In use by {0}"},
    // {0}: a clock time, or a day and a time.
    {Message::SinceTime, "seit {0}", "since {0}"},
    {Message::UntilTime, "bis {0}", "until {0}"},
    {Message::IntroductionIsNeeded, "Einweisung nötig", "Introduction needed"},
    {Message::InMaintenanceNow, "In Wartung", "In maintenance"},
    {Message::EndStillOpen, "noch offen", "end not known"},
    {Message::EndOverdue, "überfällig", "overdue"},
    {Message::DoorCaption, "Tür", "Door"},
    // The card and the tiles. {0}: a countdown; {1}: a clock time.
    {Message::StopsInAt, "Stoppt in {0} (um {1})", "Stops in {0} (at {1})"},
    {Message::StopsInTime, "Stoppt in {0}", "Stops in {0}"},
    {Message::StopsAtTime, "Stoppt um {0}", "Stops at {0}"},
    {Message::ForPerson, "für {0}", "for {0}"},
    {Message::ProjectCaption, "Projekt", "Project"},
    {Message::NoneChosen, "Keins gewählt", "None chosen"},
    {Message::Consumption, "Verbrauch", "Consumption"},
    // {0}: a person.
    {Message::EndSessionOf, "Sitzung von {0} beenden", "End the session of {0}"},
    {Message::UseDespiteMaintenance, "Trotz Wartung verwenden", "Use despite maintenance"},
    {Message::UseDespiteFault, "Trotz Störung verwenden", "Use despite fault"},
    {Message::NoIntroducerAskTeamShort, "Kein Einweiser. Bitte das Team fragen.", "No introducer. Please ask the team."},
    // A machine in maintenance that also has a fault. {0}: what is faulty.
    {Message::AlsoFaulty, "Auch gestört: {0}", "Also faulty: {0}"},
    // The own session while the card shows a maintenance. {0}: its duration.
    {Message::SessionLasts, "Sitzung {0}", "Session {0}"},
    {Message::RunningInText, "läuft", "running"},
    {Message::IdleInText, "Leerlauf", "idle"},
    // The pages behind the name and behind the card.
    {Message::AboutThisResource, "Über diese Ressource", "About this resource"},
    {Message::MaintenanceHeading, "Wartung", "Maintenance"},
    {Message::FaultsHeading, "Störungen", "Faults"},
    {Message::MaintenanceAndFaultsHeading, "Wartung und Störungen", "Maintenance and faults"},
    // {0}: a short weekday; {1}: a clock time.
    {Message::WeekdayAndTime, "{0} {1}", "{0} {1}"},
    // The second line of the card. {0}: a time; a number of faults.
    {Message::StartedAt, "Seit {0}", "Since {0}"},
    {Message::FurtherFault, "Und eine weitere Störung", "And one more fault"},
    {Message::FurtherFaults, "Und {0} weitere Störungen", "And {0} more faults"},
    // A meter of the running session. {0}: its price.
    {Message::RatePerUnit, "{0} / Wert", "{0} / unit"},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) +
                      sizeof(manageCatalog) / sizeof(Entry) + sizeof(introductionsCatalog) / sizeof(Entry) +
                      sizeof(billingCatalog) / sizeof(Entry) + sizeof(pluginScreensCatalog) / sizeof(Entry) +
                      sizeof(sessionsCatalog) / sizeof(Entry) + sizeof(resourcePageCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n
