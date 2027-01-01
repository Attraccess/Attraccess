# Developing Plugins

<!-- llms-description: Reference for plugin developers: anatomy, SDKs, backend and frontend building blocks, reader UI, packaging and publishing. -->

A plugin extends Attraccess without changing Attraccess itself: new pages, new API addresses, automatic reactions. It has a **backend** half that runs in the server, a **frontend** half that runs in the browser, or both.

> [!TIP]
> New to plugins? Build and install one first: [Your First Plugin](plugins/first-plugin.md) shows how the parts fit together. This page is the reference.

```mermaid
flowchart TD
  accTitle: How the two halves of a plugin meet Attraccess
  subgraph Browser
    HW[Attraccess web app] <--> F[Frontend half<br>pages, slots, widgets]
  end
  subgraph Server
    HA[Attraccess API] <--> C[PluginContext<br>checks permissions] <--> B[Backend half<br>routes, events, hooks]
  end
  F -->|HTTP| B
```

The backend half reaches Attraccess only through the **PluginContext**, which checks a declared permission at every door.

## Find what you need

| I want to …                                       | Read                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| build my first plugin                             | [Your First Plugin](plugins/first-plugin.md)                                                       |
| write the manifest                                | [Anatomy of a plugin](#anatomy-of-a-plugin)                                                        |
| add an API address                                | [Backend plugins](#backend-plugins)                                                                |
| know which permission I need                      | [Backend plugin permissions](#backend-plugin-permissions)                                          |
| protect my routes with permissions of my own      | [Plugin-declared RBAC permissions](#plugin-declared-rbac-permissions)                              |
| react when somebody uses a machine                | [Typed system events](#typed-system-events)                                                        |
| read users, machines or settings                  | [Host data](#host-data), [Resource access queries](#resource-access-queries)                       |
| save data of my own                               | [Persistence](#persistence), [Plugin Storage](plugins/plugin-storage.md)                           |
| save a password or token                          | [Secrets](#secrets)                                                                                |
| send a message to users                           | [Notifications](#notifications), [Email templates](#email-templates)                               |
| use MQTT                                          | [MQTT subscriptions](#mqtt-subscriptions)                                                          |
| connect devices                                   | [Devices from Plugins](plugins/plugin-devices.md), [Bluetooth Transport](plugins/ble-transport.md) |
| read cards on devices of my own                   | [Card Authentication](plugins/card-authentication.md), [Plugin Readers](plugins/plugin-readers.md) |
| add a step to flows                               | [Flow nodes](#flow-nodes)                                                                          |
| ask or stop somebody before a start               | [Pre-start hook](#pre-start-hook)                                                                  |
| show something on card readers                    | [Reader UI and start hooks](#reader-ui-and-start-hooks)                                            |
| add a page or a sidebar entry                     | [Frontend plugins](#frontend-plugins), [Routes](#routes)                                           |
| add something to an existing page                 | [Slots](#slots-embedded-extension-points)                                                          |
| let people start a session on my own page         | [Start a session from your page](#start-a-session-from-your-page)                                  |
| offer a dashboard widget                          | [Dashboard widgets](#dashboard-widgets)                                                            |
| build tables, dialogs and buttons like Attraccess | [Shared UI components](#shared-ui-components)                                                      |
| translate my plugin                               | [Translations](#translations-and-language-switching)                                               |
| require a license                                 | [License requirements](#license-requirements)                                                      |
| pack and publish                                  | [Build, pack, and install](#build-pack-and-install)                                                |
| move an older plugin to SDK 2                     | [Migrating Plugins to SDK 2.0](plugins/migrating-to-2.md)                                          |

## Plugin SDKs

| Package                            | Install command                                   | Purpose                                                                   |
| ---------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------- |
| `@attraccess/plugins-backend-sdk`  | `npm install -D @attraccess/plugins-backend-sdk`  | Backend modules, `PluginContext`, typed events, permissions, test helpers |
| `@attraccess/plugins-frontend-sdk` | `npm install -D @attraccess/plugins-frontend-sdk` | Frontend plugin contract, routes, slots, API client                       |
| `@attraccess/plugins-frontend-ui`  | `npm install -D @attraccess/plugins-frontend-ui`  | The UI components and translation hooks Attraccess itself uses            |

Install them for development only. The running Attraccess server supplies the backend SDK and the UI library; do not bundle them (see [Packaging the backend](#packaging-the-backend) and [Packaging the frontend](#packaging-the-frontend)). The frontend SDK is small and is bundled with your code.

## Anatomy of a plugin

```mermaid
flowchart TD
  accTitle: The files of a plugin package
  P[Plugin package] --> M["package.json (npm)<br>plugin.json (ZIP)"]
  P --> B["dist/index.js<br>backend, CommonJS"]
  P --> F["frontend/remoteEntry.js<br>frontend, ES module"]
  F --> S["frontend/style.css<br>styles"]
```

A package needs a manifest and at least one of the two halves. The manifest depends on how the plugin is installed:

| Installed from                          | Manifest                                   |
| --------------------------------------- | ------------------------------------------ |
| An npm registry (marketplace)           | `package.json` with an `attraccess` object |
| A ZIP file, or a folder in `PLUGIN_DIR` | `plugin.json` in the root of the archive   |

Ship both files if you want to offer both ways.

### Package metadata

`package.json` declares the plugin's identity, version, entry points, host
versions, SDK peers, and permissions. It must include the `attraccess-plugin`
keyword and an `attraccess` object:

```json
{
  "name": "@example/plugin-hello-world",
  "version": "1.0.0",
  "keywords": ["attraccess-plugin"],
  "peerDependencies": {
    "@attraccess/plugins-backend-sdk": "^2.0.0-0",
    "@attraccess/plugins-frontend-sdk": "^2.0.0-0"
  },
  "attraccess": {
    "displayName": "Hello World",
    "host": "^2.0.0-0",
    "backend": "dist/index.js",
    "frontend": "frontend/remoteEntry.js",
    "styles": "frontend/style.css",
    "dashboardPaths": ["/hello-world"],
    "permissions": ["READ_USERS", "LISTEN_EVENTS"],
    "sdk": { "backend": "^2.0.0-0", "frontend": "^2.0.0-0" }
  }
}
```

| Field                                                | Required     | Notes                                                                                                       |
| ---------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------- |
| `name`                                               | yes          | Immutable npm package identifier.                                                                           |
| `version`                                            | yes          | Your plugin's semantic version.                                                                             |
| `keywords`                                           | yes          | Must contain `attraccess-plugin`; the marketplace finds plugins by it.                                      |
| `peerDependencies`                                   | yes          | The SDK of each half you ship, with the same range as in `attraccess.sdk`.                                  |
| `attraccess.displayName`                             | yes          | Name shown to people.                                                                                       |
| `attraccess.description`                             | no           | One sentence about the plugin.                                                                              |
| `attraccess.host`                                    | yes          | Range of compatible Attraccess versions. Its lowest version must be `2.0.0-0` or later.                     |
| `attraccess.sdk.backend` / `attraccess.sdk.frontend` | per half     | Range of the SDK versions the half was built for.                                                           |
| `attraccess.backend` / `attraccess.frontend`         | at least one | Entry point, relative to the package, without `..`.                                                         |
| `attraccess.styles`                                  | no           | Stylesheet. Must lie in the folder of the frontend entry point.                                             |
| `attraccess.dashboardPaths`                          | no           | Sidebar paths users may pin to their dashboard. See [Dashboard pins](#dashboard-pins).                      |
| `attraccess.dashboardWidgets`                        | no           | Ids of the dashboard widgets the plugin offers. See [Dashboard widgets](#dashboard-widgets).                |
| `attraccess.permissions`                             | no           | Backend capabilities you need (see [Permissions](#backend-plugin-permissions)). Defaults to `[]`.           |
| `attraccess.license`                                 | no           | License modules or a valid license the plugin requires (see [License requirements](#license-requirements)). |
| `attraccess.dependencies`                            | no           | Other plugins this one needs (see [Dependencies](#dependencies-on-other-attraccess-plugins)).               |

A package with an npm lifecycle script (`preinstall`, `install`, `postinstall`, `prepare` or `prepublishOnly`) is refused.

### The plugin.json manifest

A ZIP plugin, or a plugin in the plugins folder, says the same in `plugin.json`:

```json
{
  "name": "plugin-hello-world",
  "version": "1.0.0",
  "main": {
    "backend": { "directory": "dist", "entryPoint": "index.js" },
    "frontend": {
      "directory": "frontend",
      "entryPoint": "remoteEntry.js",
      "styles": "style.css",
      "dashboardPaths": ["/hello-world"]
    }
  },
  "attraccessVersion": { "min": "2.0.0-0" },
  "permissions": ["READ_USERS", "LISTEN_EVENTS"]
}
```

- `attraccessVersion` needs at least one of `min`, `max` and `exact`.
- `main.backend` and `main.frontend` are each optional, but one must be there. `styles`, `dashboardPaths` and `dashboardWidgets` belong to `main.frontend`.
- `permissions`, `license` and `dependencies` mean the same as in `package.json`.

## Dependencies on other Attraccess plugins

Declare plugin dependencies in `package.json` under `attraccess.dependencies`:

```json
{
  "attraccess": {
    "dependencies": [{ "name": "@example/3d-printer-core", "version": "^1.0.0", "required": true }]
  }
}
```

`name` is the immutable npm package identity, `version` is a semver range (not a dist-tag or URL), and `required` defaults to `true`. Duplicate identities are rejected. These entries represent installed Attraccess plugins with their own modules, permissions, migrations, and state. Keep ordinary JavaScript runtime dependencies in npm's top-level `dependencies`.

The marketplace resolves the entire required dependency graph before installation and displays the resolved versions, sources, classifications, and permissions for confirmation. Compatible installed plugins are reused; missing plugins are installed together. Conflicting installed versions are not automatically replaced. Cycles and incompatible ranges block the operation with an explanation. Dependencies resolve from the selected registry, so publish dependencies there too; an already-installed compatible dependency may come from another registry.

Optional dependencies (`required: false`) are not installed automatically and do not gate activation. If present, their versions must satisfy the declared range. Required dependencies load and migrate before their dependants. A missing, incompatible, quarantined, or failed required dependency keeps its dependants inactive; the Plugins settings page shows the failure. Repair the dependency and restart to reactivate its dependants.

Updates and downgrades must satisfy both the target version's dependencies and installed dependants' requirements. Removing a required dependency requires explicit confirmation of every direct and transitive dependant to remove in the same operation. Automatically installed dependencies remain ordinary plugins and are not automatically removed when their last dependant is removed. Package changes commit together; migrations and runtime activation run on restart, using the existing plugin lifecycle. Removing a plugin, however it was installed, keeps its data and secrets unless the administrator chooses to delete its data.

## License requirements

A plugin can require an Attraccess license. The host enforces the requirement with the same license logic as core
features (a valid license, optionally with named modules), so a plugin never re-implements a license check.

A plugin without its own license terms is under the core license (see the `LICENSE.md` of the repository), including
its [free use](getting-started/overview.md#licensing) by private individuals and small, proven non-profit organizations. A plugin with its own commercial license is not
covered by that non-profit permission: it ships its own `LICENSE.md` and declares its paid module as below. The
free license covers the core modules only and **never a plugin module**.

A module an administrator [switched off](settings/overview.md#modules) counts as missing: the plugin is not loaded, and `context.license` reports the module as absent. A refusal of a switched-off module has the code `LICENSE_MODULE_DISABLED`.

### Declaring a requirement

Add an optional `license` block. In a ZIP plugin it belongs in `plugin.json`; in an npm plugin it belongs in
`package.json` under `attraccess` (the host builds the manifest from it):

```json
{ "license": { "required": true, "modules": ["wago"] } }
```

| Field      | Type       | Meaning                                                                                                        |
| ---------- | ---------- | -------------------------------------------------------------------------------------------------------------- |
| `modules`  | `string[]` | License modules without which the plugin must not load at all. A non-empty list implies `required`.            |
| `required` | `boolean`  | The plugin needs a valid Attraccess license (the free one counts) but no specific module. Defaults to `false`. |

Anything declared here is a hard requirement. The host evaluates the license **once at startup**, before it loads any
plugin. If the requirement is not met, the plugin is not loaded at all: no backend, migrations, flow nodes, audit
domains, reader UI, hooks or frontend. **Settings → Plugins** shows it as **License missing**, with the missing modules.
If the license cannot be determined (no license, one that does not verify, unreadable settings), a gated plugin counts as
unlicensed. A fresh install has no license yet, so its gated plugins load only after it has one and has restarted. A plugin that has a required dependency on an unlicensed plugin does not load either; it shows the
usual dependency error.

Not loading for license reasons is not a failure: the plugin is not quarantined, and it loads after the next restart
once the license covers it. An invalid `license` block (wrong types, unknown keys) is a manifest error: the plugin does
not load (**Settings → Plugins** lists it with the error, so it can be deleted), and a ZIP upload is rejected with
HTTP 400. Hosts older than the plugin license support ignore the block. For
npm plugins, set `attraccess.host` to the first version that enforces it; the host checks that range on install. A ZIP
plugin's `attraccessVersion` is not compared with the host version, so an old host loads a ZIP plugin without the
gate.

When the license changes, the host checks the plugins again. It restarts automatically exactly when that changes whether
at least one gated plugin loads. There is no periodic re-check: an expired license is noticed at the next startup.

### Deciding at runtime

If a plugin should offer more or less depending on the license instead of not loading at all, it does **not** declare
the module in the manifest. It asks the host and decides itself. The host does not block the routes or UI of such a
plugin.

**Backend:** `context.license` (optional in the type, because older hosts do not provide it; it needs no permission):

| Member                          | Purpose                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `license.getLicense()`          | `{ valid, reason?, modules, usageLimits, isNonProfit }`. Never throws: when the license cannot be determined, `valid` is `false`.     |
| `license.hasModule(module)`     | `true` only if the license is valid and grants the module. `false` when it cannot be determined.                                      |
| `license.verify(requirements?)` | Resolves if the license is valid and satisfies `{ modules?, usageLimits? }`, otherwise throws a `PluginLicenseError` with a `reason`. |

Every call checks the license anew (locally, without a network request), so a plugin sees a changed license
without a restart. An invalid license reports no modules and no usage limits. In hot paths, such as per message or per
reader event, check once per operation rather than per item.

```ts
import { PluginLicenseError } from '@attraccess/plugins-backend-sdk';

// Offer the export only with the `reports` module. `false` on hosts without `context.license`.
if (!(await context.license?.hasModule('reports'))) throw new ForbiddenException('Requires the reports module');

// Or fail with the host's reason. Check for `context.license` first: on an older host, `?.verify` would do nothing.
if (!context.license) throw new ForbiddenException('This host cannot check the license');
try {
  await context.license.verify({ modules: ['reports'], usageLimits: { users: userCount } });
} catch (error) {
  if (error instanceof PluginLicenseError) throw new ForbiddenException(error.reason);
  throw error;
}
```

**Frontend:** `usePluginLicense()` from `@attraccess/plugins-frontend-sdk` reads `GET /api/license-data` (for a signed-in
user). It returns `{ license, isLoading, error, hasModule(module), refetch() }`; `hasModule` is `false` while loading or
when the license is unknown. Mounted hooks share one request for 30 seconds; `refetch()` asks again.
`fetchPluginLicense()` does the same request without React.

```tsx
import { usePluginLicense } from '@attraccess/plugins-frontend-sdk';
import { ModuleNotLicensed } from '@attraccess/plugins-frontend-ui';

function Reports() {
  const { hasModule, isLoading, error } = usePluginLicense();
  if (isLoading) return null;
  // A license that could not be read keeps the page; your API decides.
  if (error || hasModule('reports')) return <ReportsPage />;
  return (
    <ModuleNotLicensed
      title="Not included in the license"
      description="The license does not include Reports. Ask an administrator for a license that includes it."
    />
  );
}
```

`ModuleNotLicensed` from `@attraccess/plugins-frontend-ui` is the same state the host's own pages show when their
module is missing. Your plugin supplies the text. Pass `settingsLink` (`{ label, href: '/settings/license' }`) only to users who
may change the license.

## Backend plugins

A backend plugin runs **inside** the Attraccess server process. It exports a
default `PluginBackendModule` whose `register(context)` returns a NestJS
`DynamicModule`. The host imports that module into its dependency-injection
graph, so your controllers and providers behave like first-class parts of the
API.

```ts
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Auth, PLUGIN_CONTEXT, SystemEvent } from '@attraccess/plugins-backend-sdk';
import { Controller, DynamicModule, Get, Inject, Injectable, OnModuleInit } from '@nestjs/common';

@Injectable()
class HelloWorldService implements OnModuleInit {
  // The host hands each plugin its PluginContext under this token.
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  onModuleInit(): void {
    // Subscribe to a typed host event. Requires the LISTEN_EVENTS permission.
    this.context.onEvent(SystemEvent.RESOURCE_USAGE_STARTED, ({ resource, user }) => {
      this.context.logger.log(`Resource ${resource.id} usage started by user ${user.id}`);
    });
  }

  async greetUsers(): Promise<string[]> {
    // Host data is read through context.hostData as neutral values, never as
    // entities. The users group is gated behind READ_USERS.
    const names = await this.context.hostData.users.getDisplayNames([1, 2, 3, 4, 5]);
    return [...names.values()].map((name) => `Hello, ${name}!`);
  }
}

@Auth() // only signed-in users
@Controller('hello-world')
class HelloWorldController {
  // Always inject by an explicit token: esbuild writes no type metadata, so Nest cannot guess it.
  constructor(@Inject(HelloWorldService) private readonly service: HelloWorldService) {}

  @Get('greetings')
  async greetings(): Promise<{ greetings: string[] }> {
    return { greetings: await this.service.greetUsers() };
  }
}

class HelloWorldPluginModule {}

const plugin: PluginBackendModule = {
  register(context: PluginContext): DynamicModule {
    return {
      module: HelloWorldPluginModule,
      controllers: [HelloWorldController],
      providers: [{ provide: PLUGIN_CONTEXT, useValue: context }, HelloWorldService],
    };
  },
};

export default plugin;
```

Attraccess puts `/api` in front of your controller path, so this example answers at `GET /api/hello-world/greetings`.

> [!WARNING]
> A route without `@Auth()`, `@AuthAny()` or `@SessionAuth()` is open to everybody who can reach the server. Put one on every controller, see [Using the keys](#using-the-keys).

### Validating request bodies

Type a request body as a **class** with [`class-validator`](https://github.com/typestack/class-validator) rules. An interface, a type alias or an inline type does not exist at runtime, so nothing can check it.

```ts
import { Body, Post, ValidationPipe } from '@nestjs/common';
import { ApiBody, ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';

class GreetingDto {
  @ApiProperty({ type: String })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  shout?: boolean;
}

// In the controller:
@Post('greetings')
@ApiBody({ type: GreetingDto })
greet(@Body(new ValidationPipe({ expectedType: GreetingDto, whitelist: true, transform: true })) body: GreetingDto) {
  return { greeting: body.shout ? body.name.toUpperCase() : body.name };
}
```

A wrong body is answered with `400` and a message per field, and unknown fields are dropped.

- **Name the class for the pipe.** The server's own validation only knows the class when the build writes it into the bundle, and esbuild does not. `expectedType` needs no such information. The build of the plugins in this repository (`apps/plugins/scripts/esbuild-backend.mjs`) writes it, so those use a plain `@Body() body: GreetingDto`.
- **Name it for the API documentation too.** Without `@ApiBody({ type: GreetingDto })` the documentation shows no body, and AI assistants cannot fill one in. The build in this repository makes it unnecessary.
- **Lists need their own pipe.** Use `@Body(new ParseArrayPipe({ items: GreetingDto, whitelist: true })) body: GreetingDto[]`. A `GreetingDto[]` or `Partial<GreetingDto>` on its own is not checked, and the build in this repository refuses it.
- **Types are strict.** `"false"` is not accepted for a boolean, nor `123` for a string.
- **Give every `@ApiProperty` a `type`.** The API documentation cannot work it out from the bundle.
- **`@Query()` classes are checked the same way.** Query values are text and are not converted on their own: use `@Type(() => Number)` for a number. For a boolean, write your own `@Transform`, because `@Type(() => Boolean)` turns `"false"` into `true`.

### The PluginContext

`register(context)` receives a `PluginContext` — your gateway to the host:

| Member                                                    | Purpose                                                                                                                                                                        | Permission               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| `context.manifest`                                        | Your plugin's name, version, id and directory.                                                                                                                                 | none                     |
| `context.hostVersion`                                     | Version of the running Attraccess host, the one plugin compatibility is checked against. Optional in the type, so handle `undefined`.                                          | none                     |
| `context.logger`                                          | Logger prefixed with your plugin name.                                                                                                                                         | none                     |
| `context.storage`                                         | Record port for the tables your plugin declares. See [Plugin Storage](plugins/plugin-storage.md).                                                                              | `PLUGIN_STORAGE`         |
| `context.persistence`                                     | Atomic transactions over your storage and host ports, with a post-commit hook. See [Persistence](#persistence).                                                                | `PLUGIN_STORAGE`         |
| `context.secrets`                                         | Encrypt and decrypt passwords and tokens of your plugin. See [Secrets](#secrets).                                                                                              | `MANAGE_SECRETS`         |
| `context.hostData`                                        | Read-only lookups of host data (resources, users, settings, flow nodes) as neutral models. See [Host data](#host-data).                                                        | per group (see below)    |
| `context.onEvent(event, handler)`                         | Subscribe to a typed `SystemEvent`.                                                                                                                                            | `LISTEN_EVENTS`          |
| `context.emitEvent(event, payload)`                       | Emit a typed `SystemEvent`.                                                                                                                                                    | `EMIT_EVENTS`            |
| `context.events`                                          | The raw shared event bus (restricted surface).                                                                                                                                 | per-method               |
| `context.get(token)`                                      | Resolve an arbitrary host provider by token.                                                                                                                                   | `RESOLVE_HOST_PROVIDERS` |
| `context.getMqttServerConfig(serverId)`                   | Resolve an MQTT server's connection settings including the decrypted password, or `null` for an unknown server.                                                                | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.subscribe(serverId, topicFilter, handler)`  | Subscribe through the host's shared MQTT connection; resolves after broker acknowledgement.                                                                                    | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.publish(serverId, topic, payload, options)` | Publish through the host's shared MQTT connection.                                                                                                                             | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.onConnection?.(serverId, listener)`         | Be told when the connection to the server is lost or back, not its current state. Optional: check before use.                                                                  | `ACCESS_MQTT_SERVERS`    |
| `context.mqtt.refreshConnection?.(serverId)`              | Reconnect with the current server settings and restore all subscriptions, for example after a changed password. Optional: check before use.                                    | `ACCESS_MQTT_SERVERS`    |
| `context.getMqttCredentialProvisioning()`                 | Create, rotate and revoke broker accounts for your devices. See [Broker accounts for devices](#broker-accounts-for-devices).                                                   | `ACCESS_MQTT_SERVERS`    |
| `context.flows.trigger(nodeType, matches, payload)`       | Start the flows that contain a trigger node of your plugin. See [Flow nodes](#flow-nodes).                                                                                     | `TRIGGER_FLOWS`          |
| `context.liveUpdates`                                     | Push changes to open pages. Optional: check before use. See [Live updates](#live-updates).                                                                                     | none                     |
| `context.notifications.dispatch(request)`                 | Notify users under a category your plugin declared. See [Notifications](#notifications).                                                                                       | `SEND_NOTIFICATIONS`     |
| `context.startBlocked.invalidate({ resourceId })`         | Tell open resource pages that your `startBlockedQuery` answer changed. See [Start-blocked state](#start-blocked-state).                                                        | `ACCESS_HOOKS`           |
| `context.readerUi.invalidate({ resourceId?, readerId? })` | Draw your widgets on card readers again. See [Reader UI](#reader-ui-and-start-hooks).                                                                                          | `READER_UI`              |
| `context.resourceAccess`                                  | Read-only authorization, maintenance and session queries. See [Resource access](#resource-access-queries).                                                                     | `ACCESS_RESOURCES`       |
| `context.license`                                         | Query the license (`getLicense`, `hasModule`, `verify`). Optional: older hosts do not provide it. See [License requirements](#license-requirements).                           | none                     |
| `context.ble`                                             | Bluetooth transport through Attractap readers: profiles, endpoints, sessions. See [Bluetooth Transport for Plugins](plugins/ble-transport.md).                                 | `BLE_TRANSPORT`          |
| `context.cards`                                           | Authenticate NFC cards held to your plugin's own devices. See [Card Authentication for Plugins](plugins/card-authentication.md).                                               | `CARD_AUTHENTICATION`    |
| `context.devices`                                         | Offer the devices of your plugin to flows, the device pages and resource pages. Needs Attraccess 2.1.0-beta.0 or later. See [Devices from Plugins](plugins/plugin-devices.md). | none                     |
| `context.resourceHealth`                                  | Set, clear and list your plugin's own health entries on resources. Optional: older hosts do not provide it. See [Resource health](#resource-health).                           | `REPORT_RESOURCE_HEALTH` |
| `context.readers`                                         | Register your plugin's own card readers and run their action on their resource for a card authenticated on them. See [Plugin Readers](plugins/plugin-readers.md).              | `READER_DEVICES`         |
| `context.scada`                                           | Add your plugin's own data to the SCADA feed. Optional: older hosts do not provide it. See [SCADA feed data](#scada-feed-data).                                                | `PUBLISH_SCADA_DATA`     |
| `context.audit`                                           | Record entries in the audit domains your plugin declares, and read your own entries back. See [Audit entries](#audit-entries).                                                 | none (`auditDomains`)    |

> [!WARNING]
> A plugin has no database access. Keep data of your own in declared tables through `context.storage`
> (see [Plugin Storage](plugins/plugin-storage.md)) and read host data through the host ports. Never open your own
> database connection or instantiate a second `EventEmitter`. The SDK has no TypeORM, no `DataSource`, no
> `Repository`, no raw SQL and no host entity classes.

### Backend plugin permissions

A backend plugin runs arbitrary code inside the host process, so every host
capability it touches must be declared up front in the manifest's `permissions`
array. At runtime the host hands your plugin a **guarded** `PluginContext`:
accessing a capability whose permission you did not declare throws a clear error
naming the missing permission.

| Permission               | Grants access to                                                                                                                                                                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `READ_USERS`             | `context.hostData.users` — read user names, languages, account state and role-based permission holders.                                                                                                                                             |
| `ACCESS_RESOURCES`       | `context.hostData.resources` — read resources — and the read-only `context.resourceAccess` queries. See [Resource access](#resource-access-queries).                                                                                                |
| `READ_SETTINGS`          | `context.hostData.settings` — read application settings.                                                                                                                                                                                            |
| `PLUGIN_STORAGE`         | `context.storage` and `context.persistence`: the declared tables of your own plugin and transactions over them. No access to core tables. See [Plugin Storage](plugins/plugin-storage.md).                                                          |
| `MANAGE_SECRETS`         | `context.secrets` — encrypt and decrypt secret material of your plugin. See [Secrets](#secrets).                                                                                                                                                    |
| `TRIGGER_FLOWS`          | `context.flows.trigger(...)` and `context.hostData.flows` (flow node lookups).                                                                                                                                                                      |
| `EMIT_EVENTS`            | `context.emitEvent(...)` and `context.events.emit(...)` / `emitAsync(...)`.                                                                                                                                                                         |
| `LISTEN_EVENTS`          | `context.onEvent(...)` and `context.events.on(...)` / `once(...)` / ...                                                                                                                                                                             |
| `RESOLVE_HOST_PROVIDERS` | `context.get(token)` — resolve arbitrary host services by token.                                                                                                                                                                                    |
| `ACCESS_MQTT_SERVERS`    | `context.getMqttServerConfig(serverId)`, everything in `context.mqtt` and `context.getMqttCredentialProvisioning()` — use an MQTT server through the host's shared connection and read its credentials.                                             |
| `READER_UI`              | `context.readerUi.invalidate(...)` and the `readerUi` provider — show widgets on Attractap reader screens. See [Reader UI](#reader-ui-and-start-hooks).                                                                                             |
| `ACCESS_HOOKS`           | The `preStartHook`, `sessionEndHook`, `startBlockedQuery` and `startCapacityHook` — ask for a confirmation or block a session start, and show a blocked start in the UI. See [Reader UI](#reader-ui-and-start-hooks).                               |
| `SEND_NOTIFICATIONS`     | `context.notifications.dispatch(...)` — send in-app, push and email notifications under categories the plugin declares, and declare editable email templates. See [Notifications](#notifications).                                                  |
| `BLE_TRANSPORT`          | `context.ble` — use the Bluetooth radio of Attractap readers an administrator opened for plugins, limited to the BLE profiles your plugin registers. See [Bluetooth Transport for Plugins](plugins/ble-transport.md).                               |
| `CARD_AUTHENTICATION`    | `context.cards` — authenticate NFC cards held to your plugin's own devices with the Attraccess card keys; your plugin gets the card and its owner, never the keys. See [Card Authentication for Plugins](plugins/card-authentication.md).           |
| `READER_DEVICES`         | `context.readers` — register your plugin's own card readers; a card authenticated on one runs its action on its assigned resource for the card owner, with the same checks as an Attractap reader. See [Plugin Readers](plugins/plugin-readers.md). |
| `REPORT_RESOURCE_HEALTH` | `context.resourceHealth` — set and clear your plugin's own health entries on resources. See [Resource health](#resource-health).                                                                                                                    |
| `PUBLISH_SCADA_DATA`     | `context.scada` — publish your plugin's own data to SCADA systems, and get the pseudonym a feed uses for a user. See [SCADA feed data](#scada-feed-data).                                                                                           |

What the permissions do not open:

- `PLUGIN_STORAGE` covers your **own** declared tables only. It does not include `READ_USERS`,
  `ACCESS_RESOURCES`, `READ_SETTINGS` or `TRIGGER_FLOWS`: each `hostData` group checks its own permission when a
  method is called. There is no way to read arbitrary host tables.
- The event bus is exposed as a **restricted** surface. Only `emit`/`emitAsync`
  (under `EMIT_EVENTS`) and the listener methods `on`, `once`, `addListener`,
  `prependListener`, `prependOnceListener`, `many`, `prependMany`, `onAny`,
  `prependAny`, `off`, `offAny`, `removeListener`, `waitFor` (under
  `LISTEN_EVENTS`) are available. Bulk operations like `removeAllListeners` are
  not exposed.
- Declaring an unknown permission value makes the plugin fail to load.

> [!WARNING]
> Request the minimum set of permissions your plugin needs. Administrators see
> every permission a plugin requests on the Plugins page before trusting it.

### Plugin-declared RBAC permissions

The manifest `permissions` above are **host capabilities** your plugin code may use. RBAC permission keys are a
different thing: they decide which **users and API tokens** may call your routes, open your pages and subscribe to
your live topics. A plugin can declare its own keys instead of reusing broad core keys such as
`system.plugins.manage`. The host adds them to the permission catalog, so administrators see them in the role editor
and the API-token picker, grouped under the plugin's name.

#### Declaring keys

Declare the keys once with `definePluginPermissions` and export the declaration as `permissions` on the backend
module:

```typescript
// backend/permissions.ts
import { definePluginPermissions } from '@attraccess/plugins-backend-sdk';

export const ACME_PERMISSIONS = definePluginPermissions({
  // Optional group label in the role editor; defaults to the plugin name from the manifest.
  category: { en: 'Acme widgets', de: 'Acme-Widgets' },
  permissions: [
    {
      key: 'acme.widgets.read',
      label: { en: 'View widgets', de: 'Widgets anzeigen' },
      description: { en: 'View widgets and their status', de: 'Widgets und ihren Status anzeigen' },
      defaultRoles: ['administrator', 'resource-manager'],
    },
    {
      key: 'acme.widgets.manage',
      label: { en: 'Manage widgets', de: 'Widgets verwalten' },
      description: { en: 'Create, change and delete widgets', de: 'Widgets anlegen, ändern und löschen' },
    },
  ],
});

export const WIDGETS_READ = ACME_PERMISSIONS.keys['acme.widgets.read'];
export const WIDGETS_MANAGE = ACME_PERMISSIONS.keys['acme.widgets.manage'];
```

```typescript
// backend/plugin.ts
const plugin: PluginBackendModule = {
  permissions: ACME_PERMISSIONS,
  register(context) {
    /* … */
  },
};
```

Every key needs an English and a German label and description; the role editor shows them in the user's language.

#### Key format and collision rules

The host validates the declaration when it loads the plugin:

- A key is lowercase dotted segments with at least two segments (`PLUGIN_PERMISSION_KEY_PATTERN`,
  `^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$`), at most 100 characters. Prefix keys with your plugin's name.
- A key must not equal a core key and must not start with a reserved core namespace
  (`RESERVED_PERMISSION_NAMESPACES`): `resources.`, `users.`, `system.`, `billing.`.
- A plugin must not declare the same key twice.
- A key belongs to the first plugin that registered it. Another plugin declaring it later is rejected, even while
  the owner is uninstalled.
- `defaultRoles` may name system roles only (`PLUGIN_PERMISSION_DEFAULT_ROLES`): `user`, `resource-manager`,
  `user-manager`, `billing-manager`, `system-admin`, `administrator`.

A violation fails only your plugin's load: it is quarantined with an error naming the key and the rule, and the host
and every other plugin keep running.

#### Default roles

- `defaultRoles` are granted **only when the key is registered for the first time**. Later boots never add the grant
  again, so an administrator who removes a key from a role keeps it removed.
- The `administrator` role always holds every available plugin key, whether you list it or not. The host re-asserts
  this on every boot, which keeps the "last administrator" safeguards working.
- Custom roles never receive plugin keys automatically. Tell administrators in your plugin's documentation which
  keys to add to their custom roles.

Plugin keys reach SSO users through roles, like core keys: SSO maps provider groups to roles, not to permission keys.

#### When a plugin is unavailable

When a plugin is uninstalled (however it was installed), quarantined or fails to load, or a newer version no
longer declares a key, its keys become **unavailable**:

- They disappear from the permission catalog, the role editor and the API-token picker.
- They grant nothing, even to roles and API tokens that hold them.
- The role and API-token grants stay in the database. Saving a role or a token in the UI keeps the hidden grants.
- When the plugin loads again, the keys and all their grants come back.

Uninstalling a plugin keeps its own data, however it was installed, unless the administrator chooses to delete it (the
host then drops its recorded tables and deletes its readers and BLE endpoints). Either way its permission rows and grants stay. A plugin cannot write to the core RBAC tables (`permission`, `role_permission`,
`api_token_permission`): it has no access to core tables, the host manages them.

#### Using the keys

The keys from `definePluginPermissions` are typed, so the auth decorators accept them without casts:

```typescript
import { Auth, AuthAny, SessionAuth } from '@attraccess/plugins-backend-sdk';

@Controller('acme/widgets')
export class WidgetsController {
  @Get()
  @Auth(WIDGETS_READ)
  list() {}

  @Post()
  @Auth(WIDGETS_MANAGE)
  create() {}

  // Session only: API tokens are refused even when they carry the key.
  @Get('secret-export')
  @SessionAuth(WIDGETS_MANAGE)
  exportSecret() {}
}
```

A route needs one of these decorators, or it is open to everybody:

| Decorator                | Who gets in                                              |
| ------------------------ | -------------------------------------------------------- |
| `@Auth()`                | Any signed-in user or API token                          |
| `@Auth(KEY_A, KEY_B)`    | Callers who hold **all** the keys                        |
| `@AuthAny(KEY_A, KEY_B)` | Callers who hold **at least one** of the keys            |
| `@SessionAuth(KEY)`      | Only people signed in to the web app, never an API token |

Routes that API tokens may call are also offered to AI assistants as [MCP tools](developer/mcp.md). Add
`@NotAnMcpTool('reason')` to a route that handles secrets.

Without the key, the route answers `403` before your handler runs. API tokens work as for core keys: a token's scope
may only contain keys its owner holds, and a request gets the keys in both the scope and the owner's current
permissions. `context.resourceAccess.hasPermission(principal, WIDGETS_READ)` accepts the keys as well.

Live topics check them in `authorize`, which runs on every subscription and every lease renewal. Live updates are
session-only, so API tokens cannot subscribe:

```typescript
context.liveUpdates.register({
  topic: 'widgets',
  identifier: 'none',
  authorize: (_subscription, user) => {
    if (!user.effectivePermissions?.has(WIDGETS_READ)) throw new ForbiddenException();
  },
  source: () => widgets$,
});
```

In the frontend, gate routes with the plain key strings. `authRequired` takes one key or an array meaning "any of
these", and a sidebar entry follows its route. To hide controls inside a page, read the user's permissions from the
auth data the host passes to `onApiAuthStateChange`:

```tsx
import { hasPluginAuthPermission } from '@attraccess/plugins-frontend-sdk';

getRoutes(): RouteConfig[] {
  return [{ path: '/widgets', authRequired: ['acme.widgets.read', 'acme.widgets.manage'], element: <WidgetsPage /> }];
}

onApiAuthStateChange(authData: AttraccessFrontendPluginAuthData | null): void {
  this.canManage = hasPluginAuthPermission(authData, 'acme.widgets.manage');
}
```

Keep the key strings in a module without SDK imports if both halves of your plugin share it, so the frontend bundle
does not pull in the backend SDK.

Holders of any plugin key count as **privileged** for two-factor authentication, like every key outside
`resources.*`. If your deployment requires 2FA for privileged users, granting a plugin key requires them to enroll.

### Errors during startup

A throw or a rejected promise in `onModuleInit` or `onApplicationBootstrap`, of any class of your module or of a module
it imports, **disables your plugin**: Attraccess restarts without it and shows the message under **Settings → Plugins**
(see [A plugin that fails during startup](plugins/installing-plugins.md#a-plugin-that-fails-during-startup)). A global
module, or one your plugin shares with the host or another plugin, is not assigned to your plugin this way. If Attraccess
cannot tell the plugin from the stack trace either, a failure there can disable all active plugins.

Do not let a missing optional dependency, such as an MQTT server that is not configured or a broker that cannot be
reached, throw out of these hooks. Catch the error, log it and keep running. If it affects particular resources, you can
also report it through [resource health](#resource-health). This also covers errors of host services you await. The host
does not retry a failed `context.mqtt.subscribe`, so retry it yourself if you need the messages later. A call to a broker
that cannot be reached takes several seconds to fail, and delays the startup if you await it. A promise you start without
awaiting it, a timer or an event handler is not covered: an error there is yours to catch.

### Typed system events

Attraccess tells plugins what happens, for example when somebody starts using a machine:

- `context.onEvent(event, handler)` — subscribe; the handler receives the typed
  payload and returns a `SystemEventSubscription` whose `off()` detaches it.
  Requires `LISTEN_EVENTS`.
- `context.emitEvent(event, payload)` — emit; the payload is type-checked against
  the event. Requires `EMIT_EVENTS`.

```ts
import { SystemEvent } from '@attraccess/plugins-backend-sdk';

const subscription = context.onEvent(SystemEvent.RESOURCE_USAGE_STARTED, ({ resource, user }) => {
  context.logger.log(`Resource ${resource.id} usage started by user ${user.id}`);
});

// later, to stop listening:
subscription.off();
```

The host emits at least `SystemEvent.RESOURCE_USAGE_STARTED` and
`SystemEvent.RESOURCE_USAGE_ENDED` when usage sessions begin and end. A handler
that throws is **isolated** by the host — its error is logged and never breaks
the core flow that emitted the event.

Further events (all require `LISTEN_EVENTS`, times are `Date` values):

| Event                                           | Payload                                                                                           | Fires                                                                                                                                                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SystemEvent.MAINTENANCE_CHANGED`               | `{ resourceId, maintenanceId, action: 'created' \| 'updated' \| 'finished', startTime, endTime }` | After a maintenance window was created or finished. Only `created` and `finished` are sent. `endTime` is the expected end (or `null`) on `created` and the completion time on `finished`; a maintenance never ends by time.                        |
| `SystemEvent.RESOURCE_HEALTH_CHANGED`           | `{ resourceId, status, previousStatus, reason, identifier }`                                      | Only on a real status transition of a health entry.                                                                                                                                                                                                |
| `SystemEvent.RESOURCE_USAGE_SESSION_STARTED`    | `{ resourceId, usageId, userId, startTime, supervisorUserId }`                                    | A user started a session on an idle resource (not a takeover). `supervisorUserId` is set for supervised starts.                                                                                                                                    |
| `SystemEvent.RESOURCE_USAGE_SESSION_TAKEN_OVER` | `{ resourceId, usageId, userId, startTime, previousUsageId, previousUserId }`                     | A user took over a running session. Fires for the **new** user.                                                                                                                                                                                    |
| `SystemEvent.RESOURCE_USAGE_SESSION_ENDED`      | `{ resourceId, usageId, userId, startTime, endTime, reason: 'ended' \| 'taken_over' }`            | A session ended, explicitly or because it was taken over.                                                                                                                                                                                          |
| `SystemEvent.RESOURCE_SESSION_LIMIT_CHANGED`    | `{ resourceId, previousLimit, newLimit, actorUserId }`                                            | After commit, when the effective session limit of a resource changed (`maxParallelSessions`, or a type change that changes the limit). The limit is 1 for doors and other non-machine types. `actorUserId` is `null` when no user made the change. |

### Host data

`context.hostData` answers read-only questions about host data with neutral models and plain values, never entities or
query handles. Each group checks its own permission when a method is called.

| Group                | Permission         | Methods                                                                                                                                                                                                                                                                                                 |
| -------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hostData.resources` | `ACCESS_RESOURCES` | `get(id, scope?)` (a `PluginResourceModel` or `null`; with a transaction scope it reads inside that transaction), `getNames(ids)`, `filterVisible(userId, ids, { seeAll? })`, `filterRequiringSupervision(ids)`, `listIdsInGroups(groupIds)`, `countUnhealthyEntries(id)`, `listIntroducerUserIds(id)`. |
| `hostData.users`     | `READ_USERS`       | `getUsernames(ids)` (kept for compatibility), `getDisplayNames(ids)` (a map of user id to display name: "First Last", or the username), `getLocales(ids)`, `isActive(id)` (exists, not deleted, not disabled), `listIdsWithAnyPermission(keys)`.                                                        |
| `hostData.settings`  | `READ_SETTINGS`    | `getApp(key)`: the trimmed value of an application setting, or `null`.                                                                                                                                                                                                                                  |
| `hostData.flows`     | `TRIGGER_FLOWS`    | `findNodes(query)`: flow nodes by `type`, `typePrefix`, `dataEquals`, `dataIn`, `resourceId`, `excludeResourceId`, `excludeFlowId`, `orderById` and `limit`, as `{ id, type, resourceId, resourceName, flowId, flowName, data }`.                                                                       |

`hostData.resources.filterVisible` is **deprecated**: it applies only the hidden-group rule, not the machine list setting.
Its behaviour is unchanged for existing plugins; use [Machine visibility](#machine-visibility) instead.

`PluginUserModel` (`id`, `username`, `firstName`, `lastName`, `displayName`, `locale`, `isDisabled`; `displayName` is the computed "First Last" or the username, show it to people) and `PluginResourceModel` (`id`, `name`, `type`,
`description`, `allowTakeOver`, `maxParallelSessions`, `supervisionMode`) come from `@attraccess/application-models` and
are re-exported by the SDK root. They are also the payload of the `RESOURCE_USAGE_STARTED` and `RESOURCE_USAGE_ENDED`
events and the user of `AuthenticatedRequest` (`AuthenticatedUser`, with the same name fields): tokens, contact data and other account fields never reach plugin code.

### Resource access queries

`context.resourceAccess` (permission `ACCESS_RESOURCES`) answers read-only
authorization and state questions with the same logic the core uses to authorise
a session start, so plugin decisions never drift from it.

Methods marked with `principal` take either a user id or the request's user
(`PluginAccessPrincipal = number | { id, effectivePermissions? }`). **Pass
`request.user` for request-driven checks** so API-token scopes apply: an API
token only carries the permissions it was created with, and permission-based
grants are limited to that set (intersected with the user's current
permissions), exactly as on core routes. Introducer/maintainer roles and
introductions still count. A plain user id resolves the user's full RBAC
permissions; use it for background work such as schedulers. Unknown users and
resources yield negative answers (`false`, all-false, `[]`) rather than errors.

| Method                                          | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canStart(principal, resourceId)`               | `{ allowed, requiresSupervision, supervisionAllowed }`. Covers introductions, retraining blocks, introducers/maintainers, `resources.update` and the supervision mode. It does **not** consider live maintenance or health.                                                                                                                                                                                                                                                      |
| `canMaintain(principal, resourceId)`            | Whether the user can manage maintenance of the resource (`resources.maintenance.manage`, introducer/maintainer of the resource or one of its groups). Same check as core's maintenance API.                                                                                                                                                                                                                                                                                      |
| `canSeeUsageAttribution(principal, resourceId)` | Whether the user may see **who** is using the resource: core's rule for the current user's name in the resource UI and API (`resources.update`/`resources.access.manage`, people introduced to the machine, everybody when the instance shows activity to all). `false` where the user sees only free/in use (supervised-use machines in "introduced" mode), when the activity is hidden from the user and for unknown resources. Does not check hidden groups or account state. |
| `hasPermission(principal, permission)`          | Whether the user holds an RBAC permission such as `resources.update`, limited to the request's scope.                                                                                                                                                                                                                                                                                                                                                                            |
| `listResourceIdsIntroduced(principal)`          | Resources the user is introduced to in the sense of `canStart` (valid introduction, introducer/maintainer, `resources.update`).                                                                                                                                                                                                                                                                                                                                                  |
| `listResourceIdsMaintained(principal)`          | Resources whose maintenance the user can manage.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `getMaintenanceWindows(resourceId, from, to)`   | Windows overlapping `[from, to)` as `{ maintenanceId, resourceId, startTime, endTime \| null, reason \| null }`. A finished maintenance covers `[startTime, completion)`; an unfinished one `[startTime, expected end)` while that end is ahead, else it is open-ended (`endTime: null`) until finished. `endTime` is that window end.                                                                                                                                           |
| `getActiveSessions(resourceId)`                 | Running sessions `{ usageId, userId, startTime }`, earliest first.                                                                                                                                                                                                                                                                                                                                                                                                               |

#### Machine visibility

Whatever tells a person that a machine exists (a list, a page, a feed, an export) has to follow the instance's **Who can
see the machine list** setting and the hidden resource groups. Do not rebuild either rule: ask the host for the
resources the person may see. These methods are part of `context.resourceAccess` (permission `ACCESS_RESOURCES`); the
principal is described above.

| Method                                     | Returns                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `listVisibleResourceIds(principal)`        | The ids of every resource the principal may see.                                                                                         |
| `filterVisible(principal, resourceIds)`    | The existing, visible ids among `resourceIds`, in the given order. Call it once for a whole list instead of `canSee` per entry.          |
| `canSee(principal, resourceId)`            | Whether the resource exists and the principal may see it.                                                                                |
| `getResourceListScope(principal)`          | `all` or `permitted`: whether the setting narrows the principal's machine list. Use it to allow a selection that means "every resource". |
| `filterVisibleGroups(principal, groupIds)` | The resource groups among `groupIds` that core would list for the principal, in the given order.                                         |

The first three combine core's machine list rule (`resources.update` and `resources.access.manage` holders pass it for
every machine; in the `authenticated` mode so do `resources.read` holders; everyone else passes it for what they are
introduced to, introduce or maintain, currently use, and machines that allow or require supervision) with the
hidden-group rule, so both must pass. Under the hidden-group rule, a machine that is only in hidden groups also needs
`resources.update`, or an introducer role or introduction on one of those groups. `getResourceListScope` looks only at
the setting: `all` does not mean the principal may see every machine. Pass `request.user` for
request work and a user id for background work done for a person, such as rendering their calendar feed. Unknown users
see nothing.

Routes with the machine id in their path take the `@ResourceVisible()` decorator. For a signed-in request it answers a
resource the caller cannot see with the same 404 as core (`ResourceNotFoundException`), before your handler runs. It
needs no plugin permission. It reads `:resourceId`; pass the parameter name for another one. It only checks an id made
of plain digits and passes anything else on, so the route must read the parameter with `ParseIntPipe`, which rejects
non-integer text with `400`:

```ts
@Auth()
@Controller('widgets')
class WidgetsController {
  @Get('resources/:resourceId/widgets')
  @ResourceVisible()
  list(@Param('resourceId', ParseIntPipe) resourceId: number) {}

  @Get('resources/:id/diagnostics')
  @ResourceVisible('id')
  diagnostics(@Param('id', ParseIntPipe) id: number) {}
}
```

For a machine named in a body or query, check `canSee` yourself and throw `ResourceNotFoundException`. A test that
builds your Nest module has to provide `PLUGIN_RESOURCE_VISIBILITY_HOST` (a `PluginResourceVisibilityHost`) from a
`@Global()` module, as the host does. These APIs need Attraccess `2.0.0-beta.2` or later: declare that as
`attraccessVersion.min` and in `attraccess.host`.

### Persistence

A plugin has no database access. Data of your own lives in tables the plugin declares and reads and writes through
`context.storage` (permission `PLUGIN_STORAGE`); the host owns the engine, the DDL, the migrations and the backups.
Declaring the tables, writing the neutral migrations and the full port are described in
[Plugin Storage](plugins/plugin-storage.md). In short:

```ts
import { definePluginStorage, f, step, table } from '@attraccess/plugins-backend-sdk';

const bookings = table({ id: f.id(), slot: f.string(), userId: f.integer() });
const storage = definePluginStorage({
  tables: { bookings },
  migrations: [{ version: 1, name: 'create-bookings', steps: [step.createTable('bookings', bookings)] }],
});

const plugin: PluginBackendModule = {
  storage,
  register(context) {
    const { bookings } = context.storage.open(storage);
    /* ... */
  },
};
```

`context.persistence` (permission `PLUGIN_STORAGE`) has a single member, `transaction(work)`. It runs `work(scope)` in
one atomic transaction that commits when `work` resolves and rolls back when it throws. `scope.afterCommit(callback)`
runs only after the commit. It exposes no connection, repository, query API or engine information.

A plugin whose declaration breaks the rules (a TypeORM migrations entry, `persistence.backends`, a bundle importing
TypeORM, the removed `DATABASE_ACCESS` permission, a forbidden table name) is refused before anything of it is registered,
migrated or started, and no data changes. See [Migrating Plugins to SDK 2.0](plugins/migrating-to-2.md#refusals).

#### Uninstall, plugin id and protected data

Uninstalling your plugin keeps its data (its tables, readers and BLE endpoints) by default, the same for every install
type: a reinstall, by npm, marketplace, ZIP or the plugins folder, continues with it. The administrator may delete the
data on uninstall or later; the host then drops exactly the tables your committed migrations created, and deletes your
readers and BLE endpoints. You write no cleanup code.

Your plugin's id (`manifest.id`, the key of `context.secrets`, your readers and BLE endpoints) is derived from your
plugin name, not from how it was installed, so switching install type keeps secrets readable. Values encrypted with an
id from before this rule stay readable: decryption also tries the plugin's earlier, folder-derived ids.

If losing your data does harm beyond your plugin, declare it protected with `protection: { reason: { en, de } }` in
`definePluginStorage`. Deleting it then needs the plugin name typed in the core UI and the API refuses the delete
without that confirmation; uninstalling with the data kept is never blocked. See
[Protected data](plugins/plugin-storage.md#protected-data).

### Transactions

`persistence.transaction(work)` (permission `PLUGIN_STORAGE`) runs `work(scope)` in one transaction. It commits when `work` resolves and rolls back when it throws, which makes
check-then-write sequences such as overlap checks race-free. Pass `{ scope }` to every storage call that must take part:

```ts
const { bookings } = context.storage.open(storage);
await context.persistence.transaction(async (scope) => {
  const clash = await bookings.count({ slot: { gte: from, lt: to } }, { scope });
  if (clash > 0) throw new ConflictException('OVERLAP');
  await bookings.insert(newBooking, { scope });
  // Runs only after the commit, never on rollback. Failing callbacks are logged and do not undo the commit.
  scope.afterCommit(() => context.mqtt.publish(1, 'bookings/created', '{}'));
});
```

The host either orders concurrent transactions or fails one of them with `PluginStorageConflict`; it does not retry.
Keep effects in `afterCommit` so the caller can run the whole transaction again. Therefore:

- keep `work` short and limited to storage and host-port reads; do no HTTP, MQTT, email or other non-database I/O
  inside it. Register such effects with `scope.afterCommit`;
- do not nest calls. A transaction started inside `work` would wait for `work` itself, so the host rejects it with an
  error instead of hanging. Pass the `scope` down to helpers instead, and do not await core operations that write
  (such as starting or ending a session) inside `work`;
- pass `{ scope }` on every write inside `work`. A write without it is rejected with `PluginStorageInvalid`; only a
  read without a scope runs outside the transaction, and it does not see the uncommitted writes of `work`.

The host either orders the transactions of your plugin (one runs after the other) or fails one with
`PluginStorageConflict`; it never retries. On PostgreSQL every transaction of a plugin, and every write without a
scope, first takes a lock of that plugin in the database, so the order also holds across several API instances. Core
session starts and ends and other plugins are not queued behind it. State a plugin keeps in its process (an in-process
lock, a cache, a scheduler) is not shared between instances; the reservations plugin runs on a single instance for that
reason (see [Reservations](plugins/reservations/administration.md#single-instance-operation)).

### Secrets

Never store a password or token as plain text. With `MANAGE_SECRETS`, the host encrypts it for you:

```ts
const stored = context.secrets.encrypt(token); // keep `stored` in your own table
const token = context.secrets.decrypt(stored);
```

The key belongs to your plugin: no other plugin can read the value. It follows the plugin's name, so it stays readable
after an update, or after a change from ZIP to npm. The host keeps nothing for you; save the encrypted text in your
[storage](#persistence).

### Notifications

With `SEND_NOTIFICATIONS` a plugin notifies users in the app, by push and by
email, respecting each user's notification preferences. Declare the categories
on the backend module and dispatch under their short ids:

```ts
const plugin: PluginBackendModule = {
  notificationCategories: [{ id: 'reminders', label: { en: 'Reminders', de: 'Erinnerungen' } }],
  register(context) {
    // keep `context` and call notify(context, ...) from your handlers
    return { module: MyPluginModule };
  },
};

async function notify(context: PluginContext, userId: number) {
  await context.notifications.dispatch({
    category: 'reminders',
    recipients: [userId],
    title: 'Your booking starts soon',
    body: 'Booking #12 starts at 14:00.',
    url: '/reservations/12', // relative to the application URL
    severity: 'info', // or 'warning'
    dedupeKey: 'reservations:reminder:12', // collapses repeated push messages
    // an email template your plugin declared, see Email templates below
    email: { template: 'reminder', variables: { booking: { id: 12, start: '14:00' } } },
  });
}
```

- A category id is short and unique within the plugin (lowercase letters, digits, `-`, `_`). The host namespaces it as
  `plugin.<pluginName>.<id>` and lists it, with your `label`, in every user's notification preferences under the
  plugin's name. Dispatching an undeclared category is rejected. Declaring categories without `SEND_NOTIFICATIONS`
  quarantines the plugin at load time.
- Unknown user ids are skipped and duplicates are collapsed. An email is only sent when `email` is set and the
  recipient's preferences allow email for the category. The host renders it inside the global email layout.
  Prefer an [email template](#email-templates): admins can edit it. Raw content (`email: { subject, text, html? }`)
  remains possible for mails that must not be edited; `html` is a trusted fragment, `text` is used (escaped) when
  `html` is omitted.
- Dispatching is not transactional: if it fails, the plugin decides whether to retry. The reservations plugin claims
  a "sent" flag first and never retries, so its notices are at most once.

### Email templates

Mails a plugin sends should be editable like the system's own mails. A plugin declares its templates on the backend
module, and the host stores, lists and renders them with the same mechanism as the core templates: the global layout,
per-locale translations, the editor under **Settings → Email → Templates**, and the `{{t "key" "default"}}` helper.
Declaring templates requires `SEND_NOTIFICATIONS`; without it the plugin is quarantined at load time.

```ts
const plugin: PluginBackendModule = {
  notificationCategories: [{ id: 'reminders', label: { en: 'Reminders', de: 'Erinnerungen' } }],
  emailTemplates: [
    {
      id: 'reminder', // short id; the stored key is plugin.<pluginName>.reminder
      label: { en: 'Booking reminder', de: 'Buchungserinnerung' }, // name in the template list
      variables: ['booking.id', 'booking.start'], // offered in the editor ("Variables")
      subject: '{{t "subject" "Reminder: booking {id}" id=booking.id}}',
      body: `<mj-section><mj-column>
  <mj-text>{{t "greeting" "Hello {name}," name=user.displayName}}</mj-text>
  <mj-text>{{t "body" "Your booking starts at {start}." start=booking.start}}</mj-text>
  <mj-button href="{{host.frontend}}/reservations/{{booking.id}}">{{t "open" "Open booking"}}</mj-button>
</mj-column></mj-section>`,
      translations: {
        de: {
          subject: 'Erinnerung: Buchung {id}',
          greeting: 'Hallo {name},',
          body: 'Ihre Buchung beginnt um {start}.',
          open: 'Buchung öffnen',
        },
      },
    },
  ],
  register: (context) => ({ module: MyPluginModule }),
};

await context.notifications.dispatch({
  category: 'reminders',
  recipients: [userId],
  title: 'Your booking starts soon',
  body: 'Booking #12 starts at 14:00.',
  email: { template: 'reminder', variables: { booking: { id: 12, start: '14:00' } } },
});
```

- **Declaration.** `subject` is a Handlebars string (usually one `t` call), `body` an MJML **fragment** without an
  `<mjml>` root, which the host places in the global layout. English texts are the inline defaults of the `t` calls;
  `translations.de` is required and must contain every `t` key (the plugin is quarantined otherwise). More locales may
  be added next to `de`. Ids use lowercase letters, digits, `-` and `_`, and are unique within the plugin. Subject and
  body must be valid Handlebars using only `t` and the built-in helpers (`if`, `unless`, `each`, `with`); partials and
  decorators are not supported. Any declaration error, including a Handlebars syntax error, quarantines the plugin at
  load time, so none of its hooks, categories or templates are registered.
- **Variables.** `user.*`, `host.*` and `url` are always available; your `variables` object is merged next to them and
  can never replace them. Values are HTML-escaped by the `t` helper and by `{{ }}`. List every variable the editor
  should offer in `variables`. The locale of the recipient decides the language; a plugin never picks it.
- **Storing and upgrades.** The host stores a declared template at startup, the first time its plugin is loaded with
  it, together with the shipped translations. From then on the stored template belongs to the admins: subject, body
  and translations are **never overwritten**, so their edits (including deleted translations) survive restarts and
  plugin upgrades, and new defaults a plugin update ships do not replace the stored ones. Only the variable list
  follows the declaration. One exception: list the bodies earlier plugin versions shipped in `previousBodies`, and the
  host replaces a stored body that still equals one of them exactly with the new `body`; a body an admin edited stays.
  Subjects work the same way with `previousSubjects`. Translations work the same way with `previousTranslations`, a map of locale and key to the earlier shipped texts
  (`{ de: { greeting: ['Hallo du'] } }`): a stored translation that still equals one of them exactly moves to the
  declared text, an edited one stays.
  **Reset to default** in the editor restores the currently declared version with its shipped
  translations. Templates of a plugin that is disabled or uninstalled stay stored but are neither listed nor sendable.
- **Admin UI.** Plugin templates appear in the same template list as core templates, after them, grouped by plugin
  and marked with the plugin's name; the editor, the translations dialog and the reset action work the same way.
- **Sending.** `email: { template, variables }` goes through `notifications.dispatch`, so each recipient's
  preferences for the category apply. Sending a template the plugin did not declare is rejected. An invalid MJML body is
  logged and the template is not registered, while the plugin's other templates still work. The application URL must
  be configured (as for every core mail).

### MQTT subscriptions

Use `context.mqtt` rather than creating your own MQTT client. The host manages
the broker connection, reconnects, and broker subscriptions. Topic filters
support MQTT `+` and `#` wildcards. The handler receives the raw payload as a
`Buffer`; retained messages are delivered by the broker when it accepts the
subscription.

```ts
const subscription = await context.mqtt.subscribe(1, 'devices/+/state', ({ topic, payload }) => {
  context.logger.log(`${topic}: ${payload.toString()}`);
});

await context.mqtt.publish(1, 'devices/kitchen/set', '{"on":true}', { qos: 1 });
subscription.unsubscribe();
```

`message.retained` says that the broker had kept the message. A subscription also gets the kept messages when another one already holds the same filter.

`publish` fails after a limited time when the server cannot be reached or does not acknowledge. Without an acknowledgement the message may still have been sent. `mayHaveBeenSent(error)` from the SDK tells the two apart. If it returns `true`, do not treat the failure as "not delivered": for example, do not revoke a credential that the device may already use.

```ts
import { mayHaveBeenSent } from '@attraccess/plugins-backend-sdk';

try {
  await context.mqtt.publish(serverId, topic, JSON.stringify(credential), { qos: 1 });
} catch (error) {
  if (!mayHaveBeenSent(error)) await revoke(credential);
  throw error;
}
```

`onConnection(serverId, listener)` calls your listener when the connection is made or lost from now on, not with the state it has at that moment. Until the first call you do not know whether the server is connected; a message that arrives or a `publish` that succeeds shows that it is. It returns a function that stops listening; Attraccess also stops it when your plugin stops.

Your handler gets one message at a time. While it works, up to 100 messages wait per subscription; further ones are
dropped. Hand slow work to a queue of your own.

Handlers are isolated: an exception is logged with the plugin scope and does
not interrupt MQTT delivery to other plugins. All remaining subscriptions are
also removed automatically when the plugin module is destroyed.

#### Broker accounts for devices

If your plugin sets up devices that connect to the broker themselves, let the broker plugin create an account per device
instead of sharing one password. `context.getMqttCredentialProvisioning()` offers `availableProviders(mqttServerId)`,
`provision(request)`, `rotate(request)` and `revoke(request)`. A request names the server, an `identity`, a `username`, a
`vhost` and the topics the device may publish and subscribe to. The password is returned only by `provision` and
`rotate`. Without a matching broker plugin the answer holds instructions a person can follow by hand.

A broker plugin offers this service by exporting `credentialProvisioningProvider` on its backend module. The RabbitMQ
plugin is the example.

### Flow nodes

> [!WARNING]
> Devices are **not** offered as flow nodes. Register them with `context.devices`, and the device nodes of Attraccess work with them: see [Devices from Plugins](plugins/plugin-devices.md). The nodes described here are for things that are not devices.

> [!NOTE]
> The frontend part of a plugin does not add a sidebar item or a page for its devices. Attraccess has one list, one **Add device** picker and one device page for every provider; plug your pieces into them with `getDeviceUi()`, see [Devices from Plugins](plugins/plugin-devices.md#pages-for-your-devices). Settings that concern the plugin as a whole belong in the `admin.settings` [slot](#slots-embedded-extension-points).

A backend plugin can add nodes to the flow editor by returning `flowNodes` from its module (see `PluginFlowNodeDefinition` in the SDK). Trigger nodes (`isInput: true`) start flows when the plugin calls `context.flows.trigger(...)`, which needs the `TRIGGER_FLOWS` permission. The call matches the plugin's trigger nodes in resource flows **and** in enabled [global flows](flows/global-flows.md), using the same `matches` callback.

#### Flow scopes

Every node declares where it can be used with `flowScopes`:

```ts
const myNode: PluginFlowNodeDefinition = {
  type: 'plugin.demo.send-on',
  label: 'Send on',
  flowScopes: ['resource', 'global'], // default: ['resource']
  // ...
};
```

- `flowScopes` is `readonly ('resource' | 'global')[]` and **defaults to `['resource']`**. A node only shows up in global flows after it opts in. Saving a global flow that contains a node without the `global` scope fails with a validation error naming the node.
- `supportedByAllResources` filters resource flows only.
- In a global flow there is no fixed resource. A run has a triggering resource only when a resource event started it, so opt in only when your node copes with that.

#### The `resolveConfigSchema` context

`resolveConfigSchema(currentConfig, context)` receives:

```ts
{
  flowScope: 'resource' | 'global';
  resourceId: number | null; // set only in resource flows
  flowId: number | null; // the flow that contains the node, in both kinds
  purpose?: 'editor' | 'preview';
}
```

Plugins that do not opt in to global flows never see `null` in `resourceId`. Nodes that do opt in must handle both cases. A resource can have several flows, so identify the owner of, for example, a channel by `flowId`, and tell the two kinds apart by `flowScope` (or `resourceId`), never by whether `flowId` is set.

The same holds for the nodes that `context.hostData.flows.findNodes` returns: `flowId` and `flowName` are set for every node, `resourceId` is `null` only for global flows, and `excludeFlowId` leaves out one flow of either kind.

#### Config schema hints

`configSchema` (and `resolveConfigSchema`) is JSON Schema. The editor renders each property by its `type`. Any plugin can add these optional hints to pick a richer input. A hint that does not fit the property's type is ignored, and the field renders as usual.

| Hint                              | Property type                                                  | Input                                                                                                                                        |
| --------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `controlKind: 'slider'`           | `number`, `integer`                                            | Slider from `minimum` to `maximum` (default 0–100), step `multipleOf` (default 1), showing `unit`                                            |
| `controlKind: 'position'`         | `number`, `integer`                                            | Slider from 0 to 100 %                                                                                                                       |
| `controlKind: 'colorTemperature'` | `number`, `integer`                                            | Colour temperature slider in kelvin (default 2000–6500 K)                                                                                    |
| `controlKind: 'color'`            | `string`                                                       | Colour picker that stores `#rrggbb`                                                                                                          |
| `controlKind: 'modeSelect'`       | `string`, `integer`, `number` with `oneOf: [{ const, title }]` | Segmented choice that stores the `const`                                                                                                     |
| `controlKind: 'duration'`         | `number`, `integer`                                            | Number plus a seconds, minutes or hours unit; stored in seconds                                                                              |
| `controlKind: 'notice'`           | `string` with `readOnly: true`                                 | A notice box with the title and description; it stores nothing and never blocks saving. `noticeStatus: 'info' \| 'warning'` picks its colour |

Give a required slider a `default`: without one it stores nothing until the user moves it.

Titles and descriptions can be translated: add `translations: { de: { title, description } }` to a property and `translations: { de: { title } }` to a `oneOf` entry. The editor uses the user's language and falls back to `title` and `description`.

#### Help texts, advanced settings and values from the data

The node dialog shows every property as its `title`, then its `description` as help text, then the input. Write both for people who do not know JSON or templates. A node's own `description` says in one or two plain sentences what the node does; it appears in the node catalog and the editor. These property keys change how a field is shown (typed as `PluginFlowNodeConfigProperty` in the SDK):

| Key                           | Effect                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`                 | Help text under the label. `translations: { de: { description } }` gives the German text                                                                                                                                                                                                                            |
| `advanced: true`              | Moves the field into the collapsed **Advanced** section. Use it for rarely needed settings with a sensible `default`; the section opens by itself when such a field differs from its default                                                                                                                        |
| `allowsTemplate: true`        | The field accepts templates such as `{{resource.name}}` and gets **{ } Insert value** and drag and drop from the node's input; a field that is not text gets a switch between a fixed value and a template. Attraccess does not render the value for you: call `context.compileTemplate(value, input)` in `execute` |
| `overrideWithInput: '<path>'` | Lists the field in the box **Values from incoming data**: when the data reaching the node has a value at that dot path, it is used instead of the setting. Attraccess only lists the field there; `execute` must read the value itself                                                                              |

```ts
import type { PluginFlowExecutionNodeDefinition } from '@attraccess/plugins-backend-sdk';

export const showMessage: PluginFlowExecutionNodeDefinition = {
  type: 'plugin.demo.show-message',
  label: 'Show message',
  description: 'Shows a message on the display of the machine.',
  inputs: ['input'],
  outputs: ['output'],
  configSchema: {
    type: 'object',
    required: ['message'],
    properties: {
      message: {
        type: 'string',
        title: 'Message',
        description: 'Shown on the display while the machine is in use.',
        allowsTemplate: true,
        translations: { de: { title: 'Nachricht', description: 'Wird angezeigt, solange die Maschine läuft.' } },
      },
      seconds: {
        type: 'integer',
        title: 'Seconds',
        description: 'How long the message stays.',
        default: 10,
        advanced: true,
        overrideWithInput: 'display.seconds',
      },
    },
  },
  async execute(node, input, ctx) {
    const message = ctx.compileTemplate(String(node.data.message ?? ''), input);
    const fromInput = (input as { display?: { seconds?: unknown } }).display?.seconds;
    const seconds = typeof fromInput === 'number' ? fromInput : Number(node.data.seconds ?? 10);
    await display.show(message, seconds); // your own code
    return { payload: input };
  },
};
```

`helpText` in a plugin schema is not shown; use `description`.

A plugin node's `execute` receives `context.flowRunId`, which is the same for every node of one run. Combine it with the node id for idempotency keys, so a node that sends something to a device never sends it twice for one run.

### Resource health

A resource is unhealthy while any of its health entries is unhealthy, and an unhealthy resource blocks usage for users without maintenance permission. With `REPORT_RESOURCE_HEALTH`, `context.resourceHealth` lets a plugin keep entries of its own:

```ts
await context.resourceHealth.report({
  resourceId,
  key: 'device-7-offline',
  status: 'unhealthy',
  reason: 'Device 7 cannot be reached',
});
await context.resourceHealth.clear(resourceId, 'device-7-offline');
const mine = await context.resourceHealth.list(); // reconcile after a restart
```

- The host stores the entry as `plugin:<pluginName>:<key>` with the source `plugin`. A key has 1 to 64 characters of `a-z`, `0-9`, `.`, `_` and `-`, and starts with a letter or digit. An invalid key throws.
- A change of status notifies maintainers and introducers like a manual change does; a problem only after the resource's [health notification grace period](resources/creating-resources.md#health-notifications). Reporting the status an entry already has notifies nobody. `clear` of an unhealthy entry counts as recovered.
- The reason is trimmed, cut to 500 characters and dropped for `healthy`.
- A plugin only ever sees and changes its own entries. Manual entries, flow entries and the entries of other plugins are untouched, so a manual unhealthy entry keeps the resource unhealthy.
- An unknown resource is skipped. Administrators can clear a plugin entry by hand; report it again if the state persists.
- Uninstalling the plugin clears its entries. Disabling it keeps them.
- Only plugins write identifiers starting with `plugin:`: a flow or device report for such an identifier is ignored, so it cannot take over a plugin's entry. After an uninstall, the plugin's reports are ignored until the host restarts.
- Optional on the context: older hosts do not provide `context.resourceHealth`; check before use. A host that does not know `REPORT_RESOURCE_HEALTH` refuses a manifest that requests it, so set `attraccessVersion.min` to match.

### Audit entries

A plugin that declares `auditDomains` on its backend module records entries through `context.audit`. The host checks
each entry against the declaration: only declared actions, subject types and bounded detail fields are accepted.

```ts
await context.audit?.record({
  action: 'my-plugin.door_opened',
  operationId,
  principal, // the user who acted, or PLUGIN_AUDIT_SYSTEM_PRINCIPAL
  outcome: 'succeeded',
  subject: { type: 'my-plugin.door', id: 42 },
  details: { origin: 'keypad' },
});
```

- **Who is recorded.** Record the user only for an action that user started. Something the plugin decided by itself
  is recorded with `PLUGIN_AUDIT_SYSTEM_PRINCIPAL`. So is a security fact the plugin only observed, such as a door lock
  operated at its keypad or by another system: record it as the system with a detail that says where it came from,
  never as an Attraccess user who did not act.
- **Reading your own entries.** `context.audit.query(...)` returns the calling plugin's own entries, newest first, at
  most 100 per page (`PLUGIN_AUDIT_QUERY_MAX_LIMIT`). Filter by `domain`, `action`, `actionPrefix`, `outcome`,
  `subject` (`{ type, id? }`), `from` and `to`; pass the `nextCursor` of a page as `cursor` for the next one. A filter
  that names another plugin's or a core domain, action or subject type matches nothing. Entries older than the
  configured retention are never returned. The answer is `{ status: 'unavailable' }` when the audit log cannot be read
  right now: never treat that as "no entries".
- **Optional on the context.** Older hosts have no `query`; check for it before use.

### SCADA feed data

Attraccess publishes a [Sparkplug B feed](devices/mqtt/sparkplug-b.md) for SCADA systems. With `PUBLISH_SCADA_DATA`, `context.scada` adds your plugin's own typed data to it, on resources and on devices of your own.

```ts
const scada = context.scada;
if (!scada) return; // an older host
const target = { deviceKey: 'cc100-1' }; // or { resourceId: 42 }

await scada.define({
  target,
  metrics: [
    {
      name: 'Online',
      type: 'Boolean',
      description: { en: 'The controller is reachable', de: 'Der Controller ist erreichbar' },
      personal: false,
    },
    {
      name: 'Holder',
      type: 'String',
      description: { en: 'Who booked the machine', de: 'Wer die Maschine gebucht hat' },
      personal: true,
    },
  ],
});
await scada.set(target, { Online: true });
const declared = await scada.list(); // reconcile after a restart
await scada.remove(target);
```

- A **resource target** adds the metrics to the device `resource-<id>` as `Plugins/<pluginName>/<name>`. A **device key** creates your own device `plugin-<pluginName>-<key>`, with the metrics under your names. Give it an `Info/Name` metric.
- Types are `Boolean`, `Int32`, `Int64`, `UInt64`, `Double`, `String` and `DateTime` (a `Date` or UTC milliseconds). `null` publishes a metric without a value. `Int64` and `UInt64` take safe integers; strings have at most 1024 characters.
- A name has at most 128 characters: segments of letters, digits, spaces, `_`, `.` and `-`, each starting with a letter or digit, separated by `/`. A device key has 1 to 64 of `A-Z`, `a-z`, `0-9`, `_`, `.` and `-`, starting with a letter or digit. A target holds up to 100 metrics. A plugin can declare up to 1000 targets: `define()` throws for a new target beyond that, while targets you already have can still be declared again. Remove targets you no longer need with `remove()`.
- You cannot write core metrics or another plugin's metrics. On a resource, names that start like a core namespace (`State/`, `Session/`, `Release/`, `Meter/`, `Info/` and the others) or `Plugins/` are refused. On your own device, `Plugins/`, `Node Control/` and `bdSeq` are refused.
- `define` replaces the target's metrics and keeps the values of metrics whose name, type and `personal` stay. Adding, removing or retyping a published metric gives the device a new birth. `set` changes only the values you pass; a change is published as device data. Setting a metric you did not declare, a wrong value type, an invalid name or key throws. A resource that does not exist is skipped.
- `description` needs a non-empty English and German text of at most 500 characters each.
- `personal: true` marks a value that names or describes a person. You write it per feed, see [personal values](#personal-values-in-the-scada-feed). Mark every value that could identify somebody. If even one of your metrics is personal, your plugin's data is off in every feed until an operator switches it on in the data categories.
- The host stores definitions and values, so births and rebirths never ask your plugin again, and they survive restarts. The values are used by every API instance. The calls succeed whether or not a feed is enabled or licensed.
- Operators can switch your plugin's data off per feed. Disabling the plugin, or a version of it without `PUBLISH_SCADA_DATA`, takes its metrics out of the feed; uninstalling it deletes them. Deleting a resource deletes what plugins declared on it; deleting an MQTT server deletes what plugins wrote for its feed.
- Your metric names and types are your contract with the SCADA projects built on them. Do not rename or retype them lightly.
- Optional on the context: older hosts do not provide `context.scada`; check before use. A host that does not know `PUBLISH_SCADA_DATA` refuses a manifest that requests it, so set `attraccessVersion.min` to match.

#### Personal values in the SCADA feed

There is one feed per MQTT server, and each has its own _Personal data_ setting: _Off_, _Pseudonym_ or _Name_. So a personal value has no single right form. You write it once for each feed, in the form its `feed.personalData` asks for. This is what you write with `setPersonal(feed, …)`:

- `off`: nothing. The feed leaves your personal metrics out, and a write for it does nothing.
- `pseudonym`: no name, and nothing else that identifies a person. Refer to a user only by `pseudonym(feed, userId)`, for example in a text.
- `name`: the value with names.

```ts
import type { PluginScadaFeed } from '@attraccess/plugins-backend-sdk';

// The define() above also declares Holder (String, personal: true).
// holderName and holderUserId are your plugin's own data.
const publish = async (feeds: PluginScadaFeed[]) => {
  for (const feed of feeds) {
    if (feed.personalData === 'off') continue;
    const who = feed.personalData === 'name' ? holderName : await scada.pseudonym(feed, holderUserId);
    if (who === null) continue; // the feed changed meanwhile; you are called again
    await scada.setPersonal(feed, target, { Holder: `Booked by ${who}` });
  }
};
const stopWatching = scada.watchFeeds(publish); // in onApplicationBootstrap
```

- `watchFeeds(listener)` calls your listener with the enabled feeds soon after you register it, and again whenever one is switched on or off, its setting changes, or its pseudonyms are regenerated. `feeds()` returns the same list once. The listener runs on every API instance. If it throws, the error is logged and it is called again at the next check, within about a minute.
- When your own data changes (another person books the machine), call the same function again: `await publish(await scada.feeds())`. Call `stopWatching()` when your module shuts down.
- `pseudonym(feed, userId)` returns the code the feed also uses in Attraccess's own user metrics, so a SCADA system can tell that both mean the same person. Each feed has its own codes: never reuse a code or a pseudonymous text of one feed for another. It returns `null` unless the feed is set to `pseudonym` and unchanged since you got it.
- A feed publishes only what you wrote for it under its present setting. Its `version` changes when its setting changes, also back to an earlier one, when it is switched off and on again, and when its pseudonyms are regenerated. Each time, the host deletes the personal values plugins wrote for that feed, as it does when the MQTT server is deleted. Your personal metrics then have no value, as for a new feed, until you write them again when `watchFeeds` reports the new version. `setPersonal` with an outdated `feed` does nothing, so a late write cannot put a name into a feed that has switched to pseudonyms.
- `set()` throws for a personal metric, and `setPersonal()` for any other. To clear a personal value, write `null` with `setPersonal()`.
- `setPersonal()` checks the call first: a target you did not declare (a resource that does not exist is skipped), a metric you did not declare or that is not personal, or a value of the wrong type throws, whatever the feed. A valid write for a feed that is off, not licensed, disabled or has changed since you got it does nothing.
- Without the license module `scada`, `feeds()` returns an empty list, `watchFeeds` reports no feeds, `pseudonym()` returns `null` and `setPersonal()` does nothing. After your plugin is uninstalled, its code that still runs gets no feeds and no pseudonyms.
- With `PUBLISH_SCADA_DATA`, a plugin can ask for the pseudonym of any user in a _Pseudonym_ feed, so it can tell who is behind a code. Operators should grant this permission only to plugins they trust; do not use it for anything but writing your own values.
- Attraccess **cannot check** what you write. Whether a _Pseudonym_ feed stays free of names depends on your plugin.

### Packaging the backend

A backend plugin shares the host's NestJS runtime and event bus. For dependency-injection identities to line up, your build must use
the _same_ copies of those packages the host already loaded — it must **not**
bundle its own. Attraccess refuses a backend that contains a database driver or an ORM such as TypeORM, more than 2000 script files or more than 128 MB. Split dependencies into two groups:

| Dependency                                                                                                                                                | How to declare it                                  | Why                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nestjs/common`, `@nestjs/core`, `@nestjs/event-emitter`, `eventemitter2`, `reflect-metadata`, `@nestjs/swagger`, `class-validator`, `class-transformer` | `peerDependencies`, **externalized** at build time | They carry the DI identities and the shared event bus. A bundled copy is a _different_ type and silently fails to connect.                    |
| `@attraccess/plugins-backend-sdk`                                                                                                                         | **externalized** at build time                     | The host serves its own instance to the plugin loader. Do not add `typeorm` or any database driver yourself: plugins have no database access. |
| Your own code                                                                                                                                             | bundle normally                                    | -                                                                                                                                             |

Ship a **CommonJS** entry point (`index.js`), not an ES module. A minimal
[esbuild](https://esbuild.github.io/) build that follows the rule:

```bash
esbuild backend/plugin.ts \
  --bundle --platform=node --format=cjs --outfile=dist/index.js \
  --external:@nestjs/common --external:@nestjs/core \
  --external:@nestjs/event-emitter --external:eventemitter2 \
  --external:reflect-metadata \
  --external:@nestjs/swagger --external:class-validator --external:class-transformer \
  --external:@attraccess/plugins-backend-sdk
```

If you use WebSockets, also keep the optional packages `bufferutil` and `utf-8-validate` external.

> [!WARNING]
> If you bundle any of the externalized packages, your plugin may load without
> errors but quietly fail to receive events or resolve host
> services. When in doubt, keep the list above external.

## Reader UI and start hooks

Plugins can show small widgets on Attractap readers and ask a question before a session starts.

```mermaid
flowchart LR
  accTitle: From the plugin to the reader screen
  P[Plugin<br>describes the content] --> H[Attraccess<br>checks and cleans it] --> R[Reader<br>draws it]
  R -->|tap| H
  H -->|onAction| P
```

A plugin only describes **data** (a "Reader UI schema v1" node tree). No plugin code runs on the reader; the
host validates, sanitizes and renders it. Admins configure this under **Attractap display**, see
[Reader display](attractap/reader-ui.md).

| What                | Declared as                                                               | Permission     |
| ------------------- | ------------------------------------------------------------------------- | -------------- |
| Slot widgets        | `readerUi` (provider or `(context) => provider`)                          | `READER_UI`    |
| Buttons and screens | `onAction` on the `readerUi` provider                                     | `READER_UI`    |
| Pre-start hook      | `preStartHook`                                                            | `ACCESS_HOOKS` |
| Advisory after-stop | `sessionEndHook`                                                          | `ACCESS_HOOKS` |
| Start-blocked state | `startBlockedQuery` and `context.startBlocked.invalidate({ resourceId })` | `ACCESS_HOOKS` |
| Start capacity      | `startCapacityHook`                                                       | `ACCESS_HOOKS` |
| Re-render on change | `context.readerUi.invalidate({ resourceId?, readerId? })`                 | `READER_UI`    |

A plugin that declares `readerUi` or a hook without the matching permission **fails to load** and is quarantined.
The [Reservations](plugins/reservations/overview.md) plugin uses both hooks: its pre-start hook blocks or confirms starts around bookings, and its session-end hook asks the holder to keep or free the rest of a booking.
See `examples/plugin-reader-ui` for a working example.

### Slots

| Slot id                    | Where                                                                                                                                                   | Node budget                                                                                                                                                                                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resourceList.row.status`  | status line of a resource list row and of the lock screen                                                                                               | 1 `text` or `badge`, at most 24 characters. Shown only when no core status (in use, maintenance, unavailable, introduction required) applies. The lock screen shows while nobody is signed in, so only what you contributed without a card session ever appears there. |
| `resource.details.header`  | below the card of the resource page                                                                                                                     | 6 nodes                                                                                                                                                                                                                                                                |
| `resource.details.body`    | below `resource.details.header`                                                                                                                         | 8 nodes                                                                                                                                                                                                                                                                |
| `resource.details.session` | below `resource.details.body`, only while a usage is active (`ctx.sessionActive`); card session only                                                    | 6 nodes                                                                                                                                                                                                                                                                |
| `resource.details.actions` | among the tiles of the resource page; card session only, readers with `supportsReaderScreens(ctx.capabilities)` only                                    | 8 nodes, the only slot with `button` (see [Plugin screens and buttons](#plugin-screens-and-buttons))                                                                                                                                                                   |
| `resource.details.status`  | continues the status line while the resource is free ("Available · free until 14:00"); only readers with `supportsReaderDetailsTexts(ctx.capabilities)` | 1 `text` or `badge`, at most 24 characters                                                                                                                                                                                                                             |
| `resource.details.card`    | on the card of the resource page, next to the price or the running session; only readers with `supportsReaderDetailsTexts(ctx.capabilities)`            | 1 `text`                                                                                                                                                                                                                                                               |

`ctx.sessionActive` (optional boolean) tells you whether the resource has an active usage visible on this reader.
The reader shows `resource.details.session` only while that is `true`, so put a fact in that slot when it is `true`
and in `resource.details.body` otherwise, and never in both: a booking or free window should appear in one block per
screen. The host calls your provider again when a usage starts, ends or is taken over; the update limit of once per
2 s per reader and slot still applies. A host that does not send the field leaves it unset; treat that as `false`.

From reader firmware 2.28.0 the resource page has [four fixed places](attractap/using-the-reader.md#the-page-of-a-resource):
name and status, the card, the tiles, and one main action that stays at the bottom. The slots work on it without changes:

- Every `button` in `resource.details.actions` becomes a tile of the same size as the reader's own tiles. `text` is its
  first line and `caption` the short second line. Everything else in that slot stands with its tiles.
- `resource.details.header`, `.body` and `.session` take the whole width between the card and the tiles, and scroll with
  them. Keep them short: they push the tiles down.
- `resource.details.status` and `resource.details.card` put one short fact where people look first. Use them if
  `supportsReaderDetailsTexts(ctx.capabilities)` is true and leave the same fact out of the other slots then. A reader
  with older firmware reports `false`. Attraccess 2.1.0 introduced the function, so declare that as your minimum; a
  plugin that also runs on older servers checks `(ctx.capabilities?.details?.version ?? 0) >= 1` itself.
- A `badge` with the tone `warning` or `danger` in `resource.details.status` takes the place of "Available" and is
  written in its colour. Use it when the resource is not in use but not free either, for example "reserved until 16:00".
  A door shows it after "Door".
- When the status line has to say something else, for example "Introduction needed", the first tile of your plugin
  without a `caption` shows the text of `resource.details.status` as its second line.
- The tiles of the Reservations plugin come first, then those of the other plugins by plugin name.

```ts
const tree = (text: string) => ({ t: 'text' as const, text });

return supportsReaderDetailsTexts(ctx.capabilities)
  ? [
      { slotId: 'resource.details.status', key: 'free', tree: tree('free until 14:00') },
      { slotId: 'resource.details.card', key: 'next', tree: tree('Then reserved until 15:00') },
    ]
  : [{ slotId: 'resource.details.body', key: 'free', tree: tree('Free until 14:00, then reserved until 15:00') }];
```

Components: `col`, `row`, `text`, `badge`, `icon` (`ok`, `warning`, `bell`, `lock`, `clock`), `progress`,
`countdown`, `spacer`. Only `resource.details.actions` may contain `button`. Tones are `primary`, `success`, `warning`, `danger`;
`danger` cannot be combined with the `lock` icon.

```ts
const readerUi: ReaderUiProvider = {
  getSlotContributions(ctx) {
    return [
      {
        slotId: 'resource.details.header',
        key: 'free-until',
        tree: {
          t: 'row',
          c: [
            { t: 'icon', name: 'clock' },
            { t: 'text', text: 'Free until 14:00' },
          ],
        },
        expiresAt: new Date('2026-11-01T14:00:00Z'), // the host calls the provider again then
        fallback: { text: 'Free until 14:00' },
      },
    ];
  },
};
```

### Plugin screens and buttons

On touch readers with current firmware a plugin can put buttons on the resource page and open its own full screens,
for example to pick a time. The server decides what a screen shows; the reader draws it and reports taps. Attraccess
2.1.0 introduced this, so declare that as your minimum (`attraccess.host` and `attraccessVersion.min`). Older
readers and readers without a display do not report the capability: check `supportsReaderScreens(ctx.capabilities)`
and offer the button only there.

```ts
import { READER_UI_BACK_ACTION, supportsReaderScreens, type ReaderUiProvider } from '@attraccess/plugins-backend-sdk';

const readerUi: ReaderUiProvider = {
  getSlotContributions(ctx) {
    if (ctx.userId === undefined || !supportsReaderScreens(ctx.capabilities)) return [];
    return [
      {
        slotId: 'resource.details.actions',
        key: 'material',
        tree: { t: 'button', id: 'material', text: 'Take material', variant: 'auto' },
        fallback: { text: 'Take material' },
      },
    ];
  },
  async onAction(ctx) {
    if (ctx.actionId === READER_UI_BACK_ACTION) return { close: true };
    if (ctx.actionId === 'take') {
      // Check rights and ownership here: the screen may be older than your data.
      await takeMaterial(ctx.userId, ctx.resourceId, ctx.value);
      return { close: true, notice: { text: 'Booked on your account.', tone: 'success' } };
    }
    return {
      screen: {
        key: 'amount',
        title: 'Take material',
        body: {
          t: 'row',
          c: [
            { t: 'button', id: 'take', value: 1, text: '1 sheet', variant: 'secondary' },
            { t: 'button', id: 'take', value: 5, text: '5 sheets', variant: 'secondary' },
          ],
        },
      },
    };
  },
};
```

Every tap calls `onAction` with the signed-in `userId`, the `resourceId`, the `actionId` of the button and its
`value`. Answer with `{ screen }` to show or replace your screen, or with `{ close: true, notice? }` to return to the
resource page. The host draws the header with **Back**, your title and the remaining sign-in time.

- **Back** closes the screen. With `back: 'action'` it calls `onAction` with `READER_UI_BACK_ACTION` instead, so you
  can show your previous screen.
- **State:** `screen.state` is plain JSON that the host keeps and passes back as `ctx.screen.state` with the next tap.
  It never goes to the reader and is gone when the screen closes.
- **Components** for screens, on top of those for slots: `button`, `calendar` (one month; a tap sends the day as
  `value`) and `timeline` (one day as a bar; a tap sends the minute from its start). With `drag` (`move` or `end`) a
  finger can also slide along the bar from firmware 2.30.0: the reader moves `selected` under the finger (`move` keeps
  its length with the middle under the finger, within the bar; `end` keeps its start; without `selected` only a line
  follows the finger) and sends one tap when the finger lets go, with
  the minute under it as `value` (`0` to `spanMinutes`). Older firmware ignores `drag`. Texts also have the styles
  `large` and `display`, an alignment and a tone. `actions` is a row of up to two buttons at the bottom.
- **Button variants:** `primary`, `secondary`, `danger` and, on the resource page, `auto`: primary while the page has no
  start or stop button of its own. From firmware 2.28.0 `auto` and `primary` are normal tiles there, so that they never
  look like the main action; `danger` stays red. A tile shows no chevron, and an icon only if the button has no text. Buttons can also have a `caption`, an `icon` (`previous`, `next`, `calendar`), a
  `chevron`, and be `selected`, `current` or `disabled`.

**What the host checks** before it calls you: the card is still signed in, the resource belongs to the reader, your
plugin may show widgets there, that exact button (id and value) is on the current screen and enabled, and the tap was
not handled before. At most one call runs per reader. **What you must check** on every call: the user's permissions, the
ownership of your own records, and whether the data changed since the screen was drawn.

If `onAction` takes longer than 4 s, throws or returns an invalid screen, the reader shows a notice and closes the
screen. A timed-out action may still finish in your plugin, so make repeated actions safe. The screen also closes when the
user signs out or the plugin is switched off for the resource or the reader.

#### Drawn screens with tabs

Touch readers can show screens you draw yourself, with up to four tabs at the bottom. Attraccess 2.1.0 introduced this
with the reader firmware 2.33.0, so declare Attraccess 2.1.0 as your minimum. `supportsReaderTabs(ctx.capabilities)` tells whether a
reader takes such screens; for one that does not, the host refuses `tabs` and `canvas`.

```ts
return {
  screen: {
    key: 'filament',
    title: 'Printer',
    status: { text: 'Ready', tone: 'success' },
    headerButton: { id: 'light', symbol: 'light', selected: true },
    tabs: [
      { id: 'print', text: 'Print', symbol: 'print' },
      { id: 'filament', text: 'Filament', symbol: 'filament', selected: true },
    ],
    body: {
      t: 'canvas',
      shapes: [
        { line: [60, 120, 60, 200, 228, 200], color: '#1f79c1', width: 4 },
        { box: [20, 20, 80, 90], symbol: 'spool', color: '#1f79c1', level: 64, id: 'edit', value: 0 },
        { box: [20, 120, 80, 44], fill: 'surface-secondary', text: 'Load', id: 'load', value: 0 },
      ],
    },
  },
};
```

- **The canvas** is the whole `body`: 456 x 346 pixels in which you place boxes, lines and parts of a ring. Later shapes
  lie over earlier ones, and every shape has to lie within it. Colours are names of the reader's theme or `#rrggbb`. A box
  or part of a ring with an `id` is a button; make it at least 44 pixels wide and high.
- **Tabs**, `status` beside the title and `headerButton` frame the screen. A tap on a tab calls `onAction` with its `id`;
  answer with its screen. A tab with `attention` has a dot.
- **`refreshScreen(ctx)`** of your provider returns the open screen as it looks now, or `null` to leave it. The host asks
  every 1.5 s and sends it only if something changed. Keep it quick and read-only, and check the rights as in `onAction`.
  It does not keep the person signed in, and the reader waits with a new picture while a finger is down.

| Screen limit                          | Value                                               |
| ------------------------------------- | --------------------------------------------------- |
| Nodes (body and actions) / UI payload | 32 / 3072 bytes UTF-8                               |
| Title / text / button text            | 40 / 160 / 48 characters                            |
| Widest button (`w`)                   | 440 px                                              |
| Weekday in a calendar                 | 3 characters                                        |
| Timeline                              | 1500 minutes, 288 slices, 7 ticks, 5 legend entries |
| `state`                               | 4096 bytes as JSON                                  |
| Taps                                  | 40 per 10 s and reader; more are ignored            |
| Canvas                                | 72 shapes, 2 to 4 points per line                   |
| Tabs / text of a tab / `status`       | 4 / 12 / 20 characters                              |
| UI payload with tabs                  | 3584 bytes UTF-8                                    |

### Time zone on readers

Readers show one clock: the time zone of the server (`TZ`; without it the system time zone, UTC in the Docker image). A plugin cannot choose another one, so
write the times on your reader screens (for example "Free until 14:00") in the server's zone. Do not write
the current time into your texts: the reader's footer shows it on every screen except the lock screen, the signed-out list
and the session summary (which has no footer unless a plugin question is open over it), so "check in by 14:15" can be
related to now.

### Limits

| Limit                       | Value                                                                    |
| --------------------------- | ------------------------------------------------------------------------ |
| UI payload                  | 3072 bytes UTF-8 after sanitizing; the frame is at most 4096 bytes       |
| Nodes / depth               | 32 per tree / 5                                                          |
| Live nodes per resource     | 64 (per reader on firmware without plugin screens)                       |
| Text                        | 80 characters (2 lines, clipped with "...")                              |
| Button / choice label       | 31 bytes                                                                 |
| Choices                     | at most 4                                                                |
| Ids (`key`, button, choice) | `[a-z0-9_-]{1,24}`                                                       |
| Contributions               | at most 8 per resource; updates at most once per 2 s per reader and slot |

The host rejects invalid contributions, logs them with the plugin name and never sends them to the reader; the
reader editor shows them as **Skipped** with "invalid content". Text that equals a core status ("Maintenance",
"Access granted", ...) is rejected so a plugin cannot imitate host messages.

### Latin-1 only

Reader fonts cover Latin-1. The host transliterates **before** counting bytes (`ł` becomes `l`, curly quotes
become `'` and `"`, dashes U+2010-2015 become `-`, `…` becomes `...`, thin and narrow spaces become a space,
anything else becomes `?`). Dates from `Intl.DateTimeFormat` are covered. Preview your texts with the same rules
so they fit the limits after transliteration.

### Line breaks

The reader wraps text at spaces and punctuation such as `,`, `-`, `.` and `_`, but never after `:` or `)`, so a
time ("14:25") is never split and a closing parenthesis never starts a line. A hyphen is a break, so a long
hyphenated name wraps there instead of mid-word, and so can a time range ("13:55-" / "14:25") that does not fit its
line. A word longer than the line is still cut. The reader does not balance lines, and a newline in a text is
replaced by a space.

Write each clause as its own `text` node in a `col`, for example "Free until 13:55," and "then reserved by bea
until 14:25", so no single time or note is left alone on a line. About 42 characters fit one line of the details
body (18 px) and of a small (14 px) text beside a countdown. Split a longer clause yourself, for example between a
name and its times: "Reserved by Wolfgang Mohrman" above "13:55-14:25".

### Privacy and language

Public slots (signed-out reader) must not show names of other people. Everything a provider returns during a card
session is user-scoped, in every slot, and so are steps: the host removes it when the card session ends. Which slot
holds a fact follows `ctx.sessionActive`, not privacy. Prefer "Reserved" over names, and first name plus initial
when a name is needed.

Every context carries `ctx.language` (`'en'` or `'de'`). For slot providers it is the reader language, or the card
user's language while a card session is live. For `PreStartContext` and `SessionEndContext` it is the card user's
language on readers and the user's language on the web and API. Host texts such as "Temporarily unavailable" are
localized by the host.

### Pre-start hook

```ts
const preStartHook: PreStartHook = async (ctx) => {
  if (ctx.confirmedStepKeys.includes('tidy-up')) return { decision: 'allow' };
  const de = ctx.language === 'de';
  return {
    decision: 'confirm',
    confirmation: {
      stepKey: 'tidy-up',
      title: de ? 'Vor dem Start' : 'Before you start',
      body: de ? 'Ist die Maschine sauber?' : 'Is the machine clean?',
    },
  };
};
```

```mermaid
sequenceDiagram
  accTitle: A start with a question from a plugin
  participant U as User
  participant A as Attraccess
  participant P as Plugin
  U->>A: Start
  A->>P: preStartHook
  P-->>A: confirm: "Is the machine clean?"
  A-->>U: shows the question
  U->>A: Yes
  A->>P: preStartHook, tidy-up confirmed
  P-->>A: allow
  A-->>U: The machine starts
```

One contract drives readers, the web UI, API clients and supervision approval. A hook returns `allow`, `confirm`
or `block`.

- `allow` starts normally. `block` refuses with `{ code, title, body }`, shown literally to the user (on Lite as
  the red "blocked" flash).
- `confirm` asks the user. Readers show a confirm step, the web UI a dialog, API clients get a typed
  `409 { code: 'CONFIRMATION_REQUIRED', stepId, confirmation }` and retry with `confirmedStepIds: [stepId]`. Your
  hook is called again with `confirmedStepKeys` containing only **your** keys and decides again. Step ids are
  random, single-use and expire (60 s default, 120 s maximum, set with `expiresInSec`); plugins never see them.
- With several plugins any `block` wins; otherwise the confirmations are asked one after the other in host order.
  Each retry sends only the newest step id; the host remembers the earlier confirmations of the same attempt.
- The hook runs after the host's read-only can-start check, so users who would be refused anyway never see a step.
- `ctx.principal` is the starter as a `resourceAccess` principal. For web and API starts it carries the request's
  permissions, so an API token's scope applies; for reader and supervision starts it is the plain user id. Pass it,
  not `ctx.userId`, to `context.resourceAccess` for permission checks inside the hook.
- A takeover is a start for the new user (`action: 'takeover'`). **Stop and emergency stop never go through hooks.**
- **Supervision approval:** a `confirm` there blocks with your reason by default, because the supervisor cannot
  confirm on the requester's behalf.
- A reader with a screen that cannot show the confirmation blocks the start (`CONFIRMATION_UNAVAILABLE`). Readers
  that cannot show the step at all (Attractap Lite, older firmware without reader UI, readers suspended after
  repeated crashes) follow the resource's no-screen policy: `block` (default), `card-confirm` (Lite: a second tap
  by the same user) or `allow-with-warning` (starts without a confirmation). `PluginConfirmation.noScreenPolicy`
  sets your default, admins can override it per resource.

### Start-blocked state

`preStartHook` only answers when somebody presses Start. To let the resource page show the reason **instead of the
Start button**, a plugin also declares the query-side counterpart `startBlockedQuery`:

```ts
const startBlockedQuery: StartBlockedQuery = async (ctx) => {
  const until = await endOfRunningBooking(ctx.resourceId, ctx.userId); // your own lookup
  if (!until) return null; // nothing blocks
  const de = ctx.language === 'de';
  return {
    reason: {
      code: 'RESERVED',
      title: de ? 'Reserviert' : 'Reserved',
      body: de ? 'Von einer anderen Person reserviert.' : 'Reserved by another user.',
    },
    until, // optional Date: the UI shows it and refreshes itself then
  };
};
```

- **Same shape as a block.** `reason` is the `{ code, title, body }` of a `preStartHook` block, with the same limits and
  reserved codes; `until` is optional. Return `null` for "not blocked".
- **Informational only.** The server still runs `preStartHook` for every start, so the hook must keep blocking; a start
  that slips through, or a stale page, ends in the usual error toast. Readers keep using the hook alone.
- **Privacy is yours.** The query runs for the user who looks at the page (`ctx.userId`, with the request's scope in
  `ctx.principal`). The reason is shown to that user as written, so apply your own visibility rules and never name
  somebody the user may not see. When the reason names a person, ask
  `context.resourceAccess.canSeeUsageAttribution(ctx.principal, ctx.resourceId)` instead of keeping your own rule: it is
  the rule core applies to the current user of a machine. The reservations plugin names the holder exactly then, and
  returns nothing for managers, who start through an override confirmation.
- **Keep it cheap.** It runs whenever a resource page with a start button is open (about every 30 seconds per page, plus
  when you invalidate). It has the hook timeout; a timeout, an error or an invalid answer count as "not blocked" and
  never open the pre-start circuit breaker.
- **Live.** Call `context.startBlocked.invalidate({ resourceId })` whenever something that decides the answer changed
  (a booking was created, cancelled, started or ended). The host sends a `resource.start_blocked_changed` live event and
  open pages ask again at once. Viewers who may not follow the resource live still refresh by polling and at `until`.
- The HTTP side is `GET /api/resources/:resourceId/usage/start-blocked`, answering `{ blocked, reason?, until?, plugin? }`
  for the signed-in user.

### Start capacity on shared machines

On a machine with `maxParallelSessions` above 1, a plugin that holds slots back for others (the reservations plugin
does this for running confirmed bookings whose holder has no session yet) declares `startCapacityHook`. `preStartHook` alone cannot do this safely: two
simultaneous starts could both pass and take the same slot.

```ts
const startCapacityHook: StartCapacityHook = async (ctx) => {
  // ctx.scope is the host's start transaction: only read through it
  const held = await countSlotsHeldForOthers(ctx.scope, ctx.resourceId, ctx.userId, ctx.now); // reads your own tables with { scope }
  if (!held) return { heldSlots: 0 };
  return {
    heldSlots: held,
    reason: {
      code: 'RESERVED',
      title: ctx.language === 'de' ? 'Reserviert' : 'Reserved',
      body: ctx.language === 'de' ? 'Alle freien Plätze sind reserviert.' : 'All free slots are reserved.',
    },
  };
};
```

- **When it runs.** Only on shared machines (limit above 1), inside core's serialized start transaction and after
  core's own capacity check. The context carries `sessionLimit`, `occupiedSlots` (sessions and starts in progress, read
  in the same transaction), `usersInSession`, `userId`, `principal`, `action`, `origin`, `confirmedStepKeys`,
  `language` and `now`.
- **`usersInSession`** (`number[]`) lists the users behind `occupiedSlots` (sessions and starts in progress), read in
  the same transaction. Use it to tell whether a holder is already in a session; the hook does not need to query
  core's session table.
- **`action` is always `start`.** Shared machines have no takeover: a start there always adds a session.
- **Core decides.** Return `{ heldSlots, reason? }`. Core refuses the start with your `reason` when
  `occupiedSlots + heldSlots >= sessionLimit`, so simultaneous starts can never take a held slot.
- **Always return a `reason` when your held slots can fill the machine.** Without one core refuses with its generic
  "unavailable" text and audits an invalid result.
- **Only read through `ctx.scope`, never nest `persistence.transaction`.** `ctx.scope` is a `PluginTransactionScope`
  of core's start transaction (read your own tables with `{ scope: ctx.scope }`): never write through it and
  never call `scope.afterCommit` on it. A storage write or `persistence.transaction` inside the hook that does not use
  `ctx.scope` is rejected. Keep the hook to one indexed query.
- **Failures.** A failure, a timeout and an open circuit breaker follow the per-resource, per-plugin failure policy
  (fail open or fail closed, see [Failures and trust](#failures-and-trust)) and are audited.
- Requires `ACCESS_HOOKS`. A plugin that declares it without the permission fails to load. Reading your own tables
  through `ctx.scope` additionally needs `PLUGIN_STORAGE`. Without a registered hook nothing changes.

### After-stop question

`sessionEndHook` runs after a session ended and may return `{ decision: 'choose', choice }` with up to 4
choices. It is advisory: the session is already over. The question is only shown if the user who ended the session
still holds the card session on that reader (not after a takeover or a web/API stop). It is shown for
`choice.expiresInSec` seconds (default 15, maximum 30). On timeout, cancel, disconnect or readers without a screen
`defaultOnTimeout` applies, and `onAnswer` is called with the answer or the default.

All plugins' session-end hooks are called. The first valid question is shown; the other plugins get their
`defaultOnTimeout`.

```ts
const sessionEndHook: SessionEndHook = async (ctx) => ({
  decision: 'choose',
  choice: {
    stepKey: 'cleaned',
    title: ctx.language === 'de' ? 'Aufgeräumt?' : 'Tidied up?',
    body: ctx.language === 'de' ? 'Ist der Arbeitsplatz sauber?' : 'Is the workspace clean?',
    choices: [
      { id: 'yes', label: ctx.language === 'de' ? 'Ja' : 'Yes' },
      { id: 'no', label: ctx.language === 'de' ? 'Nein' : 'No' },
    ],
    defaultOnTimeout: 'no',
    expiresInSec: 20,
    onAnswer: (choiceId) => recordCleanup(ctx.sessionId, choiceId),
  },
});
```

### Failures and trust

- Hooks time out after 1.5 s (3 s maximum). A timeout, an exception and an invalid result (for example a
  confirmation with a bad step key) all count as a hook failure. The default is **fail closed**: the start is
  blocked with "Temporarily unavailable".
- A `block` whose `reason` is invalid (missing, spoofing a core status, or using a host code such as
  `CONFIRMATION_REQUIRED`, `CONFIRMATION_UNAVAILABLE`, `HOOK_UNAVAILABLE`, `STEP_EXPIRED`, `STEP_UNKNOWN`,
  `FORM_PHOTO_UNSUPPORTED` or `MACHINE_FREE_AGAIN`) still blocks, even under fail open, with "Temporarily
  unavailable". It is audited and does not count towards the circuit breaker.
- After 5 consecutive failures a circuit breaker opens for that plugin: the failure policy is applied without
  calling the hook, after 60 s the next call goes through as a probe and closes the breaker when it succeeds, and
  an admin alert is raised. Session-end hooks have their own breaker. Admins can clear the alert early, or choose
  "Allow the start" (fail open) per plugin and resource (audited).
- If a plugin with `ACCESS_HOOKS` fails to load, its hooks are not applied and an admin alert is raised.
- A reader that reports a panic reset gets no plugin contributions until an admin clears the alert or 30 minutes
  pass without another panic. Confirmations on that reader follow the no-screen policy meanwhile.
- **Plugins run in-process and unsandboxed.** A synchronous endless loop in a hook cannot be stopped by the timeout.
  The validation protects readers and users from mistakes; it is not a sandbox.

## Frontend plugins

A frontend plugin is an ES module that **default-exports a class** implementing
`AttraccessFrontendPlugin`. The host loads it at runtime as a
[Vite module federation](https://github.com/originjs/vite-plugin-federation)
_remote_ (exposing `./plugin`), instantiates the class, and calls `getRoutes()`
to merge your pages into the app router.

> [!TIP]
> **Recommended: build your UI with the host's own libraries.** The host shares
> its component kit [`@heroui/react`](https://www.heroui.com/) and its icon set
> [`lucide-react`](https://lucide.dev/) over module federation (see
> [Packaging the frontend](#packaging-the-frontend)). Import them instead of
> hand-rolling styles and your pages look native, stay consistent, and inherit
> the host's **light/dark theme automatically** — HeroUI components read the
> active theme from the host because your page renders inside the host DOM.
> Because these packages are _shared_, the host serves its single copy at
> runtime, so your plugin bundle only carries its own code.
>
> Raw Tailwind utility classes (`flex`, `gap-6`, `text-default-500`, …) are
> **not** covered by the host stylesheet — the host only ships the classes _it_
> uses. Bundle your own prefixed utilities as described in
> [Styling](#styling-bundle-your-own-css).

```mermaid
flowchart LR
  accTitle: How the web app loads a frontend half
  W[Web app] -->|loads| E[remoteEntry.js]
  E -->|creates| C[Your plugin class]
  C -->|getRoutes| R[Pages]
  C -->|getSidebarItems| S[Sidebar]
  C -->|getSlotContributions| X[Parts of other pages]
```

The smallest useful class:

```tsx
import { Card, Chip, Spinner } from '@heroui/react';
import { HandIcon } from 'lucide-react';
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import type {
  AttraccessFrontendPlugin,
  AttraccessFrontendPluginAuthData,
  RouteConfig,
} from '@attraccess/plugins-frontend-sdk';
import type { IPluginStore } from 'react-pluggable';
import { useEffect, useState } from 'react';

const api = createPluginApiClient('/api/hello-world');

function HelloWorldPage() {
  const [greetings, setGreetings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .request<{ greetings: string[] }>('/greetings')
      .then((data) => setGreetings(data.greetings))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="hw:flex hw:flex-col hw:gap-6 hw:p-6 hw:max-w-4xl hw:mx-auto">
      <div className="hw:flex hw:items-center hw:gap-3">
        <HandIcon className="hw:w-6 hw:h-6 hw:text-primary" />
        <h1 className="hw:text-2xl hw:font-semibold hw:text-default-800">Hello World Plugin</h1>
      </div>
      <Card className="hw:border hw:border-default-200 hw:dark:border-default-100">
        <Card.Content>
          {loading ? (
            <Spinner size="sm" />
          ) : (
            <ul className="hw:flex hw:flex-col hw:gap-2">
              {greetings.map((g) => (
                <li key={g}>
                  <Chip color="accent" variant="soft">
                    {g}
                  </Chip>
                </li>
              ))}
            </ul>
          )}
        </Card.Content>
      </Card>
    </div>
  );
}

export default class HelloWorldPlugin implements AttraccessFrontendPlugin {
  getPluginName(): string {
    return 'hello-world-plugin@1.0.0';
  }
  getDependencies(): string[] {
    return [];
  }
  init(_store: IPluginStore): void {}
  activate(): void {}
  deactivate(): void {}
  onApiAuthStateChange(_authData: null | AttraccessFrontendPluginAuthData): void {}
  onApiEndpointChange(_endpoint: string): void {}

  // The pages of this plugin.
  getRoutes(): RouteConfig[] {
    return [{ path: '/hello-world', authRequired: true, element: <HelloWorldPage /> }];
  }
}
```

Every further method is optional:

| Method                                                | What it adds                                                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `getRoutes()`                                         | [Pages](#routes)                                                                   |
| `getSidebarItems()`, `getSidebarGroups()`             | [Sidebar entries](#sidebar-entries-and-groups)                                     |
| `onSidebarItemsChange(listener)`                      | Call the listener when your entries change, for example after a permission check   |
| `getSlotContributions()`                              | [Parts of existing pages](#slots-embedded-extension-points)                        |
| `getDashboardWidgets()`, `onDashboardWidgetsChange()` | [Dashboard widgets](#dashboard-widgets)                                            |
| `getDeviceUi()`                                       | Your parts of the [device pages](plugins/plugin-devices.md#pages-for-your-devices) |

### Calling the API

Do **not** hand-roll a fetch wrapper. The SDK ships a preconfigured client —
`createPluginApiClient(basePath?)` — that already knows the host's API origin,
sends the session cookie, serialises JSON, and turns a failed response into an
error carrying the backend's message:

```ts
import { createPluginApiClient, PluginApiError } from '@attraccess/plugins-frontend-sdk';

// Your backend routes are mounted under `/api/<plugin-name>`.
const api = createPluginApiClient('/api/hello-world');

await api.request<Greeting[]>('/greetings'); // GET, parsed JSON
await api.request<Greeting>('/greetings', { method: 'POST', body: { text } }); // JSON body
await api.request<void>('/greetings/1', { method: 'DELETE' }); // empty body → null
await api.request<Result>('/detection/7', { query: { refresh: true } }); // query string
```

| Member                       | Purpose                                                                                                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request<T>(path, options?)` | JSON in, JSON out. `options` takes any `RequestInit` field plus `body` (serialised automatically) and `query`. Throws `PluginApiError` (with `.status`) on a non-2xx response; an empty body resolves to `null`. |
| `fetch(path, init?)`         | Escape hatch for non-JSON responses (downloads, streams). Still resolves the base URL and sends credentials.                                                                                                     |
| `url(path, query?)`          | The absolute URL, e.g. for an `<a href>` or an `EventSource`.                                                                                                                                                    |

Omit `basePath` to address the host API directly (`api.request('/api/users/me')`).

### Routes

`getRoutes()` returns an array of `RouteConfig`. Each extends React Router's
route props (`path`, `element`, ...) with an `authRequired` field:

| `authRequired`                             | Meaning                                  |
| ------------------------------------------ | ---------------------------------------- |
| `false`                                    | Public route, no authentication.         |
| `true`                                     | Any logged-in user.                      |
| `"resources.update"`                       | A single required RBAC permission key.   |
| `["resources.update", "resources.create"]` | Any one of several RBAC permission keys. |
| `[]`                                       | Nobody.                                  |

Set `noLayout: true` for a page without sidebar and header, for example a wall display.

Set `fullHeight: true` for a page that fills the area beside the sidebar, for example an editor. It gets no padding, and the area does not scroll: give your outer element `height: 100%` and let its parts scroll.

See [Permissions](user-management/permissions.md) for the full list of available permission keys.

The host wraps each plugin route in an error boundary and merges it with the
core routes, so a route that throws cannot take down the rest of the app. A route protects only the page: your backend must check access itself.

### Sidebar entries and groups

Implement `getSidebarItems()` to add links to your plugin's routes. Set `group`
to an existing host group ID such as `devices`, or declare your own group with
`getSidebarGroups()`:

```tsx
import type { PluginSidebarGroup, PluginSidebarItem } from '@attraccess/plugins-frontend-sdk';
import { PlugIcon } from 'lucide-react';

getSidebarGroups(): PluginSidebarGroup[] {
  return [{ id: 'my-plugin-tools', label: 'My Plugin', icon: <PlugIcon size={16} aria-hidden /> }];
}

getSidebarItems(): PluginSidebarItem[] {
  return [{ label: 'Tools', path: '/my-plugin/tools', group: 'my-plugin-tools' }];
}
```

Use stable, nonempty group IDs. Prefix private groups with your plugin's name;
use an agreed ID for groups shared with other plugins. A group has a
`label` and an optional React node `icon`; the host supplies a puzzle icon when
none is provided. Plugin labels are rendered as supplied, so your plugin is
responsible for their translations.

The host checks each entry's target route permissions before displaying it and
hides groups with no visible entries. Declared groups work in the expanded
sidebar, collapsed menus, and mobile navigation. Entries with no group or an
unknown group ID stay at the root. Host groups keep their labels and icons when
a plugin declares the same ID; for duplicate plugin group IDs, the first loaded
plugin's declaration wins and entries share that group.

#### Sharing a group between plugins

Each plugin that needs a shared group should declare it through
`getSidebarGroups()` and reference the same ID in its entries. Declarations with
matching IDs merge into one group, so plugins work alone or together. For example:

```tsx
// In the 3D printer plugin:
getSidebarGroups(): PluginSidebarGroup[] {
  return [{ id: '3d-printer', label: '3D Printers' }];
}

// In the BambuLab plugin:
getSidebarGroups(): PluginSidebarGroup[] {
  return [{ id: '3d-printer', label: '3D Printers' }];
}

getSidebarItems(): PluginSidebarItem[] {
  return [{ label: 'BambuLab', path: '/printers/bambulab', group: '3d-printer' }];
}
```

BambuLab creates **3D Printers** when installed on its own. When the 3D printer
plugin or another printer plugin also declares `3d-printer`, their entries share
the same group. Use consistent labels and icons for shared IDs: the first loaded
declaration supplies the group's metadata.

The host collects all group declarations before placing entries. A plugin may
also reference a group declared only by another plugin, but should declare the
group itself if it needs to work independently. Without any declaration, the
existing root fallback applies.

### Slots (embedded extension points)

Routes give a plugin its own pages. **Slots** let a plugin inject UI _into_ a
host page at a well-known point, without the host knowing anything about the
plugin. A slot is identified by a string id the host documents (just like a
route `path`), and the host hands each contribution a small context object
describing where it is mounted.

Implement `getSlotContributions()` and return one entry per slot you target:

```tsx
// Type each contribution against the context the host documents for the slot,
// so `context` is strongly typed with no runtime casting.
interface MqttServerSlotContext { mqttServerId: number; [key: string]: unknown; }

getSlotContributions(): PluginSlotContribution[] {
  const contributions: PluginSlotContribution<MqttServerSlotContext>[] = [
    {
      slotId: 'mqtt.server.detail',           // host-documented id
      key: 'my-plugin-mqtt-detail',           // stable key (optional)
      render: (context) => <MyPanel mqttServerId={context.mqttServerId} />,
    },
  ];
  return contributions;
}
```

- `slotId` — the host extension point to render into. Unknown ids are ignored.
- `render(context)` — returns the React node to embed. `context` is a plain
  object whose keys the host documents per slot (e.g. the MQTT slots pass
  `{ mqttServerId }`), so a contribution can scope itself to the right entity.
  `PluginSlotContribution<Context>` is generic over that shape, so you type it
  once and skip per-field casts; contributions for different slots still share
  one `PluginSlotContribution[]` array.
- The `key` is optional but doubles as the contribution's id in host error logs.
- The host renders every matching contribution inside an error boundary, so a
  throwing contribution is hidden and logged rather than breaking the host page.

The slots:

| Slot id                   | Where it renders                                                                        | Context                   |
| ------------------------- | --------------------------------------------------------------------------------------- | ------------------------- |
| `mqtt.server.detail`      | MQTT server detail/edit view (extensions section)                                       | `{ mqttServerId }`        |
| `mqtt.server.list.row`    | MQTT server list, badge area next to the server name                                    | `{ mqttServerId }`        |
| `resource.overview`       | Resource detail page, as a section ([see below](#resource-overview-sections))           | `{ resourceId }`          |
| `resource.active-session` | Active-usage panel, directly after the host flow controls                               | `{ resourceId, usageId }` |
| `resource.list.row`       | Resource list row, compact status area                                                  | `{ resourceId }`          |
| `resource.settings`       | Resource settings page, shown to users who may manage the resource (`resources.update`) | `{ resourceId }`          |
| `user.account`            | The signed-in user's own account page                                                   | `{ userId }`              |
| `admin.settings`          | System settings index, only for users with the `system.settings.manage` permission      | `{}`                      |

The slots `user.account` and `admin.settings` are rendered as **titled sections**:
set `title` on the contribution (falls back to a generic plugin title). A
`resource.settings` contribution becomes a group of the resource settings directory
([see below](#entries-in-the-resource-settings-directory)). The constants `RESOURCE_OVERVIEW_SLOT`, `RESOURCE_ACTIVE_SESSION_SLOT`,
`RESOURCE_LIST_ROW_SLOT`, `RESOURCE_SETTINGS_SLOT`, `USER_ACCOUNT_SLOT`, `ADMIN_SETTINGS_SLOT` and the context types
(`ResourceSlotContext`, `ResourceActiveSessionSlotContext`, `UserSlotContext`, `AdminSettingsSlotContext`) are exported
by `@attraccess/plugins-frontend-sdk`. The host only decides **where** a
contribution is shown; your plugin's backend must still enforce permissions on its
own API.

#### Entries in the resource settings directory

The resource settings page is a searchable directory of groups. A `resource.settings`
contribution becomes **one group** of that directory. `settingsItems` is optional: give it
to split the contribution's settings into several entries (type `ResourceSettingsContribution`):

```tsx
const settings: ResourceSettingsContribution = {
  slotId: RESOURCE_SETTINGS_SLOT,
  key: 'my-settings',
  title: 'My plugin',
  groupLabel: 'My plugin', // group heading, defaults to `title`
  settingsItems: [
    {
      key: 'rules',
      title: 'Rules',
      description: 'One line shown in the directory',
      icon: <GaugeIcon size={19} />,
      searchTerms: ['buffer', 'limit'], // extra words the search matches
      render: ({ resourceId }) => <RulesEditor resourceId={resourceId} />,
    },
  ],
  // Required: shown as one entry by hosts that do not know `settingsItems`.
  render: ({ resourceId }) => <AllSettings resourceId={resourceId} />,
};
```

Each entry opens inline like the host's own entries, is found through its `title`,
`description` and `searchTerms`, and is mounted when it is first opened. Give every entry
its own Save button; entries do not share a form. A contribution **without** `settingsItems`
appears as a single entry titled `title` that shows its `render()`. The host skips entries
without a `key`, `title` or `render` function, and a contribution left with no usable entry
falls back to that single entry. Only users with `resources.update` see the plugin groups,
and a throwing entry never takes the page down.

### Resource overview sections

The resource detail page is made of sections: a card on wide screens, a small summary card that opens a drawer on
phones and in the manager region. A `resource.overview` contribution describes one with `ResourceOverviewContribution`.
All of these members are optional:

| Member       | Meaning                                                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zone`       | `action` (inside the action card, no summary card), `controls` (a card of its own directly below the action card), `schedule`, `reference` (default) or `manage` (implies `managers`) |
| `audience`   | `everyone` (default) or `managers` (viewers with `resources.update`); ignored for the `manage` zone                                                                                   |
| `title`      | Name of the card and drawer                                                                                                                                                           |
| `icon`       | Icon of the card and drawer                                                                                                                                                           |
| `useSection` | A React hook that returns what the page needs to know while the body is closed                                                                                                        |

`render()` stays the body. `useSection(context)` returns:

| Field       | Meaning                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `isEmpty`   | Hide the section                                                                                                                            |
| `isLoading` | Show a placeholder until there is a summary                                                                                                 |
| `summary`   | `value`, optional `hint`, `count` (badge) and `tone` (`danger` or `warning`) of the summary card                                            |
| `attention` | Entries of **Needs attention**: `id`, `severity` (`danger`, `warning`, `accent`), `title`, optional `detail` and `action` (`label`, `href`) |
| `link`      | The section's main link (card header and drawer footer)                                                                                     |
| `fact`      | An entry of the facts line below the resource name                                                                                          |

All `href` values are in-app paths. The host calls the hook in one component per contribution, whenever the page is
shown, so fetch only what the summary needs and keep dialogs that must appear on their own out of the body. A hook or
body that throws hides only its own section.

A `controls` section is for operating the machine itself. Its card is open on every screen size and the host draws only
the frame, so start the body with your own heading.

A `manage` section is always for managers: viewers without `resources.update` never see it, and its hook does not run
for them, whatever `audience` says.

```tsx
const section: ResourceOverviewContribution = {
  slotId: RESOURCE_OVERVIEW_SLOT,
  key: 'my-plugin-controller',
  zone: 'manage',
  audience: 'managers',
  title: 'Controller',
  icon: <CpuIcon />,
  useSection: ({ resourceId }) => useControllerSection(resourceId),
  render: ({ resourceId }) => <ControllerDetails resourceId={resourceId} />,
};

function useControllerSection(resourceId: number): ResourceSectionState {
  const { data, isPending } = useController(resourceId);
  if (data === null) return { isEmpty: true };
  return {
    isLoading: isPending,
    summary: data && { value: data.online ? 'Online' : 'Offline', tone: data.online ? undefined : 'danger' },
    attention: data && !data.online ? [{ id: 'offline', severity: 'danger', title: 'Controller not reachable' }] : [],
  };
}
```

> [!NOTE]
> For a contribution with neither `zone` nor `useSection`, the host renders its `render()` output unwrapped, without card or drawer, full width in the
> reference area, below the summary cards on phones. It stays mounted while the page is shown, so it suits a watcher
> that opens a dialog on its own. A body that renders nothing leaves no empty card.

### Dashboard pins

Users can pin pages to their personal dashboard with the star in the page
header. Plugin pages are pinnable only when the plugin opts in: list the
sidebar paths in `attraccess.dashboardPaths` in `package.json` (or
`main.frontend.dashboardPaths` in `plugin.json`):

```json
"dashboardPaths": ["/my-plugin/tools"]
```

Each path must also be returned by `getSidebarItems()` and `getRoutes()`, made
of plain segments, and outside `/kiosk` and `/dashboard`. The API refuses pins
for paths no active plugin lists. The host shows the star in the first
`PageHeader` from `@attraccess/plugins-frontend-ui` on that page, so render one
as your page title; you need no other code. The page also appears as a small
shortcut tile in your plugin's group of the "Add widget" gallery. The tile uses
your sidebar entry's label and icon, and its route permissions decide whether the
user may open it. When a user loses access, or your plugin is disabled or no
longer lists the path, the card is shown as no longer accessible until the
user removes it.

### Dashboard widgets

Besides pinned pages, users can add **widgets** to their dashboard: tiles with
live content and quick actions, which they pick from the "Add widget" gallery. A plugin offers widgets in two steps.

1. List the widget ids in `attraccess.dashboardWidgets` in `package.json` (or
   `main.frontend.dashboardWidgets` in `plugin.json`). Ids are lowercase
   kebab-case, at most 64 characters, and are stored in users' dashboards, so
   never rename one:

   ```json
   "dashboardWidgets": ["my-plugin-summary"]
   ```

2. Return the widgets the current user may use from `getDashboardWidgets()`:

   ```tsx
   import type { AttraccessFrontendPlugin, PluginDashboardWidget } from '@attraccess/plugins-frontend-sdk';

   export default class MyPlugin implements AttraccessFrontendPlugin {
     private readonly widgetListeners = new Set<() => void>();

     getDashboardWidgets(): PluginDashboardWidget[] {
       return [
         {
           id: 'my-plugin-summary',
           title: 'Summary', // translate it: the host asks again when the language changes
           description: 'What happened today', // one line in the "Add widget" gallery
           icon: <ChartIcon />,
           href: '/my-plugin/summary', // the header links here outside edit mode
           sizes: ['small', 'medium'], // default ['medium']
           defaultSize: 'medium', // default: the first entry of sizes
           group: 'My plugin', // gallery group; default: your plugin's group, titled after the first group a widget names, else the manifest name
           keywords: ['report', 'statistics'], // extra search terms for the gallery
           render: ({ size, isPreview }) => <SummaryWidget size={size} isPreview={isPreview} />,
         },
       ];
     }

     // Optional: call the listeners when the answer of getDashboardWidgets() changes,
     // for example after an async permission check.
     onDashboardWidgetsChange(listener: () => void): () => void {
       this.widgetListeners.add(listener);
       return () => this.widgetListeners.delete(listener);
     }
     // ...
   }
   ```

The host renders the card: its header with your icon and title, the edit
controls and an error boundary. `render()` returns only the body. A body that
throws shows an error inside its card; the rest of the dashboard keeps
working. Set `hasFields: true` when the body holds form fields: the host then
renders the widget on an outlined section instead of a card surface, where
fields would disappear. Outside edit mode the header links to `href`, so do not
repeat an "Open …" link in the body.

#### Sizes

Tiles sit in a grid with a fixed row height, like widgets on a phone home
screen. There are three sizes:

| Size     | Grid cells         |
| -------- | ------------------ |
| `small`  | 1 column × 1 row   |
| `medium` | 2 columns × 1 row  |
| `large`  | 2 columns × 2 rows |

List the sizes your widget supports in `sizes`; users pick one when they add
it and can change it in edit mode. `render()` receives the tile's `size`. A
tile never grows with its content, so show a fixed number of items per size
(for example 1, 3 and 7) instead of measuring, and truncate long text. Content
that still does not fit is clipped. A stored size your widget no longer
supports renders at `defaultSize`.

#### Previews

The "Add widget" gallery shows a live preview of each widget at the selected
size. The host calls `render()` with `isPreview: true` and places the result in
an `inert` frame that is hidden from assistive technology: nothing in it can be
focused or clicked. Load your data as usual, but do not open dialogs, navigate
or start anything (for example a timer that writes, or a request that changes
data) when `isPreview` is set.

#### Defaults and availability

A widget without `sizes` supports `medium` only,
and a `render()` that takes no argument renders at its default size.

A widget is offered only while your plugin is active, lists its id in the
manifest and returns it from `getDashboardWidgets()`. The API refuses to add
ids that no active plugin lists. A built-in widget id always wins over yours
(the host ignores yours and logs a warning). Return only what the current user
may use, and gate every link and action in the body by the same rule as its
target. Hiding a widget is not access control: any user can pin a declared id,
so your backend endpoints must check access themselves. The host asks again when the user or the language changes and after
`onDashboardWidgetsChange` fires. When a user loses access, or your plugin is
disabled or stops returning the widget, the card shows as no longer accessible
until the user removes it.

The Reservations plugin's `reservations-upcoming` widget
(`apps/plugins/reservations/frontend/src/dashboard/`) is a complete example.

### Shared UI components

`@attraccess/plugins-frontend-ui` also ships the host's UI building blocks, so
plugins look and behave like core instead of carrying their own copies:

| Component                                               | Use it for                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `StatusDialog`                                          | Notices (`info`, `success`, `warning`, `error`)                                    |
| `ConfirmableButton`                                     | A button that asks for confirmation in a `StatusDialog` before it runs its action  |
| `TableRowActions`, `TableActionsColumnHeader`           | A table row's actions: ⋮ menu in the last column, headed "Actions"                 |
| `DataTable`, `useTableUrlState`, `useServerTableQuery`  | Every table: sortable headers, search, filters, paging, empty and error states     |
| `useDataTableQuery`, `DataTableLoadError`               | Loading and error state of a table whose rows you hold yourself                    |
| `SelectableCardList`                                    | Picking one or several items from a responsive grid of cards; no radio or checkbox |
| `DeleteConfirmationModal`                               | **Deprecated**: use `ConfirmableButton`                                            |
| `StandardModal`, `StandardDrawer`                       | Richer modals and drawers (forms, lists)                                           |
| `Button`                                                | Buttons with a pending spinner                                                     |
| `AlertStatusIcon`, `StatusAlert`                        | Alerts with a status icon                                                          |
| `HelpPopover`                                           | A "?" button that opens optional detail; keep the essential help visible beside it |
| `LabeledSwitch`, `PasswordInput`                        | Switch with label, password field with show/hide                                   |
| `EmptyState`, `TableDataLoadingIndicator`, `PageHeader` | Empty lists, centred loading indicator, page title with actions                    |
| `QrScanner`, `QrScannerModal`                           | Scanning a QR code with the camera, in the page or in a dialog                     |
| `DateTimeDisplay`, `useDateTimeFormatter`               | Dates and times that follow the user's date/time preferences                       |
| `ModuleNotLicensed`                                     | A page or section whose license module is missing: what it lacks and what to do    |

More building blocks from the same package:

| Export                                                                                                                             | Use it for                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `AttraccessUser`, `getUserInitials`, `UserSearch`                                                                                  | Showing a user, finding and choosing one                                       |
| `ResourceSelector`                                                                                                                 | Choosing machines                                                              |
| `FlowsUsingDevice`                                                                                                                 | The list of flows that use a device                                            |
| `FileInput`, `StringListField`                                                                                                     | Choosing a file, editing a list of short texts                                 |
| `RoutedTabs`, `TabsListContainer`                                                                                                  | Tabs with their own address; the scrollable tab list with translated labels    |
| `DurationDisplay`, `SessionProgressBar`, `LiveDot`                                                                                 | A duration, the progress of a session, the dot of a running machine            |
| `RollingNumber`, `GrowRow`                                                                                                         | Numbers and list rows that change smoothly                                     |
| `I18nTransComponent`                                                                                                               | Translated text that contains links or bold parts                              |
| `useDateTimeLocale`, `useDateTimePreferences`, `useFormatDateTime`, `useFormatedDuration`, `useNumberFormatter`, `useFormatNumber` | Dates, durations and numbers in the user's format                              |
| `useDebounce`, `useNow`, `useUrlQuery`                                                                                             | Waiting until typing stops, the ticking current time, the query of the address |
| `useMotionLevel`, `useChangePulse`, `useLeavingItems`                                                                              | Animations that follow the user's motion setting                               |

Below 768 px the host shows the title and the back action of the first
`PageHeader` on the page in its top bar. That header's heading then stays only
for screen readers and its back button is not repeated; subtitle, icon and
actions stay in the content. Render your page title with `PageHeader`, otherwise
the bar shows the label of your sidebar entry.

A title passed as a node is rendered a second time in that bar, outside your
page and its providers, so it must not depend on your page's context. For a title
such as "name + chip", pass one `<span>` and put `data-title-text` on its child
that holds the name (`<span><span data-title-text>{name}</span><Chip/></span>`):
the bar then shortens only the name and keeps the chip visible. Keep sidebar labels
short, too: on phones the **More** menu shows them under a tile in at most two
lines.

Scan QR codes with `QrScannerModal` (or `QrScanner` inside a page). It shows the
camera, lets the user choose one and outlines every code it sees. `findProblem`
returns null for a code you can use (green outline, then `onScan`), or a few words
why not (red outline with that text; scanning goes on). Attraccess 2.0.0 to 2.0.2
do not have the scanner: require a later release, or check `typeof QrScanner` and
offer another way there.

```tsx
<QrScannerModal
  isOpen={isOpen}
  onOpenChange={setOpen}
  title={t('scan.title')}
  findProblem={(text) => (isSetupCode(text) ? null : t('scan.wrongCode'))}
  fallbackHint={t('scan.typeInstead')}
  onScan={(text) => setCode(text)}
/>
```

Use `StatusDialog` for short notices and confirmations. Only `error` renders a
red (danger) action button; every other status renders a primary one. Escape
calls `onClose`, a click on the backdrop does nothing. Reach for
`StandardModal` only when the dialog needs richer content.

Confirm destructive or irreversible actions with `ConfirmableButton`. It takes
a `label`, an `onConfirm` action, a `status` and the dialog's `confirm` text.
While `onConfirm` runs, the dialog stays open and shows pending; it closes when
the action succeeds and stays open when it throws, so report the error yourself
(for example in a toast). `renderActivator` replaces the default button.

```tsx
<ConfirmableButton
  label={t('revoke')}
  status="error"
  onConfirm={() => revokeKey.mutateAsync(key.id)}
  confirm={{ title: t('revokeTitle'), message: t('revokeMessage', { name: key.name }) }}
/>
```

Give every table with row actions a last column headed
`<TableActionsColumnHeader />` and put a `TableRowActions` in its cells. Each
action has a `label` and an `icon`; `tone: 'danger'` marks destructive ones,
which get their own last section, and `confirm` asks before `onPress` runs:

```tsx
<TableHeader>
  <TableColumn isRowHeader>{t('name')}</TableColumn>
  <TableColumn><TableActionsColumnHeader /></TableColumn>
</TableHeader>
…
<TableRowActions
  itemName={server.name}
  actions={[
    { key: 'edit', label: t('edit'), icon: PencilIcon, onPress: () => edit(server) },
    {
      key: 'delete',
      label: t('delete'),
      icon: Trash2Icon,
      tone: 'danger',
      onPress: () => remove(server.id),
      confirm: { title: t('deleteTitle'), message: t('deleteMessage', { name: server.name }) },
    },
  ]}
/>
```

Build every table with `DataTable`, so all tables sort, search and page the same
way. It wraps the HeroUI table and needs **Attraccess `2.0.0-beta.2` or later**:
declare that as `attraccess.host`, `attraccessVersion.min` and in the peer
dependency range when you use it. Each column has an `id`, a `header` and a
`cell` renderer; `sortable` columns sort on a header press (first press
ascending, second descending, one column at a time) and `searchable` ones are
matched by the search field that `search` adds. An `isActions` column holds the
`TableRowActions`: it is pinned to the right edge and never sorts.

```tsx
const columns: DataTableColumn<Server>[] = [
  {
    id: 'name',
    header: t('name'),
    isRowHeader: true,
    sortable: true,
    searchable: true,
    sortValue: (server) => server.name,
    cell: (server) => server.name,
  },
  {
    id: 'lastSeen',
    header: t('lastSeen'),
    sortable: true,
    className: 'hidden md:table-cell',
    sortValue: (server) => server.lastSeenAt && new Date(server.lastSeenAt),
    cell: (server) => <DateTimeDisplay date={server.lastSeenAt} />,
  },
  { id: 'actions', header: t('actions'), isActions: true, cell: (server) => <ServerActions server={server} /> },
];

<DataTable
  aria-label={t('servers')}
  columns={columns}
  rows={servers}
  search
  pageSize={25}
  defaultSort={{ column: 'name', direction: 'ascending' }}
  isLoading={isLoading}
  getRowHref={(server) => `/my-plugin/servers/${server.id}`}
  rowProps={(server) => ({ 'data-cy': `server-${server.id}` })}
/>;
```

A row that stands for something the user can open opens it from a click
anywhere in the row, or Enter on it. `getRowHref` makes the row a link to the
item's page: it navigates in the same tab, and a middle click or Cmd/Ctrl-click
opens it in a new tab. Return `undefined` for a row that has no page. A row
that opens a drawer or modal instead takes `onAction` in `rowProps`. Do not
give a row both: the link wins, and the `onAction` is dropped with a warning in
development. Rows with a link or an action get the pointer cursor from the
table, so do not add `cursor-pointer` yourself. Controls inside a cell, such as
the `TableRowActions` menu, buttons, switches, selects and links, keep their
own action and do not open the row. A table built with `renderRow` spreads
`dataTableRowProps(props, href)` on its own `TableRow` for the same behaviour,
and `DataTableCell` for each cell that holds a plain `<a>` or `<button>`, so
that control does not open the row as well. Attraccess 2.1.0 introduced
`getRowHref`, `dataTableRowProps` and `DataTableCell`. An older host
ignores `getRowHref`, so its rows are not links, but it has neither
`dataTableRowProps` nor `DataTableCell`: a plugin that uses them declares 2.1.0 as its minimum
(`attraccess.host` and `attraccessVersion.min`).

By default the table sorts, filters and pages the rows it is given in memory.
Strings sort by locale and numerically ("Laser 2" before "Laser 10"), numbers
and dates by value, and empty values always come last. Sort, search text and
page are kept in the URL (`sort=<column>:<asc|desc>`, `q`, `page`), so a reload
or a shared link restores the view; give each table a `urlPrefix` when a page
shows more than one, and `persistInUrl={false}` to a table in a dialog.

Declare filters with `filters`, so every table shows them the same way: after
the search field, a change goes back to page 1, and an empty result offers to
clear what narrows it: **Clear search**, **Clear filters** or **Clear search and
filters**. A filter is a labelled dropdown: an `id` (its URL param, prefixed
like the others, or a fixed `urlKey` when a link must keep working), a `label`,
its `options` and its `defaultValue`, which is never written to the URL. A URL
value outside the `options` reads as the default. A yes/no filter is a dropdown
with two values, not a switch. In client mode `matches(row, value)` decides
which rows pass; it is not called for the default value, which usually filters
nothing. Values listed in `expandingValues` show more rows than the default
(such as "Show archived"): they do not count as a filter, so an empty result
there is not a "no match", clearing keeps them, and in client mode the default
of such a filter is the narrower view, so `matches` runs for it too. An editor
too rich for a dropdown
is a `{ kind: 'custom', content, isActive, onClear }` filter on its own row;
`clearUrlParams` clears its URL params in the same change as the search. The
`toolbar` slot is for other controls, such as a create button.
`smallScreenContent`, such as a list of cards, replaces the table below the `md`
breakpoint while there are rows; the loading, error and empty states still come
from the table.

```tsx
const filters: DataTableFilter<Server>[] = [
  {
    id: 'status',
    label: t('status'),
    defaultValue: 'all',
    options: [
      { value: 'all', label: t('allStatuses') },
      { value: 'online', label: t('online') },
    ],
    matches: (server, value) => server.status === value,
  },
];

<DataTable aria-label={t('servers')} columns={columns} rows={servers} search filters={filters} />;
```

For a list the API pages, `useServerTableQuery` connects the table to a
generated list query hook. It keeps sort, search, filters and page in the URL,
sends them as `page`, `limit`, `search` (trimmed, about 300 ms after typing
stopped) and `sortBy`/`sortDirection`, and returns the table's props: the rows,
the total, the loading state, the previous rows while the next page loads, an
error with a retry button, and the move back from a page past the end. Type the
columns as `ServerDataTableColumn<Row, SortField>`: a `sortable` column's id
must be one of the API's sort fields, as must `defaultSort`'s column, so a typo
fails to compile. Pass the
hook with its response type, because TypeScript cannot infer it from a generic
hook passed as a value. Your own params go in `query`, as a function of the
table state when they come from a filter; `path` and `queryOptions` (such as
`enabled`) pass through. A change of sort, search or filter goes back to page 1.

```tsx
const columns: ServerDataTableColumn<Server, `${ServerSortField}`>[] = [
  { id: 'name', header: t('name'), isRowHeader: true, sortable: true, cell: (server) => server.name },
  { id: 'status', header: t('status'), cell: (server) => server.status },
];
const filters: DataTableFilter<Server>[] = [/* the status dropdown above, without `matches` */];
const { tableProps } = useServerTableQuery(useListServers<ListServersResponse>, {
  columns,
  defaultSort: { column: 'name', direction: 'ascending' },
  filters,
  pageSize: 25,
  search: true,
  // `status` is a plain string query param of this API; narrow the value first for an enum param.
  query: (state) => (state.filters.status === 'all' ? {} : { status: state.filters.status }),
});

<DataTable {...tableProps} aria-label={t('servers')} columns={columns} search filters={filters} />;
```

The rows default to the response's `data` and the total to its `total`;
`selectRows` and `selectTotal` read other fields. Keep a selector that reads
other values stable with `useCallback`, or the rows change on every render. Any
table prop can be overridden after the spread, such as `emptyMessage`.

A table whose rows you hold yourself gets the same error state from
`useDataTableQuery(query, { errorMessage, resetKey })`: it takes the query's result and
returns `isLoading` and `error` for `DataTable`. The error and its retry stay
while a retry or poll fetches again, and go away once data arrives or
`resetKey` (what the query asks for) changes. With data on screen `error` is
null, so say yourself that a refresh failed, for example with
`<StatusAlert status="warning" role="alert" title={…} />` above the table; the
`role` announces it to screen readers. `DataTableLoadError` shows the same error
outside a table. The hook, `DataTableLoadError` and the `role` of `StatusAlert`
exist since Attraccess 2.1.0; declare that as the minimum.

```tsx
const query = useListServers<Server[]>();
const state = useDataTableQuery(query);

<DataTable {...state} aria-label={t('servers')} columns={columns} rows={query.data} />;
```

The `StandardModal` and `StandardDrawer` exports of
`@attraccess/plugins-frontend-sdk` are **deprecated** re-exports of the
components above; import them from `@attraccess/plugins-frontend-ui` instead.

Every Attraccess 2.0 host and `@attraccess/plugins-frontend-ui` 2.0 contain these
components unless noted otherwise above, so the `2.0.0-0` minimum an SDK 2.0 plugin declares anyway is enough.
Components added in a later release need that release: raise `attraccess.host`,
`attraccessVersion.min` and the peer dependency range accordingly.

### Translations and language switching

Use the core `useTranslations` hook from `@attraccess/plugins-frontend-ui` with
your plugin's own English and German catalogs. The hook reads the host's active
language and updates mounted plugin pages, drawers and slot contributions when
the user switches language. Plugins do not run language detection or maintain
their own language preference.

```tsx
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';

export function DevicesPage() {
  const { t } = useTranslations({ en, de });
  return <h1>{t('title')}</h1>;
}
```

Include every user-facing label, description, placeholder and accessibility label
in both catalogs. Use `{{name}}` interpolation for dynamic values and `{ one,
many }` messages with `t('key', { count })` for pluralization. Missing German
keys fall back to English. Use the returned `language` for date and number
formatting; keep user-entered names and protocol identifiers intact. For status
messages retained in React state, store the translation key and parameters and
translate during rendering so existing messages also switch language.

Interpolated values are inserted as plain text, so a name such as `R&D <Lab>`
reads exactly as entered; React escapes the text when rendering it. Pass
`{ escapeValues: true }` only when the translated string is inserted as HTML,
for example through `dangerouslySetInnerHTML` or an HTML string for a
third-party API. Never put unescaped `t()` output into `dangerouslySetInnerHTML`;
code that parses `t()` output as markup (tags, markdown, rich text) counts as
HTML too.
The option escapes only interpolated values: the catalog text itself, and values
in triple-stache placeholders such as `{{{name}}}`, are never escaped.
`I18nTransComponent` maps only the tags written in the catalog text to
components; tag-shaped text in a value, such as `<bold>`, stays plain text,
also in nested objects and arrays. Its templates may only insert values, not
compare them in helpers. For
retained local messages, store `{ key: 'saved', data: { name } }` and render
`tMessage(message)`. Literal server errors passed to `tMessage` are preserved.

**Share `@attraccess/plugins-frontend-ui` through module federation.** Bundling
a private copy creates a separate language store and prevents automatic switching.
The repository's `createPluginFederationConfig` already declares it with
`import: false` and `generate: false`, so remotes always use the host's copy.
External plugin builds must include the same shared entry:

```ts
'@attraccess/plugins-frontend-ui': {
  requiredVersion: '*', import: false, generate: false,
}
```

Declare `@attraccess/plugins-frontend-ui` as a peer dependency (`^2.0.0-0`). Every
SDK 2.0 plugin already requires Attraccess `2.0.0-0` or later in `attraccess.host`
and `attraccessVersion.min`, and those hosts share this module.

### Packaging the frontend

Build the frontend as a module federation remote exposing `./plugin`. Its
`shared` list must include every host singleton your plugin **imports at
runtime**, so it reuses the host's copy instead of bundling its own. The host
shares: `react`, `react-dom`, `react-router-dom`, `react-pluggable`,
`@heroui/react`, `lucide-react`, `@tanstack/react-query`,
`@attraccess/plugins-frontend-ui` (including the core translation hooks).

> [!TIP]
> List `@heroui/react` and `lucide-react` here when you follow the recommended
> approach above. They are large libraries — sharing them keeps your plugin
> bundle small (the host serves its copy) and guarantees a single, themed
> instance of the component kit.

```ts
// frontend/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
import tailwindcss from '@tailwindcss/vite';

// Attraccess brings its own copy of these packages; the plugin only refers to it.
const host = { singleton: true, requiredVersion: '*', import: false, generate: false };

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(), // compiles src/styles.css — see "Styling" below
    federation({
      name: 'plugin-hello-world',
      filename: 'remoteEntry.js',
      exposes: { './plugin': './src/plugin.tsx' },
      // Every host package the plugin imports at runtime.
      shared: {
        react: host,
        'react-dom': host,
        'react-router-dom': host,
        '@heroui/react': host,
        'lucide-react': host,
        '@tanstack/react-query': host,
        '@attraccess/plugins-frontend-ui': host,
      },
    }),
  ],
  build: {
    target: 'esnext',
    minify: false,
    cssCodeSplit: false,
    // Emit remoteEntry.js and style.css at the output root, un-hashed, so the
    // manifest's entryPoint and styles fields resolve.
    assetsDir: '',
    rolldownOptions: { output: { assetFileNames: '[name][extname]' } },
  },
});
```

`rolldownOptions` is the Vite 8 name; with Vite 7 or older write `rollupOptions`. Plugins inside the repository, and the
hello-world example, get all this from `createPluginFederationConfig` in `apps/plugins/scripts/vite-federation.config.mjs`.

This emits `frontend/remoteEntry.js` (plus chunks) — point `attraccess.frontend` in
`package.json` (or `main.frontend` in `plugin.json`) at it.

### Styling: bundle your own CSS

Your plugin renders inside the host DOM, but the host's stylesheet only
contains the Tailwind utility classes used by the _host's own_ sources. Any
class your plugin uses beyond that set would silently render unstyled — so
every plugin bundles its own CSS and declares it in the manifest
(`attraccess.styles` in `package.json`, `main.frontend.styles` in `plugin.json`). The host then injects it as a `<link>` when it loads
your plugin.

Your utilities must be **prefixed** (pick a short unique prefix, e.g. your
plugin's initials). Two complete, unprefixed Tailwind builds in one document
break each other: your `.fixed` rule would defeat the host's responsive
`md:relative`, and the host's `.p-4` your `md:p-6`, because cascade-layer
priority beats source order across stylesheets. DOM-scoping is no alternative
either — HeroUI drawers and modals portal to `<body>`, outside any wrapper
element. Prefixed class names travel with your markup, so they work everywhere
(portals included) and can never collide with host classes in either
direction.

With Tailwind (`@tailwindcss/vite`, shown in the config above), create
`src/styles.css` and import it from your `plugin.tsx`:

```css
/* Emit ONLY the utilities used by this plugin's sources, under your prefix —
   no preflight, since the host document already provides it. Theme tokens are
   emitted as --hw-* variables, so they don't clash with the host's. The HeroUI
   token map is `@theme inline` and referenced, so utilities like
   `hw:bg-surface` compile straight to the host-defined CSS variables. */
@import 'tailwindcss/theme.css' prefix(hw);
@import '@heroui/styles/themes/shared/theme.css' theme(reference);
@import 'tailwindcss/utilities.css' source(none);
@source './';

/* Must match the host's dark-mode variant. */
@custom-variant dark (&:where(.dark, .dark *));
```

Then write every utility class with the prefix — it goes first, before
variants:

```tsx
<div className="hw:flex hw:flex-col hw:gap-6 hw:p-4 hw:md:p-6">
  <h1 className="hw:text-2xl hw:font-semibold hw:dark:text-default-800">…</h1>
</div>
```

With `cssCodeSplit: false` and the `assetFileNames` shown above, the build
emits a single `frontend/style.css` — point the `styles` field of your manifest at it.
HeroUI _components_ need none of this (they are styled by the host), only the
utility classes in your own markup do.

## Start a session from your page

A page or dialog of your plugin can let people start a session without leaving it. `PluginSessionStart` shows the same
controls as the page of the resource: introductions, supervision, projects, notes, forms, the time estimate, price and
balance, maintenance, taking over, parallel sessions and what other plugins ask before a start.

```tsx
import { PluginSessionStart } from '@attraccess/plugins-frontend-sdk';

<PluginSessionStart
  resourceId={resourceId}
  onSession={() => setStep('print')}
  fallback={<a href={`/resources/${resourceId}`}>Open the resource</a>}
/>;
```

`onSession` is called once the signed-in person has a running session on the resource, also when it was running
already. The host starts the session, not your plugin: your backend must still check for one before it does anything
that needs it. Hosts without this feature show the `fallback`.

## Live updates

Open pages can show changes at once, without asking again and again. The host shares its signed-in live connection with
plugins: the backend registers a topic with `context.liveUpdates.register`, the frontend follows it with
`usePluginLiveUpdates<T>`.

Its optional `onUnavailable` callback reports topic rejection or transport
interruption. Retain cached values as unavailable until a fresh snapshot arrives;
do not start recurring REST polling. Cleanup and authentication ownership guard
this callback in the same way as `onUpdate` and `onReconnect`.
Declare plugin-local topics, validate identifiers and authorize every subscription
on the backend; do not open a separate SSE or WebSocket for plugin UI updates.
Authorization and source exceptions are redacted by the host. With
`createSharedLiveSampler`, a pending read keeps its per-key guard until settlement
even after final unsubscribe; recreated consumers receive fresh samples.
The host recovers valid same-user credential rotation without clearing queries
and retains the stream across same-batch cleanup/setup. Plugin event payloads
have no local replay.
See [Plugin live updates](https://github.com/Attraccess/Attraccess/blob/main/docs/development/live-updates.md#plugin-live-updates)
for the contract and examples, including reconnection and cleanup.
The [WAGO sampling schedule](https://github.com/Attraccess/Attraccess/blob/main/docs/development/live-updates.md#wago-sampling-schedule)
lists the shared backend intervals for all nine WAGO topics.

## Build, pack, and install

```mermaid
flowchart TD
  accTitle: From the source code to the running plugin
  S[Source code] -->|build| P[Folder package/]
  P -->|npm publish| N[npm registry]
  P -->|zip| Z[ZIP file]
  N --> I[Settings → Plugins]
  Z --> I
  I -->|Restart now| R[Plugin runs]
```

**As an npm package**

1. Build both halves into a folder with a `package.json`. The [`build.mjs`](https://github.com/Attraccess/Attraccess/blob/main/examples/plugin-hello-world/build.mjs) of the example shows how.
2. Check the package with `npm pack ./package`, then publish it to an npm-compatible registry.
3. Open **Settings → Plugins → Install plugin → Browse marketplace** and choose the package and version.
4. Check the requested permissions and confirm.
5. Click **Restart now** in the **Restart required** banner. Only then your routes and pages are there.

**As a ZIP file**

1. Build as above and put `plugin.json` next to the built folders.
2. Pack the **contents** of the folder into a ZIP file.
3. Upload it under **Settings → Plugins → Install plugin → Upload ZIP file** and restart.

Attraccess never runs the npm scripts of a package, so ship built files. [Installing Plugins](plugins/installing-plugins.md) explains updates, removal and error messages.

## Official plugin classification

Plugin packages are Community by default. Attraccess marks a package Official only when it is installed from the public npm registry (`https://registry.npmjs.org`) and its name starts with `@attraccess/plugin-`. npm only lets members of the `attraccess` npm organization publish to the `@attraccess` scope, so the scope is what proves the package comes from Attraccess. Package metadata (such as an `official` flag) cannot grant this label, and the same name served by any other registry or mirror stays Community. The rule lives in `apps/api/src/plugin-system/plugin-classification.service.ts`.

Official packages are published from this repository's GitHub Actions workflows through npm trusted publishing, so each version carries a provenance attestation that links it to the commit and workflow that built it. Official means maintained by Attraccess; it does not imply a security sandbox or guarantee of safety. Installers must still review the source and requested permissions.

## First-party plugins (nx apps in this repo)

Third-party plugins are standalone packages built with their own `build.mjs`
(see [`examples/plugin-hello-world`](https://github.com/Attraccess/Attraccess/tree/main/examples/plugin-hello-world)).
Plugins maintained **inside this monorepo** are instead first-class **nx apps**,
so they share the workspace toolchain, caching and CI.

**Convention:**

- **Location:** one directory per plugin under `apps/plugins/<name>/`, with the
  same anatomy as any plugin (`package.json`, `backend/plugin.ts`,
  `frontend/src/plugin.tsx`, …).
- **nx tag:** every plugin app is tagged **`type:plugin`** in its `project.json`.
  CI's `plugins` job tests and packs every plugin app (selected by that tag), so
  the generic full build skips them. Lint and typecheck include plugin apps. The exclusions for lint, typecheck and build live in one place,
  `scripts/ci/ci-nx-exclude.mjs`. List the plugin apps any time with:

  ```bash
  pnpm nx show projects --projects=tag:type:plugin
  ```

- **Build recipe:** the esbuild/Vite/npm-pack recipe described above is shared across
  plugin apps via `apps/plugins/scripts/` (`esbuild-backend.mjs`,
  `vite-federation.config.mjs`, `verify-packed-plugin.mjs`). Each plugin's `project.json`
  wires them into nx targets:

  For local development, `pnpm serve --with-plugin=shelly` builds and installs plugins before the servers start.
  To install one into a running setup:

  ```bash
  pnpm nx install-dev plugin-shelly
  ```

  Every plugin app has this target. `install-dev`
  depends on `build` and always copies the resulting `package/` contents into
  `storage/plugins/<manifest-name>/`, replacing the previous local installation
  and removing stale files. It honors `PLUGIN_DIR`, then `STORAGE_ROOT` from the
  environment or workspace `.env`; relative paths resolve from the workspace
  root. Other plugins are preserved. Restart a running API to load the updated
  plugin. Plugin source changes require running `install-dev` again; this target
  does not watch plugin sources.

  | Target           | Produces                                                                       |
  | ---------------- | ------------------------------------------------------------------------------ |
  | `build-backend`  | `package/dist/index.js` (esbuild, CommonJS, host packages externalized)        |
  | `build-frontend` | `package/frontend/remoteEntry.js` (Vite federation remote)                     |
  | `build`          | stages `package.json` and `plugin.json` in `package/` (depends on both builds) |
  | `zip`            | `dist/plugin-<name>.zip` — uploadable in the Plugins UI (not for Matter)       |
  | `pack`           | `dist/*.tgz` — the npm package artifact (depends on `build`)                   |
  | `pack-test`      | validates the packed tarball and loads its backend                             |
  | `publish`        | publishes a new package version to npm                                         |

  ```bash
   # Build and pack a single plugin app:
   pnpm nx pack plugin-rabbitmq
   # Build a ZIP for direct upload through the Plugins UI:
   pnpm nx zip plugin-rabbitmq
  # …or every plugin app at once:
   pnpm nx run-many --target=pack --projects=tag:type:plugin
   # …or build uploadable ZIPs for every plugin app:
   pnpm nx run-many --target=zip --projects=tag:type:plugin
  ```

- **CI:** pull requests test and pack every plugin app. Publishing is decided from what npm has, not
  from the pushed commits (`apps/plugins/scripts/plugin-publish-plan.mjs`). Every published manifest records the
  commit it was built from in `gitHead` (plus `attraccess.publishedCommit` as a fallback). For each plugin the plan
  reads the commit on the channel's dist-tag and publishes only if the plugin's inputs (its own files, the plugin
  SDK libraries, other Nx inputs) changed since then. A plugin that was never published, or has no recorded commit,
  is always published. Changes merged in a failed run are therefore picked up by the next green one, and an older
  run finishing late never moves a tag backwards.
  - **Nightly** (main, once a week after all build, test and hardware gates pass, and after the owner approved the
    run) publishes the `package.json` version without its prerelease suffix plus `-nightly.<run>.<attempt>` (e.g.
    `0.2.0-nightly.1180.1`) under `next`, in the same gated outcome as the `nightly-<sha>` image.
  - **Release** publishes the `package.json` version without its prerelease suffix (`0.2.0-alpha.0` becomes
    `0.2.0`) under `latest`. The release checks every planned version before publishing any; if one already
    exists, raise that plugin's major, minor or patch number (changing only the prerelease suffix is not
    enough). After a release, bump the plugin to the next prerelease (e.g. `0.2.1-alpha.0`) so nightlies sort
    above the released version. The release's `plugins` job checks, packs and tests the plugins while the lab
    hardware tests run, and starts with the plan's `--dry-run --check`: it fails within minutes when a planned
    version already exists or a planned plugin was never published to npm. CI publishes through npm trusted
    publishing, which npm sets up only for a package it already has, so publish a new plugin to npm once by hand
    (with a version other than the one the release will publish, a prerelease will do) and set up trusted
    publishing, allowing `npm publish`: for `docker-nightly-latest.yml` with the environment `nightly-publish` right
    before the owner approves its first nightly, and for `release.yml` with the environment `release-publish` right
    before its first release. npm drops an entry that does not publish within 2 days
    ([Publishing environments](https://github.com/Attraccess/Attraccess/blob/main/CONTRIBUTING.md#publishing-environments)).
    Only the `publish-plugins` job publishes, after the lab tests and the `plugins` job have passed.
  - The tags are explained under [Release channels](plugins/installing-plugins.md#release-channels).
  - **Plugin load guard:** the `plugins` job of pull requests, nightlies and releases also runs
    `pnpm nx run api:verify-packed-plugins` after packing. It installs every packed plugin tarball under its npm
    package name (`@attraccess/plugin-<name>`) through the host's npm install path, boots a real API host on PostgreSQL
    (core and plugin migrations, plugin discovery, `AppModule`) and fails if any plugin does not reach the loaded
    state. License-gated plugins load because the guard grants the license modules they declare, so their storage
    compilation and migrations still run. `pack-test` only inspects the tarball, so it cannot see what a host refuses
    at install or load time. The nightly and release `publish-plugins` jobs run only after it passed.
    Run it locally after `pnpm nx run-many --target=pack --projects=tag:type:plugin`; it needs PostgreSQL and an
    administrative `TEST_DATABASE_URL`.
  - **Published-package guard:** `pnpm nx run api:verify-published-plugins --dist-tag=<tag>` runs the same install
    and boot check on the builds that a dist-tag points at on npm, which is what users get from the marketplace; a
    package published from an older commit can be one the current host refuses. A package or dist-tag that npm does not
    have is skipped and named. After `publish-plugins`, the nightly runs one job per dist-tag, "Check published
    plugin packages (next)" and "(latest)"; they block no publishing but turn the run red. When the builds on npm are
    ones main's host refuses (for example after a storage rule change), that dist-tag's check fails in every nightly
    that publishes until a release publishes builds it loads; a scheduled run on an already published commit skips
    the check. The release checks `latest` in its own job, "Check published plugin packages", after the
    `publish-plugins` job, with read-only permissions; the image builds wait for it. After a publish, the check waits (up to 10 minutes)
    until npm no longer serves the version the publish replaced, because npm's cache can lag a few minutes. It
    fails if the list of plugins the run published gets lost or arrives incomplete from `publish-plugins`, because the
    check could then pass on the previous builds.
  - Preview the plan locally against the real registry with
    `node apps/plugins/scripts/plugin-publish-plan.mjs --channel=next --dry-run` (or `--channel=latest`); add
    `--out=plan.json` for the machine-readable plan, and `--check` to also fail on a plugin npm has never seen, as
    the release does.

## See Also

- [Your First Plugin](plugins/first-plugin.md) — Build and install the example
- [Plugins Overview](plugins/overview.md) — What are plugins?
- [Installing Plugins](plugins/installing-plugins.md) — Upload and manage plugins
- [Example plugin source](https://github.com/Attraccess/Attraccess/tree/main/examples/plugin-hello-world) — the code of `plugin-hello-world`
- [Developer Guide](developer/overview.md) — Attraccess architecture and development
- [API Reference](developer/api-reference.md) — Attraccess REST API
