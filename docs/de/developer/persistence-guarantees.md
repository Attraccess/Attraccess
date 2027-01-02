# Persistenz-Garantien

<!-- llms-description: Der Transaktions- und Nebenläufigkeitsvertrag der PostgreSQL-Persistenzschicht, wo welche Garantie durchgesetzt wird und welche Annahmen nur für eine einzelne API-Instanz gelten. -->

Worauf können Sie sich verlassen, wenn zwei Personen in derselben Sekunde auf **Start** drücken oder der Server mitten in einer Änderung stehen bleibt? Diese Seite nennt die Zusagen der Persistenzschicht, wo jede durchgesetzt wird und was bei mehreren API-Instanzen **nicht** zugesagt ist.

```mermaid
sequenceDiagram
  accTitle: Zwei gleichzeitige Starts an einer Maschine
  participant A as Anfrage A
  participant D as PostgreSQL
  participant B as Anfrage B
  A->>D: sperrt Maschine 7
  B->>D: sperrt Maschine 7
  Note over B: wartet
  A->>D: speichert die Sitzung, Commit
  D-->>B: Sie sind dran
  B->>D: Maschine ist belegt, Abbruch
  Note over A: nach dem Commit: Strom einschalten
```

Kurz gesagt:

- Eine Änderung wird vollständig gespeichert oder gar nicht.
- Arbeit an einer Maschine geschieht nacheinander. Arbeit an verschiedenen Maschinen läuft parallel.
- Wirkungen nach außen (ein Gerät schalten, eine E-Mail senden, eine Zahlung) geschehen erst nach dem Speichern und nur einmal.

## PostgreSQL-Semantik

