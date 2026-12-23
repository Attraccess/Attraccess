# Matter

<!-- llms-description: Was Matter ist, wie Attraccess damit Steckdosen, Lampen, Schlösser und Sensoren steuert, was Sie brauchen, und die ersten Schritte. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Matter ist eine gemeinsame Sprache für smarte Geräte. Steckdosen, Lampen, Schlösser oder Sensoren mit dem Matter-Logo funktionieren mit Attraccess, egal von welcher Marke. Damit schalten Sie Maschinen, messen ihren Verbrauch, öffnen Türen und sehen Messwerte.

```mermaid
flowchart LR
  accTitle: Wie Attraccess Matter-Geräte erreicht
  app[Attraccess] <--> sidecar[Matter-Sidecar: der Dolmetscher]
  sidecar <--> plug[Steckdose]
  sidecar <--> lock[Türschloss]
  sidecar <--> sensor[Sensor]
```

Der **Sidecar** ist ein kleines Programm, das neben Attraccess läuft. Er übersetzt zwischen Attraccess und den Geräten und muss deshalb im selben Netzwerk sein wie sie.

![Eine Steckdose mit Zustand, Leistung und Energie und den Tasten zum Testen](../../../_media/app/de/matter-device.webp)

## Was Sie brauchen

- Attraccess 2.1 oder neuer mit dem Plugin **Matter**. Es braucht keine bezahlte Lizenz.
- Den **Sidecar**. In der üblichen Installation mit Docker Compose ist er schon enthalten (siehe [Betriebsanleitung](plugins/matter/operator.md)).
- Geräte mit Matter-Logo, die **WLAN oder ein Netzwerkkabel** nutzen. Geräte, die nur **Thread** können, lassen sich noch nicht hinzufügen.
- Für neue WLAN-Geräte: Chrome oder Edge auf einem Computer oder Android-Handy in der Nähe des Geräts, oder einen Attractap-Reader in der Nähe.

## Erste Schritte

1. Installieren Sie das Plugin und [starten Sie neu](plugins/installing-plugins.md#neustart-zum-Übernehmen-von-Änderungen).
2. Prüfen Sie unter **Einstellungen → Matter → Infrastruktur**, dass der Sidecar **Verbunden** ist.
3. [Richten Sie Matter](plugins/matter/admin-ui.md#matter-einrichten) einmal ein.
4. [Fügen Sie ein Gerät hinzu](plugins/matter/commissioning.md).
5. [Verwenden Sie es in einem Flow](plugins/matter/flow-node.md), zum Beispiel um eine Maschine einzuschalten, wenn jemand sie startet.

> [!WARNING]
> Matter-Geräte sind für den Komfort, **keine Sicherheitsfunktion**. Verlassen Sie sich nie darauf, um Menschen oder Maschinen zu schützen.

> [!WARNING]
> Löschen Sie die **Daten** des Plugins, müssen alle Geräte zurückgesetzt und neu hinzugefügt werden. Entfernen oder aktualisieren Sie nur das Plugin, bleiben sie erhalten. Erstellen Sie vorher ein [Backup](plugins/matter/backup-restore.md).

## Matter-Begriffe einfach erklärt

| Begriff              | Bedeutung                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fabric**           | Das private Vertrauensnetz zwischen Attraccess und Ihren Geräten. Jede App hat ihr eigenes, und ein Gerät kann zu mehreren gehören.                        |
| **Sidecar**          | Das Programm, das für Attraccess Matter spricht.                                                                                                           |
| **Einrichtungscode** | Der QR-Code oder die 11- oder 21-stellige Nummer auf dem Gerät oder der Verpackung. Er beweist, dass das Gerät Ihnen gehört. Attraccess speichert ihn nie. |
| **Freigabecode**     | Ein Code aus einer anderen App, etwa Apple Home, die das Gerät schon steuert. Er gilt einige Minuten.                                                      |
| **Teil**             | Ein Gerät kann mehrere Teile haben, die einzeln arbeiten, etwa die zwei Dosen einer Steckdosenleiste.                                                      |
| **Attestierung**     | Die Prüfung, ob ein Gerät echt und zertifiziert ist.                                                                                                       |

In der App erklärt das **?** neben einem Begriff mehr.

## Alle Seiten

| Ich möchte …                                            | Seite                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------- |
| ein Gerät hinzufügen, teilen oder entfernen             | [Hinzufügen, Teilen und Entfernen](plugins/matter/commissioning.md) |
| mich auf Geräteseite und in Einstellungen zurechtfinden | [Geräte und Einstellungen](plugins/matter/admin-ui.md)              |
| wissen, was eine Geräteart kann                         | [Was Matter-Geräte können](plugins/matter/profiles.md)              |
| automatisch schalten, messen und reagieren              | [Geräte in Flows](plugins/matter/flow-node.md)                      |
| Türen öffnen                                            | [Türschlösser](plugins/matter/door-locks.md)                        |
| vor leeren Batterien, Rauch oder Wasser gewarnt werden  | [Batterien und Alarme](plugins/matter/batteries.md)                 |
| festlegen, wer was darf                                 | [Berechtigungen](plugins/matter/permissions.md)                     |
| alles sichern oder auf einen neuen Server umziehen      | [Backup und Wiederherstellung](plugins/matter/backup-restore.md)    |
| den Sidecar betreiben                                   | [Betriebsanleitung](plugins/matter/operator.md)                     |

Für Entwickler: [Architektur](plugins/matter/architecture.md) und [Datenmodell und Verlauf](plugins/matter/data-model.md).
