# Architektur

<!-- llms-description: Beschreibt das Attraccess-Monorepo: Zusammenspiel der Teile, Anwendungen, Backend-Module, Bibliotheken und API-Konventionen. -->

Attraccess ist ein Server mit einer Web-App davor und einer PostgreSQL-Datenbank dahinter. Reader, Computer und Plugins verbinden sich mit diesem Server. Alles zusammen liegt in einem Repository, einem Nx-Monorepo.

```mermaid
flowchart TD
  accTitle: Die Teile von Attraccess und wie sie miteinander sprechen
  W[Web-App] -->|HTTPS| A
  R[Attractap-Reader] -->|WebSocket| A
  C[Companion auf einem PC oder iPad] -->|WebSocket| A
  A[API<br>apps/api] --> D[(PostgreSQL)]
  A --> P[Plugins<br>laufen in der API]
  A -.->|mehrere Instanzen| V[(Valkey)]
  A <-->|MQTT| M[Broker und Maschinen]
```

Die durchgezogenen Verbindungen gibt es immer. Valkey ist nur nötig, wenn sich mehrere API-Instanzen die Arbeit teilen.

## Anwendungen

Jede Anwendung ist ein Ordner in `apps/`:

| Ordner                        | Was es ist                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| `apps/api`                    | Der Server: REST-API, WebSockets, alle Regeln. Gebaut mit NestJS.                                   |
| `apps/frontend`               | Die Web-App. Gebaut mit React.                                                                      |
| `apps/attractap/firmware`     | Firmware der Attractap-Kartenleser (ESP32, C++)                                                     |
| `apps/attractap/desktop`      | Die Bildschirme des Readers als Programm auf Ihrem Computer, ein Simulator                          |
| `apps/attractap/nfc-emulator` | Firmware für eine Platine, die sich als NFC-Karte ausgibt, für automatische Tests                   |
| `apps/attractap-lab`          | Stellt echte Reader in einem Testlabor über das Netzwerk bereit                                     |
| `apps/companion`              | Der Companion für Windows, macOS und Linux. Gebaut mit Electron.                                    |
| `apps/companion-ipad`         | Der Companion für iPad. Gebaut mit Swift und Xcode, außerhalb des Nx-Workspace.                     |
| `apps/matter-sidecar`         | Ein kleiner Zusatzdienst, der mit smarten Geräten Matter spricht                                    |
| `apps/slicer-sidecar`         | Ein optionaler Zusatzdienst, der 3D-Modelle mit OrcaSlicer für den Druck vorbereitet                |
| `apps/plugins`                | Die offiziellen Plugins: 3D-Drucker, Matter, RabbitMQ, Reservierungen, Shelly, Status-Wand und WAGO |

Im Betrieb legt der Server Uploads und installierte Plugins im Ordner `storage/` ab.

### Backend (`apps/api`)

Jedes Thema hat einen eigenen Ordner in `apps/api/src`:

| Thema                  | Ordner                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| Maschinen und Nutzung  | `resources` (Maschinen, Türen, Sitzungen, Flows, Wartung, Einweisungen), `projects`, `billing`, `analytics` |
| Personen und Anmeldung | `users-and-auth` (Konten, Rollen, SSO, API-Tokens), `network-restriction`                                   |
| Hardware               | `attractap` (Reader und Karten), `companion`, `devices`, `device-enrollment`, `mqtt`, `scada`               |
| Nachrichten            | `messaging`, `notifications`, `push`, `email`, `email-template`, `email-layout`, `operational-alerts`       |
| Erweiterungen          | `plugin-system` (Plugins installieren, prüfen, ausführen), `mcp` (KI-Assistenten)                           |
| Betrieb                | `settings`, `license`, `license-server`, `audit`, `metrics`, `logging`, `version`, `encryption`             |
| Grundlage              | `database`, `live-updates`, `valkey`, `cluster`, `config`, `common`, `i18n`, `exceptions`, `dashboard`      |

Wie Anfragen die Datenbank erreichen, erklärt [Persistenzarchitektur](developer/persistence-architecture.md).

### Frontend (`apps/frontend`)

- **HeroUI**: die Bausteine der Oberfläche
- **TanStack Query**: lädt Daten und hält sie aktuell
- **React Router**: die Seiten
- **Vite**: baut die App und liefert sie beim Entwickeln aus

Beim Entwickeln reicht Vite jede Anfrage an `/api` an das Backend weiter. Der Browser spricht deshalb immer nur mit einer Adresse.

