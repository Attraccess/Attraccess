#pragma once

#include "messages.catalog.plugin-screens.hpp"

// Texts for sessions at the reader (ATT-1569): the card holder's sessions on other machines, the warnings before a
// session stops by itself, and managing other people's sessions of a machine. They follow the plugin screen texts in
// the Message enum, in this order, and close it.
namespace FirmwareI18n {
inline constexpr Entry sessionsCatalog[] = {
    // The line under the sign-out bar. {0}: a machine; {1}: how long ("1 h 48 min").
    {Message::ElsewhereRunning, "Läuft noch: {0} · {1}", "Still running: {0} · {1}"},
    {Message::ElsewhereCount, "{0} Sitzungen an anderen Maschinen", "{0} sessions on other machines"},
    // {0}: a machine; {1}: minutes ("11 min").
    {Message::ElsewhereStopsIn, "{0} stoppt in {1}", "{0} stops in {1}"},
    {Message::ElsewhereTitle, "Sitzungen an anderen Maschinen", "Sessions on other machines"},
    // {0}: the local clock time ("09:00"); {1}: how long.
    {Message::ElsewhereSince, "Seit {0} · {1}", "Since {0} · {1}"},
    {Message::StopsAutomaticallyAt, "Stoppt automatisch um {0}", "Stops automatically at {0}"},
    // The stop is on another day. {0}: the day and the time ("14.12., 10:59").
    {Message::StopsAutomaticallyOn, "Stoppt automatisch {0}", "Stops automatically {0}"},
    {Message::ElsewhereMore, "+{0} weitere", "+{0} more"},
    {Message::ElsewhereNone, "Keine laufenden Sitzungen mehr an anderen Maschinen", "No more running sessions on other machines"},
    {Message::ElsewhereEndTitle, "Sitzung an \"{0}\" beenden?", "End the session on \"{0}\"?"},
    {Message::ElsewhereEndHint, "Die Maschine ist nicht an diesem Lesegerät. Sie kann sofort stromlos werden, auch mitten in der Arbeit.", "The machine is not at this reader. It can lose power at once, even in the middle of work."},
    {Message::EndNow, "Beenden", "End"},
    // Why a stop failed, short enough for the button of its row.
    {Message::MachineIsBusy, "Maschine ist beschäftigt", "Machine is busy"},
    // Rows of machines whose session stops soon. {0}: minutes; {1}: who uses it.
    {Message::RowStopsIn, "Stoppt in {0} · {1}", "Stops in {0} · {1}"},
    // {0}: who; {1}: minutes; {2}: the count ("2/3").
    {Message::RowSharedStopsIn, "{0}: stoppt in {1} · {2}", "{0}: stops in {1} · {2}"},
    // The full-screen warning and the lock screen.
    {Message::StopsAutomaticallyInFull, "stoppt automatisch in", "stops automatically in"},
    {Message::StopsAutomaticallyIn, "Stoppt automatisch in", "Stops automatically in"},
    {Message::SeveralStopAutomatically, "Stoppen automatisch", "Stopping automatically"},
    {Message::AtClock, "um {0}", "at {0}"},
    {Message::AtClockBy, "um {0} · {1}", "at {0} · {1}"},
    {Message::MachineOf, "{0}: {1}", "{0}: {1}"},
    {Message::TapCardToExtend, "NFC-Karte auflegen zum Verlängern", "Tap your NFC card to extend"},
    {Message::TapNfcCard, "NFC-Karte auflegen", "Tap your NFC card"},
    {Message::CannotExtendMaximum, "Verlängern nicht möglich: maximale Sitzungsdauer erreicht", "Cannot extend: maximum session time reached"},
    {Message::HideWarning, "Ausblenden", "Hide"},
    // Ending somebody else's session. {0}: the person, {1}: the machine.
    {Message::EndOtherTitle, "Sitzung von {0} beenden?", "End the session of {0}?"},
    {Message::EndOtherHint, "Sie beenden die laufende Sitzung einer anderen Person an \"{0}\".", "You are ending the running session of another person on \"{0}\"."},
    // The context line of their tile on "Manage". {0}: how many, or who; {1}: minutes ("11 min").
    {Message::OtherTileCount, "{0} laufen", "{0} running"},
    {Message::OtherTileOne, "1 läuft", "1 running"},
    {Message::OtherTileNone, "Keine laufen", "None running"},
    {Message::OtherTileStopsIn, "{0}: noch {1}", "{0}: {1} left"},
    // The page with the other people's sessions of one machine.
    {Message::OtherSessionsTitle, "Andere Sitzungen", "Other sessions"},
    {Message::OtherSessionsNone, "Keine anderen Sitzungen", "No other sessions"},
    // {0}: minutes ("11 min"); {1}: the local clock time ("16:37").
    {Message::OtherStopsIn, "Stoppt in {0} ({1})", "Stops in {0} ({1})"},
    // {0}: another day and the time ("14.12., 16:37").
    {Message::OtherStopsOn, "Stoppt {0}", "Stops {0}"},
    // {0}: the clock time, or the day when it is another one.
    {Message::OtherStopsAtMaximum, "Stoppt {0} (Maximum)", "Stops {0} (maximum)"},
    {Message::OtherNoAutoEnd, "Kein automatischer Stopp", "No automatic stop"},
    {Message::OtherExtendedUntil, "Verlängert bis {0}", "Extended until {0}"},
    {Message::OtherAlreadyEnded, "Sitzung von {0} ist schon beendet", "The session of {0} has already ended"},
    {Message::NoConnectionTryAgain, "Keine Verbindung. Bitte erneut versuchen.", "No connection. Please try again."},
    {Message::OtherSessionsNotAllowed, "Sie dürfen andere Sitzungen an dieser Ressource nicht mehr verwalten.", "You may no longer manage other sessions on this resource."},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) +
                      sizeof(manageCatalog) / sizeof(Entry) + sizeof(introductionsCatalog) / sizeof(Entry) +
                      sizeof(billingCatalog) / sizeof(Entry) + sizeof(pluginScreensCatalog) / sizeof(Entry) +
                      sizeof(sessionsCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n
