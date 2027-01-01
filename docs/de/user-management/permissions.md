# Rollen und Berechtigungen

<!-- llms-description: Wie Rollen Berechtigungen geben, die mitgelieferten Rollen, Rollen vergeben und selbst erstellen, alle Berechtigungen, Plugin-Berechtigungen und Rollen aus Single Sign-on. -->

Eine **Berechtigung** erlaubt genau eine Sache, zum Beispiel „Ressourcen bearbeiten“. Eine **Rolle** ist ein Bündel von Berechtigungen. Sie geben Personen immer Rollen, nie einzelne Berechtigungen.

```mermaid
flowchart LR
  accTitle: Vom Benutzer zur Berechtigung
  U["Benutzer"] -->|hat| R["Rollen"]
  R -->|enthalten| P["Berechtigungen"]
```

Wer mehrere Rollen hat, darf alles, was eine davon erlaubt. Änderungen gelten sofort.

## Einem Benutzer eine Rolle geben

![Rollen eines Benutzers mit einem Schalter pro Rolle](../../_media/app/de/users-assign-roles.webp)

1. Öffnen Sie **Benutzer** in der Seitenleiste und wählen Sie die Person.
2. Klicken Sie bei **Rollen** auf **Bearbeiten** (auf einem schmalen Bildschirm auf die Kachel **Rollen**) und schalten Sie Rollen ein oder aus. **Was diese Rollen erlauben** folgt den Schaltern, noch bevor Sie speichern.
3. Klicken Sie auf **Speichern**.

Sie brauchen die Berechtigung **Benutzerrollen verwalten** und können nur Rollen geben oder entziehen, deren Berechtigungen Sie alle selbst haben. Ihre eigenen Rollen können Sie nur ansehen: Ändern muss sie eine andere Person mit dieser Berechtigung.

## Mitgelieferte Rollen

Diese Rollen können Sie weder ändern noch löschen.

| Rolle                     | Für wen                                                                          | Schlüssel für den CSV-Import |
| ------------------------- | -------------------------------------------------------------------------------- | ---------------------------- |
| **Benutzer**              | Alle. Sieht Maschinen.                                                           | `user`                       |
| **Ressourcen-Verwalter**  | Betreut Maschinen: legt sie an, bearbeitet sie, gibt Zugriff und plant Wartungen | `resource-manager`           |
| **Benutzer-Verwalter**    | Betreut Konten und Rollen                                                        | `user-manager`               |
| **Abrechnungs-Verwalter** | Betreut Preise, Guthaben und Transaktionen und exportiert Berichte               | `billing-manager`            |
| **Systemadministrator**   | Betreut Einstellungen, Single Sign-on und Plugins                                | `system-admin`               |
| **Administrator**         | Darf alles, auch alles, was Plugins hinzufügen                                   | `administrator`              |

Auch ohne weitere Rollen können alle ihr eigenes Konto verwalten, Maschinen nutzen, in die sie [eingewiesen](resources/introductions.md) sind, und an Projekten teilnehmen. Welche Maschinen sie sehen, hängt von der [Sichtbarkeit der Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste) ab.

### Die Rolle Administrator

**Administrator** können Sie auf der Seite eines Benutzers weder geben noch entziehen. So machen Sie eine weitere Person zum Administrator:

