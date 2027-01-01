# Devices from Plugins

<!-- llms-description: For plugin developers: offer devices to flows and the shared device pages with context.devices and getDeviceUi(), including guarded test actions, rename, delete and live updates. -->

Does your plugin talk to a lamp, a lock or a power meter? Then offer it to Attraccess as a **device**. It appears on the [Devices page](devices/overview.md), in the **Devices** tile of a resource and in the six [device nodes](flows/device-nodes.md) for flows. You write one class, the **provider**. Attraccess brings the list, the device page, the tile and the flow nodes.

```mermaid
flowchart LR
  accTitle: Between the hardware and the people
  H[Hardware<br>lamp, lock, meter] <--> P[Your provider<br>describes, reports, acts]
  P <--> A[Attraccess]
  A --> D[Device pages]
  A --> R[Resource page]
  A --> F[Flows]
```

> [!WARNING]
> Devices need Attraccess 2.1.0-beta.0 or newer. Set `attraccessVersion.min` to `2.1.0-beta.0` (npm: `attraccess.host` to `^2.1.0-beta.0`) and use `@attraccess/plugins-backend-sdk` from the same version. New to plugins? Start with [Your First Plugin](plugins/first-plugin.md).

## The smallest provider

One lamp that can be switched:

```ts
import {
  MAIN_DEVICE_PART,
  deviceReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObserver,
  type DeviceProvider,
} from '@attraccess/plugins-backend-sdk';

export class LampProvider implements DeviceProvider {
  readonly name = 'Demo lamp';
  private on = false;
  private readonly observers = new Set<DeviceObserver>();

  private readonly lamp: DeviceDescription = {
    id: 'lamp-1',
    name: 'Desk lamp',
    health: { state: 'reachable', reason: null, since: null },
    parts: [
      {
        key: MAIN_DEVICE_PART,
        name: { en: 'Lamp', de: 'Lampe' },
        states: [{ key: 'on', name: { en: 'State', de: 'Zustand' }, type: 'boolean' }],
        events: [],
        actions: [{ key: 'toggle', name: { en: 'Toggle', de: 'Umschalten' }, timeoutSeconds: 5, confirms: true }],
      },
    ],
  };

  async list() {
    return [this.lamp];
  }

  async describe(deviceId: string) {
    return deviceId === this.lamp.id ? this.lamp : null;
  }

  observe(_deviceId: string, observer: DeviceObserver) {
    this.observers.add(observer);
    observer.snapshot(this.lamp, [this.reading()]);
    return { release: () => void this.observers.delete(observer) };
  }

  async execute({ deviceId, action }: DeviceActionRequest): Promise<DeviceActionResult> {
    if (deviceId !== this.lamp.id || action !== 'toggle') return { outcome: 'refused', reason: 'unknown_action' };
    this.on = !this.on;
    for (const observer of this.observers) observer.readings([this.reading()], { live: true });
    return { outcome: 'confirmed' };
  }

  private reading() {
    return { part: MAIN_DEVICE_PART, state: 'on', reading: deviceReading(this.on) };
  }
}
```

Register it when your plugin starts, in `onModuleInit` of a service (see [Your First Plugin](plugins/first-plugin.md)):

```ts
const registration = context.devices.register(new LampProvider());
registration.setReady(true);
```

The lamp is now listed on the Devices page, can be tried out there, and can be used in flows. The rest of this page explains each part.

## Who does what

| The plugin                                                  | Attraccess                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| Pairs and stores its devices, offers its steps and settings | Lists the devices, lets administrators choose them, and gives them a page |
| Describes them: parts, states, events, actions              | Builds the settings of the flow nodes from the description                |
| Reports values, events and interruptions as they happen     | Limits, hysteresis, starting points after an interruption, starting flows |
| Asks a device for a value when told to                      | Time limits, "not available", metering                                    |
| Does an action once and says how it went                    | Failure settings, several parts at once, the result in the flow           |