PostgreSQL ist das einzige Laufzeit-Backend (SQLite wird nur von der einmaligen [Import-Migration](installation/updating.md#umzug-von-sqlite-auf-postgresql) gelesen).
Unabhängige Transaktionen laufen parallel, und die Korrektheit stellt die
Datenbank sicher.

- **Isolation.** Transaktionen laufen mit `READ COMMITTED`. Was sich nicht verzahnen darf, wird ausdrücklich
  abgesichert, nicht durch eine strengere Isolationsstufe.
- **Zeilensperren.** Lesen-ändern-schreiben auf einer Zeile nutzt `SELECT … FOR UPDATE`.
- **Advisory Locks.** Arbeit je Ressource nimmt `pg_advisory_xact_lock(Namensraum, Ressourcen-ID)` und hält sie bis
  Commit oder Rollback (`adapters/resources/resource-locks.ts`): ein Namensraum für den Nutzungs-Lifecycle
  (Kapazität, eine Sitzung je Benutzer, Übernahme-Reservierungen) und einer für die Betriebszeitleiste (das eine offene
  Intervall). Andere Ressourcen und alle einfachen Lesevorgänge laufen weiter.
- **Unique-Constraints und Trigger.** Einzelgewinner-Beanspruchungen sind Unique-Constraints; Guthaben, Nutzungsintegrität
  (keine doppelte aktive Sitzung, keine kollidierende Reservierung) und die Unveränderlichkeit des Audit-Logs setzen
  Trigger und Teilindizes in der Datenbank durch und gelten damit für jeden Schreiber.
- **Lock-Timeout.** Jede Verbindung setzt `lock_timeout` auf 10 s, damit eine Anweisung, die auf eine Sperre wartet,
  fehlschlägt, statt ewig zu warten. Die Zeitzone ist `UTC`.
- **Wiederholungen.** Eine Transaktion, die PostgreSQL mit `40001` (Serialisierungsfehler) oder `40P01` (Deadlock)
  abbricht, ist ein `conflict`; `runWithRetry` führt sie erneut aus (siehe unten). Die Phasen des Nutzungslebenszyklus
  (Sitzungsstart und -ende, vorgemerkte Abrechnungsposten, Wiederherstellung) und der Flow-Abrechnungsknoten wiederholen
  so. Externe Effekte werden nie wiederholt, weil sie in `afterCommit` laufen.
- **Fehlerklassifizierung** (`database/postgres/postgres-errors.ts`): `40001` und `40P01` sind Konflikte; `55P03`
  (Sperre nicht verfügbar), `57014` (Timeout), `53300` (zu viele Verbindungen), `08xxx` (Verbindung) und `57P01`
  (Administrator-Shutdown) sind busy; `23505` ist eine Unique-Verletzung, `23503` eine Fremdschlüsselverletzung,
  `25006` schreibgeschützt; `22003`, `22P02`, `22021`, `22007` und `22008` sind ungültige Eingaben. Busy ist auch ein
  Pool, der binnen 10 s keine freie Verbindung hat. Ein globaler Exception-Filter beantwortet eine beschäftigte oder
  kollidierende Datenbank mit `503` und ungültige Eingaben mit `400`, nie mit der Treibermeldung.
- **Typen.** Zeitpunkte sind `timestamptz` (UTC). Credits und Zählerwerte sind `bigint` oder exakte Dezimalzahlen, nie
  Gleitkomma.
- **Migrationen.** Die PostgreSQL-Spur (`apps/api/src/database/postgres/migrations`) besteht aus einer Baseline, dem
  SQLite-Import und späteren Migrationen nur für PostgreSQL. Sie laufen beim Start unter einem PostgreSQL-Advisory-Lock,
  eine Transaktion je Migration. Die veröffentlichten SQLite-Migrationen sind eingefroren und laufen nur innerhalb des
  Imports, an Ort und Stelle auf der SQLite-Datei.

## Unit of Work

`UnitOfWork` (`apps/api/src/database/unit-of-work.ts`) ist der neutrale Port für atomare Schreibvorgänge.

- `run(work)` öffnet einen Transaktionsbereich. Alles, was darüber geschrieben wird, wird gemeinsam oder gar nicht committet.
- Ein `run` innerhalb eines laufenden Bereichs desselben asynchronen Ablaufs **tritt ihm bei**; es gibt keine Verschachtelung.
- `scope.afterCommit(callback)` läuft nur nach dem Commit der äußersten Einheit, in Registrierungsreihenfolge, nie bei
  Rollback. Ein fehlschlagender Callback wird geloggt (nur Fehlerklasse) und macht den Commit nicht rückgängig.
- Ein Bereich ist nach Commit oder Rollback geschlossen. Ein geschlossener oder fremder Bereich (andere Verbindung)
  wird mit `TransactionScopeError` abgelehnt.
- `runWithRetry` ist der vorgesehene Weg, Datenbankarbeit zu wiederholen. Es startet die äußerste Einheit bei
  Fehlern neu, die PostgreSQL vollständig zurückgerollt hat (`40001`, `40P01`, `55P03`, `57014`). Eine verlorene
  Verbindung (`08xxx`, `57P01`) wird nicht wiederholt: der Commit kann schon erfolgt sein. Standardmäßig drei Versuche, nie mehr als zehn, mit
  zufällig gestreutem exponentiellem Backoff (50 ms Basis, höchstens 1 s). Innerhalb einer offenen Einheit verweigert es
  den Start, weil ein Retry dort die Schreibvorgänge der äußeren Einheit nicht zurücknehmen könnte. Die Arbeit läuft von
  vorn und darf keine externen Effekte auslösen. Effekte gehören in
  `afterCommit`: nur der Versuch, der committet hat, führt sie aus. Gerätebefehle, Zahlungsaufrufe, MQTT-Publishes und
  E-Mails werden durch einen Datenbank-Retry daher nie wiederholt.

E-Mails zu Einladungen und geänderten Adressen folgen derselben Regel: Sie werden nach dem Commit gesendet, und schlägt
das Senden fehl, wird die Änderung ausgeglichen.

## Garantien und ihre Tests

| Garantie                                                                                            | Wo durchgesetzt                                                                                                                | Test                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kein verlorenes Update auf ein Konto aus unabhängigen Verbindungen                                  | Zeilensperren und Guthaben-Trigger in der PostgreSQL-Baseline                                                                  | `database/conformance` (inkl. `ports/billing-ledger`)                                                                                                                                                                         |
| Unabhängige Ressourcen laufen nicht durch einen anwendungsweiten Mutex                              | Kein globaler Mutex: nur Zeilensperren und Advisory Locks je Ressource (`pg_advisory_xact_lock`)                               | `conformance/ports`: ein Lesen auf einer anderen Verbindung läuft, während eine Einheit offen ist, ein Schreiben auf ein anderes Konto läuft während einer offenen Einheit, und ein zweiter Schreiber committet ohne Deadlock |
| Atomare Mehrfach-Schreibvorgänge, Rollback hinterlässt nichts                                       | `UnitOfWork`                                                                                                                   | `unit-of-work.spec.ts`, `conformance`                                                                                                                                                                                         |
| Post-Commit-Arbeit nach dem Commit, nie nach Rollback                                               | `UnitOfWork.afterCommit`                                                                                                       | ebenso, plus Sichtbarkeit aus einer zweiten Verbindung                                                                                                                                                                        |
| Begrenzter Retry ohne Wiederholung externer Effekte                                                 | `runWithRetry`                                                                                                                 | `conformance`: echter Lock-Timeout oder Deadlock aus einer anderen Verbindung, als `busy` oder `conflict` klassifiziert; Effekte laufen einmal                                                                                |
| Doppelte Beanspruchung eines Schlüssels: genau einer gewinnt, der andere ist eine Unique-Verletzung | Unique-Constraints, `isUniqueViolation`                                                                                        | `conformance`                                                                                                                                                                                                                 |
| Keine doppelte aktive Sitzung und keine kollidierende Reservierung je Ressource                     | Nutzungs-Integritäts-Trigger und Teilindizes (PostgreSQL-Baseline), Advisory Locks je Ressource in den Lifecycle-Transaktionen | `resources/usage/lifecycle-persistence/*.spec.ts`                                                                                                                                                                             |
| Dauerhaftigkeit und Reihenfolge der Audit-Bestätigung                                               | Audit-Speicher (`database/adapters/audit`), Einträge per Trigger unveränderlich                                                | `audit/*.spec.ts`                                                                                                                                                                                                             |
| Token-Rotation, Logout-Beleg, SSO-Widerruf atomar und idempotent                                    | `SessionStore` (PostgreSQL, Valkey)                                                                                            | `conformance/ports/session-store`, `adapters/sessions/postgres-session-store.persistence.spec.ts`                                                                                                                             |
| Passkey-Challenge wird genau einmal verbraucht                                                      | `PasskeyStore` (`DELETE … RETURNING`)                                                                                          | `conformance/ports/passkey-store`                                                                                                                                                                                             |
| Beschäftigte Datenbank antwortet 503 und zählt nicht als Brute-Force-Fehlversuch                    | `persistence-errors.ts`, Session-Strategie, Rate Limiter                                                                       | `session.strategy.spec.ts`, Rate-Limit-Specs                                                                                                                                                                                  |

## Plugin-Transaktionen

Es gibt keine prozessweite Warteschlange für Plugin-Transaktionen. Die Transaktionen (und die Schreibvorgänge ohne
Scope) **eines** Plugins ordnet eine transaktionsgebundene Advisory-Sperre auf den Plugin-Namen, sodass der SDK-Vertrag
gilt: Eine Prüfen-dann-Schreiben-Folge in einer Plugin-Transaktion kann nicht überholt werden, auch über API-Instanzen
hinweg. Kernarbeit und andere Plugins warten nie auf diese Sperre. Ein Warten bis zum `lock_timeout` lässt die
Transaktion mit `PluginStorageConflict` fehlschlagen; der Host wiederholt nicht.

## Plugin-Speicher

Plugins haben keinen Datenbankzugriff; sie halten Daten in deklarierten Tabellen über den Record-Port (siehe
[Plugin-Speicher](plugins/plugin-storage.md)). Der Host garantiert auf jedem Backend:

- **Isolation per Namensraum.** Die Tabellen eines Plugins heißen `plugin_<plugin>_<tabelle>` (oder ein übernommener
  physischer Name innerhalb dieses Namensraums). Der Port bedient nur die Tabellen der eigenen Deklaration des Plugins:
  keine Kerntabelle, keine Tabelle eines anderen Plugins.
- **Atomare Migrationen.** Jede neutrale Migration (DDL-Schritte, Datenschritt und Verlaufseintrag) ist eine
  Transaktion oder hinterlässt nichts. Die Übernahme einer 1.x-Installation vermerkt die Baseline, ohne etwas
  auszuführen, und verweigert einen partiellen Legacy-Verlauf ohne Änderung (das SQLite-Upgrade übernimmt keine
  Plugin-Daten, sie gilt also nur für Legacy-Tabellen, die bereits in PostgreSQL liegen).
- **Atomares `update`.** Das `where` von `update` wird zusammen mit dem Schreiben ausgewertet; es ist ein
  Compare-and-Set, das 0 liefert, wenn ein anderer Schreiber gewonnen hat. Plugin-Transaktionen folgen dem
  Unit-of-Work-Vertrag oben: `afterCommit`-Callbacks laufen nie bei Rollback, Verschachteln wird abgewiesen und ein
  Konflikt wird als `PluginStorageConflict` gemeldet.
- **Neutrale Fehler und Werte.** Unique-Verletzungen, Konflikte, fehlende Zeilen und ungültige Eingaben sind auf jeder
  Engine dieselben neutralen Fehler; Zeitstempel sind UTC-Zeitpunkte, Dezimalzahlen exakte Strings.
- **Backup.** Plugin-Tabellen und der Schemastand jedes Plugins (angewendete Version) liegen in der
  PostgreSQL-Datenbank; ein Datenbank-Backup enthält sie also und stellt sie zusammen mit den Kerndaten als eine Einheit
  wieder her.

Das deckt die Plugin-Speicher-Conformance-Suite ab, die jeder Backend-Adapter bestehen muss.

## Eine Instanz gegenüber mehreren Replikaten

Attraccess ist für **einen API-Prozess je Datenbank** gebaut. Mehrere Instanzen hinter einem Load Balancer funktionieren mit
[`VALKEY_URL`](installation/environment-variables.md) in den unten genannten Grenzen.

```mermaid
flowchart TD
  accTitle: Welche Komponente mehrere API-Instanzen im Gleichschritt hält
  A[API-Instanz 1] --> P[(PostgreSQL<br>Daten, Guthaben, Leader)]
  B[API-Instanz 2] --> P
  A --> V[(Valkey<br>Sitzungen, Maschinensperren,<br>Reader, Codes)]
  B --> V
```

Was jede Instanz auch mit Valkey für sich behält:

- **Zeitgeber.** Geplante Aufgaben, etwa die Auswertung der Wartungspläne, laufen auf jeder Instanz.
- **Live-Updates** der meisten Themen erreichen nur Browser, die mit derselben Instanz verbunden sind.
  Sammeleinweisungen und Aufsicht sind geteilt, siehe unten.
- **Ein Companion-PC oder -iPad** ist nur von der Instanz aus erreichbar, mit der er verbunden ist.
- **MQTT-Verbindungen und der Plugin-Event-Bus.**
- **Die meisten Rate Limits**, etwa von Anmeldung, Anfragen mit E-Mail-Versand, Nachrichten und MCP. Über Valkey geteilt
  sind nur das Anfragelimit der API-Tokens, die Zählung falscher Codes bei der Reader-Kopplung und bei
  Sammeleinweisungen und die Passwortversuche je SSO-Kontoverknüpfung. Eine Kontosperre steht in der Datenbank. Das
  Entsperren eines Kontos löscht seine Fehlversuche auf allen Instanzen.

Was PostgreSQL für alle Instanzen liefert: exakte Guthaben, Nutzungsintegrität, genau einen Gewinner bei
Unique-Schlüsseln, atomare Rotation von Sitzungen und Tokens und einen **Leader** für Arbeit, die nur eine Instanz tun darf:

- Je Anbieter von [Geräten](devices/overview.md#mehrere-api-instanzen) hält eine Instanz einen Advisory-Lock und startet die Flows. Die anderen versuchen alle 5 Sekunden, ihn zu übernehmen.
- SCADA-Feeds und der Kontakt zum Lizenzserver funktionieren genauso: Eine Instanz erledigt die Arbeit.
- Änderungen an Lizenzschlüsseln laufen in einer Transaktion, die einen Advisory-Lock nimmt und die gespeicherten Schlüssel darin neu liest. So können sich zwei Änderungen auf verschiedenen Instanzen nicht gegenseitig überschreiben. Die anderen Instanzen verwerfen ihre zwischengespeicherten Schlüssel über den Cluster-Bus.

### Über Valkey geteilt

Mit gesetztem `VALKEY_URL` gilt Folgendes über API-Instanzen hinweg. Ohne Valkey gelten dieselben Garantien innerhalb
des einen Prozesses.

- **Sitzungsänderungen**: Starts, Enden und Projektwechsel einer Maschine geschehen auf allen Instanzen nacheinander. Die
  Sperre der Maschine verfällt nach 15 s, wenn ihr Halter sie nicht erneuert (alle 5 s). Wer zu lange wartet, erhält
  `MachineBusyError`.
- **Berechtigungen**: Eine geänderte Rolle leert die zwischengespeicherten Berechtigungen auf jeder Instanz. Geht diese
  Nachricht verloren, verfallen die Zwischenspeicher nach 30 s.
- **Lebenszeichen der Instanzen**: Jede Instanz erneuert alle 5 s einen Herzschlag, der nach 15 s verfällt. Eine
  verbliebene Instanz (genau eine, per atomarer Sperre) entfernt dann die Reader der weggefallenen Instanz, gibt deren
  Bildschirm-Sperren frei und beendet die Aufsichtsanfragen, deren Anfragende sie hielt.
- **Reader-Präsenz**: welche Instanzen eine Websocket-Verbindung je Reader halten, neueste Verbindung zuerst. „Reader ist
  offline“ heißt, keine Instanz hält ihn. Reader-Arbeit läuft auf den haltenden Instanzen: im Prozess, wenn es diese
  ist, sonst über den Pub/Sub-Bus in Valkey (Anfrage/Antwort mit Zeitlimits).
- **Bildschirm-Sperre je Reader**: Ein Ablauf belegt einen Reader (Sammeleinweisung, im Web gestartete Aufsicht,
  Karten-Einlernen, Karten-Zurücksetzen), per atomarer Sperre genommen und per Vergleichen-und-Löschen freigegeben, mit
  TTL, damit eine abgestürzte Instanz keinen Reader blockiert. Ein zweiter Ablauf bekommt die übliche 409. Eine am Reader
  gestartete Aufsicht nimmt keine Sperre; sie schützt der Socket-Zustand der Instanz, die den Reader hält. Mit und ohne Valkey
  antworten Karten-Einlernen und Karten-Zurücksetzen mit 409, solange am Reader eine Aufsicht läuft. Verbindet
  sich ein Reader neu mit einer anderen Instanz, bevor seine alte aufgeräumt ist, endet ein über den alten Socket
  gestarteter Ablauf dann.
- **Sammeleinweisungen**: Sitzungen, Teilnehmende und Zähler falscher Codes liegen mit nativen TTLs in Valkey. Jede
  Person wird je Sitzung höchstens einmal eingewiesen (atomare Beitritts-Sperre; ein gleichzeitiger Beitritt wartet auf
  den Gewinner), fünf falsche Codes je Minute zählen über alle Instanzen, und eine Sitzung endet genau einmal. Von
  gleichzeitigen Starts einer einweisenden Person für dasselbe Ziel bleibt genau eine Sitzung bestehen. Eine am
  Reader selbst gestartete Sitzung endet mit der Verbindung dieses Readers; eine im Web gestartete verliert nur den Reader,
  und ihr QR-Code gilt weiter.
- **Aufsichtsanfragen**: Offene Anfragen liegen in Valkey. Genehmigen, Ablehnen, Ablauf, Abbruch durch die anfragende
  Person, Abbruch am Reader und Abschluss per Karte nehmen die Anfrage in einem atomaren Schritt aus den offenen, sodass
  eine Anfrage höchstens einmal endet und höchstens eine Sitzung startet. Eine Reader-Anfrage je Person ist eine atomare
  Reservierung.
- **Fristen** (Ablauf von Sammeleinweisungen und Aufsichtsanfragen): eine sortierte Menge, die jede Instanz alle 500 ms
  durchsieht; das Entfernen eines Eintrags ist die Sperre, sodass jede Frist genau einmal auslöst, etwa innerhalb einer
  Sekunde. Keine Keyspace-Benachrichtigungen.
- **Live-Updates** der Themen `mass-introduction` und `supervision` (und des Aufsichts-SSE-Endpunkts) erreichen die
  Streams der Person auf jeder Instanz. Andere Themen bleiben je Prozess.

Weiter je Prozess: der blockierte Aufsichtsaufruf der anfragenden Person und eine über eine andere Instanz geleitete
Plugin-BLE-Verbindung (beide schlagen sauber fehl, wenn diese Instanz wegfällt; sie werden nicht verschoben), die
Metrik-Messwerte, die meisten Rate Limits (siehe oben), Zeitgeber und die übrigen Live-Themen. Pub/Sub ist ohne Zustellgarantie:
Eine Nachricht, die während eines Wiederverbindens veröffentlicht wird, geht verloren; wichtige Ergebnisse
(Aufsichtsergebnisse, Abläufe) liegen deshalb zusätzlich in Valkey und werden nach der Frist nachgeschlagen. Ein
widerrufener oder neu gekoppelter Reader-Schlüssel verlässt sich ebenfalls nicht auf seine Nachricht: Jede Instanz
hält Schlüssel höchstens 10 s im Cache und prüft die Reader, die sie hält, alle 30 s gegen die Datenbank. Fällt Valkey genau zwischen dem Scharfschalten eines Readers auf einer
anderen Instanz und seinem Eintrag in die Sammeleinweisung aus, kann dieser Reader bis zum Ende der 15 min Laufzeit der
Sitzung scharf und belegt bleiben.

Ebenfalls je Instanz, gewollt oder als bekannte Grenze:

- **Zulassung zur Kopplung**: Verbindungsversuche je Adresse und die Obergrenze wartender Reader schützen die Instanz,
  die den Socket des Readers hält. Die Zahl falscher Codes je genehmigender Person wird geteilt.
- **Hinweise der Reader-Oberfläche**: Nach einem Crash-Loop-Hinweis pausiert die Instanz, die den Reader hält, dessen
  Plugin-Hooks. Wird der Hinweis auf einer anderen Instanz geschlossen, endet die Pause nur dort; die Instanz des Readers
  setzt fort, wenn ihr 30-Minuten-Fenster endet.
- **BLE-Schreibvorgänge ohne Antwort**: Ihr Fenster und späte Fehler verfolgt die Verbindung auf der Instanz, die den
  Reader hält.

Valkey muss eigenständig oder hinter Sentinel laufen: Die Koordination führt Lua-Skripte über mehrere Schlüssel aus, was
ein geshardeter Cluster nicht erlaubt. Starten Sie beim Aktualisieren alle Instanzen gemeinsam neu: Instanzen
verschiedener Versionen verstehen sich unter Umständen nicht.
