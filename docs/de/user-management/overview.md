# Benutzerverwaltung

<!-- llms-description: Benutzerkonten finden, bearbeiten, deaktivieren und löschen, Passwörter setzen und was Sie bei Konten mit mehr Berechtigungen als Ihren ändern dürfen. -->

Hier helfen Sie Personen, die nicht hineinkommen, geben ihnen mehr Rechte oder sperren jemanden aus, der gegangen ist. Unter **Benutzer** in der Seitenleiste finden Sie alle, die ein Konto haben. Sie brauchen dafür die Berechtigung **Benutzer lesen**.

![Benutzerliste mit Namen, Rollen und Anmeldeart](../../_media/app/de/users-list.webp)

Suchen Sie nach dem Namen, oder zeigen Sie mit **Filter** nur Personen mit einer bestimmten Rolle, mit unbestätigter E-Mail-Adresse oder von einem bestimmten SSO-Anbieter. Ein Klick auf eine Zeile öffnet die Person.

## Die Seite eines Benutzers

![Seite eines Benutzers mit Profil, Sicherheit, Rollen und Kontozugang](../../_media/app/de/users-details.webp)

| Bereich                          | Was Sie dort tun                                                                                                                                                               | Berechtigung                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| **Profil**                       | Name, Benutzername und E-Mail-Adresse ändern. Eine neue Adresse muss bestätigt sein, bevor sich die Person wieder anmelden kann.                                               | **Benutzer bearbeiten**                                                            |
| **Sicherheit**                   | Ein neues Passwort festlegen. Die Person wird überall abgemeldet. Ein Konto nach zu vielen falschen Passwörtern [entsperren](settings/security.md#drosselung-und-kontosperre). | **Benutzer bearbeiten**                                                            |
| **Rollen & Berechtigungen**      | [Rollen geben oder entziehen](user-management/permissions.md#einem-benutzer-eine-rolle-geben)                                                                                  | **Benutzerrollen verwalten**                                                       |
| **Einweisungen**                 | Sehen, in welche Ressourcen und Gruppen die Person eingewiesen ist, [Einweisungen gewähren und widerrufen](resources/introductions.md#einweisungen-einer-person)               | **Ressourcen bearbeiten** zum Ansehen, **Ressourcen-Zugriff verwalten** zum Ändern |
| **Effektive Berechtigungen**     | Sehen, was die Person mit allen Rollen zusammen darf                                                                                                                           | **Benutzerrollen verwalten**                                                       |
| **Zwei-Faktor-Anmeldung**        | [Jemandem helfen, der die Authenticator-App verloren hat](user-management/two-factor-auth.md#wiederherstellung-durch-administratoren)                                          | **Zwei-Faktor-Anmeldung wiederherstellen**                                         |
| **SSO**                          | [Die Person von Single Sign-on trennen](user-management/sso-overview.md#eine-person-trennen)                                                                                   | **Benutzer bearbeiten**                                                            |
| **Kontozugang**                  | [Das Konto deaktivieren oder aktivieren](#benutzer-deaktivieren)                                                                                                               | **Benutzer bearbeiten**                                                            |
| **Benutzer löschen**             | [Das Konto löschen](#benutzer-löschen)                                                                                                                                         | **Benutzer löschen**                                                               |
| **RFID-Karten verwalten** (oben) | [Karten](attractap/rfid-cards.md) der Person ansehen, hinzufügen, sperren und entfernen                                                                                        | **RFID-Karten von Benutzern verwalten**                                            |

Namen von Personen mit Single Sign-on lassen sich hier nicht ändern: Sie kommen vom Anmeldedienst. Ihre eigene E-Mail-Adresse und Ihr Passwort ändern Sie auf Ihrer [Kontoseite](end-user/account.md).

## Benutzer deaktivieren

Deaktivieren Sie ein Konto, wenn jemand eine Zeit lang keinen Zugang haben soll. Dabei geht nichts verloren.

![Rückfrage vor dem Deaktivieren eines Benutzers](../../_media/app/de/users-disable.webp)

1. Öffnen Sie den Benutzer.
2. Klicken Sie unter **Kontozugang** auf **Benutzer deaktivieren** und bestätigen Sie.

Ab dann gilt:

- Die Person wird überall abgemeldet und kann sich nicht mehr anmelden, auch nicht mit Passkey oder Single Sign-on.
- Ihre Karten werden an den Readern abgelehnt.
- Ihre API-Tokens und verbundenen KI-Assistenten funktionieren nicht mehr.

**Benutzer aktivieren** auf derselben Seite macht alles rückgängig. Ein KI-Assistent muss eventuell neu verbunden werden.

## Benutzer löschen

> [!WARNING]
> Beim Löschen werden die persönlichen Daten endgültig entfernt. Das lässt sich nicht rückgängig machen.

1. Hat die Person eine RFID-Karte, [löschen Sie zuerst die Karte an einem Reader](attractap/rfid-cards.md#eine-karte-löschen).
2. Öffnen Sie den Benutzer.
3. Klicken Sie auf **Benutzer löschen** und bestätigen Sie.

Das geht nicht, solange die Person eine laufende Sitzung hat.

| Wird entfernt                                                              | Bleibt ohne den Namen der Person                                |
| -------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Name, E-Mail-Adresse, Passwort, Passkeys und Zwei-Faktor-Authentifizierung | Frühere Sitzungen, Abrechnungen und Formularantworten mit Fotos |
| RFID-Karten, API-Tokens und verbundene Programme                           | Einweisungen und ihr Verlauf                                    |
| Rollen, das Recht einzuweisen, Projektmitgliedschaften und Einladungen     | Nachrichten, Wartungen und eigene Projekte                      |
| Benachrichtigungen und ihre Einstellungen                                  |                                                                 |

Das [Audit-Protokoll](settings/audit-log.md) behält seine Einträge, zeigt die Person aber nur noch als Nummer, zum Beispiel **#13**. Nur Einträge, in denen ein Name erfasst wurde, behalten ihn.

> [!TIP]
> Eine Karte, die Sie nicht vorher an einem Reader gelöscht haben, lässt sich trotzdem für jemand anderen registrieren. Der alte Schlüssel bleibt aber darauf und belegt einen ihrer wenigen Plätze für Attraccess. Karten, die nur über ihre Nummer registriert sind (UID-only-Karten), tragen keinen Schlüssel.

## Benutzer mit mehr Berechtigungen als Sie

Sie können nur dann das Passwort festlegen, die E-Mail-Adresse ändern, jemanden entsperren, löschen oder [von SSO trennen](user-management/sso-overview.md#eine-person-trennen), wenn Sie alle Berechtigungen dieser Person selbst haben. Ein **Benutzer-Verwalter** kann also Mitgliedern helfen, aber keinem Administrator.

Ihr eigenes Konto können Sie hier weder deaktivieren noch löschen, ebenso wenig den letzten aktiven Administrator.

> [!TIP]
> Behalten Sie mindestens zwei Administratoren. Wer allein ist und das Passwort vergisst, kann nur **Passwort vergessen?** nutzen, und dafür muss der [E-Mail-Versand](setup/smtp-email.md) funktionieren. So kommt ein zweiter dazu: [Die Rolle Administrator](user-management/permissions.md#die-rolle-administrator).

## Sonderfälle beim Vergleich der Berechtigungen

- Auch Berechtigungen von [nicht geladenen Plugins](user-management/permissions.md#wenn-ein-plugin-deinstalliert-ist-oder-nicht-lädt) und alle Berechtigungen eines deaktivierten Benutzers zählen mit.
- Bei einem API-Token oder einem verbundenen KI-Assistenten zählen nur die Berechtigungen dieses Tokens.
- Die Rolle **Benutzer-Verwalter** enthält **Ressourcen lesen** nicht. Diese Berechtigung kommt normalerweise mit der Rolle **Benutzer**. Ohne sie kann ein Benutzer-Verwalter keine Mitglieder ändern.

## Siehe auch

- [Benutzer anlegen](user-management/creating-users.md)
- [Rollen und Berechtigungen](user-management/permissions.md)
- [Single Sign-on](user-management/sso-overview.md)
- [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md)
- [Audit-Protokoll](settings/audit-log.md): wer welches Konto geändert hat
