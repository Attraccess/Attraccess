# Berechtigungen

<!-- llms-description: Erklärt das rollenbasierte Berechtigungsmodell, Standardrollen, Berechtigungsschlüssel, Plugin-Berechtigungen, die Vergabe von Rollen und SSO-verwaltete Rollen. -->

Attraccess verwendet ein **rollenbasiertes Berechtigungsmodell (RBAC)**. Berechtigungen werden Benutzern nicht direkt zugewiesen: Benutzer erhalten **Rollen**, und jede Rolle gewährt eine Reihe feingranularer Berechtigungen.

## So funktioniert es

```
Benutzer → zugewiesene Rollen → Rollen enthalten Berechtigungen → Prüfungen fragen Berechtigungen ab
```

Die wirksamen Berechtigungen eines Benutzers sind die Vereinigung aller Berechtigungen seiner Rollen. Prüfungen fragen immer einzelne Berechtigungsschlüssel ab (z. B. `resources.update`), nie Rollennamen.

## Standardrollen

Diese systemverwalteten Rollen sind vorinstalliert und können nicht gelöscht werden:

| Rolle                     | Schlüssel          | Gewährte Berechtigungen                                                                                      |
| ------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------ |
| **Benutzer**              | `user`             | `resources.read`, standardmäßig jedem Benutzer zugewiesen                                                    |
| **Ressourcen-Verwalter**  | `resource-manager` | Ressourcen anlegen, ändern, löschen; Zugriff und Wartung verwalten                                           |
| **Benutzer-Verwalter**    | `user-manager`     | Benutzer lesen, anlegen, ändern, löschen; Rollenzuweisungen verwalten                                        |
| **Systemadministrator**   | `system-admin`     | Systemeinstellungen, SSO-Anbieter und Plugins verwalten                                                      |
| **Abrechnungs-Verwalter** | `billing-manager`  | Abrechnungskonfiguration und Transaktionen lesen und verwalten; Ressourcen-Berichte exportieren (CSV-Export) |
| **Administrator**         | `administrator`    | Alle Berechtigungen, einschließlich aller verfügbaren Plugin-Berechtigungen                                  |

## Berechtigungsschlüssel

