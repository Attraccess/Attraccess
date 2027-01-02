# WAGO-Diagnose

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Den Laufzeit- und Update-Status eines Controllers zeigt die Karte **Controller** im Tab **Einstellungen** seiner Geräteseite. Die Ansicht fragt alle fünf Sekunden ab. Der Tab **Konfiguration · WAGO** ist die Frontplatte. Die Controller-Liste fragt die Konnektivität über den dauerhaften Heartbeat weiterhin unabhängig von der Inbetriebnahme ab.

Eine angewendete Konfiguration ist kein Nachweis für die Bereitschaft der physischen E/A. Die Diagnose verwendet kanonische Quellzeitstempel und, sofern geliefert, das optionale Feld `state.readiness.hardwareAvailable`. Die gemeldete Verfügbarkeit wird getrennt angezeigt: `false` macht Messwerte ungültig, `true` belegt dagegen nicht die Bereitschaft der physischen E/A, die **unbekannt** bleibt. Konkrete Legacy-Payloads ohne Quellzeitstempel haben eine **fehlende** Quellaktualität und gelten nie als aktuell. Beibehaltene Ausgangszustände können alt sein. Letzte Fehler bleiben für den Aufbewahrungszeitraum sichtbar; dass sie verschwinden, ist kein Nachweis für eine Wiederherstellung.

## Auf der Ressourcenseite

