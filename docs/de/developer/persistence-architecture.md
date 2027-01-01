# Persistenz-Architektur

<!-- llms-description: Wer in Attraccess den Datenbankzugriff besitzt: neutrale Modelle, PostgreSQL-Schema, Backend-Naht, Ports und Adapter, die erzwungene Importgrenze und die Zuständigkeit je Bereich. -->

Attraccess hält seine Regeln von der Datenbank getrennt. Code, der etwas entscheidet, etwa „Darf diese Person diese Maschine starten?“, spricht nie selbst mit PostgreSQL. Er fragt einen **Port**, eine Schnittstelle, die sagt, was geladen oder gespeichert wird. Ein **Adapter** hinter dem Port erledigt die eigentliche Arbeit.

```mermaid
flowchart LR
  accTitle: Wie eine Anfrage die Datenbank erreicht
  R[Route<br>HTTP, WebSocket, MQTT] --> F[Funktionscode<br>die Regeln] --> P{{Port<br>eine Schnittstelle}}
  A[Adapter<br>TypeORM] -.->|erfüllt| P
  A --> D[(PostgreSQL)]
```

Das hat zwei Vorteile: Regeln lassen sich ohne Datenbank testen, und eine andere Datenbank braucht neue Adapter, aber keine neuen Regeln.

