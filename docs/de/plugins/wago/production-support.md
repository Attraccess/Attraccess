# WAGO: Produktivbetrieb und Kompatibilität

<!-- llms-description: Nennt die WAGO-CC100-Kompatibilität, Broker-Einstellungen, erzwungene Grenzen, Runbooks und was nicht zugesagt wird. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Diese Seite beschreibt, was unterstützt wird, was zu konfigurieren ist, welche Grenzen gelten und was nicht zugesagt
wird. Lesen Sie zuerst die [Sicherheitsgrenze](plugins/wago/safety-boundary.md); das
[Bedrohungsmodell](plugins/wago/threat-model.md) führt die Sicherheitslücken auf.

## Kompatibilität

| Element             | Wert                                                                                                                                                                                                                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Controller          | WAGO CC100 `751-9301`, `751-9401`, `751-9402` und `751-9403` ([Varianten](plugins/wago/cc100-commissioning.md#unterstützte-controller-varianten))                                                                                                                                                              |
| Firmware            | `04.09.01(31)` oder `04.10.06(32)` auf jeder Variante (BSP `2024.12.0` allein identifiziert sie nicht, siehe [FW31-Unterstützung](plugins/wago/fw31-support.md))                                                                                                                                               |
| Laufzeitversion     | `0.4.3` (`runtimeVersion` in `cc100-runtime/manifest.json`); der `751-9402` benötigt Laufzeit `0.4.0` oder neuer                                                                                                                                                                                               |
| Protokoll           | `1.0.0`, Hauptversion 1                                                                                                                                                                                                                                                                                        |
| Hardwareprofil      | `cc100-751-9301-fw31-digital-rtu-v1`, für alle vier unterstützten Varianten (ältere `digital-v1`-Releases sind rein digital)                                                                                                                                                                                   |
| Laufzeitfähigkeiten | `claim`, `claim-expiry-v1`, `heartbeat`, `configuration-v1`, `commands`, `state`, `measurement`, `fault`, `acknowledgement`, `credential-rotation-v1`, `front-panel-v1`, `runtime-update-gate-v1`, `bounded-messages-v1`, `channel-enabled-v1`, `measurement-on-change-v1`, `heartbeat-10s-v1`, `last-will-v1` |
| Attraccess-Host     | Plugin-SDK `attraccessVersion.min` `2.0.0-0` (`plugin.json`); keine Obergrenze deklariert                                                                                                                                                                                                                      |
| Broker              | RabbitMQ 4 mit dem MQTT-Plugin                                                                                                                                                                                                                                                                                 |

### Modbus-Profile

| Profil                                                                                                                                                          | Status                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WAGO 879-3020 (4PS) — Modbus RTU** (`wago-879-3020`)                                                                                                          | Nur lesende Messwerterfassung; vollständige lesbare Registerzuordnung; Verbindungseinstellungen unter [879-3020 über RS-485](plugins/wago/879-3020-modbus-rtu.md) |
| **WAGO 879-3000 — Modbus RTU** (`wago-879-3000`)                                                                                                                | Integriertes Legacy-Profil; nur lesende Messwerterfassung; bleibt ladbar                                                                                          |
| **WAGO 879-3000 — UNQUALIFIED / map unverified** (`wago-879-3000-unverified`) und **WAGO 879-1300 — UNQUALIFIED / map unverified** (`wago-879-1300-unverified`) | Legacy-Referenzen mit nicht verifizierter Registerzuordnung, im Editor entsprechend benannt; bleiben ladbar                                                       |

### Gemischte Versionen

Eine ältere Laufzeit funktioniert weiter mit einem neueren Server und umgekehrt. Eine Laufzeit ohne
`bounded-messages-v1` zeigt keine Drop-Zähler (die Diagnose weist darauf hin), sendet keine `omittedErrors` und unterliegt
nicht den neuen Nachrichtenobergrenzen. Konfigurationsgrenzen gelten, wenn eine neue Revision oder ein Rollback
veröffentlicht wird und wenn eine Laufzeit, die sie kennt, eine solche empfängt; eine bereits laufende Konfiguration wird
deswegen nie abgelehnt.

Eine verwaltete Laufzeit aktualisiert sich nach einem Server-Update automatisch. Die installierte arbeitet bis zur Umschaltung weiter; danach folgen die Ausgänge ihren Richtlinien bei Verbindungsverlust, bis die neue bestätigt ist. Eine nicht verwaltete Laufzeit (von Hand installiert oder vor den verwalteten Updates eingerichtet) wird erst aktualisiert, wenn jemand sie von Hand aktualisiert
([Runbook 5](plugins/wago/recovery-runbooks.md#_5-laufzeit-upgrade-und-rollback)).

## Broker-Einstellungen

- **Ein Konto pro Controller**, mit der Topic-Richtlinie, die der Registrierungsablauf anfordert (Veröffentlichen unter dem
  eigenen `controllers/<hardwareId>/#`; Abonnieren nur der eigenen Sollkonfiguration, der Befehle und der Zugangsdaten-Rotation).
- **QoS 1** für Veröffentlichen und Abonnieren des Controllers; die Standardwerte des in Attraccess konfigurierten
  MQTT-Servereintrags dürfen bei QoS 0 bleiben.
- **Maximale Nachrichtengröße: 2 MiB** (empfohlen). Die größte legitime Nachricht ist eine 1-MiB-Sollkonfiguration.
  Setzen Sie bei RabbitMQ 4 das MQTT-Paketgrößenlimit für authentifizierte Clients (zum Beispiel
  `mqtt.max_packet_size_authenticated = 2097152`; prüfen Sie den Schlüsselnamen anhand der Dokumentation Ihrer
  RabbitMQ-Version). Der Attraccess-Host begrenzt die MQTT-Nachrichtengröße selbst nicht, daher ist dieses Limit der
  einzige hostseitige Schutz vor einer einzelnen übergroßen Veröffentlichung.
- Lassen Sie Retained Messages aktiviert: Controller veröffentlichen Status und Berichte als Retained Messages, und der
  Server veröffentlicht die Sollkonfigurationen als Retained Messages.

## Von der Integration erzwungene Grenzen

| Grenze                                                    | Wert                             | Was darüber hinaus geschieht                                         |
| --------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------- |
| Nachrichten vom Controller zum Server                     | 64 KiB, 8 Verschachtelungsebenen | Vor dem Parsen ignoriert                                             |
| Befehle, Claims, Rotationsnachrichten an einen Controller | 64 KiB                           | Verworfen, gezählt, keine Antwort; der Absender läuft in ein Timeout |
| Sollkonfiguration an einen Controller                     | 1 MiB                            | Verworfen, gezählt, keine Antwort                                    |
| Gleichzeitig verarbeitete Nachrichten pro Abonnement      | 100, plus 100 wartende           | Weitere Nachrichten verworfen, gezählt, keine Antwort                |
| Ablehnungsbericht                                         | 50 Fehler, 64 KiB                | Gekürzt, mit der Anzahl ausgelassener Fehler                         |
| Bereitschaftsfehler in der Statusnachricht                | 8 KiB                            | Gekürzt, mit der Anzahl ausgelassener Fehler                         |
| Fehlertext                                                | 1 KiB                            | Gekürzt                                                              |
| Konfigurationsgröße                                       | 1 MiB (gesamte Sollnachricht)    | Beim Veröffentlichen, beim Rollback und auf dem Controller abgelehnt |
| Konfigurationsverschachtelung                             | 16 Ebenen                        | Abgelehnt                                                            |
| ID-Länge                                                  | 256 Zeichen, keine Steuerzeichen | Abgelehnt                                                            |
| Kanäle oder physische Punkte                              | je 2048, aktiviert oder nicht    | Abgelehnt                                                            |
| Aktivierte Kanäle                                         | 256                              | Abgelehnt                                                            |
| Statusbericht im ungünstigsten Fall                       | 64 KiB                           | Abgelehnt                                                            |

Ein verworfener Befehl erhält keine Antwort und läuft daher in ein Timeout wie ein Befehl an einen Offline-Controller. Die
Drop-Anzahl nach Grund (`oversized`, `overload`) wird in den Controller-Details und in der [Diagnose](plugins/wago/diagnostics.md)
angezeigt.

Die Laufzeit überspringt die Konfigurationsgrenzen nur, wenn eine eingehende Revision samt Hash ihrer gespeicherten
akzeptierten Konfiguration entspricht. Ein ersetzter oder zurückgesetzter Controller hat keine, daher wird eine
Retained-Revision, die vor diesen Grenzen veröffentlicht wurde und sie überschreitet, mit
`configuration_limit_exceeded` abgelehnt. Verkleinern Sie die Konfiguration und veröffentlichen Sie eine neue Revision
([Runbook 4](plugins/wago/recovery-runbooks.md#_4-einen-controller-ersetzen)).

Laufzeiten älter als `0.3.0` veröffentlichen Ablehnungsberichte beliebiger Größe. Der Server ignoriert jede
Controller-Nachricht über 64 KiB oder mit mehr als 8 Verschachtelungsebenen. Eine sehr große Ablehnung einer solchen
Laufzeit führt daher dazu, dass die Revision als veröffentlicht angezeigt wird, ohne dass eine Ablehnung erscheint.
Aktualisieren Sie zuerst die Laufzeit
([Runbook 5](plugins/wago/recovery-runbooks.md#_5-laufzeit-upgrade-und-rollback)).

Jedes auf der Seite **Ein- & Ausgänge** hinzugefügte integrierte 879-3020-Messgerät erzeugt 131 physische Punkte und 131
Kanäle, von denen 10 empfohlene Messwerte aktiviert sind ([Standard-Messwerte](plugins/wago/879-3020-modbus-rtu.md#standard-messwerte-und-weitere-aktivieren)).
Zehn solche Messgeräte an einem CC100 ergeben 1.310 Punkte und Kanäle, davon 100 aktiviert, und liegen damit innerhalb
beider Grenzen; eine Konfiguration mit allen 131 aktivierten Messwerten an zwei Messgeräten wird abgelehnt. Mehrere Messgeräte an einem
RS-485-Anschluss brauchen ein längeres Abfrageintervall als den Standard ([Buszeit](plugins/wago/879-3020-modbus-rtu.md#buszeit-für-zehn-messgeräte)). Deaktivierte
Kanäle erfordern eine Laufzeit, die `channel-enabled-v1` meldet; der Server veröffentlicht keine Konfiguration mit
deaktivierten Kanälen an eine ältere Laufzeit.

## Runbooks

[Wiederherstellungs-Runbooks](plugins/wago/recovery-runbooks.md): Wiederherstellung von Konfiguration und Laufzeit,
kompromittierte Zugangsdaten, Broker-Ausfall, Controller-Austausch, Laufzeit-Upgrade und Rollback, Disaster Recovery.
Die Inbetriebnahme ist destruktiv, und es gibt keine Sicherungskopie und keine Wiederherstellung der Workloads.

## Support-Grenzen

- Dies ist eine Beta-Integration. Es gibt **keine festen Reaktionszeiten, Verfügbarkeitsziele oder Wartungsfenster**.
- Unterstützt bedeutet: die unter Kompatibilität aufgeführte Kombination, installiert über den geführten
  Inbetriebnahme-Ablauf, mit Sicherheitsschaltkreisen, die unabhängig von Attraccess sind.
- Nicht unterstützt: andere CC100-Modelle oder Firmware, die manuelle Docker-Installation als Produktivpfad, die
  Bereitstellung ohne den geführten Ablauf, die Verwendung der Integration als Sicherheitsfunktion und die
  Wiederherstellung der vorherigen Workload eines Controllers.
- Nicht verfügbar: Abrechnung, Telemetrie-Verlauf und Arbitrierung.