Attraccess stores nothing a provider says, except the [pictures](#pictures) it hands over. Saved flow nodes only refer to it by keys.

## Register a provider

```ts
const registration = context.devices.register(provider);
registration.setReady(true);
```

`context.devices` needs no permission. A plugin has **one** provider. Saved flow nodes name it by the **name of the plugin** (`provider`), so a plugin that changes its name loses its place in flows. The key is the plugin's name without `@attraccess/plugin-`: `@attraccess/plugin-shelly` and `shelly` are both `shelly`. `http`, `mqtt` and `companion` belong to Attraccess; no plugin may offer devices under these keys.

| Method                     | When                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `setReady(ready, reason?)` | Whether this instance can talk to the devices **now**. A provider is not ready until it says so. Only then do its devices start flows here. `reason` (`{ en, de }`) tells administrators why it is not ready |
| `changed()`                | Devices were added, removed or renamed                                                                                                                                                                       |
| `unregister()`             | When the plugin stops (`onModuleDestroy`). Release your own timers and connections too                                                                                                                       |

With several API instances, only one instance per provider starts flows, and only while it is ready there. Reads and actions happen on the instance that runs the flow, so the provider must work on every instance or say that it is not ready.

## Describe a device

```ts
const describe = (relay: Relay): DeviceDescription => ({
  id: relay.serialNumber,
  name: relay.name,
  health: { state: relay.connected ? 'reachable' : 'unreachable', reason: null, since: relay.connectedChangedAt },
  removable: true,
  renamable: true,
  parts: [
    {
      key: MAIN_DEVICE_PART,
      name: { en: 'Relay', de: 'Relais' },
      states: [
        {
          key: 'on',
          name: { en: 'State', de: 'Zustand' },
          type: 'boolean',
          options: [
            { value: 'true', name: { en: 'On', de: 'Ein' } },
            { value: 'false', name: { en: 'Off', de: 'Aus' } },
          ],
          readable: true,
        },
      ],
      events: [{ key: 'pressed', name: { en: 'Button pressed', de: 'Taste gedrückt' } }],
      actions: [
        {
          key: 'set',
          name: { en: 'Turn on or off', de: 'Ein- oder ausschalten' },
          arguments: [{ key: 'on', name: { en: 'On', de: 'Ein' }, type: 'boolean', required: true }],
          timeoutSeconds: 10,
          confirms: true,
          // Optional: a test run on the device page asks first, and Attraccess refuses it without that confirmation.
          guard: { text: { en: 'The relay switches the machine.', de: 'Das Relais schaltet die Maschine.' } },
        },
      ],
    },
  ],
});

const readingOf = (relay: Relay): DeviceReading => deviceReading(relay.on, { observedAt: relay.reportedAt });
```

Rules:

- **`id` and all keys are stable.** Saved flows refer to them. Use a serial number or hardware ID, never an IP address or a position in a list.
- All names are given in English and German.
- An action argument's `description` is the help text under its label in the node settings. Every argument accepts templates: the editor offers **{ } Insert value** for it, and Attraccess fills the template in before it calls `execute`.
- A device without parts has one part with the key `MAIN_DEVICE_PART` (`main`). The user interface then shows no part.
- Put the unit in `unit` and give the value in this unit. A counter that only grows has `cumulative: true`: a drop then never starts a flow.
- `readable: true` only when the device itself can be asked for the value. Without it, a read answers with the last reported value.
- `attention` lists what an administrator should look at, for example an empty battery, with a severity and a `link`. It appears under **Needs attention** of the resource. Link to a page of Attraccess where it can be solved: the device page (`/devices/<provider>/<id>`), one of its tabs (`/devices/<provider>/<id>/<tab>`) or the Settings page.
- `kind` says in a word or two, in both languages, what the device is, such as `{ en: 'Lamp', de: 'Lampe' }`. It appears behind the name of your plugin.
- `removable: true` makes the device page offer **Delete**, and `renamable: true` a name field under **Settings**. Without them the page offers neither. The matching methods of the provider are then called, see [Rename and delete](#rename-and-delete).
- There is no `link` for the device itself: Attraccess has the page.
- `health` is `reachable`, `sleeping`, `stale`, `unreachable`, `faulted` or `unknown`. Use only those that apply.

### Everything a description can hold

| Field                       | What it is for                                                                                                                                                                                                                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Part: `secondary`           | The part holds only what belongs to the whole device, such as its battery. It is never preselected next to other parts                                                                                                                                                                                                |
| State: `type`               | `boolean`, `number`, `enum`, `text` or `datetime`                                                                                                                                                                                                                                                                     |
| State: `mqtt`               | Of a device with an `mqttAddress`: `property`, the field of its message that holds the value (`color.x` for one inside another). Also `factor` when the value is the field times something (`null`: computed in another way), and `onValue` and `offValue` of a `boolean`. Compared before an MQTT device is replaced |
| `sleeps`                    | `true` for a device that counts as `sleeping`, not as `unreachable`, while it is silent                                                                                                                                                                                                                               |
| State: `options`            | The values of an `enum`. For a `boolean`, optional names of `'true'` and `'false'`                                                                                                                                                                                                                                    |
| State: `unit`, `min`, `max` | Shown next to the value and used in the node settings                                                                                                                                                                                                                                                                 |
| Event: `filters`            | Fields of the event's data that a flow can compare: `choice`, `text` or `number`                                                                                                                                                                                                                                      |
| Event: `recoversMissed`     | You can report events that happened while you could not hear the device (`missed: true`)                                                                                                                                                                                                                              |
| Action: `arguments`         | `text` (optional `multiline`), `number` (`min`, `max`, `step`, `unit`, and `control`: `slider`, `position` or `colorTemperature`), `boolean`, `choice`, `color` (`#rrggbb`) or `duration` (whole seconds)                                                                                                             |
| Argument: `required`        | Without it the argument may stay empty and is then not passed to `execute`                                                                                                                                                                                                                                            |
| Action: `timeoutSeconds`    | How long Attraccess waits for the outcome. `null` waits without a limit. Answer earlier when you know more                                                                                                                                                                                                            |
| Action: `confirms`          | The device can confirm the action. With `false`, `sent` counts as done                                                                                                                                                                                                                                                |
| Action: `guard`             | See [Test actions and `guard`](#test-actions-and-guard)                                                                                                                                                                                                                                                               |
| Action: `sets`              | The lasting states the action sets, see [States that are restored](#states-that-are-restored)                                                                                                                                                                                                                         |
| Action: `mqtt`              | Of a device with an `mqttAddress`: every field its message to `<topic>/set` sets, each with `property` and `value`, or `argument` and `factor`. `implied` for what happens as well without being sent. Without it, flows that use the action stay with the MQTT device                                                |
| `features`                  | Codes of your own that your pages read, for example to show a settings section only for devices that need it                                                                                                                                                                                                          |
| `replacedBy`                | Another device stands for this one, see [Replaced devices](#replaced-devices)                                                                                                                                                                                                                                         |
| `mqttAddress`               | `{ serverId, topic }` of a device you reach over MQTT. Attraccess recognises an MQTT device that uses these topics. So far it offers to replace one only by a device of Zigbee2MQTT                                                                                                                                   |

### Replaced devices

Hardware can move to another provider, for example from Wi-Fi to Zigbee. Say so in the description: `replacedBy: { provider, deviceId, parts }`, where `parts` maps your part keys to those of the other device. While the other device can be described, lists and pickers leave yours out. It stays reachable by its address and usable by the flows that name it.

`POST /api/devices/{provider}/{deviceId}/replacement` (permission `resources.update`) changes those flows to the other device; `.../replacement/preview` only says what would happen. A flow is changed as a whole or not at all, and only where the other device offers the same: kind, type, unit and every argument and filter. The device page lists what stays. Where the other device calls something differently, send `matches` to say what is what; `.../replacement/matching` lists what the flows use, with suggestions.

### When you cannot answer

`list()` and `describe()` **throw** when nobody can say now. An empty list means "there are none", and `null` means "this device no longer exists": Attraccess then shows flow nodes as broken.

### Pictures

A device can name pictures for itself, and the provider hands them over. Both are optional.

```ts
const description = { ...describe(relay), picture: { product: relay.model, logo: 'acme' } };

const provider: DeviceProvider = {
  // …
  async picture({ kind, key, signal }) {
    return kind === 'logo' && key === 'acme' ? ACME_LOGO : null; // PNG, JPEG or WebP bytes
  },
};
```

- `product` and `logo` are keys of your choice, unique within your provider, at most 200 characters. Devices with the same key share the picture. Do not put a secret into a key.
- `picture()` returns at most 5 MB of PNG, JPEG or WebP, or `null` when there is none. Attraccess asks in the background, once per key, shrinks the picture to 256 px, keeps it and serves it itself. `signal` is aborted after 30 seconds.
- After `null` it asks again after a week, after an error first after an hour and then less often. A new version of your plugin is asked again; the old picture stays until there is an answer.
- Hand over bytes that are part of your backend (for example a base64 constant) or that the backend loads itself, not a URL of a frontend file. If your plugin loads pictures from a site, tell the administrator.
- An administrator's own picture for a device always comes first.

## The provider

```ts
import {
  MAIN_DEVICE_PART,
  deviceReading,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceProvider,
  type DeviceReading,
  type DeviceReadRequest,
} from '@attraccess/plugins-backend-sdk';

export class RelayProvider implements DeviceProvider {
  readonly name = 'Demo relays';

  constructor(private readonly relays: RelayBook) {}

  async list(): Promise<DeviceDescription[]> {
    return (await this.relays.all()).map(describe);
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const relay = await this.relays.find(deviceId);
    return relay && describe(relay);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const stop = this.relays.watch(deviceId, {
      connected: (relay) =>
        observer.snapshot(describe(relay), [{ part: MAIN_DEVICE_PART, state: 'on', reading: readingOf(relay) }]),
      switched: (relay) =>
        observer.readings([{ part: MAIN_DEVICE_PART, state: 'on', reading: readingOf(relay) }], { live: true }),
      pressed: (press) =>
        observer.event({
          part: MAIN_DEVICE_PART,
          event: 'pressed',
          id: press.id,
          data: { button: press.button },
          observedAt: press.at,
        }),
      disconnected: () => observer.interrupted('connection_lost'),
      removed: () => observer.device(null),
    });
    return { release: stop };
  }

  async read({ deviceId, timeoutMs }: DeviceReadRequest): Promise<DeviceReading> {
    const relay = await this.relays.ask(deviceId, timeoutMs);
    return relay ? readingOf(relay) : unavailableReading('timeout');
  }

  async rename(deviceId: string, name: string): Promise<void> {
    await this.relays.rename(deviceId, name);
  }

  async remove(deviceId: string): Promise<void> {
    await this.relays.forget(deviceId);
  }

  async execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    const relay = await this.relays.find(request.deviceId);
    if (!relay || request.part !== MAIN_DEVICE_PART || request.action !== 'set') {
      return { outcome: 'refused', reason: 'unknown_action' };
    }
    return this.relays.set(relay, request.arguments['on'] === true, request.executionId);
  }
}
```

`RelayBook` stands for your own code that talks to the devices.

### Observe

```mermaid
sequenceDiagram
  accTitle: What a provider says while a device is observed
  participant P as Your provider
  participant A as Attraccess
  A->>P: observe("lamp-1")
  P->>A: snapshot: it is off
  P->>A: readings, live: it is on
  Note over A: may start a flow
  P->>A: interrupted
  Note over A: value is only "last known"
  P->>A: snapshot: it is off
  Note over A: a starting point, starts nothing
```

Attraccess calls `observe` while a flow uses the device or somebody looks at it. Tell the observer:

| Call                                           | Meaning                                                                                                                                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `snapshot(device, readings)`                   | The device as it is now. The first thing you say, **and again after every interruption**. Its values are starting points and start nothing. With `{ settling: true }`, late reports still follow until `settled()` |
| `readings(changes, { live })`                  | New values. `live: true` only for changes you saw happen                                                                                                                                                           |
| `event({ part, event, id, data, observedAt })` | Something happened. The same `id` never starts a flow twice. `missed: true` when you only learned about it afterwards                                                                                              |
| `health(health)`                               | The health changed. Follow with `readings` when values count no longer, or again                                                                                                                                   |
| `device(description)`                          | The name or the parts changed. `device(null)`: the device no longer exists                                                                                                                                         |
| `interrupted(reason)`                          | You no longer hear the device. Known values count as "last known" until the next `snapshot`                                                                                                                        |

**Say it when you are interrupted.** Without `interrupted`, Attraccess takes the next value for a change that just happened.

The observation you return has `release()`; say nothing more after it. Two methods are optional: `focus(states, { health })` tells a provider that polls which states somebody needs and whether somebody looks at the health (then find out whether the device answers, even when `states` is empty), and `kept()` returns events that your source still holds.

### Readings

Use the helpers `deviceReading(value, details)` and `unavailableReading(reason, known?)`. **A value that is not known is never 0, off or an empty text.** Sessions are billed with these values.

Usual reasons are `not_reported`, `stale`, `device_unreachable`, `timeout` and `provider_unavailable`; a code or sentence of your own is allowed too. `nothing_yet` says that there is nothing to report so far, for example a lock that never had an alarm. The first value after it counts as a change.

`read` is optional. Leave it out when no state is `readable`. `read` asks the device now. It never answers with an older value; if there is no answer within `timeoutMs`, there is no value.

### Actions

Attraccess checks the arguments against your description before it calls `execute`. Do the action **once** and say how it went:

| `outcome`     | Meaning                                                                                 |
| ------------- | --------------------------------------------------------------------------------------- |
| `confirmed`   | The device did it                                                                       |
| `sent`        | Handed over, and nobody can know more. Only right when the action has `confirms: false` |
| `rejected`    | The device said no                                                                      |
| `unconfirmed` | Sent, but not confirmed. The device may have acted                                      |
| `refused`     | Not sent on purpose, for example because the device is locked by somebody               |
| `unreachable` | Not sent, because the device could not be reached                                       |

- `reason` is a short stable code or a sentence, and `data` what the device answered. Both reach the flow and its log, so never put secrets there.
- `reasonText` (`{ en, de }`) is the sentence of `reason` in both languages. The device page shows it in the language of the person. Fill `reason` all the same: the flow log and older versions of Attraccess read only that.
- A rejected promise means: unknown what happened.
- `executionId` names this one execution. A node that runs again, as in a loop, gets a new one. Send it along when the device can recognise a message it received twice, and never send an action twice yourself.
- `origin` is `flow`, `test` (somebody tried the action on the device page) or `restore` (see [`sets`](#states-that-are-restored)). `flow` names the run and the node for your own log.
- Attraccess does not check permissions of your plugin: whoever may edit flows may use every device. Refuse actions that must never run from a flow.

### States that are restored

Attraccess remembers what flows set last and [restores it after an interruption](devices/overview.md#after-an-interruption). For that an action says in `sets` which lasting states it sets, the main one first:

```ts
{ key: 'off', name: { en: 'Turn off', de: 'Ausschalten' }, ..., sets: [{ state: 'on', value: false }] },
{ key: 'dim', name: { en: 'Brightness', de: 'Helligkeit' }, ..., arguments: [level], sets: [{ state: 'level', argument: 'level' }] },
```

- `state` is the key of a state of the same part, or a name of your own if the device does not report it. `value` is fixed; `argument` names a `required` argument. For an on/off state, a number counts as on unless it is 0. `value: null` ends what another action had set, as a colour temperature ends a colour.
- Only for what may be repeated at any later time. **Never** for a toggle, a pulse, unlocking or opening, a movement, a message or a job.
- When the `health` of the device becomes `reachable` again, Attraccess compares and calls `execute` with the same action and arguments, `origin: 'restore'` and `flow: null`. A `readable` state is asked for with `read`. Report `health` honestly: without a change there is no restore.
- The field is optional. Without it, nothing of the action is remembered or restored.

### Rename and delete

`rename(deviceId, name)` is only called for a device that says `renamable: true`, and `remove(deviceId)` only for one that says `removable: true`. Attraccess asks for a confirmation before **Delete**, names the flows that use the device, and records both actions in the [audit log](settings/audit-log.md#devices-of-all-sources).

- **It cannot be done?** Throw. The person sees the error and the device stays. A failed `rename` stays on the card until the name is edited or saved again.
- **Your own error text for `rename`:** throw an HTTP error of NestJS whose body carries `text: { en, de }`. The card shows that text in the person's language, otherwise the error's message. A 403 is the exception: Attraccess words it itself. A failed `remove` always shows the error's message.
- **After `remove`:** call `registration.changed()` (or `observer.device(null)`) so that flows and pages notice.

**More permissions.** A provider can ask for permissions on top of `resources.update`:

```ts
readonly permissions = { rename: ['demo.devices.manage'], remove: ['demo.devices.manage'], execute: [], read: [] };
```

`execute` is for trying an action on the device page, `read` for **Read now**. Attraccess answers 403 before it calls your method when the person lacks one of them. Name the permissions your plugin's own endpoints for the same things need, so that the device page is no way around them. Flows are not affected.

### Test actions and `guard`

On the **Overview** of the device page, an administrator can run any action once on the real device (`origin: 'test'`). Give an action a `guard` with a short text in both languages when it has an effect in the real world, such as opening a door or starting a machine. The page then asks for a confirmation that names the device and the action, and the API refuses the run when the request does not carry `confirmed: true`. The check is made on the server, not only in the page. Flows are not asked: the guard protects the manual test only.

The API of the pages is under `/api/devices` and needs `resources.update`:

| Request                             | What it does                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------- |
| `POST /:provider/:deviceId/actions` | Runs one action (`part`, `action`, `arguments`, `confirmed`) and answers with the outcome and time |
| `POST /:provider/:deviceId/read`    | Asks the device itself for one state (**Read now**); calls `read` of the provider                  |
| `PATCH /:provider/:deviceId`        | Renames the device (`name`); calls `rename`                                                        |
| `DELETE /:provider/:deviceId`       | Deletes the device; calls `remove`                                                                 |

### The live topic

While a device page is open, the browser subscribes to the live topic `device` for this device (see [Live updates](plugins/developing-plugins.md#live-updates)). Attraccess then calls your `observe` and keeps the observation until the page is closed. Every `readings`, `health` and `event` you report reaches the page within about a tenth of a second, so the values change without polling. Whoever subscribes needs `resources.update`. A provider that polls therefore only polls for open pages or flows.

## Pages for your devices

Attraccess has **one set of pages** for the devices of all providers:

| Page                  | Address                        | Content                                                                |
| --------------------- | ------------------------------ | ---------------------------------------------------------------------- |
| List                  | `/devices` (`?provider=<key>`) | All devices, filterable by provider                                    |
| **Add device** picker | opens over the list            | One entry for every kind of device of every active plugin              |
| Add page              | `/devices/new/<provider>`      | The steps of one kind, rendered by your plugin                         |
| Device page           | `/devices/<provider>/<id>`     | Tabs **Overview**, **Settings**, **Flows** and the tabs of your plugin |

![The page of a device with the tabs Overview, Settings and Flows, its current values and its test actions](../../_media/app/en/devices-page.webp)

The **Overview** (current values with **Read now**, test actions, events) and the name field and **Delete** come from your backend description. Your **frontend** plugin adds what only it can know by implementing `getDeviceUi()` of the frontend SDK (`@attraccess/plugins-frontend-sdk`):

```tsx
import type { PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';

getDeviceUi(): PluginDeviceUi {
  return {
    provider: 'demo', // the key of the backend provider
    providerName: 'Demo relays', // shown on tabs and in the device list
    kinds: [
      {
        provider: 'demo', // the add page is /devices/new/demo
        name: 'Demo relay',
        description: 'On your network',
        icon: <WifiIcon className="size-5" />,
        keywords: ['ip', 'lan'], // more words the picker's search finds
        isVisible: (auth) => hasPluginAuthPermission(auth, 'resources.update'),
        render: ({ onAdded, onCancel }) => <AddRelay onAdded={onAdded} onCancel={onCancel} />,
      },
    ],
    sections: [
      {
        key: 'connection',
        title: 'Connection',
        render: ({ deviceId, onSaved }) => <ConnectionForm deviceId={deviceId} onSaved={onSaved} />,
      },
    ],
    tabs: [
      {
        key: 'firmware', // part of the address: /devices/demo/<id>/firmware
        title: 'Firmware',
        render: ({ deviceId }) => <FirmwareTab deviceId={deviceId} />,
      },
    ],
  };
}
```

| Piece      | Where it appears                                                                                                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kinds`    | One entry each in the **Add device** picker, usually exactly one, with no groups. Its `render` is shown on the add page `/devices/new/<provider>`. Call `onAdded(deviceId)` and the device page opens; `onCancel()` goes back |
| `sections` | Cards on the **Settings** tab, below **General**. Each has its own form and **Save**. `layout: 'bare'` lets you draw several cards yourself                                                                                   |
| `tabs`     | Further tabs of the device page, labelled `<Title> · <providerName>`, for example **Firmware · Shelly**                                                                                                                       |

- A kind decides how a device is added, inside its own `render`: show what can be found first (found on the network, announced on a server), and the other ways after it (by address, by code, from a template), as Shelly and MQTT devices do. Do not offer one picker entry per way.
- `isVisible` hides a kind, section or tab, for example for users without a permission of your plugin. A section or tab gets the `device` (`PluginDeviceDetails`: provider, id, name, `removable`, `renamable`, health) for it.
- Keys are stable and unique in your plugin. A tab must not use `overview`, `settings` or `flows`.
- The host renders every piece inside an error boundary: a piece that throws does not break the page.
- `deleteNotice` is one optional sentence for the **Delete** confirmation of your devices, for what else deleting does, for example that the device also leaves its network.
- `getDeviceUi()` is optional. Without it the devices still have the common pages, only without your add steps and settings.
- Do not add a sidebar item or a page for your devices. If your plugin had them, return a route that redirects to `/devices?provider=<key>`, so that bookmarks still work.
- What concerns the **plugin as a whole** (a connection, defaults, an overview of all devices) belongs to the admin settings: return a contribution for `ADMIN_SETTINGS_SLOT` from `getSlotContributions()`. It appears as its own section under **Settings**.

## Tests

The Attraccess repository has two test suites for providers:

- `runDeviceProviderContract(name, createHarness)` in `libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases.ts` checks what Attraccess relies on in every provider: unique keys, both languages, a snapshot first, interruptions, silence after `release`, and nothing sent to unknown devices.
- `runDeviceSemantics(name, createHarness)` in `apps/api/src/devices/testing/device-semantics.test-cases.ts` runs the real flow nodes with your provider: limits, restarts, waits, billing readings.

They are not part of the npm package. Plugins outside the repository can copy the first file; it depends only on the types of the SDK and a test runner with `describe`, `it` and `expect`.

Complete providers to read: Shelly (`apps/plugins/shelly/backend/provider`, polling and WebSocket), Matter (`apps/plugins/matter/backend/devices-provider`) and WAGO (`apps/plugins/wago/backend/devices`). For `getDeviceUi()`, read `apps/plugins/shelly/frontend/src/plugin.tsx`.

## When a plugin still adds flow nodes

For devices: never. Nodes of your own remain for things that are not devices, see [Flow nodes](plugins/developing-plugins.md#flow-nodes).

If your plugin had flow nodes for devices, see [From flow nodes to devices](plugins/migrating-to-2.md#from-flow-nodes-to-devices-21).
