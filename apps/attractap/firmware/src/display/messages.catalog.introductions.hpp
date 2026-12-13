#pragma once
// Introductions and documentation at the reader (ATT-1568): asking for an introduction, reading the documentation,
// introducing somebody by card and starting a mass introduction. Every message keeps its German and English wording
// in one row, in enum order.
#include "messages.catalog.manage.hpp"

namespace FirmwareI18n {
inline constexpr Entry introductionsCatalog[] = {
    // Asking for an introduction on the resource details.
    {Message::IntroductionNeeded, "Sie benötigen eine Einweisung, bevor Sie diese Ressource nutzen können.", "You need an introduction before you can use this resource."},
    {Message::RequestIntroduction, "Einweisung anfragen", "Request introduction"},
    {Message::RequestIntroductionAgain, "Erneut anfragen", "Ask again"},
    {Message::IntroducersLine, "Einweiser: {0}", "Introducers: {0}"},
    // {0}: "14:32"; a day like "3. Mai" when it was not today.
    {Message::IntroductionRequestedToday, "Angefragt heute um {0} Uhr", "Requested today at {0}"},
    {Message::IntroductionRequestedOn, "Angefragt am {0}", "Requested on {0}"},
    {Message::NoIntroducerAskTeam, "Für diese Ressource ist kein Einweiser eingetragen. Bitte wenden Sie sich an das Team.", "No introducer is registered for this resource. Please contact the team."},
    {Message::ToAllIntroducers, "An alle Einweiser", "To all introducers"},
    {Message::IntroductionMessage, "Nachricht", "Message"},
    // The same first message as on the web.
    {Message::IntroductionMessageDefault, "Hallo, ich hätte gern eine Einweisung für {0}. Wann passt es?", "Hi, I would like an introduction for {0}. When would you have time?"},
    {Message::SendIntroductionRequest, "Anfrage senden", "Send request"},
    {Message::SendingIntroductionRequest, "Anfrage wird gesendet", "Sending request"},
    {Message::IntroductionRequestSent, "Anfrage gesendet", "Request sent"},
    {Message::IntroductionRequestSentHint, "Die Einweiser wurden benachrichtigt.\nAntworten finden Sie in Attraccess\nunter \"Nachrichten\".", "The introducers have been notified.\nYou will find replies in Attraccess\nunder \"Messages\"."},
    {Message::IntroductionRequestNotSent, "Anfrage nicht gesendet", "Request not sent"},
    {Message::NoAnswerMessageKept, "Keine Antwort vom Server.\nIhre Nachricht ist noch da.", "No answer from the server.\nYour message is still here."},
    {Message::RequestFailedMessageKept, "Das hat nicht geklappt.\nIhre Nachricht ist noch da.", "That did not work.\nYour message is still here."},
    {Message::TooManyRequests, "Zu viele Anfragen", "Too many requests"},
    {Message::TryAgainInAMinute, "Bitte in etwa einer Minute\nerneut versuchen.", "Please try again\nin about a minute."},
    {Message::NoServerAnswer, "Keine Antwort vom Server.", "No answer from the server."},
    {Message::Retry, "Nochmal", "Try again"},
    {Message::Finished, "Fertig", "Done"},
    {Message::NoPermission, "Keine Berechtigung", "Not allowed"},
    {Message::ResourceNoLongerAvailable, "Sie haben hier keinen Zugriff auf diese Ressource mehr.", "You no longer have access to this resource here."},
    // Reading the documentation.
    {Message::Documentation, "Anleitung", "Documentation"},
    {Message::OnThePhone, "Aufs Handy", "On the phone"},
    {Message::DocumentationOnThePhone, "Anleitung auf dem Handy", "Documentation on your phone"},
    {Message::ScanWithPhoneCamera, "Code mit der Kamera des Handys scannen.", "Scan the code with your phone's camera."},
    {Message::LinkFromDocumentation, "Link aus der Anleitung", "Link from the documentation"},
    {Message::DocumentationContents, "Inhalt", "Contents"},
    {Message::DocumentationLoading, "Anleitung wird geladen", "Loading documentation"},
    {Message::DocumentationNotLoaded, "Anleitung nicht geladen", "Documentation not loaded"},
    {Message::DocumentationGone, "Die Anleitung ist hier nicht mehr verfügbar.", "The documentation is no longer available here."},
    {Message::DocumentationTooLong, "Die Anleitung geht weiter, ist aber zu lang für das Lesegerät.", "The documentation goes on, but it is too long for the reader."},
    {Message::ContinueOnThePhone, "Auf dem Handy weiterlesen", "Keep reading on the phone"},
    {Message::PictureLoading, "Bild wird geladen", "Loading picture"},
    {Message::PictureOf, "Bild: {0}", "Picture: {0}"},
    {Message::PictureWithoutDescription, "Bild", "Picture"},
    {Message::TapToSeeOnThePhone, "Antippen: auf dem Handy ansehen", "Tap to see it on your phone"},
    {Message::SignOutTapToKeepReading, "Abmeldung in {0} s. Zum Weiterlesen tippen.", "Signing out in {0} s. Tap to keep reading."},
    // Introducing somebody by card.
    {Message::GrantIntroduction, "Einweisung geben", "Give introduction"},
    {Message::GrantIntroductionHint, "Eine Person per Karte", "One person, by card"},
    {Message::TapCard, "Karte auflegen", "Tap the card"},
    {Message::CardOfIntroducedPerson, "Karte der Person, die Sie\neingewiesen haben", "The card of the person\nyou introduced"},
    {Message::PersonToIntroduce, "Einzuweisende Person", "Person to introduce"},
    {Message::IntroductionFor, "Einweisung für", "Introduction for"},
    {Message::OnlyResource, "Nur {0}", "Only {0}"},
    {Message::GroupNamed, "Gruppe {0}", "Group {0}"},
    {Message::ResourceCountInGroup, "{0} Ressourcen", "{0} resources"},
    {Message::OneResourceInGroup, "1 Ressource", "1 resource"},
    {Message::OtherCard, "Andere Karte", "Other card"},
    {Message::NextPerson, "Nächste Person", "Next person"},
    {Message::SavingIntroduction, "Einweisung wird gespeichert", "Saving introduction"},
    {Message::IntroductionSaved, "Eingewiesen", "Introduced"},
    {Message::PersonMayUseResource, "{0} darf jetzt {1} verwenden.", "{0} may now use {1}."},
    {Message::PersonMayUseGroup, "{0} darf jetzt alle Ressourcen der Gruppe {1} verwenden.", "{0} may now use all resources of the group {1}."},
    {Message::AlreadyIntroduced, "Bereits eingewiesen", "Already introduced"},
    {Message::PersonAlreadyIntroducedTo, "{0} ist für {1} schon eingewiesen.", "{0} is already introduced to {1}."},
    {Message::PersonAlreadyIntroducedToGroup, "{0} ist für die Gruppe {1} schon eingewiesen.", "{0} is already introduced to the group {1}."},
    {Message::CardUnknownTapAnother, "Diese Karte ist nicht bekannt.\nBitte eine andere Karte auflegen.", "This card is not known.\nPlease tap another card."},
    {Message::CardBlocked, "Diese Karte ist gesperrt.", "This card is blocked."},
    {Message::OwnCardTapped, "Das ist Ihre eigene Karte.\nBitte die Karte der anderen Person auflegen.", "This is your own card.\nPlease tap the other person's card."},
    {Message::CardNotSecureEnoughUseBrowser, "Diese Karte ist nicht sicher genug.\nBitte die Einweisung im Browser geben.", "This card is not secure enough.\nPlease give the introduction in the browser."},
    {Message::CardCheckExpired, "Bitte die Karte noch einmal auflegen.", "Please tap the card again."},
    {Message::IntroductionNotSaved, "Nicht gespeichert", "Not saved"},
    {Message::MayNotIntroduceTo, "Sie dürfen für {0} keine Einweisungen geben.", "You may not give introductions for {0}."},
    // A mass introduction started at the reader.
    {Message::MassIntroductionHint, "Mehrere nacheinander", "Several in a row"},
    {Message::MassIntroductionSubtitle, "Mehrere Personen nacheinander einweisen", "Introduce several people, one after the other"},
    {Message::MassIntroductionNote, "15 Minuten lang wird jede Person, die ihre Karte auflegt, sofort eingewiesen. Sie werden dabei abgemeldet.", "For 15 minutes, everyone who taps their card is introduced right away. You will be signed out."},
    {Message::StartMassIntroduction, "Starten", "Start"},
    {Message::StartingMassIntroduction, "Sammeleinweisung wird gestartet", "Starting mass introduction"},
    {Message::ReaderBusyTitle, "Lesegerät beschäftigt", "Reader is busy"},
    {Message::PleaseTryAgainShortly, "Bitte gleich noch einmal versuchen.", "Please try again in a moment."},
    {Message::MassIntroductionNotStarted, "Nicht gestartet", "Not started"},
    {Message::MassIntroductionNamed, "Sammeleinweisung {0}", "Mass introduction {0}"},
    {Message::ScanCodeAndEnterNumber, "Mit dem Handy: Code scannen und diese Zahl eingeben", "By phone: scan the code and enter this number"},
    {Message::ByCard, "Mit Karte:", "By card:"},
    {Message::EndMassIntroduction, "Beenden", "End"},
    {Message::EndingMassIntroduction, "Wird beendet", "Ending"},
    {Message::MassIntroductionEnded, "Sammeleinweisung beendet", "Mass introduction ended"},
    {Message::MassIntroductionTimeUp, "Zeit abgelaufen", "Time is up"},
    {Message::MassSummaryPeople, "{0} · {1} Personen", "{0} · {1} people"},
    {Message::MassSummaryOnePerson, "{0} · 1 Person", "{0} · 1 person"},
    // After the 15 minutes.
    {Message::MassSummaryIntroduced, "{0} · {1} Personen eingewiesen", "{0} · {1} people introduced"},
    {Message::MassSummaryOneIntroduced, "{0} · 1 Person eingewiesen", "{0} · 1 person introduced"},
    {Message::WasAlreadyIntroduced, "war schon eingewiesen", "already introduced"},
    {Message::AndMorePeople, "und {0} weitere", "and {0} more"},
    {Message::NobodyWasIntroduced, "Es wurde niemand eingewiesen.", "Nobody was introduced."},
    {Message::MassIntroductionRevoked, "{0} darf für {1} keine Einweisungen mehr geben.", "{0} may no longer give introductions for {1}."},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) +
                      sizeof(manageCatalog) / sizeof(Entry) +
                      sizeof(introductionsCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n