## Bibliotheken

Code, den sich mehrere Anwendungen teilen, liegt in `libs/`:

| Bibliothek                                                           | Inhalt                                                                             |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `application-models`                                                 | Modelle, Aufzählungen und Konstanten ohne Datenbankcode                            |
| `database-entities`                                                  | Die Tabellen der Datenbank als TypeORM-Entitäten                                   |
| `env`                                                                | Liest und prüft Umgebungsvariablen                                                 |
| `shared`                                                             | Hilfsfunktionen für mehrere Anwendungen                                            |
| `ui`                                                                 | Logo, Farben und Design für Web-App und Companion                                  |
| `companion-ws-client`                                                | Verbindung zwischen Companion und API                                              |
| `matter-contract`                                                    | Nachrichten zwischen Matter-Plugin und Sidecar                                     |
| `slicer-contract`                                                    | Nachrichten zwischen 3D-Drucker-Plugin und Slicer-Sidecar                          |
| `sidecar-transport`                                                  | Token und Zertifikat, die beide Sidecars verwenden                                 |
| `license-server-protocol`                                            | Nachrichten zwischen API und Lizenzserver                                          |
| `plugins-backend-sdk`, `plugins-frontend-sdk`, `plugins-frontend-ui` | Grundlage aller Plugins, siehe [Plugins entwickeln](plugins/developing-plugins.md) |
| `api-client`, `react-query-client`                                   | **Generierte** Clients für die API, für Skripte und für React                      |

```mermaid
flowchart LR
  accTitle: Wie die API-Clients entstehen
  C[Controller in apps/api] -->|export-swagger| S[swagger.json]
  S -->|generate| A[api-client]
  S -->|generate| R[react-query-client]
```

Bearbeiten und committen Sie die generierten Clients nie. Erzeugen Sie sie nach einer API-Änderung neu:

```bash
pnpm nx run-many -t generate -p api-client,react-query-client
```

## Datenbank

- **PostgreSQL** ist die einzige Datenbank. Die Verbindung steht in `DATABASE_URL`, siehe [Umgebungsvariablen](installation/environment-variables.md#datenbank).
- **TypeORM** spricht mit ihr. Die Entitäten liegen in `libs/database-entities`.
- Migrationen laufen beim Start der Anwendung von selbst.

## Authentifizierung

- Personen melden sich mit Benutzername und Passwort an, mit einem Passkey oder über [SSO](user-management/sso-overview.md) (OpenID Connect oder SAML). Ein [zweiter Faktor](user-management/two-factor-auth.md) kann verlangt werden.
- Danach hält der Browser ein **Sitzungs-Cookie**.
- Skripte verwenden ein **API-Token**, siehe [API-Referenz](developer/api-reference.md#authentifizierung). KI-Assistenten verwenden [OAuth über MCP](developer/mcp.md).
- Jede Route legt mit `@Auth()`, `@AuthAny()` oder `@SessionAuth()` fest, wer sie aufrufen darf. Ein Test prüft, dass keine Route das vergisst.

## NestJS-API-Konventionen

### Die Reihenfolge der Controller zählt

NestJS prüft Routen in der Reihenfolge ihrer Registrierung, und **der erste Treffer gewinnt**. Ein `:param`-Teil (wie in `GET /users/:id`) passt auf _jeden_ Text und kann deshalb einen festen Pfad verdecken:

```ts
// FALSCH: `:id` beantwortet auch GET /users/export
controllers: [
  UsersAdminController, // hat GET :id
  UserExportController, // hat GET export, wird nie erreicht
];
```

Wenn Sie einen Controller ergänzen oder aufteilen:

1. **Innerhalb eines Controllers** stehen feste Pfade _vor_ jedem `:param`-Pfad mit derselben Methode und Tiefe.
2. **Im Array `controllers` eines Moduls** stehen Controller mit festen Pfaden _vor_ Controllern mit `:param`-Pfaden unter demselben Präfix.
3. Teilen sich mehrere Controller ein Präfix, verdeckt eine `:param`-Route eines früheren die festen Routen aller späteren.

Der Test `apps/api/src/route-shadow.spec.ts` schlägt fehl, wenn eine neue Route verdeckt ist.

## Siehe auch

- [Entwickler-Überblick](developer/overview.md): erste Schritte
- [API-Referenz](developer/api-reference.md): die REST-API
- [Mitwirken](developer/contributing.md): wie Sie eine Änderung einreichen
