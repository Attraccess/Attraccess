# Matter: Architektur

<!-- llms-description: Architektur der Matter-Integration: Plugin plus Sidecar, versionierter REST- und WebSocket-Vertrag, Fehler und Events. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Matter ist ein Standard für Smart-Home-Geräte vieler Hersteller. Attraccess spricht ihn mithilfe eines zweiten Programms daneben, des **Sidecars**. Diese Seite ist für Entwickler: Sie zeigt die Teile, wer was speichert und wie sie miteinander sprechen. Möchten Sie Matter einrichten, lesen Sie stattdessen die [Betriebsanleitung](plugins/matter/operator.md).

```mermaid
flowchart TD
  accTitle: Die Teile der Matter-Integration
  B[Browser] --> A[Attraccess]
  A --- P[Matter-Plugin<br>speichert die Daten]
  P -->|REST und WebSocket| S[Matter-Sidecar<br>spricht Matter]
  S <-->|Ihr Netzwerk| D[Matter-Geräte]
  P --> DB[(Datenbank)]
```

Was die Teile zusammen tun: Sie nehmen Geräte in Betrieb, zeigen sie [live](plugins/matter/data-model.md) an, schreiben ihren Verlauf ins Audit-Log, senden [direkte Befehle](plugins/matter/data-model.md#direkte-befehle) und machen die Geräte in [Flows](plugins/matter/flow-node.md) nutzbar. Thread und Firmware-Updates von Matter-Geräten werden [nicht unterstützt](#nicht-unterstützt).

> [!WARNING]
> Matter-Ein/Aus ist keine Maschinensicherheitssteuerung.

## Plugin plus Sidecar

Matter wird in zwei zusammenarbeitenden Teilen ausgeliefert, nicht als eingebauter Attraccess-Code:

- **Das Matter-Plugin** (`apps/plugins/matter`) ist ein installierbares Attraccess-Plugin. Es verbindet sich mit dem Sidecar und steckt seine Geräte in die Geräteseiten von Attraccess und bietet einen Bereich **Matter** unter **Einstellungen**. Es braucht die Berechtigungen `PLUGIN_STORAGE` und `MANAGE_SECRETS`.
- **Der Matter-Sidecar** (`apps/matter-sidecar`) ist ein eigener Node.js-Prozess. Nur er lädt [matter.js](https://github.com/project-chip/matter.js) (`@matter/main`, auf ein exaktes Release festgelegt). Er speichert nichts auf der Festplatte.

Eine gemeinsame Bibliothek, `libs/matter-contract`, definiert jede Anfrage, Antwort und jedes Event genau einmal, mit Laufzeitvalidierung (Zod). Sidecar und Plugin verwenden sie beide. Sie importiert niemals matter.js, Core-Code, Datenbank-Entitäten oder Plugins.

Weil der Sidecar ein getrennter Prozess ist, kann ein Absturz, Neustart oder Versionsproblem des Sidecars Attraccess nicht beenden. Lehnt Attraccess das Plugin ab (zum Beispiel bei nicht passender Host-Version), laufen Core und andere Plugins weiter. Der Attraccess-Core enthält nichts Matter-Spezifisches.

## Wer was besitzt

**Der Sidecar besitzt das Verhalten, nicht die Daten.**

- Er führt matter.js aus: Inbetriebnahme, Attestierung, sichere Sitzungen (CASE), Abonnements, Befehle, Ereignisse, Lesen und Schreiben von Attributen (geschrieben wird nur der Gerätename, das NodeLabel).
- Er leitet den Zustand jedes Geräts ab: `reachable`, `sleeping`, `stale`, `unreachable` oder `faulted`, mit Begründung.
- Er liefert die Live-Geräteliste aus den matter.js-Daten.
- Sein matter.js-Speicher ist ein Treiber, der jeden Lese- und Schreibzugriff an das Plugin weiterreicht. Er schreibt nichts auf die Festplatte.
- Ohne angehängten Speicher betreibt er kein Matter-Netzwerk, antwortet `503 storage_unavailable` (wiederholbar) und meldet sich als nicht bereit. Geht der Speicher verloren, pausiert Matter. Wird er wieder angehängt, läuft Matter ohne Neustart weiter.
- Bei jedem Anhängen setzt er die Nachrichtenzähler und den Node-ID-Vergeber um einen Sicherheitsabstand weiter, mit einem Mindestwert, der mit der Zeit wächst. Eine zurückgespielte, ältere Datenbank verwendet deshalb nie einen Wert zweimal. Darum sind die Node-Nummern groß.
- Es kann immer nur ein Plugin angehängt sein. Einer zweiten Attraccess-API-Instanz wird der Speicher mit `storage_owned` verweigert, bis die erste sich trennt. Exklusiv ist nur der Speicher: Diese Instanz bleibt mit dem Sidecar verbunden und kann darüber weiterhin Geräte lesen und bedienen.
- Er legt nie von sich aus eine Fabric an.

**Das Plugin besitzt den einzigen Speicher und die Attraccess-Seite.** Seine Tabellen enthalten nur:

| Inhalt                   | Was das ist                                                                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verbindungseinstellungen | Sidecar-URL, Service-Token (verschlüsselt) und CA-Zertifikat                                                                                             |
| matter.js-Speicher       | Die Fabric und alles, was matter.js und der Sidecar sonst ablegen, auch die matter.js-Kopie der Gerätemeldungen. Die Werte sind verschlüsselt.           |
| Buchführung zum Verlauf  | Die Position im Event-Stream, je Gerät die letzte Ereignisnummer und ab wo erneut gelesen werden muss, sowie Schlüssel, die doppelte Einträge verhindern |

- Ein Schreibvorgang ist in PostgreSQL festgeschrieben, bevor der Sidecar eine Antwort bekommt.
- Admin-Seite und REST-API lesen die Geräte live vom Sidecar. Es gibt keinen Cache. Kann der Sidecar nicht antworten, sehen Sie, dass er nicht verfügbar ist, nie alte Daten.
- Geräte werden über Node-ID und Endpoint-Nummer angesprochen. Die API liefert auch die Matter-`uniqueId` des Geräts; die Geräteseite zeigt sie nur unter **Diagnose**.
- Befehle werden nur im Arbeitsspeicher gehalten. Jedes Ergebnis geht ins Audit-Log. Ein Befehl wird nie automatisch wiederholt.
- Audit-Einträge sind Momentaufnahmen, die für sich allein lesbar sind. Der [Verlauf](plugins/matter/data-model.md#verlauf) wird nur aus dem Audit-Log gelesen, auch für Geräte, die nicht mehr da sind.

**Flows.** Matter-Geräte sind nicht mit Ressourcen verknüpft. Das Plugin bietet sie Attraccess als [Geräte](plugins/plugin-devices.md) an, und die einzige Verbindung sind die Einstellungen der [Geräteknoten](plugins/matter/flow-node.md): Ein Knoten bezeichnet ein Gerät mit seiner Matter-Node-ID und ein Teil mit seiner Endpoint-Nummer, auch bei einem überbrückten Gerät, und wechselt nie von selbst zu einem anderen. Was ein Auslöser zuletzt bewertet hat und worauf gerade gewartet wird, steht nur im Arbeitsspeicher. Die Geräte, die Flows nennen, werden über den Ereignisstrom des Sidecars beobachtet; eine Meldung löst nie ein Auslesen aus.

**Bewusst nirgends gespeichert:**

- eine zweite Kopie von Fakten über die Fabric
- eine Fabric-Generation oder Storage-Instanz-ID
- ein eigenes Geräteregister oder ein eigener Cache von Attraccess
- die zuletzt gemeldeten Werte, außerhalb des matter.js-Speichers
- Lebenszyklus-Zustände
- Namen, Beschreibungen oder Standorte in Attraccess (der Name ist das NodeLabel des Geräts)
- jede Verknüpfung zwischen einem Matter-Gerät und einer Ressource
- eine eigene Matter-Backup-Datei oder ein Wiederherstellungsschlüssel (siehe [Backup und Wiederherstellung](plugins/matter/backup-restore.md))

## Wie die beiden miteinander sprechen

Alle Verbindungen baut das Plugin auf. Der Sidecar verbindet sich nie mit Attraccess.

1. **REST**-Anfragen unter `/v1/`.
2. Der **Event-Stream**, ein WebSocket unter `/v1/events`.
3. Der **Speicherkanal**, ein WebSocket unter `/v1/storage`.
4. Der **Bluetooth-Kanal**, ein WebSocket unter `/v1/commissioning/ble`, nur offen, während ein Gerät über Bluetooth in Betrieb genommen wird.

Alle nutzen dasselbe Service-Token, dieselben Release-Header und dieselbe [Wire-Version](#eine-wire-version-strikte-release-kombinationen).

### Der Speicherkanal

```mermaid
sequenceDiagram
  accTitle: Wie der Sidecar etwas speichert
  participant P as Matter-Plugin
  participant S as Sidecar
  P->>S: attach
  S->>P: get, keys, values
  P-->>S: Daten der Fabric
  S-->>P: attached, Matter läuft
  S->>P: commit
  Note over P: in der Datenbank gespeichert
  P-->>S: erledigt
  P->>S: detach (Plugin stoppt)
```

Das Plugin verbindet sich und sendet `attach`. Danach schickt der Sidecar Speicheranfragen (`get`, `keys`, `values`, `contexts`, `commit`), jede mit einer ID, und das Plugin beantwortet jede einzelne. Ein `commit` ist eine Transaktion: alle Änderungen oder keine, und er wird erst beantwortet, wenn die Datenbank ihn festgeschrieben hat. Läuft Matter, sendet der Sidecar `attached` mit dem Zustand der Fabric. Ein Plugin, das stoppt, sendet `detach`, damit der Sidecar noch schreiben kann, was er hält.

- **Ein Besitzer.** Ein zweites Anhängen wird mit `storage_owned` abgewiesen. Eine tote Verbindung erkennt der Sidecar per Ping, schließt sie und gibt den Speicher frei.
- **Zeitlimits.** Schlägt eine Anfrage fehl oder bleibt sie 10 Sekunden unbeantwortet, schließt der Sidecar den Kanal und pausiert Matter. Das Plugin hängt den Speicher nach einer Pause erneut an, die mit jedem Versuch wächst.
- **Geheimnisse.** Der Speicherverkehr enthält die Geheimnisse der Fabric. Er ist nur über TLS oder Loopback erlaubt. Sonst wird er mit `insecure_transport` abgewiesen, auch mit `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE`.
- **Größe.** Eine Nachricht ist höchstens 16 MiB groß.

### Der Bluetooth-Kanal

Ein neues WLAN-Gerät ist noch nicht im Netzwerk und wird deshalb über Bluetooth in Betrieb genommen. Der Sidecar führt die ganze Inbetriebnahme durch; ein **Überträger** (der Browser des Administrators oder ein Attractap-Reader) reicht nur Bytes zum Gerät und zurück.

Das Plugin öffnet je Inbetriebnahme einen Kanal und sendet `attach` mit der Sitzungs-ID. Danach schickt der Sidecar die Anfragen `connect`, `write`, `read` und `disconnect`, und das Plugin gibt sie an den Überträger weiter. Daten vom Gerät kommen als `indication`. Einrichtungscodes und WLAN-Passwörter lassen sich unterwegs nicht mitlesen: Der Verkehr ist zwischen Sidecar und Gerät verschlüsselt.

- Das Plugin hat 30 Sekunden, um einen Überträger anzuhängen; jede Anfrage muss innerhalb von 45 Sekunden beantwortet sein.
- Verliert der Überträger das Gerät oder schließt sich der Kanal, endet die Sitzung.
- `release` sagt, dass der Überträger nicht mehr gebraucht wird.

## Eine Wire-Version, strikte Release-Kombinationen

Es gibt genau **eine** Wire-Protokollversion: `1`. Es gibt keine Schemas früherer Versionen, keine Migrationen, keine Übersetzungsschichten und keine Fallback-Aushandlung. Eine Anfrage oder ein WebSocket-Upgrade mit fehlender, fehlerhafter oder nicht unterstützter Wire-Version wird abgelehnt, bevor ein Handler läuft.

Eine passende Wire-Version genügt nicht. Attraccess, das Matter-Plugin und der Sidecar müssen eine **unterstützte Kombination** bilden. Die einzige maßgebliche Tabelle ist `COMPATIBILITY_TABLE` in `libs/matter-contract/src/compatibility.ts`:

| Komponente     | Unterstützt                                                                |
| -------------- | -------------------------------------------------------------------------- |
| Wire-Version   | `1`                                                                        |
| Attraccess     | `^2.1.0-beta.0` (Vorabversionen einer passenden Version werden akzeptiert) |
| Matter-Plugin  | `0.5.4`, mit oder ohne Suffix (Vorabversion oder Build)                    |
| Matter-Sidecar | `0.5.4`, mit oder ohne Suffix (Vorabversion oder Build)                    |
| matter.js      | genau `0.18.2` (Plugin und Sidecar teilen sich ein Release)                |

`attraccess.host` (`package.json`) und `attraccessVersion.min` (`plugin.json`) des Plugins werden aus derselben Tabelle abgeleitet und müssen zu ihr passen. Plugin- und Sidecar-Versionen werden nach `major.minor.patch` abgeglichen, weil die Veröffentlichung auf npm das Suffix ändert (siehe die [Betriebsanleitung](plugins/matter/operator.md#eine-inkompatible-kombination)). Jedes neue `major.minor.patch` von Plugin oder Sidecar braucht eine Tabellenaktualisierung, sonst lehnt der Sidecar es ab. Eine inkompatible Änderung braucht daher mindestens eine neue Patch-Nummer, nie nur ein neues Suffix. Der Attraccess-Bereich ist bewusst ein Bereich: Ein neues Attraccess-2.x-Release erfordert nicht automatisch ein Sidecar-Release.

Release-Header sind Kompatibilitätsinformationen, **keine Authentifizierung**; die Authentifizierung ist das Service-Token (siehe [Sicherheitsmodell](#sicherheitsmodell)). Ein nicht passender Sidecar braucht ein Update oder Downgrade.

## Versionierter REST- und WebSocket-Vertrag

Der Vertrag umfasst acht Funktionsfamilien: `health`, `fabric`, `commissioning`, `inventory`, `commands`, `subscriptions`, `thread` und `ota`. Auch Operationen nicht verfügbarer Familien sind definiert und prüfen ihre Eingaben.

Unversionierte Endpunkte (`/health/live`, `/health/ready`, `/version`) brauchen keine Kompatibilitäts-Header, damit Betreiber Probleme untersuchen können (außer den beiden Health-Probes brauchen sie weiterhin das Token). Alles unter `/v1/` braucht das Token und diese Header:

| Header                     | Bedeutung                                      |
| -------------------------- | ---------------------------------------------- |
| `X-Matter-Wire-Version`    | `1`                                            |
| `X-Attraccess-Version`     | das laufende Attraccess-Release                |
| `X-Matter-Plugin-Version`  | das Plugin-Release                             |
| `X-Matter-Sidecar-Version` | das Sidecar-Release, das der Aufrufer erwartet |

Dazu `Authorization: Bearer <token>` (Pflicht) und optional `X-Correlation-Id` (eine UUID; sonst wird eine erzeugt) und `X-Request-Deadline-Ms`, das die konfigurierte Frist nur verkürzen, nie verlängern kann. Unbekannte versionierte Pfade (zum Beispiel `/v2/...`) liefern 404 und fallen nie auf `/v1` zurück.

Bezeichner, die Matter als 64-Bit definiert (Node- und Fabric-IDs), werden als Dezimalzeichenfolgen übertragen. matter.js-Objekte verlassen den Prozess nie.

## Fehler und Fähigkeiten

Jeder Fehler nutzt einen Umschlag: `{ "error": { "code", "message", "correlationId", "retryable", "outcome"?, "details"? } }`.

| Code                               | HTTP      | Bedeutung                                                                                                                            |
| ---------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `validation_failed`                | 400       | Ungültige Pfadparameter oder ungültiger Body (zu WebSocket-Nachrichten siehe [Events](#events-reihenfolge-wiedergabe-und-duplikate)) |
| `unauthorized`                     | 401       | Fehlendes, fehlerhaftes oder falsches Service-Token (wird vor jeder Versionsprüfung geprüft)                                         |
| `forbidden_origin`                 | 403       | Browser-`Origin`, oder ein `Host`, der weder Loopback noch in `MATTER_SIDECAR_ALLOWED_HOSTS` ist                                     |
| `insecure_transport`               | 403       | Geheimnisse würden über unverschlüsseltes HTTP an einer Nicht-Loopback-Adresse laufen (zum Beispiel beim Speicherkanal)              |
| `attestation_override_disabled`    | 403       | Der Entwicklungs-Override für die Attestierung ist nicht eingeschaltet                                                               |
| `not_found` / `method_not_allowed` | 404 / 405 | Unbekannter Pfad, unbekannte Methode oder unbekanntes Gerät                                                                          |
| `incompatible_release`             | 409       | Nicht unterstützte Release-Kombination                                                                                               |
| `fabric_exists`                    | 409       | Es existiert bereits eine Fabric, daher wird `fabric.create` abgelehnt                                                               |
| `fabric_absent`                    | 409       | Es gibt noch keine Fabric                                                                                                            |
| `label_not_writable`               | 409       | Dieses Gerät oder Teil hat keinen Namen, der geschrieben werden kann                                                                 |
| `label_rejected`                   | 409       | Das Gerät hat den Namen abgelehnt, etwa weil er ihm zu lang ist                                                                      |
| `storage_owned`                    | 409       | Eine andere Plugin-Instanz hält den Speicherkanal                                                                                    |
| `busy`                             | 409       | Ein anderer Vorgang an der Fabric läuft                                                                                              |
| `already_commissioned`             | 409       | Das Gerät ist schon in der Fabric                                                                                                    |
| `device_unreachable`               | 409       | Das Gerät hat nicht geantwortet                                                                                                      |
| `payload_too_large`                | 413       | Body über dem Limit                                                                                                                  |
| `unsupported_wire_version`         | 426       | Wire-Version fehlt, ist fehlerhaft oder nicht `1`                                                                                    |
| `internal_error`                   | 500       | Unerwarteter Fehler; es wird kein interner Text zurückgegeben                                                                        |
| `unsupported_capability`           | 501       | Die Familie ist definiert, aber nicht verfügbar                                                                                      |
| `sidecar_unavailable`              | 503       | Der Sidecar fährt herunter oder (nur WebSocket) es sind bereits 64 Event-Stream-Clients verbunden                                    |
| `storage_unavailable`              | 503       | Kein Speicher angehängt: Matter pausiert. Wiederholbar                                                                               |
| `timeout`                          | 504       | Die Frist der Anfrage ist abgelaufen                                                                                                 |

`GET /v1/capabilities` listet jede Familie mit `defined`, `available` und, falls nicht verfügbar, einem `reason`. Verfügbar sind `health`, `fabric`, `commissioning`, `inventory`, `commands` und `subscriptions`; `thread` und `ota` nicht. Eine Anfrage an eine nicht verfügbare Familie wird validiert und dann mit `unsupported_capability` beantwortet. Platzhalter täuschen nie Erfolg vor: kein vorgetäuschtes Commissioning, kein leeres Inventar, das als verbindlich dargestellt wird, kein vorgetäuscht abgeschlossener Befehl.

**Zeitüberschreitungen und physische Befehle.** Angefordertes, akzeptiertes und gemeldetes Ergebnis sind getrennte Werte. Überschreitet eine Anfrage für eine physische Operation ihre Frist, wird das Ergebnis als `uncertain` mit `retryable: false` gemeldet. Ein mehrdeutiger physischer Befehl wird nie automatisch wiederholt.

**Befehle** (`POST /v1/nodes/{nodeId}/commands`) rufen einen Cluster-Befehl auf einem gekoppelten Node auf und antworten `accepted` (das Gerät meldete SUCCESS: Protokollannahme, keine physische Ausführung), `failed` mit `failureCode` (Status des Geräts wie `UNSUPPORTED_COMMAND`, `CONSTRAINT_ERROR` oder `BUSY`, oder `not_sent`, wenn er nachweislich nie abging: keine Sitzung, unbekannter Node, Endpoint oder Befehl, kein Controller) oder `uncertain` (Frist abgelaufen oder Sitzung nach dem Senden verloren). Jedes Ergebnis wird auch als Event `command.outcome` veröffentlicht, auch eines, das erst nach der Antwort `uncertain` eintrifft. Die Request-ID ist der Idempotenzschlüssel: Eine Wiederholung innerhalb von 10 Minuten ruft nie erneut auf (die letzten 1.000 liegen im Speicher), und der Sidecar wiederholt selbst nie einen Aufruf.

**Attribute lesen** (`POST /v1/nodes/{nodeId}/attributes/read`, Familie `subscriptions`, bis zu 16 Profilattribute eines Endpoints) liest frische Werte vom Gerät, nicht aus dem Abonnement-Cache, gibt sie mit `observedAt` zurück und veröffentlicht sie als `device.state`-Events mit `source: "read"`. Am Gerät ändert sich nichts.

Die Attribute, die der Sidecar weiterleitet und die das Plugin lesen oder schreiben darf, sind genau einmal im Vertrag definiert (`PROFILE_CLUSTERS` in `libs/matter-contract`, im OpenAPI-Dokument als `x-profile-attributes` veröffentlicht; `all` heißt jedes Attribut des Clusters außer den globalen ab 0xFFF8). Schreiben verweigert zusätzlich die Sicherheits- und Fabric-Cluster. Profile dürfen nichts außerhalb dieser Menge lesen oder schreiben.

## Fabric-Zustände

`GET /v1/fabric` meldet `state`, `fabricId` und `rootCertFingerprint` (den SHA-256 des öffentlichen Root-Zertifikats).

| Zustand         | Bedeutung                                                                         |
| --------------- | --------------------------------------------------------------------------------- |
| `uninitialized` | Es existiert keine Fabric. `fabric.create` erzeugt die einzige Controller-Fabric. |
| `initialized`   | Eine Fabric existiert. Eine weitere anzulegen, antwortet 409 `fabric_exists`.     |

Ohne angehängten Speicher antwortet die Anfrage `503 storage_unavailable`. Der Sidecar sendet `fabric.changed` (`state`, `fabricId`), wenn die Fabric angelegt wird und wenn ein Gerät beitritt oder sie verlässt.

## Events, Reihenfolge, Wiedergabe und Duplikate

Jedes Event trägt Event-ID, Schemaversion, Zeitstempel, Korrelationskontext, Stream-Instanz-ID und Sequenznummer. Events, die der Sidecar selbst auslöst, tragen einen Korrelationskontext mit leeren Initiator-Feldern. Die ersten Lifecycle- und Capability-Events nutzen denselben Umschlag wie künftige Feature-Events.

- **Reihenfolge** ist nur innerhalb eines Sidecar-Laufs garantiert (eine Stream-Instanz-ID). Über Neustarts hinweg wird keine Reihenfolge zugesichert.
- **Die Zustellung ist mindestens einmal.** Konsumenten müssen Duplikate anhand der Event-ID verwerfen.
- **Fortsetzen.** Ein Client verbindet sich per WebSocket mit `/v1/events`, erhält `hello` mit Stream-Instanz-ID und Head-Cursor und sendet dann `{"type":"resume","wireVersion":1}` mit optionalem `cursor`. Der Server gibt alles nach dem Cursor wieder und läuft ohne Lücke und ohne Duplikat live weiter.
- **Abgleich (Reconciliation).** Ist der Cursor fehlerhaft, abgelaufen, verdrängt, in der Zukunft oder aus einem früheren Sidecar-Lauf, sendet der Server `reconciliation-required` mit `"snapshot": "unavailable"` und schließt die Verbindung mit Code 1000. Es wird kein Snapshot mitgeschickt und keiner erfunden: Das Plugin liest den aktuellen Stand (`GET /v1/state`) und holt verpasste Geräteereignisse von den Geräten (siehe [Zustand und Verlauf der Geräte](plugins/matter/data-model.md#zustand-und-verlauf-der-geräte)).
- **Grenzen.** Die Wiedergabe ist im Speicher nach Anzahl (Standard 1.000 Events) und Alter (Standard 5 Minuten) begrenzt; ungenutzte Events laufen ebenfalls ab.
- **Client-Limit.** Es dürfen höchstens 64 WebSocket-Clients gleichzeitig verbunden sein. Ein weiteres Upgrade wird mit 503 `sidecar_unavailable` abgelehnt. Die Versionsprüfung kommt zuerst: Ein Client mit falscher Version erhält daher immer 409 oder 426, auch wenn das Limit erreicht ist.
- **Zeitlimit für die erste Nachricht.** Ein Client, der nicht innerhalb von 30 Sekunden nach dem Verbinden `resume` sendet, wird mit Code 1008 geschlossen. Ein `ping` (`{"type":"ping","wireVersion":1}`, beantwortet mit `pong`) zählt nicht: Nur `resume` stoppt den Timer.
- **Ungültige Nachrichten.** Eine binäre, nicht als JSON lesbare oder nicht vertragsgemäße Nachricht sowie ein zweites `resume` auf derselben Verbindung werden mit einer `error`-Nachricht beantwortet (`validation_failed`, mit der Korrelations-ID des Upgrades), und die Verbindung wird mit Code 1008 geschlossen.
- **Langsame Clients.** Jeder Client hat ein Warteschlangenbudget, das auch Fehlernachrichten und die Wiedergabe nach `resume` zählt. Ein Client, der es überschreitet, wird mit Code 1013 geschlossen und aufgefordert, sich mit seinem letzten Cursor neu zu verbinden. Das Budget sollte größer sein als die Wiedergabe, die ein neu verbundener Client nachholen muss.
- **Zu große Nachrichten.** Der WebSocket-Parser schließt sie mit Code 1009 (message too big), bevor Anwendungscode sie sieht.

## Sicherheitsmodell

Der Sidecar steuert physische Anlagen und vertraut deshalb einem Aufrufer nie allein wegen seiner Netzwerkposition.

- **Dienstauthentifizierung.** Jede Anfrage und jedes WebSocket-Upgrade muss `Authorization: Bearer <token>` tragen. Ausgenommen sind nur `GET /health/live` und `GET /health/ready`: Sie bleiben für Container-Probes anonym und verraten keine Versionen. `/version`, alles unter `/v1/` und das Upgrade auf `/v1/events` brauchen das Token (`/version` braucht weiterhin keine Kompatibilitäts-Header).
- **Das Token** besteht aus 32–512 druckbaren ASCII-Zeichen (erzeugen Sie es mit `openssl rand -base64 48`). Es kommt aus `MATTER_SIDECAR_AUTH_TOKEN` oder `MATTER_SIDECAR_AUTH_TOKEN_FILE`; ein zweites Token (`…_PREVIOUS`) wird während einer Rotation zusätzlich akzeptiert. Ohne Token startet der Sidecar nicht. Tokens werden in konstanter Zeit verglichen. Eine fehlgeschlagene Authentifizierung wird auf Warn-Ebene protokolliert (ratenbegrenzt), nie mit dem Token oder dem Header.
- **Prüfreihenfolge.** Der Sidecar prüft in dieser Reihenfolge: (1) `Origin` und `Host` (403), (2) **Authentifizierung (401)**, (3) Herunterfahren (503, für `/v1` und den Event-Stream), (4) Wire-Version und Release-Kombination (426 / 409), (5) das WebSocket-Client-Limit (503). Ein nicht authentifizierter Aufrufer erfährt daher nichts über Versionen oder die Kompatibilitätstabelle, nicht einmal, ob ein Pfad existiert.
- **Browser.** Eine Anfrage mit Browser-`Origin`-Header wird immer mit 403 abgewiesen, und der Sidecar bietet kein CORS. Browser sprechen mit Attraccess, nie mit dem Sidecar.
- **Bind-Adresse und Host-Allowlist.** Standardmäßig bindet der Sidecar an `127.0.0.1` und akzeptiert nur Loopback-`Host`-Namen. `MATTER_SIDECAR_BIND_HOST` wählt ausdrücklich eine andere Adresse; dann ist `MATTER_SIDECAR_ALLOWED_HOSTS` (kommagetrennte Liste der Hostnamen, die Clients verwenden) Pflicht, und jeder andere `Host` wird mit 403 abgewiesen.
- **TLS.** `MATTER_SIDECAR_TLS_CERT_FILE` und `MATTER_SIDECAR_TLS_KEY_FILE` (beide oder keine) lassen den Sidecar HTTPS und WSS sprechen. Eine Nicht-Loopback-Bindung **ohne** TLS wird beim Start abgelehnt, außer `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true` ist ausdrücklich gesetzt. Der Sidecar protokolliert dann eine Warnung, und Matter läuft nicht: Der [Speicherkanal](#der-speicherkanal) wird abgelehnt, auch hinter einem TLS-terminierenden Reverse-Proxy. Zertifikate werden beim Start gelesen; eine Erneuerung braucht einen Neustart. Gegenseitiges TLS (mTLS) wird nicht unterstützt.
- Commissioning-Geheimnisse (Setup-Codes) und Thread-Dataset-Material erscheinen nur in Anfragen, nie in Antworten, Events, Health-Ausgaben oder Logs. Fabric-Geheimnisse laufen nur über den [Speicherkanal](#der-speicherkanal), der TLS oder Loopback braucht, und das Plugin verschlüsselt sie, bevor es sie speichert.
- Ein generisches Matter-„On“ kann das Bedienen einer Maschine nicht autorisieren. Direkte Befehle brauchen eine eigene Berechtigung, und Einschalten, Entriegeln und Riegelzurückziehen zusätzlich eine ausdrückliche Bestätigung (siehe [Berechtigungen](plugins/matter/permissions.md#bestätigung-für-direkte-befehle)).

## Das Plugin verbindet sich mit dem Sidecar

Ein Administrator richtet die Verbindung in der Weboberfläche ein (**Einstellungen → Matter → Infrastruktur**): Sidecar-URL, Service-Token und optional ein CA-Zertifikat. Diese CA wird dem Standard-Truststore von Node.js hinzugefügt (den mitgelieferten Stammzertifikaten plus etwaigen `NODE_EXTRA_CA_CERTS`) und ersetzt ihn nicht. Die URL darf `http` oder `https` sein und ein Pfadpräfix für einen Reverse-Proxy tragen (`https://host/prefix` führt zu `/prefix/v1/...`). Das Token wird vom Host verschlüsselt gespeichert (`MANAGE_SECRETS`), in einer Tabelle seines [Plugin-Speichers](plugins/plugin-storage.md) (`PLUGIN_STORAGE`), nie wieder angezeigt und erscheint nie in Logs, Fehlern, Statusantworten oder Audit-Einträgen. Nur Benutzer mit der Berechtigung `matter.devices.manage` können die Einstellungen lesen oder ändern; `matter.devices.read` zeigt den Verbindungsstatus (siehe [Berechtigungen](plugins/matter/permissions.md)). Jede Änderung wird ohne Geheimnisse im Audit-Log festgehalten.

Das Plugin startet die Verbindung, ohne auf den Sidecar zu warten. **Ein fehlender, neu startender, ablehnender oder inkompatibler Sidecar hindert weder Attraccess noch das Plugin am Laden**; stattdessen zeigt das Plugin einen eindeutigen Zustand:

| Zustand                      | Bedeutung                                                                                                                                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `not_configured`             | Noch keine URL und kein Token gespeichert.                                                                                                                                                                                                                         |
| `connecting`                 | Ein Verbindungsversuch läuft.                                                                                                                                                                                                                                      |
| `connected`                  | Der Sidecar antwortet, die Kombination wird unterstützt und der Event-Stream ist offen.                                                                                                                                                                            |
| `degraded` / `unavailable`   | Verbindung verweigert, DNS-Fehler, Netzwerkfehler, Zeitüberschreitung oder 503. Wird automatisch wiederholt.                                                                                                                                                       |
| `degraded` / `unauthorized`  | Der Sidecar antwortet 401. Prüfen Sie das Token.                                                                                                                                                                                                                   |
| `degraded` / `incompatible`  | 409 oder 426, oder das Attraccess- oder Plugin-Release steht nicht in der Tabelle (oder Attraccess meldet seine Version nicht). Wechseln Sie auf eine unterstützte Kombination.                                                                                    |
| `degraded` / `misconfigured` | Ungültige URL oder ungültiges Pfadpräfix, ungültiges CA-Zertifikat oder TLS-Fehler, oder ein `Host`-Name, den der Sidecar ablehnt (tragen Sie ihn in `MATTER_SIDECAR_ALLOWED_HOSTS` ein). Die Zertifikatsprüfung ist immer aktiv; sie lässt sich nicht abschalten. |

**Wiederverbinden.** Nach einem Fehler versucht das Plugin es mit exponentiellem Backoff und vollem Jitter erneut (Basis 1 s, Obergrenze 60 s). Der Backoff beginnt von vorn, wenn eine Verbindung 30 Sekunden stabil war. `unauthorized`, `incompatible` und `misconfigured` wiederholen mit der Obergrenze von 60 s. Das Speichern oder Entfernen der Einstellungen verbindet sofort neu, ohne Attraccess-Neustart. Anfragen werden **nie automatisch wiederholt**; nur die Verbindungsprüfung (`/version`, `/v1/capabilities`) wiederholt sich.

**Event-Stream.** Das Plugin speichert seinen Cursor in der Datenbank und sendet damit nach jedem Wiederverbinden oder Neustart `resume`. Es verwirft Events, deren ID es schon ausgeliefert hat (begrenzte Menge von 2.000 IDs), und erkennt eine Sequenzlücke innerhalb einer Stream-Instanz. Beim allerersten Start hat es noch keinen Cursor und setzt deshalb beim Head-Cursor aus `hello` fort: Was zwischen `hello` und `resume` veröffentlicht wird, geht nicht verloren. Bei `reconciliation-required` (abgelaufener, verdrängter, zukünftiger oder aus einem früheren Lauf stammender Cursor) oder bei einer Lücke verwirft es den Cursor, liest den aktuellen Stand und die verpassten Geräteereignisse neu und verbindet erneut; nichts wird stillschweigend übersprungen. Es sendet alle 30 Sekunden ein Ping und verbindet neu, wenn zwei Intervalle lang gar nichts ankommt – das erkennt halb offene Verbindungen. Nach einem 1013-Close (langsamer Client) verbindet es mit dem letzten Cursor neu.

**Anfragen** tragen die Wire-Version, `X-Attraccess-Version`, `X-Matter-Plugin-Version`, `X-Matter-Sidecar-Version` (das Sidecar-Release, das die Tabelle dem Plugin zuordnet), `X-Correlation-Id` und `X-Request-Deadline-Ms`. Antworten werden gegen den Vertrag validiert. Eine Zeitüberschreitung bei einer physischen Operation wird als `uncertain` gemeldet.

**Eine Wire-Version.** Es gibt keinen Fallback und keine Unterstützung früherer Versionen. Ein Sidecar mit anderer Wire-Version oder anderem `major.minor.patch` **braucht ein Update oder Downgrade auf die unterstützte Kombination**.

## Erzeugte Vertragsdokumente

`pnpm nx run matter-contract:export-contracts` schreibt OpenAPI-3.1- und JSON-Schema-Dokumente nach `dist/contracts/matter/` (`openapi.json`, `json-schema.json`); `openapi.json` enthält außerdem `x-compatibility` und `x-profile-attributes`. Die Ausgabe ist deterministisch, wird von Git ignoriert und nie eingecheckt. `pnpm nx run matter-contract:test-artifacts` validiert sie mit Beispiel-Payloads.

## Nicht unterstützt

- **Thread-Netzwerke und Firmware-Updates (OTA)** von Matter-Geräten. Der Vertrag definiert beides, und der Sidecar antwortet mit `unsupported_capability`.

Siehe auch die [Betriebsanleitung](plugins/matter/operator.md).
