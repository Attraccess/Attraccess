# Persistence Architecture

<!-- llms-description: Who owns database access in Attraccess: neutral models, PostgreSQL schema, backend seam, ports and adapters, the enforced import boundary and ownership per feature area. -->

Attraccess keeps its rules apart from its database. Code that decides something, such as "may this person start this machine?", never talks to PostgreSQL itself. It asks a **port**, an interface that says what to load or save. An **adapter** behind the port does the actual work.

```mermaid
flowchart LR
  accTitle: How a request reaches the database
  R[Route<br>HTTP, WebSocket, MQTT] --> F[Feature code<br>the rules] --> P{{Port<br>an interface}}
  A[Adapter<br>TypeORM] -.->|implements| P
  A --> D[(PostgreSQL)]
```

This has two advantages: rules can be tested without a database, and another database needs new adapters but no new rules.

PostgreSQL is the only database Attraccess runs on. SQLite is import-only: its frozen migrations and a read adapter move the data of an old installation into PostgreSQL once (see [Updating](installation/updating.md#moving-from-sqlite-to-postgresql)).

**In a hurry?** To add a feature that stores something:

1. Define the port next to your feature, for example `apps/api/src/dashboard/dashboard-pin-store.port.ts`. It uses only models from `libs/application-models`.
2. Write the adapter in `apps/api/src/database/adapters/<area>`.
3. Bind both in the feature's `*.module.ts`.
4. Run `pnpm lint:files`. It fails when feature code touches the database directly.

## The layers

| Layer                                            | Location                                                                    | May import `typeorm`, drivers, entities? |
| ------------------------------------------------ | --------------------------------------------------------------------------- | ---------------------------------------- |
| Neutral models, enums, constants                 | `libs/application-models` (`@attraccess/application-models`)                | No, never                                |
| Application, domain, HTTP/WebSocket transport    | `apps/api/src/**` (except `database/`)                                      | No                                       |
| Backend seam, ports, error categories            | `apps/api/src/database/backend`, `persistence-errors.ts`, `unit-of-work.ts` | Seam only: types, no queries             |
| PostgreSQL adapter                               | `apps/api/src/database/postgres`                                            | Yes                                      |
| SQLite import (frozen track, read adapter)       | `apps/api/src/database/sqlite`                                              | Yes, import only                         |
| TypeORM schema (entities, columns, indexes)      | `libs/database-entities`                                                    | Yes                                      |
| Released SQLite migrations (frozen, import only) | `apps/api/src/database/migrations`                                          | Yes, frozen                              |

`libs/database-entities` imports from `libs/application-models`, never the other way round. The entity
library re-exports the neutral enums, singleton ids and the SSO session context type only because released migrations
import them from there and must not be edited.

## Backend selection

One composition seam, `apps/api/src/database/backend`, selects the engine:

- `DATABASE_TYPE` (default `postgres`, the only supported value; `sqlite` fails with a message that links to the upgrade docs). Any other value fails at startup, before any connection, migration or plugin
  work. The error names the supported values and never echoes a value that does not look like a plain engine name.
- A `DatabaseBackend` bundles the connection options, the entity set, the migration track, the connection factory,
  the interpretation of driver errors and the shutdown of extra connections.
- A **migration track** is one ordered, released history for one engine. The PostgreSQL track is a baseline equal to
  the last SQLite schema, the SQLite import (`postgres/migrations/1760000000001-import-sqlite.ts`, helpers in
  `postgres/migrations/sqlite-import/`) and later PostgreSQL-only migrations. The released SQLite migrations are kept
  byte for byte but only run, in place on the SQLite file, inside that import. Another engine adds its own track
  instead of re-using PostgreSQL SQL.
- The import fills the baseline, so imported data reaches every later migration through the normal track. A later
  PostgreSQL migration needs no snapshot or upgrade list for SQLite data.
- The core migrations run early in startup (`postgres/postgres-startup-migrations.ts`), before the license check,
  plugins, HTTP and devices, under a PostgreSQL advisory lock and with one transaction per migration.

## Neutral error categories

Application code does not read driver error codes. The active backend registers a classifier and the application asks
`isDatabaseBusyError`, `isUniqueViolation` or `isWriteConflict` (`persistence-errors.ts`). The PostgreSQL classifier, which
owns SQLSTATEs such as `40001`, `40P01`, `55P03` and `23505`, lives in `database/postgres/postgres-errors.ts`.

## Unit of work

`UnitOfWork` (`unit-of-work.ts`) is the port for atomic multi-feature writes. See
[Persistence guarantees](developer/persistence-guarantees.md) for its contract and tests.

## Enforced import boundary

`node scripts/checks/check-persistence-boundaries.mjs` (part of `pnpm lint:files`, which CI runs on every pull request and
merge queue) fails when code outside the persistence implementation imports `typeorm`, `@nestjs/typeorm`, `sqlite3`,
`better-sqlite3`, `@attraccess/database-entities` (including their subpaths) or adapter internals. It covers static
imports, type-only imports, re-exports, dynamic `import()`, `require()`, `import x = require()` and `import('x')` types.

Adapter internals are `apps/api/src/database/adapters/**`, `apps/api/src/database/postgres/**` and
`libs/database-entities`. Only Nest composition files (`*.module.ts`) and tests may import them, so application,
domain and transport code reaches persistence through ports alone. The startup migration step
(`apps/api/src/database/postgres/postgres-startup-migrations.ts`) may in addition be imported by the two process entry
points, `main.ts` and `main.bootstrap.ts`.

PostgreSQL is the only runtime database. `apps/api/src/database/sqlite/**` exists for the one-way SQLite import: only
the PostgreSQL migration that imports a SQLite file and tests may use it, composition files and entry points may not. A SQLite runtime (a process-wide write queue or file lock,
`runSerializedTransaction`, a SQLite backend, unit of work or connection factory) is refused in every file, tests included. The neutral seam files in `apps/api/src/database`
(`unit-of-work.ts`, `persistence-errors.ts`, `backend/database-backend.ts`) are checked like application code. Plugins cannot import TypeORM, a driver or an entity at all.

The list of exceptions, `scripts/checks/persistence-boundaries.baseline.json`, is empty and stays empty: a new violation fails.
Allowed locations: `libs/database-entities`, the engine and adapter folders under `apps/api/src/database`, migration folders and real-engine tests (`*.persistence.spec.ts`, `*.integration.spec.ts`, `*.e2e.spec.ts`, `apps/api/src/{e2e,test,__test__,test-utils}`, plugin `acceptance/`). Unit specs that fake repositories stay checked.

## Ownership by feature area

Every area persists through the TypeORM schema in `libs/database-entities`, but only adapters touch it. No application, domain or transport file imports `typeorm`, the drivers, the entity
library or adapter internals. "Port" names the application-owned persistence contract; "Adapter" is where its implementation lives (`apps/api/src/database/adapters/<area>`).

| Feature area                                                           | Application code                                                | Port                                                                                                             | Adapter                                                                                       |
| ---------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Backend selection, connection, migrations, shutdown                    | `database/backend`, `database/postgres`                         | `DatabaseBackend`                                                                                                | `database/postgres`                                                                           |
| Error categories, transactions, post-commit hooks, bounded retry       | `database/persistence-errors.ts`, `database/unit-of-work.ts`    | `UnitOfWork`, error classifier                                                                                   | `database/postgres`                                                                           |
| Usage sessions (start, end, takeover, recovery), operating intervals   | `resources/usage`, `resources/operating-intervals`              | `UsageSessionStore`, `OperatingTimelineStore`                                                                    | `adapters/usage`, `adapters/operating-intervals`                                              |
| Metering                                                               | `resources/metering`                                            | `MeteringStore`                                                                                                  | `adapters/metering`                                                                           |
| Billing, payments, balances, SumUp                                     | `billing`                                                       | `BillingLedgerStore`, `BillingConfigurationStore`, `SumUpCredentialStore`                                        | `adapters/billing`                                                                            |
| Resources, groups, introductions, introducers, retraining, supervision | `resources/**`                                                  | `ResourceStore`, `ResourceGroupStore`, `ResourceIntroductionStore`, `ResourceIntroducerStore`, `RetrainingStore` | `adapters/resources`                                                                          |
| Maintenance (records, requests, schedules, evaluation), health, forms  | `resources/maintenances`, `resources/health`, `resources/forms` | `MaintenanceEvaluationStore` and the maintenance, health and form stores                                         | `adapters/resources`                                                                          |
| Flows, flow nodes, variables, executors                                | `resources/flows`                                               | `FlowGraphStore`, `FlowTriggerStore`, `FlowVariableStore`, `FlowResourceDirectory`, `FlowBillingItemStore`       | `adapters/flows`                                                                              |
| Users, invitations, registration, passwords                            | `users-and-auth/users`                                          | `UserStore`                                                                                                      | `adapters/users`                                                                              |
| RBAC, permissions, role assignment                                     | `users-and-auth/rbac`                                           | `RbacStore`                                                                                                      | `adapters/users`                                                                              |
| Local credentials, TOTP, API tokens, password policy                   | `users-and-auth/auth`, `password-policy`                        | `CredentialStore`, `TotpStore`, `ApiTokenStore`, `PasswordPolicyStore`                                           | `adapters/auth`                                                                               |
| Sessions (PostgreSQL and Valkey), passkeys, SSO, rate limiting         | `users-and-auth/auth`                                           | `SessionStore`, `PasskeyStore`, `SsoProviderStore`, `AccountLockoutStore`                                        | `adapters/sessions`, `passkeys`, `sso`, `rate-limiting`                                       |
| Audit                                                                  | `audit`                                                         | `AuditStore`, `AuditPhotoStore`                                                                                  | `adapters/audit` (durable acknowledgement)                                                    |
| Attractap readers, credentials, cards, crash reports, secure boot      | `attractap`                                                     | `ATTRACTAP_*` stores                                                                                             | `adapters/attractap`                                                                          |
| Companion devices, MQTT servers                                        | `companion`, `mqtt`                                             | `CompanionDeviceStore`, `PinEventStore`, `MqttServerStore`                                                       | `adapters/companion` (locks of a running session change: in its attempt row), `adapters/mqtt` |
| HTTP and MQTT devices, flows by device                                 | `devices`                                                       | `DeviceStore`, `DeviceFlowLookup`, `DeviceEvaluationLock`                                                        | `adapters/devices`                                                                            |
| Messaging, notifications, push, email, templates                       | `messaging`, `notifications`, `push`, `email*`                  | conversation, notification, push, template and recipient stores                                                  | `adapters/messaging`, `notifications`, `push`, `email`                                        |
| Settings, analytics, CSV export, metrics                               | `settings`, `analytics`, `metrics`                              | `SettingsRows`, `AnalyticsReader`, `CsvExportTemplateStore`, metrics readers                                     | `adapters/settings`, `analytics`, `metrics`                                                   |
| Projects, system statistics                                            | `projects`, `version`                                           | `ProjectStore`, `ProjectInvitationStore`, `SystemStatsStore`                                                     | `adapters/projects`, `adapters/system`                                                        |
| Plugin management, plugin SDK                                          | `plugin-system`, `libs/plugins-backend-sdk`                     | plugin storage (record port), host data, neutral migrations, transactions                                        | `adapters/plugins`                                                                            |
| Built-in plugins and examples                                          | `apps/plugins/*`, `examples/*`                                  | SDK 2.0 root only: `context.storage` over declared tables, host ports                                            | none: the host's plugin-storage adapter serves them                                           |
| MCP OAuth clients, grants and tokens                                   | `mcp`                                                           | `McpOAuthStore`                                                                                                  | `adapters/mcp`                                                                                |
| Dashboard pins                                                         | `dashboard`                                                     | `DashboardPinStore`                                                                                              | `adapters/dashboard`                                                                          |
| Saved statistics views                                                 | `analytics`                                                     | `StatisticsViewStore`                                                                                            | `adapters/analytics`                                                                          |
| Bootstrap, shutdown, persistence error filters                         | `main.bootstrap.ts`, `app`, `exceptions`                        | `DatabaseLifecycle`, neutral error categories                                                                    | `database/postgres`                                                                           |
| Seeds, setup scripts, test databases, tooling                          | `apps/api/scripts`, `scripts/*`, `apps/api/src/e2e`             | `DATABASE_TYPE` provider (`apps/api/scripts/lib/database-provider.mjs`), `apps/api/migration-tracks.cjs`         | `database/postgres`                                                                           |
| Frontend                                                               | `apps/frontend`                                                 | none, imports `@attraccess/application-models` only                                                              | n/a                                                                                           |

Plugins have no database access. The SDK has no TypeORM, no host entity, no raw SQL and no engine subpath. A plugin
declares tables in a neutral schema and uses the record port; the host's **plugin-storage adapter** maps that port and
the neutral migrations to the active engine (see [Plugin Storage](plugins/plugin-storage.md) and
[Migrating Plugins to SDK 2.0](plugins/migrating-to-2.md)).

### Known limits

- Ports take only a `TransactionScope`. Four adapters open their own ORM transaction (SSO provider store, maintenance
  schedule store, email template store, maintenance snapshot reader) and hand it on as `LegacyEngineTransactionScope`
  (`adapters/common/legacy-engine-transaction.ts`). No port names that type.
- The record port for plugins has no joins. A plugin reads several of its own tables with several calls.
- Transactions of one plugin wait for each other (a per-plugin advisory lock, across instances too). Core work and other
  plugins run in parallel.
- Tests against a real database may use the ORM (see the allowed locations above).

## API contract

A service never returns ORM entities. It maps them to a DTO, so a change of the schema does not change an answer by
accident. The contract is generated: `api:export-swagger` for HTTP and `api:export-asyncapi` for WebSockets. Generated
files and clients are not committed.

### Comparing the contract of two commits

`node scripts/dev/compare-api-contracts.mjs <base.json> <head.json>` diffs two generated `swagger.json` or `asyncapi.json`
files and prints only what a client could notice: paths and methods, parameters, request and response bodies, schemas,
properties, required fields, enum values, types and `$ref`s. Descriptions, examples, titles, tags, servers, the
document version and the order of keys are ignored. Each difference is `breaking` (something removed or made
stricter), `changed` (worth a review) or `added`; `--json` prints them as data and `--fail-on-breaking` makes the exit
status 1 when something is breaking.

Generate the two files on the commits to compare and keep them outside the repository (generated contracts are never
committed):

```bash
pnpm nx run api:export-swagger     # dist/apps/api-swagger/swagger.json
pnpm nx run api:export-asyncapi    # dist/apps/api/asyncapi.json
node scripts/dev/compare-api-contracts.mjs /tmp/base/swagger.json dist/apps/api-swagger/swagger.json
```

An empty report means that clients notice nothing.

### Tooling follows the selected backend

Everything that opens a database is routed through `DATABASE_TYPE`, and an unsupported value stops it before anything
is created or changed:

- The migration datasource (`database/datasource.ts`) uses the backend's migration track.
  `apps/api/migration-tracks.cjs` maps each database type to its track directory for the migration build
  (`api:build-migration-datasource`), so `api:migrations-run`, `api:migration-generate` and `api:migration-revert` build
  and run the track of the selected backend. A second backend adds its directory there and its `MigrationTrack`.
- The dev seed (`api:seed-dev`) and `main-secret` use a database provider (`apps/api/scripts/lib/database-provider.mjs`).
  `scripts/setup-dev-dependencies.sh`, `scripts/dev/setup-workspace.sh` and `scripts/dev/create-worktree.sh` validate
  `DATABASE_TYPE` first (`scripts/dev/check-database-type.sh`).
- Tests open databases through `apps/api/src/test-utils/test-database.ts`, which uses the backend's connection factory.

The real-database lifecycle tests live in `apps/api/src/e2e/migrations/`: a fresh install
(`postgres-fresh-install`), the import from older SQLite release states with data (`sqlite-to-postgres-older-states`),
the import at startup (`sqlite-startup-import`) and recovery after a failed import (`sqlite-to-postgres-recovery`).
`postgres-schema-parity.persistence.spec.ts` proves that the baseline equals the final SQLite schema.