| Kategorie | Schlüssel                      | Beschreibung                                                                                                                                                               |
| --------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| resources | `resources.read`               | Ressourcen anzeigen                                                                                                                                                        |
| resources | `resources.create`             | Ressourcen anlegen                                                                                                                                                         |
| resources | `resources.update`             | Ressourcen ändern, Flows bearbeiten, alle [Geräte](devices/overview.md#wer-was-darf) anlegen und verwenden                                                                 |
| resources | `resources.delete`             | Ressourcen löschen                                                                                                                                                         |
| resources | `resources.access.manage`      | Zugriff auf Ressourcen verwalten (Einweisungen)                                                                                                                            |
| resources | `resources.maintenance.manage` | Wartungen und Wartungsanfragen verwalten                                                                                                                                   |
| resources | `resources.reports.export`     | Berichte zu Sitzungen und Betriebsdauer exportieren                                                                                                                        |
| users     | `users.read`                   | Benutzer anzeigen                                                                                                                                                          |
| users     | `users.create`                 | Benutzer anlegen                                                                                                                                                           |
| users     | `users.update`                 | Benutzerkonten ändern. Passwort und E-Mail nur bei Benutzern mit [nicht mehr Berechtigungen als Sie](user-management/overview.md#benutzer-mit-mehr-berechtigungen-als-sie) |
| users     | `users.delete`                 | Benutzer mit [nicht mehr Berechtigungen als Sie](user-management/overview.md#benutzer-mit-mehr-berechtigungen-als-sie) löschen                                             |
| users     | `users.roles.manage`           | Rollen zuweisen und entziehen                                                                                                                                              |
| users     | `users.api-tokens.manage`      | Persönliche API-Tokens anlegen, anzeigen, ändern und widerrufen                                                                                                            |
| users     | `users.rfid-cards.manage`      | RFID-Karten beliebiger Benutzer anzeigen, registrieren, aktivieren, deaktivieren und löschen                                                                               |
| users     | `users.two-factor.reset`       | Zwei-Faktor-Anmeldung wiederherstellen: Admin-Wiederherstellungscodes ausstellen und solche Anfragen genehmigen                                                            |
| system    | `system.settings.manage`       | Systemkonfiguration ändern, einschließlich der Zwei-Faktor-Richtlinie                                                                                                      |
| system    | `system.audit.read`            | Audit-Log lesen                                                                                                                                                            |
| system    | `system.sso.manage`            | SSO-Anbieter konfigurieren                                                                                                                                                 |
| system    | `system.plugins.manage`        | Plugins installieren und konfigurieren                                                                                                                                     |
| billing   | `billing.read`                 | Abrechnungsdaten anzeigen                                                                                                                                                  |
| billing   | `billing.manage`               | Abrechnungskonfiguration und Transaktionen verwalten                                                                                                                       |

## Plugin-Berechtigungen

Plugins können eigene Berechtigungsschlüssel deklarieren, zum Beispiel `matter.devices.read` für das Matter-Plugin oder
`rabbitmq.broker.manage` für das RabbitMQ-Plugin. Sie erscheinen im Rollen-Editor und in der Auswahl für API-Tokens
in einer eigenen Gruppe pro Plugin, nach den Kernkategorien und in Ihrer Sprache beschriftet. Sie vergeben sie wie
Kernschlüssel über Rollen; SSO-Benutzer erhalten sie über ihre zugeordneten Rollen.

- **Administrator** hält immer jeden Plugin-Schlüssel.
- Bei der ersten Installation kann ein Plugin seine Schlüssel einigen Systemrollen geben (zum Beispiel
  **Ressourcen-Verwalter**). Das geschieht nur einmal: Entfernen Sie einen solchen Schlüssel später aus einer Rolle,
  bleibt er entfernt.
- Eigene Rollen erhalten Plugin-Schlüssel nie automatisch. Fügen Sie sie einer eigenen Rolle selbst hinzu.

Welche Schlüssel ein Plugin deklariert und was sie erlauben, steht in der Dokumentation des Plugins, zum Beispiel
[Matter-Berechtigungen](plugins/matter/permissions.md).

### Wenn ein Plugin deinstalliert ist oder nicht lädt

Wird ein Plugin deinstalliert, unter Quarantäne gestellt oder schlägt sein Laden fehl, oder entfernt eine neuere
Version einen Schlüssel, sind seine Schlüssel **nicht verfügbar**: Sie sind im Rollen-Editor und in der Auswahl für
API-Tokens ausgeblendet und gewähren nichts. Rollen und API-Tokens behalten ihre Zuweisungen, und das Bearbeiten
einer Rolle oder eines Tokens entfernt die ausgeblendeten nicht. Lädt das Plugin wieder, kommen seine Schlüssel mit
allen Zuweisungen zurück. Auch das Löschen der Daten eines Plugins (beim Entfernen oder später unter **Daten entfernter Plugins**) löscht seine
Berechtigungen und Zuweisungen nicht.

### Zwei-Faktor-Authentifizierung

Jeder Schlüssel außerhalb von `resources.*` macht seinen Inhaber für die Zwei-Faktor-Authentifizierung zu einem
**privilegierten** Benutzer. Plugin-Schlüssel sind keine Ausnahme: Gilt Ihre Zwei-Faktor-Richtlinie für privilegierte
Benutzer, muss ein Benutzer, der einen Plugin-Schlüssel erhält (zum Beispiel ein Ressourcen-Verwalter mit
Matter-Schlüsseln), die Zwei-Faktor-Authentifizierung einrichten.

## Rollen zuweisen

1. Öffnen Sie **Benutzer** in der Seitenleiste
2. Wählen Sie einen Benutzer aus
3. Weisen Sie im Bereich **Rollen & Berechtigungen** Rollen zu oder entziehen Sie sie und klicken Sie auf **Speichern**
4. Änderungen wirken sofort

Die Rollen **Administrator** und **Benutzer** erscheinen als gesperrte Zeilen, wenn der Benutzer sie hat. Sie dienen der Information und lassen sich auf dieser Seite nicht ändern. Jede Rolle trägt ein Kennzeichen **System** oder **Eigene**. Der Bereich **Effektive Berechtigungen** darunter ergibt sich aus den Rollen des Benutzers und ist schreibgeschützt: Um die Berechtigungen zu ändern, passen Sie die Rollen an.

> Benutzer mit der Berechtigung `users.roles.manage` können nur Rollen zuweisen, deren Berechtigungen sie selbst alle halten („nur vergeben, was man selbst hat“).

## SSO-verwaltete Rollen

Wenn ein Benutzer über [SSO](user-management/sso-overview.md) angemeldet ist und der SSO-Anbieter [Berechtigungszuordnungen](user-management/sso-oidc.md) konfiguriert hat, werden Rollen bei jeder Anmeldung vom SSO-Anbieter synchronisiert.

Nur Rollen, die der Benutzer tatsächlich per SSO erhalten hat, sind gesperrt. Sie tragen ein Anbieter-Kennzeichen, zusätzlich erscheint der Hinweis „Durch SSO verwaltet“. Um eine solche Rolle zu entfernen, ändern Sie sie beim SSO-Anbieter. Wurde die Rolle zusätzlich manuell vergeben, bleibt sie danach bestehen und ihre Zeile wird hier bearbeitbar; entziehen Sie sie dann auf dieser Seite. Alle anderen Rollen bleiben auch bei SSO-Benutzern bearbeitbar: Eine zugeordnete Rolle kann weiterhin manuell vergeben werden, und diese Vergabe bleibt bei SSO-Anmeldungen erhalten.

## Was alle Benutzer können

Ohne erweiterte Rolle kann jeder angemeldete Benutzer:

- Sich anmelden und sein Konto verwalten
- Ressourcen anzeigen, für die er eingewiesen ist (`resources.read`)
- Eigene Nutzungssitzungen starten und beenden
- An Projekten teilnehmen, zu denen er eingeladen wurde

## RFID-Karten anderer Benutzer verwalten

Die Berechtigung `users.rfid-cards.manage` erlaubt das Anzeigen, Registrieren, Aktivieren, Deaktivieren und Löschen von RFID-Karten für beliebige Benutzer. Die Rolle **Administrator** enthält diese Berechtigung automatisch; sie kann auch über eine eigene Rolle vergeben werden.

Öffnen Sie einen Benutzer und klicken Sie auf **RFID-Karten verwalten**. Für den Zugriff auf die Benutzerdetails benötigen Sie zusätzlich `users.read`.

## Zwei-Faktor-Anmeldung wiederherstellen

Die Berechtigung `users.two-factor.reset` (**Zwei-Faktor-Anmeldung wiederherstellen**) erlaubt einem Administrator, einem Benutzer, der seine Authenticator-App verloren hat, einen einmaligen Wiederherstellungscode auszustellen sowie solche Anfragen anderer Administratoren zu genehmigen oder abzulehnen. Die Rolle **Administrator** enthält sie automatisch; sie kann auch über eine eigene Rolle vergeben werden. Öffnen Sie einen Benutzer und klicken Sie auf **Zwei-Faktor-Anmeldung wiederherstellen**. Für die Benutzerdetails benötigen Sie zusätzlich `users.read`. Inhaber der Berechtigung erhalten **Kontosicherheit**-Benachrichtigungen über Wiederherstellungen. Ablauf, Regeln und Freigabeschritt stehen unter [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md#wiederherstellung-durch-administratoren).

## Siehe auch

- [Benutzerverwaltung](user-management/overview.md)
- [SSO Überblick](user-management/sso-overview.md)
- [Einweisungen](resources/introductions.md) – Ressourcenbezogene Berechtigungen
