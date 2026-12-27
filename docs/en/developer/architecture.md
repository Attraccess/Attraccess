# Architecture

<!-- llms-description: Describes the Attraccess monorepo: how the parts talk to each other, applications, backend modules, libraries and API conventions. -->

Attraccess is one server with a web app in front and a PostgreSQL database behind it. Readers, computers and plugins connect to that server. All of it lives in one repository, an Nx monorepo.

```mermaid
flowchart TD
  accTitle: The parts of Attraccess and how they talk to each other
  W[Web app] -->|HTTPS| A
  R[Attractap readers] -->|WebSocket| A
  C[Companion on a PC or iPad] -->|WebSocket| A
  A[API<br>apps/api] --> D[(PostgreSQL)]
  A --> P[Plugins<br>run inside the API]
  A -.->|several instances| V[(Valkey)]
  A <-->|MQTT| M[Broker and machines]
```

The solid lines are always there. Valkey is needed only when several API instances share the work.

## Applications

Every application is a folder in `apps/`:

| Folder                        | What it is                                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| `apps/api`                    | The server: REST API, WebSockets, all rules. Built with NestJS.                                 |
| `apps/frontend`               | The web app. Built with React.                                                                  |
| `apps/attractap/firmware`     | Firmware of the Attractap card readers (ESP32, C++)                                             |
| `apps/attractap/desktop`      | The reader's screens as a program on your computer, a simulator                                 |
| `apps/attractap/nfc-emulator` | Firmware for a board that pretends to be an NFC card, for automatic tests                       |
| `apps/attractap-lab`          | Shares real readers in a test lab over the network                                              |
| `apps/companion`              | The Companion for Windows, macOS and Linux. Built with Electron.                                |
| `apps/companion-ipad`         | The Companion for iPad. Built with Swift and Xcode, outside the Nx workspace.                   |
| `apps/matter-sidecar`         | A small extra service that speaks Matter with smart devices                                     |
| `apps/slicer-sidecar`         | An optional extra service that slices 3D models with OrcaSlicer                                 |
| `apps/plugins`                | The official plugins: 3D Printers, Matter, RabbitMQ, Reservations, Shelly, Status Wall and WAGO |

At runtime the server keeps uploads and installed plugins in the folder `storage/`.

### Backend (`apps/api`)

Each topic has its own folder in `apps/api/src`:

| Topic              | Folders                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| Machines and usage | `resources` (machines, doors, sessions, flows, maintenance, introductions), `projects`, `billing`, `analytics` |
| People and sign-in | `users-and-auth` (accounts, roles, SSO, API tokens), `network-restriction`                                     |
| Hardware           | `attractap` (readers and cards), `companion`, `devices`, `device-enrollment`, `mqtt`, `scada`                  |
| Messages to people | `messaging`, `notifications`, `push`, `email`, `email-template`, `email-layout`, `operational-alerts`          |
| Extensions         | `plugin-system` (install, check and run plugins), `mcp` (AI assistants)                                        |
| Running the server | `settings`, `license`, `license-server`, `audit`, `metrics`, `logging`, `version`, `encryption`                |
| Foundation         | `database`, `live-updates`, `valkey`, `cluster`, `config`, `common`, `i18n`, `exceptions`, `dashboard`         |

How requests reach the database is explained in [Persistence Architecture](developer/persistence-architecture.md).

### Frontend (`apps/frontend`)

- **HeroUI**: the components of the user interface
- **TanStack Query**: loads data and keeps it fresh
- **React Router**: the pages
- **Vite**: builds the app and serves it during development

During development, Vite passes every `/api` request on to the backend. The browser therefore always talks to one address.

## Libraries

Code that several applications share is in `libs/`:

| Library                                                              | Contents                                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `application-models`                                                 | Models, enums and constants without any database code                          |
| `database-entities`                                                  | Tables of the database as TypeORM entities                                     |
| `env`                                                                | Reads and checks environment variables                                         |
| `shared`                                                             | Helpers used across applications                                               |
| `ui`                                                                 | Logo, colors and theme for the web app and the Companion                       |
| `companion-ws-client`                                                | Connection between the Companion and the API                                   |
| `matter-contract`                                                    | Messages between the Matter plugin and the sidecar                             |
| `slicer-contract`                                                    | Messages between the 3D Printers plugin and the slicer sidecar                 |
| `sidecar-transport`                                                  | Token and certificate both sidecars use                                        |
| `license-server-protocol`                                            | Messages between the API and the license server                                |
| `plugins-backend-sdk`, `plugins-frontend-sdk`, `plugins-frontend-ui` | What plugins build on, see [Developing Plugins](plugins/developing-plugins.md) |
| `api-client`, `react-query-client`                                   | **Generated** clients for the API, for scripts and for React                   |

```mermaid
flowchart LR
  accTitle: How the API clients are generated
  C[Controllers in apps/api] -->|export-swagger| S[swagger.json]
  S -->|generate| A[api-client]
  S -->|generate| R[react-query-client]
```

Never edit or commit the generated clients. After an API change, create them again:

```bash
pnpm nx run-many -t generate -p api-client,react-query-client
```

## Database

- **PostgreSQL** is the only database. The connection is set with `DATABASE_URL`, see [Environment Variables](installation/environment-variables.md#database).
- **TypeORM** talks to it. Entities live in `libs/database-entities`.
- Migrations run by themselves when the application starts.

## Authentication

- People sign in with username and password, with a passkey, or with [SSO](user-management/sso-overview.md) (OpenID Connect or SAML). A [second factor](user-management/two-factor-auth.md) can be required.
- The browser then holds a **session cookie**.
- Scripts use an **API token**, see [API Reference](developer/api-reference.md#authentication). AI assistants use [OAuth over MCP](developer/mcp.md).
- Every route states who may call it with `@Auth()`, `@AuthAny()` or `@SessionAuth()`. A test checks that no route forgets it.

## NestJS API Conventions

### Controller registration order is load-bearing

NestJS checks routes in the order they are registered, and **the first match wins**. A `:param` part (as in `GET /users/:id`) matches _any_ text, so it can hide a fixed path:

```ts
// BROKEN: `:id` answers GET /users/export, too
controllers: [
  UsersAdminController, // has GET :id
  UserExportController, // has GET export, never reached
];
```

When you add or split a controller:

1. **Within one controller**, declare fixed paths _before_ any `:param` path with the same method and depth.
2. **In a module's `controllers` array**, list controllers with fixed paths _before_ controllers with `:param` paths under the same prefix.
3. If several controllers share a prefix, a `:param` route of an earlier one hides the fixed routes of all later ones.

The test `apps/api/src/route-shadow.spec.ts` fails when a new route is hidden.

## See Also

- [Developer Overview](developer/overview.md): getting started
- [API Reference](developer/api-reference.md): the REST API
- [Contributing](developer/contributing.md): how to hand in a change
