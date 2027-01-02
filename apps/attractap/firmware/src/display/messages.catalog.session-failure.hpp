#pragma once

#include "messages.catalog.resource-page.hpp"

// Texts of a session start or end that a device of the machine did not carry out (ATT-1760, ATT-1764). They follow the
// texts of the resource page in the Message enum, in this order, and close it.
namespace FirmwareI18n {
inline constexpr Entry sessionFailureCatalog[] = {
    {Message::SessionNotEnded, "Sitzung nicht beendet", "Session not ended"},
    {Message::EndNoAnswer, "Das Gerät hat nicht geantwortet. Die Sitzung läuft weiter.", "The device did not answer, so the session is still running."},
    {Message::EndRefused, "Das Gerät hat abgelehnt. Die Sitzung läuft weiter.", "The device refused, so the session is still running."},
    {Message::EndUnconfirmed, "Das Gerät hat nicht rechtzeitig bestätigt. Die Sitzung läuft weiter.", "The device did not confirm in time, so the session is still running."},
    {Message::EndStepFailed, "Ein Schritt ist fehlgeschlagen. Die Sitzung läuft weiter.", "A step failed, so the session is still running."},
    {Message::FailedThisTimeToo, "Es hat auch dieses Mal nicht geklappt.", "It did not work this time either."},
    {Message::SessionNotStarted, "Sitzung nicht gestartet", "Session not started"},
    {Message::StartNoAnswer, "Das Gerät hat nicht geantwortet. Die Sitzung wurde nicht gestartet.", "The device did not answer, so the session was not started."},
    {Message::StartRefused, "Das Gerät hat abgelehnt. Die Sitzung wurde nicht gestartet.", "The device refused, so the session was not started."},
    {Message::StartUnconfirmed, "Das Gerät hat nicht rechtzeitig bestätigt. Die Sitzung wurde nicht gestartet.", "The device did not confirm in time, so the session was not started."},
    {Message::StartStepFailed, "Ein Schritt ist fehlgeschlagen. Die Sitzung wurde nicht gestartet.", "A step failed, so the session was not started."},
    // {0}: the name of the device; what it reported.
    {Message::FailedDevice, "Gerät: {0}", "Device: {0}"},
    {Message::FailureReason, "Grund: {0}", "Reason: {0}"},
    {Message::ContactManager, "Verantwortliche benachrichtigen", "Contact manager"},
    {Message::ContactingManager, "Nachricht wird gesendet", "Sending message"},
    {Message::ManagerContacted, "Nachricht gesendet", "Message sent"},
    {Message::NoManagerToContact, "Es gibt niemanden, den Sie benachrichtigen können.", "There is nobody to contact for this machine."},
    {Message::TooManyMessages, "Zu viele Nachrichten. Bitte später erneut versuchen.", "Too many messages. Please try again later."},
    {Message::ManagerNotContacted, "Nachricht nicht gesendet. Bitte erneut versuchen.", "Message not sent. Please try again."},
    {Message::ForceEnd, "Trotzdem beenden", "End anyway"},
    {Message::ForceEndTitle, "Sitzung trotzdem beenden?", "End the session anyway?"},
    {Message::ForceEndHint, "Die Maschine ist vielleicht noch an. Bitte prüfen Sie das direkt an der Maschine.", "The machine may still be on. Please check it at the machine."},
    {Message::ErrorNotAllowedToForceEnd, "Das darf nur, wer die Maschine verwaltet.", "Only people who manage the machine may do this."},
    // The session ended although its device did not confirm it: this, and one of the next four.
    {Message::MachineMayStillBeOn, "Die Maschine ist vielleicht noch an.", "The machine may still be on."},
    {Message::DespiteMaintenanceStarted, "Eine Wartung wurde gestartet.", "Maintenance was started."},
    {Message::DespiteMaintenanceActive, "Eine Wartung läuft schon.", "Maintenance is already active."},
    {Message::DespiteMaintenanceRequested, "Eine Wartung wurde angefragt.", "Maintenance was requested."},
    {Message::DespiteRequestFailed, "Die Wartungsanfrage ging nicht durch.", "The maintenance request could not be sent."},
    // Touch P4 only: shown while the reader updates its radio chip (board/touch_p4).
    {Message::UpdatingRadioChip, "Funkchip wird aktualisiert. Nicht ausschalten.", "Updating radio chip. Do not switch off."},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) +
                      sizeof(manageCatalog) / sizeof(Entry) + sizeof(introductionsCatalog) / sizeof(Entry) +
                      sizeof(billingCatalog) / sizeof(Entry) + sizeof(pluginScreensCatalog) / sizeof(Entry) +
                      sizeof(sessionsCatalog) / sizeof(Entry) + sizeof(resourcePageCatalog) / sizeof(Entry) +
                      sizeof(sessionFailureCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n
