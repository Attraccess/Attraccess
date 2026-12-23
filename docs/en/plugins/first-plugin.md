# Your First Plugin

<!-- llms-description: Tutorial: build the hello-world example plugin, install it, see its page and its API, then change it. -->

A plugin adds something to Attraccess without changing Attraccess itself: a new page, a new API address, or a reaction to something that happens. This tutorial takes the small example plugin `plugin-hello-world`, installs it and changes it. You need basic TypeScript knowledge.

```mermaid
flowchart LR
  accTitle: The parts of the example plugin
  subgraph P [plugin-hello-world]
    F[Frontend<br>a page]
    B[Backend<br>an API address]
    M[Manifest<br>name and permissions]
  end
  M -->|is read first| A[Attraccess]
  F -->|shown in the web app| A
  B -->|runs in the server| A
```

## What you need

- A copy of the Attraccess source code that runs on your computer, see [Developer overview](developer/overview.md)
- A user with the permission to manage plugins (`system.plugins.manage`)

The example uses build helpers from the repository, so build it inside the copy.

## Build and install the example

1. Install the dependencies of the repository once, in its main folder:

   ```bash
   pnpm install
   ```

2. Build the example:

   ```bash
   cd examples/plugin-hello-world
   node build.mjs
   ```

3. Add the manifest and pack everything into a ZIP file:

   ```bash
   cp plugin.json package/
   cd package && zip -r ../plugin-hello-world.zip . && cd ..
   ```

4. In Attraccess, open **Settings → Plugins → Install plugin** and choose **Upload ZIP file**.
5. Select `plugin-hello-world.zip` and click **Upload or update**.
6. Click **Restart now** in the banner **Restart required**.

After the restart, the sidebar has a group **Hello World**. Its page greets the users with the ids 1 to 5.

## What is in the folder

| File                      | What it is for                                                        |
| ------------------------- | --------------------------------------------------------------------- |
| `plugin.json`             | The manifest for a ZIP plugin: name, version, permissions and files   |
| `package.json`            | The same information for a plugin installed from npm, and its tools   |
| `backend/plugin.ts`       | The code that runs in the server                                      |
| `frontend/src/plugin.tsx` | The page, the sidebar entry and two small additions to the MQTT pages |
| `frontend/src/styles.css` | The styles of the page                                                |
| `frontend/vite.config.ts` | How the frontend is built                                             |
| `build.mjs`               | Builds both halves into the folder `package/`                         |
| `plugin.spec.mts`         | Automated tests                                                       |

## How the greeting gets onto the page

```mermaid
sequenceDiagram
  accTitle: From the page to the names and back
  participant P as Page
  participant B as Plugin backend
  participant A as Attraccess
  P->>B: GET /api/hello-world/greetings
  B->>A: names of users 1 to 5?
  Note over A: checks READ_USERS
  A-->>B: names
  B-->>P: "Hello, Anna Berger!"
```

**The manifest** asks for the permissions the plugin needs. Without `READ_USERS`, step two fails with an error that names the missing permission.

```json
"permissions": ["READ_USERS", "LISTEN_EVENTS", "ACCESS_MQTT_SERVERS", "TRIGGER_FLOWS"]
```

**The backend** adds the address. Attraccess puts `/api` in front, so `hello-world` and `greetings` become `/api/hello-world/greetings`:

```ts
@Controller('hello-world')
class HelloWorldController {
  constructor(@Inject(HelloWorldService) private readonly service: HelloWorldService) {}

  @Get('greetings')
  async greetings(): Promise<{ greetings: string[] }> {
    return { greetings: await this.service.greetUsers() };
  }
}
```

The service asks Attraccess for the names. A plugin never reads the database itself:

```ts
const names = await this.context.hostData.users.getDisplayNames([1, 2, 3, 4, 5]);
```

**The frontend** says which page exists and calls the address:

```tsx
getRoutes(): RouteConfig[] {
  return [{ path: '/hello-world', authRequired: true, element: <HelloWorldPage /> }];
}
```

> [!WARNING]
> `authRequired` protects only the page. The address in the example has no check of its own, so anybody who can reach the server can read the greetings. Put `@Auth()` from `@attraccess/plugins-backend-sdk` on every controller of a real plugin.

## Make your first change

1. Open `backend/plugin.ts` and find `greetUsers()`.
2. Change `Hello, ${name}!` to a text of your own.
3. Raise `version` in `plugin.json`, for example to `1.0.1`.
4. Build and pack the plugin again (steps 2 and 3 above).
5. Upload the new ZIP file and restart.

The page shows your text.

## More things the example does

- **It reacts to an event.** When somebody starts using a machine, the plugin writes a line to the server log.
- **It adds a step to flows.** The trigger **Hello World usage started** starts a flow when the user you chose starts a machine.
- **It sends an MQTT message** through the MQTT server with the id 1. If there is none, the plugin writes a warning to the log and goes on.
- **It adds a card and a label** to the pages of your MQTT servers.

## Start your own plugin

1. Copy the folder `examples/plugin-hello-world` next to the original.
2. Give it a name of its own in `package.json` and `plugin.json`, and change the address `hello-world` in both halves. In `frontend/vite.config.ts`, change `name` as well.
3. Delete what you do not need, and remove its permission from both manifests. Administrators see every permission before they install the plugin.

## Where to go next

- [Developing Plugins](plugins/developing-plugins.md) explains every building block
- [Plugin Storage](plugins/plugin-storage.md) keeps data of your own
- [Devices from Plugins](plugins/plugin-devices.md) connects devices
- [Installing Plugins](plugins/installing-plugins.md) covers updates, removal and problems
