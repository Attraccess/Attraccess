# Matter: Backup und Wiederherstellung

<!-- llms-description: Ihr normales Attraccess-Backup enthält Matter schon. Welchen Schlüssel Sie zum Wiederherstellen brauchen und was nach einem älteren Backup mit den Geräten zu tun ist. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Für Matter brauchen Sie kein eigenes Backup. Alles liegt in der Datenbank von Attraccess, Ihr normales [Attraccess-Backup](installation/backup-restore.md) enthält es also schon. Der Sidecar speichert nichts.

```mermaid
flowchart LR
  accTitle: Was Sie brauchen, um Matter wiederherzustellen
  db[Backup der Datenbank] --> restored[Alle Geräte sind wieder da]
  key[Dasselbe AUTH_SESSION_SECRET] --> restored
```

> [!WARNING]
> **Ein Backup funktioniert nur zusammen mit seinem `AUTH_SESSION_SECRET`.** Verlieren oder ändern Sie diesen Schlüssel, müssen alle Geräte zurückgesetzt und neu hinzugefügt werden. Bewahren Sie ihn an einem sicheren Ort außerhalb des Servers auf, zum Beispiel zusammen mit Ihrer `.env`-Datei.

## Wiederherstellen

1. [Stellen Sie die Datenbank wieder her](installation/backup-restore.md), mit demselben `AUTH_SESSION_SECRET`.
2. Starten Sie Attraccess und den Sidecar. Der Sidecar darf neu und leer sein.
3. Öffnen Sie **Einstellungen → Matter → Systemzustand** und prüfen Sie, dass alles **In Ordnung** ist.
4. Prüfen Sie Ihre Geräte unter **Geräte → Alle Geräte**.

> [!WARNING]
> Betreiben Sie eine wiederhergestellte Kopie nie neben dem Original mit denselben Geräten. Beide würden glauben, dass sie die Geräte steuern.

## Wenn das Backup älter ist

| Was nach dem Backup geschah     | Was jetzt zu tun ist                                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Sie haben ein Gerät hinzugefügt | Es fehlt. Setzen Sie es auf Werkseinstellungen zurück und [fügen Sie es neu hinzu](plugins/matter/commissioning.md). |
| Sie haben ein Gerät entfernt    | Es steht wieder in der Liste. [Entfernen Sie es](plugins/matter/commissioning.md#ein-gerät-entfernen) noch einmal.   |
| Ein Gerät wurde benutzt         | Der Verlauf seit dem Backup ist weg. Das Gerät funktioniert weiter.                                                  |

## Auf einen neuen Server umziehen

1. Stellen Sie die Datenbank auf dem neuen Server wieder her, mit demselben `AUTH_SESSION_SECRET`.
2. Betreiben Sie einen [Sidecar](plugins/matter/operator.md) im selben Netzwerk wie die Geräte.
3. Haben sich seine Adresse oder sein Token geändert, tragen Sie die neuen unter **Einstellungen → Matter → Infrastruktur** ein.

Backup-Dateien, die das Matter-Plugin früher selbst mit einem Wiederherstellungsschlüssel erstellt hat, lassen sich nicht mehr verwenden. Siehe [Update von einem früheren Matter-Release](plugins/matter/operator.md#update-von-einem-früheren-matter-release).