Personen mit **Ressourcen verwalten** sehen die Steuerungen, die die Flows einer Ressource verwenden, in der Kachel [Geräte](devices/overview.md#geräte-auf-der-ressourcenseite) ihrer [Detailseite](resources/resource-details.md). Unter **Handlungsbedarf** stehen eine nicht erreichbare Steuerung und ihre Einrichtungsprobleme, etwa eine abgelehnte Konfiguration, eine Störung oder ein Flow, dessen Kanal fehlt, mit einem Link zur Steuerung oder zum Flow. Eine nicht eingebundene oder gerade aktualisierte Steuerung gilt als unbekannt, nicht als nicht erreichbar.

## Wiederverwendbare Integrationsverträge

- `GET /api/wago/controllers/:id/diagnostics`: erfordert `resources.update`; fehlende Controller liefern 404. Registriert über `WagoDiagnosticsController` in `backend/plugin.ts`, unabhängig vom Haupt-Controller.
- `WagoDiagnostics` in `apps/plugins/wago/diagnostics-types.ts`: gemeinsamer Antwortvertrag für Konnektivität, Entwurf/Veröffentlichung/Anwendung, Laufzeit-Metadaten, Kanäle, deaktivierte Kanäle, Fehler, korrelierte Bestätigungen, Ablaufreferenzen, letzte Ereignisse und `dropCounts` (vom Controller unbeantwortet verworfene Nachrichten, nach Grund; `null` bei Laufzeiten ohne `bounded-messages-v1`).
- `useWagoDiagnostics(controllerId: number | null)` in `frontend/src/diagnostics/diagnostics.ts`: TanStack-Query-Ergebnis; null deaktiviert Anfragen; Schlüssel `['wago', 'diagnostics', controllerId]`; Abfrage alle fünf Sekunden; ein Wiederholungsversuch. Hosts müssen den vorhandenen QueryClient-Kontext bereitstellen.
- `WagoStatus({ diagnostics: WagoDiagnostics })`: reine Statusansicht zum Einbetten in Inbetriebnahme- und Konfigurationsbildschirme; sie lädt selbst keine Daten.
- `ControllerDiagnostics({ controllerId: number, onConfigure?: () => void })`: vollständige Ansicht mit Abfrage, eigener Fehlergrenze für Renderfehler und eigener Darstellung von Anfragefehlern.
- `WagoDiagnosticsBoundary`: isoliert einen eingebetteten Diagnose-Teilbaum. Nach einem Renderfehler durch erneutes Einhängen wiederholen. Diese Grenze deckt keine Fehler beim Laden des Plugin-Bundles selbst ab.
- `WagoService.diagnostics`: prozesslokaler Speicher. `ingest(controllerId, suffix, Buffer)` akzeptiert nur die vorhandenen Laufzeit-Topic-Suffixe; `command(controllerId, channelId, commandId)` registriert die ausgehende Korrelation; `read(controllerId)` liefert einen abgekoppelten Schnappschuss. Der Command-Handler-Callback `onCommand` läuft vor der MQTT-Veröffentlichung, sodass auch sofortige Bestätigungen und reine Publish-Befehle korreliert werden können.

## Grenzen und Protokollverhalten

Die Diagnose listet die aktivierten Kanäle der angewendeten Konfiguration auf (höchstens 256, dieselbe Grenze, die der Controller durchsetzt). Kanäle mit `enabled: false` werden getrennt unter `disabledChannels` mit `availability: 'disabled'` und ohne Messwerte aufgeführt, weil der Controller sie weder abfragt noch veröffentlicht; die Ansicht zeigt, wie viele konfiguriert sind, und die Frontplatte zeigt solche Messwerte als **Deaktiviert** an. Server vor dieser Änderung senden `disabledChannels` nicht; die Frontplatte zeigt deaktivierte Messwerte dann weiterhin aus der angewendeten Konfiguration an.

Der Speicher hält höchstens 256 Controller, 256 Einträge pro Kanalsammlung (Eingang, Ausgang, Live-Messwert, kumulativer Messwert), 1.024 Befehlskorrelationen und 50 Ereignisse pro Controller für 15 Minuten vor. Einzelne Nachrichten über 64 KiB werden ignoriert. Er speichert keine Roh-Payloads, keine Geräte-Fehlermeldungen, keine Kopplungscodes, keine Registrierungsgeheimnisse und keine MQTT-Zugangsdaten. Bekannte Fehlercodes stehen auf einer Positivliste; unbekannte Codes werden zu `runtime_fault`. Der Speicher erzeugt keine Schreibvorgänge in eine Telemetrie-Datenbank und keine asynchrone Nachrichtenwarteschlange. Die vorhandene Heartbeat-Persistenz wird mit dem Empfangs-Checkpoint alle 30 Sekunden festgeschrieben, bei Metadatenänderungen sofort geschrieben. Die kanonische Heartbeat-Quellzeit wird unverändert persistiert; die Legacy-Reihenfolge hat zwischen den Checkpoints eine unabhängige prozesslokale Wasserlinie.

Legacy-Producer-Formate bleiben unterstützt: `state` mit `connected`, `revision`, `contentHash` und booleschen `outputs`; `measurements` mit `channelId`, numerischem `value` und `unit`; `faults` mit `channelId`, `code` und `message`; sowie `acknowledgements` mit `id` und `status`. Die kanonische Consumer-Unterstützung validiert zusätzlich Quellzeitstempel, Boot-UUID und Kategoriesequenz, boolesche Eingänge sowie ganzzahlige Live- und kumulative Messwerte mit den übertragenen Einheiten. Aktuelle Heartbeats begründen die Erreichbarkeit unabhängig vom Kanalzustand. Die Boot-Verfolgung hält 16 ausgemusterte UUIDs und sechs Kategoriezähler vor und schlägt bei Erschöpfung geschlossen fehl (fail closed). Messwerte erfordern weiterhin einen aktuellen, verbundenen Zustand und eine passende Konfiguration. Bestätigungen müssen sowohl zum Controller als auch zu einem lokal ausgegebenen Befehl passen. Legacy-Heartbeat-Sequenzen auf Basis der Wanduhrzeit unterstützen keine Zählung zusammenhängender Lücken. Rejection-Zusammenfassungen im Speicher stimmen sowohl in Revision als auch in Hash überein und laufen nach 15 Minuten ab; persistierte Rejection-Einträge zu Revisionen bleiben Teil der Konfigurationshistorie.

Flow-Verweise werden aus den [Geräteknoten](flows/device-nodes.md) abgeleitet, die die Steuerung verwenden, und gegen die angewendete Zuordnung validiert. Eine Abweichung der Veröffentlichung ist eine eigene Warnung. Knoten **Gerät steuern** aus verschiedenen Flows auf demselben Ausgang erscheinen als Hinweis; das ist erlaubt. Fehlende Kanäle und Operationen, die der Kanal nicht mehr unterstützt, werden markiert. Jede Referenz verlinkt auf den Editor der Ressource oder des globalen Flows und zeigt ihre Knoten-ID an. Die Ergebnisse sind auf 1.000 Referenzen begrenzt, mit ausdrücklicher Kennzeichnung der Kürzung. Diese Warnungen blockieren die Ressourcennutzung nie.

## Verworfene Nachrichten

Der Controller zählt die Nachrichten, die er ohne Verarbeitung verwirft, nach Grund: `oversized` (über seiner Byte-Obergrenze) und
`overload` (eingehend, während sein Abonnement bereits 100 wartende Nachrichten hatte). Angezeigt werden die Zahlen aus dem
letzten aktuellen Heartbeat; bei einem veralteten oder fehlenden Heartbeat meldet die Ansicht, dass kein aktueller Bericht vorliegt, statt
alte Zahlen zu zeigen. Sie werden nur für Laufzeiten angezeigt, die `bounded-messages-v1` ankündigen; bei älteren Laufzeiten meldet die Ansicht,
dass die Laufzeitversion sie nicht berichtet. Dieselben Zahlen erscheinen in der Karte **Controller** im Tab **Einstellungen**. Eine verworfene Nachricht erhält keine
Antwort: Ein verworfener Befehl läuft wie ein Befehl an einen Offline-Controller in einen Timeout. Grenzen:
[Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md#von-der-integration-erzwungene-grenzen).

## Ausdrücklich verbleibender Umfang

Die Integration von Ereignisknoten liegt außerhalb dieser Ausbaustufe. Die Verarbeitung kanonischer Eingänge und der Quell-Envelope ist umgesetzt; die Producer-Integration bleibt separate Arbeit. Die Verantwortlichen für Konfiguration und Inbetriebnahme können die gemeinsame Statusansicht einbetten, ohne ihre Bildschirme hier zu bearbeiten. Producer müssen tatsächliche Quellzeitstempel für die Quellaktualität und die tatsächliche Hardwareverfügbarkeit für dieses gemeldete Feld liefern. Die vollständige Isolation beim Laden von Plugins im Host bleibt Aufgabe des Hosts.

Der Basisdienst parst Heartbeats weiterhin über `parseAnnouncement`, das das Discovery-Kopplungsfeld verlangt. Der Verantwortliche für Simulator und Protokoll liefert eine separate Korrektur `parseHeartbeat` für dauerhafte Heartbeats ohne Discovery-Zugangsdaten. Beim Integrieren dieser Korrektur muss ihr Import bzw. Aufruf zusammen mit der Persistenz der Quellzeit, den Empfangs-Checkpoints und der Legacy-Sequenzprüfung dieses Dienstes erhalten bleiben. Ein Producer mit nur teilweisen kanonischen Metadaten (zum Beispiel Zeitstempel/Sequenz ohne Boot-UUID) wird abgelehnt und nicht als aktuell umetikettiert.