PostgreSQL ist die einzige Datenbank, auf der Attraccess läuft. SQLite wird nur importiert: Seine eingefrorenen Migrationen und ein Leseadapter übernehmen die Daten einer alten Installation einmalig nach PostgreSQL (siehe [Aktualisierung](installation/updating.md#umzug-von-sqlite-auf-postgresql)).

**In Eile?** So ergänzen Sie eine Funktion, die etwas speichert:

1. Definieren Sie den Port neben Ihrer Funktion, zum Beispiel `apps/api/src/dashboard/dashboard-pin-store.port.ts`. Er verwendet nur Modelle aus `libs/application-models`.
2. Schreiben Sie den Adapter in `apps/api/src/database/adapters/<Bereich>`.
3. Verbinden Sie beide in der `*.module.ts` der Funktion.
4. Führen Sie `pnpm lint:files` aus. Der Befehl schlägt fehl, wenn Funktionscode die Datenbank direkt anfasst.

## Die Schichten

| Schicht                                                      | Ort                                                                         | Darf `typeorm`, Treiber, Entities importieren? |
| ------------------------------------------------------------ | --------------------------------------------------------------------------- | ---------------------------------------------- |
| Neutrale Modelle, Enums, Konstanten                          | `libs/application-models` (`@attraccess/application-models`)                | Nein, nie                                      |
| Anwendung, Domäne, HTTP-/WebSocket-Transport                 | `apps/api/src/**` (außer `database/`)                                       | Nein                                           |
| Backend-Naht, Ports, Fehlerkategorien                        | `apps/api/src/database/backend`, `persistence-errors.ts`, `unit-of-work.ts` | Nur die Naht: Typen, keine Abfragen            |
| PostgreSQL-Adapter                                           | `apps/api/src/database/postgres`                                            | Ja                                             |
| SQLite-Import (eingefrorene Spur, Leseadapter)               | `apps/api/src/database/sqlite`                                              | Ja, nur Import                                 |
| TypeORM-Schema (Entities, Spalten, Indizes)                  | `libs/database-entities`                                                    | Ja                                             |
| Veröffentlichte SQLite-Migrationen (eingefroren, nur Import) | `apps/api/src/database/migrations`                                          | Ja, eingefroren                                |

`libs/database-entities` importiert aus `libs/application-models`, nie umgekehrt. Die Entity-Bibliothek exportiert die neutralen
Enums, Singleton-IDs und den SSO-Sitzungskontext nur weiter, weil veröffentlichte Migrationen sie von dort importieren
und nicht geändert werden dürfen.

## Backend-Auswahl

Eine Kompositionsnaht, `apps/api/src/database/backend`, wählt die Engine:

- `DATABASE_TYPE` (Standard `postgres`, der einzige unterstützte Wert; `sqlite` bricht mit einer Meldung ab, die auf die Upgrade-Anleitung verweist). Jeder andere Wert bricht den Start ab, bevor eine Verbindung, Migration oder
  Plugin-Arbeit stattfindet. Die Fehlermeldung nennt die unterstützten Werte und gibt keinen Wert aus, der nicht wie
  ein einfacher Engine-Name aussieht.
- Ein `DatabaseBackend` bündelt Verbindungsoptionen, Entity-Satz, Migrationsspur, Verbindungsfabrik, Deutung von
  Treiberfehlern und das Schließen zusätzlicher Verbindungen.
- Eine **Migrationsspur** ist eine geordnete, veröffentlichte Historie für eine Engine. Die PostgreSQL-Spur besteht aus
  einer Baseline gleich dem letzten SQLite-Schema, dem SQLite-Import
  (`postgres/migrations/1760000000001-import-sqlite.ts`, Hilfsmodule in `postgres/migrations/sqlite-import/`) und
  späteren Migrationen nur für PostgreSQL. Die veröffentlichten SQLite-Migrationen bleiben Byte für Byte erhalten, laufen
  aber nur innerhalb dieses Imports, an Ort und Stelle auf der SQLite-Datei. Eine andere Engine bekommt eine eigene Spur
  statt PostgreSQL-SQL wiederzuverwenden.
- Der Import füllt die Baseline, sodass importierte Daten jede spätere Migration über die normale Spur erreichen. Eine
  spätere PostgreSQL-Migration braucht für SQLite-Daten keinen Snapshot und keine Upgrade-Liste.
- Die Kernmigrationen laufen früh im Start (`postgres/postgres-startup-migrations.ts`), vor Lizenzprüfung, Plugins,
  HTTP und Geräten, unter einem PostgreSQL-Advisory-Lock und mit einer Transaktion je Migration.

## Neutrale Fehlerkategorien

Anwendungscode liest keine Treiber-Fehlercodes. Das aktive Backend registriert einen Klassifizierer, die Anwendung
fragt `isDatabaseBusyError`, `isUniqueViolation` oder `isWriteConflict` (`persistence-errors.ts`). Der
PostgreSQL-Klassifizierer mit SQLSTATEs wie `40001`, `40P01`, `55P03` und `23505` liegt in
`database/postgres/postgres-errors.ts`.

## Unit of Work

`UnitOfWork` (`unit-of-work.ts`) ist der Port für atomare Schreibvorgänge über mehrere Funktionen. Vertrag und Tests
siehe [Persistenz-Garantien](developer/persistence-guarantees.md).

## Erzwungene Importgrenze

`node scripts/checks/check-persistence-boundaries.mjs` (Teil von `pnpm lint:files`, das die CI bei jedem Pull Request und in
der Merge Queue ausführt) schlägt fehl, wenn Code außerhalb der Persistenz-Implementierung `typeorm`,
`@nestjs/typeorm`, `sqlite3`, `better-sqlite3`, `@attraccess/database-entities` (samt Unterpfaden) oder
Adapter-Interna importiert. Erfasst werden statische Imports, reine Typ-Imports, Re-Exports, dynamisches `import()`,
`require()`, `import x = require()` und `import('x')`-Typen.

Adapter-Interna sind `apps/api/src/database/adapters/**`, `apps/api/src/database/postgres/**` und
`libs/database-entities`. Nur Nest-Kompositionsdateien (`*.module.ts`) und Tests dürfen sie importieren; Anwendungs-,
Domänen- und Transportcode erreicht die Persistenz also nur über Ports. Den Migrationsschritt beim Start
(`apps/api/src/database/postgres/postgres-startup-migrations.ts`) dürfen zusätzlich die beiden Prozess-Einstiegspunkte
`main.ts` und `main.bootstrap.ts` importieren.

PostgreSQL ist die einzige Laufzeit-Datenbank. `apps/api/src/database/sqlite/**` gibt es nur für den einmaligen
SQLite-Import: nur die PostgreSQL-Migration, die eine SQLite-Datei importiert, und Tests dürfen es nutzen, Kompositionsdateien und
Einstiegspunkte nicht. Eine SQLite-Laufzeit (prozessweite Schreibwarteschlange oder Dateisperre,
`runSerializedTransaction`, SQLite-Backend, Unit of Work oder Verbindungsfabrik) lehnt die Prüfung in jeder Datei ab,
auch in Tests. Die neutralen Nahtdateien in
`apps/api/src/database` (`unit-of-work.ts`, `persistence-errors.ts`, `backend/database-backend.ts`) werden wie
Anwendungscode geprüft. Plugins können weder TypeORM noch einen Treiber noch eine Entity importieren.

Die Liste der Ausnahmen, `scripts/checks/persistence-boundaries.baseline.json`, ist leer und bleibt leer: Ein neuer Verstoß
schlägt fehl. Erlaubte Orte: `libs/database-entities`, die Engine- und Adapterordner unter `apps/api/src/database`, Migrationsordner und Echt-Engine-Tests (`*.persistence.spec.ts`, `*.integration.spec.ts`, `*.e2e.spec.ts`, `apps/api/src/{e2e,test,__test__,test-utils}`, Plugin-`acceptance/`). Unit-Specs mit gefälschten Repositories bleiben geprüft.

## Zuständigkeit je Funktionsbereich

Jeder Bereich persistiert über das TypeORM-Schema in `libs/database-entities`, aber nur Adapter berühren es. Keine
Anwendungs-, Domänen- oder Transportdatei importiert `typeorm`, die Treiber,
die Entity-Bibliothek oder Adapter-Interna. „Port“ nennt den anwendungseigenen Persistenzvertrag, „Adapter“ den Ort seiner
Implementierung (`apps/api/src/database/adapters/<Bereich>`).

| Funktionsbereich                                                                  | Anwendungscode                                                  | Port                                                                                                             | Adapter                                                                                                 |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Backend-Auswahl, Verbindung, Migrationen, Herunterfahren                          | `database/backend`, `database/postgres`                         | `DatabaseBackend`                                                                                                | `database/postgres`                                                                                     |
| Fehlerkategorien, Transaktionen, Post-Commit-Hooks, begrenzter Retry              | `database/persistence-errors.ts`, `database/unit-of-work.ts`    | `UnitOfWork`, Fehlerklassifizierer                                                                               | `database/postgres`                                                                                     |
| Nutzungssitzungen (Start, Ende, Übernahme, Wiederherstellung), Betriebsintervalle | `resources/usage`, `resources/operating-intervals`              | `UsageSessionStore`, `OperatingTimelineStore`                                                                    | `adapters/usage`, `adapters/operating-intervals`                                                        |
| Messung                                                                           | `resources/metering`                                            | `MeteringStore`                                                                                                  | `adapters/metering`                                                                                     |
| Abrechnung, Zahlungen, Guthaben, SumUp                                            | `billing`                                                       | `BillingLedgerStore`, `BillingConfigurationStore`, `SumUpCredentialStore`                                        | `adapters/billing`                                                                                      |
| Ressourcen, Gruppen, Einweisungen, Einweiser, Nachschulung, Supervision           | `resources/**`                                                  | `ResourceStore`, `ResourceGroupStore`, `ResourceIntroductionStore`, `ResourceIntroducerStore`, `RetrainingStore` | `adapters/resources`                                                                                    |
| Wartung (Einträge, Anfragen, Pläne, Auswertung), Zustand, Formulare               | `resources/maintenances`, `resources/health`, `resources/forms` | `MaintenanceEvaluationStore` und die Wartungs-, Zustands- und Formular-Stores                                    | `adapters/resources`                                                                                    |
| Flows, Flow-Knoten, Variablen, Executor                                           | `resources/flows`                                               | `FlowGraphStore`, `FlowTriggerStore`, `FlowVariableStore`, `FlowResourceDirectory`, `FlowBillingItemStore`       | `adapters/flows`                                                                                        |
| Benutzer, Einladungen, Registrierung, Passwörter                                  | `users-and-auth/users`                                          | `UserStore`                                                                                                      | `adapters/users`                                                                                        |
| RBAC, Berechtigungen, Rollenzuweisung                                             | `users-and-auth/rbac`                                           | `RbacStore`                                                                                                      | `adapters/users`                                                                                        |
| Lokale Zugangsdaten, TOTP, API-Tokens, Passwortrichtlinie                         | `users-and-auth/auth`, `password-policy`                        | `CredentialStore`, `TotpStore`, `ApiTokenStore`, `PasswordPolicyStore`                                           | `adapters/auth`                                                                                         |
| Sitzungen (PostgreSQL und Valkey), Passkeys, SSO, Rate Limiting                   | `users-and-auth/auth`                                           | `SessionStore`, `PasskeyStore`, `SsoProviderStore`, `AccountLockoutStore`                                        | `adapters/sessions`, `passkeys`, `sso`, `rate-limiting`                                                 |
| Audit                                                                             | `audit`                                                         | `AuditStore`, `AuditPhotoStore`                                                                                  | `adapters/audit` (dauerhafte Bestätigung)                                                               |
| Attractap-Reader, Zugangsdaten, Karten, Absturzberichte, Secure Boot              | `attractap`                                                     | `ATTRACTAP_*`-Stores                                                                                             | `adapters/attractap`                                                                                    |
| Companion-Geräte, MQTT-Server                                                     | `companion`, `mqtt`                                             | `CompanionDeviceStore`, `PinEventStore`, `MqttServerStore`                                                       | `adapters/companion` (Sperren während eines Sitzungswechsels: in dessen Versuch-Zeile), `adapters/mqtt` |
| HTTP- und MQTT-Geräte, Flows je Gerät                                             | `devices`                                                       | `DeviceStore`, `DeviceFlowLookup`, `DeviceEvaluationLock`                                                        | `adapters/devices`                                                                                      |
| Nachrichten, Benachrichtigungen, Push, E-Mail, Vorlagen                           | `messaging`, `notifications`, `push`, `email*`                  | Konversations-, Benachrichtigungs-, Push-, Vorlagen- und Empfänger-Stores                                        | `adapters/messaging`, `notifications`, `push`, `email`                                                  |
| Einstellungen, Analytics, CSV-Export, Metriken                                    | `settings`, `analytics`, `metrics`                              | `SettingsRows`, `AnalyticsReader`, `CsvExportTemplateStore`, Metrik-Reader                                       | `adapters/settings`, `analytics`, `metrics`                                                             |
| Projekte, Systemstatistik                                                         | `projects`, `version`                                           | `ProjectStore`, `ProjectInvitationStore`, `SystemStatsStore`                                                     | `adapters/projects`, `adapters/system`                                                                  |
| Plugin-Verwaltung, Plugin-SDK                                                     | `plugin-system`, `libs/plugins-backend-sdk`                     | Plugin-Speicher (Record-Port), Host-Daten, neutrale Migrationen, Transaktionen                                   | `adapters/plugins`                                                                                      |
| Eingebaute Plugins und Beispiele                                                  | `apps/plugins/*`, `examples/*`                                  | nur die SDK-2.0-Wurzel: `context.storage`, Host-Ports                                                            | keiner: der Plugin-Speicher-Adapter des Hosts bedient sie                                               |
| MCP-OAuth-Clients, -Freigaben und -Tokens                                         | `mcp`                                                           | `McpOAuthStore`                                                                                                  | `adapters/mcp`                                                                                          |
| Dashboard-Pins                                                                    | `dashboard`                                                     | `DashboardPinStore`                                                                                              | `adapters/dashboard`                                                                                    |
| Gespeicherte Statistik-Ansichten                                                  | `analytics`                                                     | `StatisticsViewStore`                                                                                            | `adapters/analytics`                                                                                    |
| Start, Herunterfahren, Persistenz-Fehlerfilter                                    | `main.bootstrap.ts`, `app`, `exceptions`                        | `DatabaseLifecycle`, neutrale Fehlerkategorien                                                                   | `database/postgres`                                                                                     |
| Seeds, Setup-Skripte, Testdatenbanken, Werkzeuge                                  | `apps/api/scripts`, `scripts/*`, `apps/api/src/e2e`             | `DATABASE_TYPE`-Provider (`apps/api/scripts/lib/database-provider.mjs`), `apps/api/migration-tracks.cjs`         | `database/postgres`                                                                                     |
| Frontend                                                                          | `apps/frontend`                                                 | keiner, importiert nur `@attraccess/application-models`                                                          | n/a                                                                                                     |

Plugins haben keinen Datenbankzugriff. Das SDK enthält kein TypeORM, keine Host-Entity, kein rohes SQL und keinen
Engine-Unterpfad. Ein Plugin deklariert Tabellen in einem neutralen Schema und nutzt den Record-Port; der
**Plugin-Speicher-Adapter** des Hosts bildet diesen Port und die neutralen Migrationen auf die aktive Engine ab (siehe
[Plugin-Speicher](plugins/plugin-storage.md) und [Plugins auf SDK 2.0 umstellen](plugins/migrating-to-2.md)).

### Bekannte Grenzen

- Ports nehmen nur einen `TransactionScope`. Vier Adapter öffnen eine eigene ORM-Transaktion (SSO-Provider-Store,
  Wartungsplan-Store, E-Mail-Vorlagen-Store, Wartungs-Snapshot-Leser) und reichen sie als `LegacyEngineTransactionScope`
  weiter (`adapters/common/legacy-engine-transaction.ts`). Kein Port nennt diesen Typ.
- Der Record-Port für Plugins kennt keine Joins. Ein Plugin liest mehrere eigene Tabellen mit mehreren Aufrufen.
- Die Transaktionen eines Plugins warten aufeinander (eine Advisory-Sperre je Plugin, auch über Instanzen hinweg).
  Kernarbeit und andere Plugins laufen parallel.
- Tests gegen eine echte Datenbank dürfen das ORM nutzen (siehe erlaubte Orte oben).

## API-Vertrag

Ein Service gibt nie ORM-Entities zurück. Er überträgt sie in ein DTO, damit eine Änderung am Schema nicht versehentlich
eine Antwort ändert. Der Vertrag wird erzeugt: `api:export-swagger` für HTTP und `api:export-asyncapi` für WebSockets.
Erzeugte Dateien und Clients werden nicht eingecheckt.

### Vertrag zweier Commits vergleichen

`node scripts/dev/compare-api-contracts.mjs <base.json> <head.json>` vergleicht zwei erzeugte `swagger.json`- oder
`asyncapi.json`-Dateien und zeigt nur, was ein Client bemerken könnte: Pfade und Methoden, Parameter, Request- und
Response-Bodies, Schemas, Properties, Pflichtfelder, Enum-Werte, Typen und `$ref`s. Beschreibungen, Beispiele, Titel,
Tags, Server, Dokumentversion und Schlüsselreihenfolge werden ignoriert. Jeder Unterschied ist `breaking` (etwas
entfernt oder strenger), `changed` (Review wert) oder `added`; `--json` gibt die Daten aus und `--fail-on-breaking`
setzt den Exit-Status auf 1, wenn etwas bricht.

Erzeugen Sie beide Dateien auf den zu vergleichenden Commits und legen Sie sie außerhalb des Repositorys ab (erzeugte Verträge
werden nie eingecheckt):

```bash
pnpm nx run api:export-swagger     # dist/apps/api-swagger/swagger.json
pnpm nx run api:export-asyncapi    # dist/apps/api/asyncapi.json
node scripts/dev/compare-api-contracts.mjs /tmp/base/swagger.json dist/apps/api-swagger/swagger.json
```

Ein leerer Bericht heißt: Clients bemerken nichts.

### Werkzeuge folgen dem gewählten Backend

Alles, was eine Datenbank öffnet, läuft über `DATABASE_TYPE`; ein nicht unterstützter Wert stoppt es, bevor etwas
angelegt oder geändert wird:

- Die Migrations-Datasource (`database/datasource.ts`) nutzt die Migrationsspur des Backends.
  `apps/api/migration-tracks.cjs` ordnet jedem Datenbanktyp sein Spurverzeichnis für den Migrations-Build
  (`api:build-migration-datasource`) zu, sodass `api:migrations-run`, `api:migration-generate` und
  `api:migration-revert` die Spur des gewählten Backends bauen und ausführen. Ein zweites Backend trägt dort sein
  Verzeichnis und seinen `MigrationTrack` ein.
- Der Dev-Seed (`api:seed-dev`) und `main-secret` nutzen einen Datenbank-Provider
  (`apps/api/scripts/lib/database-provider.mjs`). `scripts/setup-dev-dependencies.sh`, `scripts/dev/setup-workspace.sh` und
  `scripts/dev/create-worktree.sh` prüfen zuerst `DATABASE_TYPE` (`scripts/dev/check-database-type.sh`).
- Tests öffnen Datenbanken über `apps/api/src/test-utils/test-database.ts`, das die Verbindungsfabrik des Backends nutzt.

Die Lebenszyklus-Tests mit echter Datenbank liegen in `apps/api/src/e2e/migrations/`: Neuinstallation
(`postgres-fresh-install`), Import aus älteren SQLite-Release-Ständen mit Daten (`sqlite-to-postgres-older-states`),
Import beim Start (`sqlite-startup-import`) und Wiederherstellung nach einem gescheiterten Import
(`sqlite-to-postgres-recovery`). `postgres-schema-parity.persistence.spec.ts` belegt, dass die Baseline dem letzten
SQLite-Schema entspricht.