- mit dem [CSV-Import](user-management/creating-users.md#viele-personen-aus-einer-csv-datei-einladen) und `administrator` in der Rollenspalte, für ein neues Konto
- mit einer [Rollenzuordnung](user-management/sso-overview.md#berechtigungszuordnung), für Personen mit Single Sign-on

## Eine eigene Rolle erstellen

Für die meisten Werkstätten reichen die Rollen oben. Erstellen Sie eine eigene, wenn jemand nur einen Teil einer Aufgabe übernehmen soll, zum Beispiel sich um die Wartung kümmern, aber keine Preise oder Flows ändern.

Sie brauchen die Berechtigung **Systemeinstellungen verwalten**.

![Dialog für eine neue Rolle mit Name, Beschreibung und Berechtigungen](../../_media/app/de/roles-create.webp)

1. Öffnen Sie **Einstellungen** > **Rollen**.
2. Klicken Sie auf **Rolle erstellen**.
3. Geben Sie einen Namen ein und wählen Sie die Berechtigungen. Berechtigungen, die Sie selbst nicht haben, sind gesperrt.
4. Klicken Sie auf **Erstellen**.

![Liste der Rollen mit ihren Berechtigungen und Benutzern](../../_media/app/de/roles-list.webp)

Die Liste zeigt, wie viele Personen jede Rolle haben. Wenn Sie eine verwendete **Rolle löschen**, haben Sie die Wahl: **Zuweisungen entfernen** nimmt sie diesen Personen weg, **Andere Rolle zuweisen** gibt ihnen stattdessen eine andere.

## Alle Berechtigungen

Der Schlüssel ist der technische Name. Sie brauchen ihn für die API und finden ihn im Audit-Protokoll.

### Ressourcen

| Berechtigung                        | Erlaubt                                                                                                                                                                                              | Schlüssel                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| **Ressourcen lesen**                | Maschinen sehen                                                                                                                                                                                      | `resources.read`               |
| **Ressourcen erstellen**            | Maschinen hinzufügen                                                                                                                                                                                 | `resources.create`             |
| **Ressourcen bearbeiten**           | Maschinen und Flows bearbeiten, [Geräte](devices/overview.md#wer-was-darf) hinzufügen und verwenden                                                                                                  | `resources.update`             |
| **Ressourcen löschen**              | Maschinen, Companion-PCs und iPads löschen                                                                                                                                                           | `resources.delete`             |
| **Ressourcen-Zugriff verwalten**    | [Einweisungen](resources/introductions.md) für alle Maschinen verwalten                                                                                                                              | `resources.access.manage`      |
| **Ressourcen-Wartung verwalten**    | Wartungen planen und Problemmeldungen bearbeiten                                                                                                                                                     | `resources.maintenance.manage` |
| **Ressourcen-Berichte exportieren** | Die [Statistik](resources/statistics.md) aller Mitglieder sehen und den [CSV-Export](resources/csv-export.md) nutzen. Zusammen mit **Abrechnung lesen** auch für Transaktionen, mit E-Mail-Adressen. | `resources.reports.export`     |

### Benutzer

| Berechtigung                               | Erlaubt                                                                                                                                                                                                         | Schlüssel                 |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| **Benutzer lesen**                         | Benutzerliste und Benutzerseiten ansehen                                                                                                                                                                        | `users.read`              |
| **Benutzer erstellen**                     | Personen einladen                                                                                                                                                                                               | `users.create`            |
| **Benutzer bearbeiten**                    | Konten bearbeiten, deaktivieren und entsperren. Passwort, E-Mail und Entsperren nur bei Personen mit [nicht mehr Berechtigungen als Sie](user-management/overview.md#benutzer-mit-mehr-berechtigungen-als-sie). | `users.update`            |
| **Benutzer löschen**                       | Konten löschen, mit derselben Grenze                                                                                                                                                                            | `users.delete`            |
| **Benutzerrollen verwalten**               | Rollen geben und entziehen                                                                                                                                                                                      | `users.roles.manage`      |
| **Manage API Tokens**                      | Eigene API-Tokens erstellen und widerrufen                                                                                                                                                                      | `users.api-tokens.manage` |
| **RFID-Karten von Benutzern verwalten**    | Die Karten aller Personen verwalten                                                                                                                                                                             | `users.rfid-cards.manage` |
| **Zwei-Faktor-Anmeldung wiederherstellen** | [Personen helfen](user-management/two-factor-auth.md#wiederherstellung-durch-administratoren), die ihre Authenticator-App verloren haben                                                                        | `users.two-factor.reset`  |

### System und Abrechnung

| Berechtigung                      | Erlaubt                                                                                                                                                         | Schlüssel                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **Systemeinstellungen verwalten** | Einstellungen ändern, auch Rollen, E-Mail und die Zwei-Faktor-Anforderung                                                                                       | `system.settings.manage` |
| **SSO verwalten**                 | [Single Sign-on](user-management/sso-overview.md) einrichten                                                                                                    | `system.sso.manage`      |
| **Plugins verwalten**             | [Plugins](plugins/overview.md) installieren und einrichten                                                                                                      | `system.plugins.manage`  |
| **Read audit log**                | Das [Audit-Protokoll](settings/audit-log.md) lesen, mit [Fotos von Menschen](settings/audit-log.md#nutzung-der-pin-an-pcs-und-ipads), falls iPads welche machen | `system.audit.read`      |
| **Abrechnung lesen**              | Preise, Guthaben und Transaktionen ansehen                                                                                                                      | `billing.read`           |
| **Abrechnung verwalten**          | Preise, Guthaben und Abrechnungseinstellungen ändern                                                                                                            | `billing.manage`         |

> [!NOTE]
> Wer eine Berechtigung außerhalb von „Ressourcen“ hat, zählt bei der [Zwei-Faktor-Anforderung](user-management/two-factor-auth.md#wer-2fa-verwenden-muss) als Admin. Das gilt auch für Berechtigungen von Plugins.

## Plugin-Berechtigungen

Manche Plugins bringen eigene Berechtigungen mit. Sie erscheinen beim Erstellen einer Rolle als eigene Gruppe.

| Plugin                                           | Berechtigungen                                                    | Erhält bei der ersten Installation                              |
| ------------------------------------------------ | ----------------------------------------------------------------- | --------------------------------------------------------------- |
| [3D-Drucker](plugins/printers/overview.md)       | **3D-Drucker verwalten**                                          | Ressourcen-Verwalter, Systemadministrator                       |
| [Matter & Thread](plugins/matter/permissions.md) | Matter-Geräte ansehen, einrichten, hinzufügen und direkt schalten | Ressourcen-Verwalter                                            |
| [RabbitMQ](plugins/rabbitmq/overview.md)         | Den Broker ansehen, den Broker verwalten                          | Systemadministrator (beide), Ressourcen-Verwalter (nur ansehen) |
| [Status Wall](plugins/status-wall/overview.md)   | **Statuswände verwalten**                                         | Ressourcen-Verwalter                                            |

**Administrator** hat immer alle. Ihre eigenen Rollen erhalten sie nie von selbst: Fügen Sie sie dort hinzu, wo Sie sie brauchen.

### Wenn ein Plugin deinstalliert ist oder nicht lädt

Seine Berechtigungen verschwinden aus den Listen und erlauben nichts mehr. Attraccess merkt sich, wer sie hatte. Ist das Plugin wieder da, gelten sie wieder.

## SSO-verwaltete Rollen

Rollen aus [Single Sign-on](user-management/sso-overview.md#berechtigungszuordnung) werden bei jeder Anmeldung aktualisiert. Auf der Seite des Benutzers sind sie gesperrt und mit dem Namen des Anbieters gekennzeichnet. Um eine zu entziehen, ändern Sie sie in Ihrem Anmeldedienst.

Rollen, die Sie von Hand geben, bleiben auch bei diesen Personen erhalten.

Wenn Sie [einen Anmeldedienst löschen](user-management/sso-overview.md#einen-dienst-löschen) oder [eine Person davon trennen](user-management/sso-overview.md#eine-person-trennen), entscheiden Sie, ob seine Rollen entfernt werden oder als manuelle Rollen bleiben. Übrig gebliebene Rollen früher gelöschter Dienste werden beim Upgrade zu manuellen Rollen.

## Siehe auch

- [Benutzerverwaltung](user-management/overview.md)
- [Einweisungen](resources/introductions.md): wer welche Maschine nutzen darf
- [Single Sign-on](user-management/sso-overview.md)
