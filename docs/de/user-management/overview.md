# Benutzerverwaltung

<!-- llms-description: Überblick über die Benutzerverwaltung: Konten anlegen, Berechtigungen vergeben und Anmeldemethoden als Administrator konfigurieren. -->

Die Benutzerverwaltung ermöglicht es Administratoren, Benutzerkonten zu erstellen, Berechtigungen zu vergeben und Anmeldemethoden zu konfigurieren.

## Zugriff

Navigieren Sie zu **Benutzer** in der Seitenleiste. Sie benötigen die Berechtigung **Benutzer verwalten**.

<!-- TODO: Screenshot der Benutzerliste einfügen -->

## Funktionen

### Benutzerliste

Die Benutzerliste zeigt alle registrierten Benutzer mit:

- Name (Vor- und Nachname, ersatzweise der Benutzername) mit dem Benutzernamen darunter sowie E-Mail
- Anmeldemethode (Passwort oder SSO-Anbieter)
- Systemberechtigungen

Die Liste kann durchsucht und seitenweise durchblättert werden.

### Benutzerdetails

Klicken Sie auf einen Benutzer, um seine Details zu sehen und zu bearbeiten:

- Kontoinformationen (Benutzername, optionaler Vor- und Nachname, E-Mail). Administratoren mit der Berechtigung **Benutzer bearbeiten** können den Namen ändern; er wird in ganz Attraccess statt des Benutzernamens angezeigt, ohne Namen dient der Benutzername als Ersatz. Namen von Benutzern, die sich per SSO anmelden, sind schreibgeschützt, weil der Identity Provider sie verwaltet.
- Anmeldemethoden (lokales Passwort, SSO-Verknüpfungen)
- Systemberechtigungen
- Verknüpfte RFID-Karten

### Benutzer deaktivieren

Wer die Berechtigung **Benutzer bearbeiten** hat, etwa ein **Benutzer-Verwalter**, kann einen anderen Benutzer auf dessen Seite unter **Kontozugang** deaktivieren. Das gilt auch für Administratoren, solange ein anderer aktiver Administrator bleibt. Ein deaktivierter Benutzer ist auf seiner Seite und in der Benutzerliste als **Deaktiviert** gekennzeichnet.

Solange ein Benutzer deaktiviert ist:

- Er kann sich weder mit Passwort noch mit Passkey oder SSO anmelden. Die Anmeldeseite zeigt „Konto deaktiviert“, aber nur nach korrekten Anmeldedaten; ein falsches Passwort erhält die übliche Fehlermeldung.
- Seine Sitzungen enden: Das Deaktivieren meldet ihn überall ab, und eine noch geöffnete App oder ein Browser kehrt bei der nächsten Anfrage zur Anmeldeseite zurück.
- Seine persönlichen API-Tokens und sein MCP-Zugang werden abgelehnt. Die Tokens bleiben erhalten und funktionieren wieder, sobald der Benutzer aktiviert ist. Ein MCP-Client, der seinen Zugang während der Deaktivierung erneuern wollte, muss neu verbunden werden.
- Seine RFID-Karten werden an Attractap-Lesern wie eine inaktive Karte abgelehnt. Die Karten bleiben verknüpft.

Das Deaktivieren muss bestätigt werden. Mit **Benutzer aktivieren** auf derselben Seite wird der Benutzer wieder aktiviert; er meldet sich danach neu an. Sie können Ihr eigenes Konto nicht deaktivieren, und auch nicht den letzten aktiven Administrator. Deaktivierte Administratoren zählen nicht als Administratoren: Der letzte aktive Administrator kann auch nicht gelöscht werden oder die Administratorrolle verlieren.

Jede Änderung wird im Audit-Log als **Benutzer deaktiviert** oder **Benutzer aktiviert** festgehalten.

### Benutzer mit mehr Berechtigungen als Sie

Sie können das Passwort eines Benutzers setzen, seine E-Mail-Adresse ändern oder ihn löschen, wenn Sie jede [Berechtigung](user-management/permissions.md) haben, die dieser Benutzer hat. Gleiche Berechtigungen genügen. Ein **Benutzer-Verwalter** kann also gewöhnlichen Benutzern helfen, aber keinem Administrator. Dabei zählen auch:

- Berechtigungen von [Plugins, die gerade nicht geladen sind](user-management/permissions.md#wenn-ein-plugin-deinstalliert-ist-oder-nicht-lädt), und alle Berechtigungen eines deaktivierten Benutzers.
- Bei einem API-Token oder MCP-Zugang nur die Berechtigungen, die er selbst umfasst. Ein Token nur mit `users.update` kann keinen Benutzer zurücksetzen, der `resources.read` hat.
- Die mitgelieferte Rolle **Benutzer-Verwalter** enthält `resources.read` nicht. Benutzer-Verwalter haben es normalerweise über die Standardrolle **Benutzer**; ohne sie können sie Konten mit dieser Berechtigung nicht ändern.

Ihr eigenes Passwort und Ihre eigene E-Mail-Adresse ändern Sie auf Ihrer [Kontoseite](end-user/account.md), nicht auf Ihrer Benutzerseite.

> [!TIP]
> Behalten Sie mindestens zwei Administratoren oder stellen Sie sicher, dass der E-Mail-Versand funktioniert. Ein einziger Administrator, der sein Passwort vergisst, kann nur **Passwort vergessen** nutzen; ein Benutzer-Verwalter kann es nicht zurücksetzen.

### Anmeldemethoden

Jeder Benutzer kann mehrere Anmeldemethoden haben:

| Methode              | Beschreibung                             |
| -------------------- | ---------------------------------------- |
| **Lokales Passwort** | Benutzername/E-Mail und Passwort         |
| **SSO (OIDC)**       | Anmeldung über einen OIDC-Anbieter       |
| **SSO (SAML)**       | Anmeldung über einen SAML-Anbieter       |
| **TOTP**             | Zwei-Faktor-Authentifizierung als Zusatz |

## Nächste Schritte

- [Benutzer anlegen](user-management/creating-users.md)
- [Berechtigungen](user-management/permissions.md)
- [SSO einrichten](user-management/sso-overview.md)
- [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md)
