# Teamverwaltung

<!-- llms-description: Personen zu einem Projekt einladen, eine Einladung annehmen oder ablehnen und Mitglieder entfernen. -->

Laden Sie andere ein, damit alle das Projekt sehen und ihre Sitzungen damit verknüpfen können. Das Team verwaltet nur der Besitzer des Projekts.

```mermaid
sequenceDiagram
  accTitle: Von der Einladung zum Mitglied
  participant B as Besitzer
  participant A as Attraccess
  participant P as Eingeladene Person
  B->>A: Sendet eine Einladung
  A->>P: Benachrichtigung und E-Mail
  P->>A: Nimmt auf der Seite Projekte an
  A->>P: Sieht das Projekt
```

## Mitglieder einladen

1. Öffnen Sie Ihr Projekt und klicken Sie auf **Mitglieder**.
2. Klicken Sie auf **Mitglied einladen**.
3. Suchen Sie die Person unter **Benutzer**. Sie braucht ein Konto in Attraccess.
4. Klicken Sie auf **Einladung senden**.

![Der Dialog Mitglied einladen mit den Feldern Benutzer und Rolle](../../_media/app/de/projects-invite.webp)

Bis die Person antwortet, steht die Einladung unter **Ausstehende Einladungen**. Sie können sie **Erneut senden** oder die **Einladung zurückziehen**.

![Die Teamseite eines Projekts mit einer ausstehenden Einladung und den Mitgliedern](../../_media/app/de/projects-team.webp)

> [!NOTE]
> Wenn keine E-Mails ankommen, prüfen Sie die [E-Mail-Einstellungen](setup/smtp-email.md). Die Einladung funktioniert auch ohne die E-Mail. Sie können 20 Einladungen pro Stunde senden, und eine Person kann 5 pro Stunde erhalten.

## Einladung annehmen

1. Öffnen Sie **Projekte** in der Seitenleiste.
2. Klicken Sie unter **Projekteinladungen** auf **Annehmen** oder **Ablehnen**.

![Die Seite Projekte mit einer Einladung und den Schaltflächen Annehmen und Ablehnen](../../_media/app/de/projects-invitation.webp)

## Was Mitglieder können

Jedes Mitglied hat die Rolle **Betrachter**: Es sieht das Projekt, seine Zahlen und Sitzungen und kann eigene Sitzungen damit verknüpfen. Ändern, archivieren, löschen und das Team verwalten kann nur der Besitzer.

## Mitglieder entfernen

1. Öffnen Sie das Projekt und klicken Sie auf **Mitglieder**.
2. Klicken Sie neben der Person auf **Entfernen** und bestätigen Sie.

Die Person sieht das Projekt nicht mehr. Ihre Sitzungen bleiben darin.

## Siehe auch

- [Projekte](projects/overview.md)
- [Projekte erstellen](projects/creating-projects.md)
