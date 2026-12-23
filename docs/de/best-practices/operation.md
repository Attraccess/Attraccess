# Zuverlässig betreiben

<!-- llms-description: Unser Rat für den Alltag: ein Plan für Ausfälle, Backups, Updates, Rollen, Personen, die gehen, und was Sie jeden Monat und jedes Jahr prüfen sollten. -->

Man gewöhnt sich schnell an Attraccess, und dann hängt eine ganze Werkstatt daran. Mit ein paar Gewohnheiten schließt eine kleine Störung nicht gleich den Betrieb.

## Ein Plan für den Ausfall

Fallen Server oder Netzwerk aus, kann niemand mehr über Attraccess eine Maschine starten oder eine Tür öffnen. Sitzungen, die schon laufen, gehen weiter.

- **Türen:** Behalten Sie einen normalen Schlüssel, und sorgen Sie dafür, dass zwei Personen wissen, wo er ist.
- **Maschinen:** Legen Sie fest, wer eine Maschine von Hand überbrücken darf, und schreiben Sie auf, wie es geht. Das müssen nicht alle wissen.
- **Wen anrufen:** Hängen Sie einen Zettel mit Name und Telefonnummer neben die Tür.

## Backups

- Lassen Sie das [Backup](installation/backup-restore.md) jede Nacht von selbst laufen, und kopieren Sie es in ein anderes Gebäude oder einen Cloud-Speicher.
- Sichern Sie den Speicherordner mit. Er enthält das [Hauptgeheimnis](settings/security.md#hauptgeheimnis): Ohne es sind alle Karten, Reader und Gerätepasswörter im Backup verloren.
- **Stellen Sie es einmal wieder her**, auf einem Ersatzcomputer. Ein Backup, das niemand ausprobiert hat, ist nur eine Hoffnung.

## Updates

| Rat                                                                       | Denn                                                                                        |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Alle paar Wochen aktualisieren, nicht einmal im Jahr                      | Kleine Schritte gehen seltener schief, und Sicherheitslücken werden rechtzeitig geschlossen |
| Erst die [Hinweise](installation/updating.md) lesen und ein Backup machen | Ohne Backup gibt es kein Zurück                                                             |
| Eine ruhige Zeit wählen                                                   | Attraccess ist kurz weg, und Reader starten eventuell neu, um sich zu aktualisieren         |
| Danach **eine** Maschine starten und stoppen und **eine** Tür öffnen      | So bemerken Sie ein Problem vor Ihren Mitgliedern                                           |

[Automatische Updates von Plugins](plugins/installing-plugins.md#automatische-updates) sind mit **Nur Patches** eine gute Idee: Sie bekommen Fehlerbehebungen ohne Überraschungen. Der Nachteil ist ein Neustart, den Sie nicht sehen. Wählen Sie also eine Nacht, in der niemand arbeitet.

## Personen und Rechte

- Geben Sie allen die [Rolle](user-management/permissions.md#mitgelieferte-rollen) mit den **wenigsten** Rechten, die ausreicht. Wer Maschinen betreut, ist **Ressourcen-Verwalter**, nicht Administrator.
- **Ressourcen bearbeiten** ist mächtiger, als es klingt: Wer diese Berechtigung hat, kann jedes Gerät schalten und jede Tür öffnen, die Attraccess steuert.
- Keine gemeinsamen Konten. Sonst weiß später niemand, wer es war, und Sie können den Zugang nicht einer einzelnen Person entziehen.
- Jemand geht: [Deaktivieren Sie das Konto](user-management/overview.md#benutzer-deaktivieren). Auch bei Single Sign-on: Die Person kann sich zwar nicht mehr anmelden, aber **ihre Karte funktioniert weiter**, bis Sie das Konto in Attraccess deaktivieren.

## Brauche ich eine Überwachung?

Meistens nicht. Attraccess meldet sich mit [Systemwarnungen](settings/system-alerts.md) von selbst, wenn E-Mails oder MQTT ausfallen. [Prometheus und Grafana](monitoring/overview.md) lohnen sich, wenn Sie viele Reader betreiben oder schon ein IT-Team haben, das damit arbeitet. Sonst haben Sie zwei weitere Programme zu pflegen.

## Was Sie wann prüfen

| Wann                  | Was                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Jeden Monat**       | Hat das letzte Backup geklappt? Gibt es ein Update? Sind alle [Reader](attractap/overview.md) online?                                 |
| **Jedes Vierteljahr** | Wer hat Adminrechte, und sind sie noch nötig? Welche Konten gehören Personen, die gegangen sind?                                      |
| **Jedes Jahr**        | Ein Backup probeweise wiederherstellen. Den Plan für den Ausfall durchgehen. Welche Einstellungen und Formulare braucht niemand mehr? |

## Siehe auch

- [Wie viel Sicherheit brauche ich?](best-practices/security.md)
- [Audit-Protokoll](settings/audit-log.md): wer was geändert hat
