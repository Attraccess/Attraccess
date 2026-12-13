# Devices from Plugins

<!-- llms-description: For plugin developers: offer the devices of a plugin to flows, the Devices page and the resource page with context.devices, including states, events, actions, observing, outcomes, readiness and tests. -->

A plugin that talks to hardware offers its devices to Attraccess. They then appear on the [Devices page](devices/overview.md), in the **Devices** tile of a resource and in the six [device nodes](flows/device-nodes.md). The plugin builds no flow nodes and no tile for them.

**Available from Attraccess 2.1.0-beta.0.** Set `attraccessVersion.min` to `2.1.0-beta.0` (npm: `attraccess.host` to `^2.1.0-beta.0`) and use `@attraccess/plugins-backend-sdk` from the same version.

## Who does what

| The plugin                                                    | Attraccess                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Pairs and stores its devices, has its own administration page | Lists the devices and lets administrators choose them                     |
| Describes them: parts, states, events, actions                | Builds the settings of the flow nodes from the description                |
| Reports values, events and interruptions as they happen       | Limits, hysteresis, starting points after an interruption, starting flows |
| Asks a device for a value when told to                        | Time limits, "not available", metering                                    |
| Does an action once and says how it went                      | Failure settings, several parts at once, the result in the flow           |

Attraccess stores nothing a provider says. Saved flow nodes only refer to it by keys.

## Register a provider

```ts
const registration = context.devices.register(provider);
registration.setReady(true);
```

`context.devices` needs no permission. A plugin has **one** provider. Saved flow nodes name it by the **name of the plugin** (`provider`), so a plugin that changes its name loses its place in flows. The key is the plugin's name without `@attraccess/plugin-`: `@attraccess/plugin-shelly` and `shelly` are both `shelly`. `custom` and `companion` belong to Attraccess.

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
  type: 'plug',
  model: 'Demo R1',
  health: { state: relay.connected ? 'reachable' : 'unreachable', reason: null, since: relay.connectedChangedAt },
  link: `/demo/relays/${relay.serialNumber}`,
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
- A device without parts has one part with the key `MAIN_DEVICE_PART` (`main`). The user interface then shows no part.
- Put the unit in `unit` and give the value in this unit. A counter that only grows has `cumulative: true`: a drop then never starts a flow.
- `readable: true` only when the device itself can be asked for the value. Without it, a read answers with the last reported value.
- `attention` lists what an administrator should look at, for example an empty battery, with a severity and a link. It appears under **Needs attention** of the resource.
- `health` is `reachable`, `sleeping`, `stale`, `unreachable`, `faulted` or `unknown`. Use only those that apply.

`list()` and `describe()` **throw** when nobody can say now. An empty list means "there are none", and `null` means "this device no longer exists": Attraccess then shows flow nodes as broken.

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

`read` asks the device now. It never answers with an older value; if there is no answer within `timeoutMs`, there is no value.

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
- A rejected promise means: unknown what happened.
- `executionId` names this one execution. A node that runs again, as in a loop, gets a new one. Send it along when the device can recognise a message it received twice, and never send an action twice yourself.
- `origin` is `flow` or `test` (somebody tried the action on the Devices page). `flow` names the run and the node for your own log.
- Attraccess does not check permissions of your plugin: whoever may edit flows may use every device. Refuse actions that must never run from a flow.

## Tests

The Attraccess repository has two test suites for providers:

- `runDeviceProviderContract(name, createHarness)` in `libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases.ts` checks what Attraccess relies on in every provider: unique keys, both languages, a snapshot first, interruptions, silence after `release`, and nothing sent to unknown devices.
- `runDeviceSemantics(name, createHarness)` in `apps/api/src/devices/testing/device-semantics.test-cases.ts` runs the real flow nodes with your provider: limits, restarts, waits, billing readings.

They are not part of the npm package. Plugins outside the repository can copy the first file; it depends only on the types of the SDK and a test runner with `describe`, `it` and `expect`.

Complete providers to read: Shelly (`apps/plugins/shelly/backend/provider`, polling and WebSocket), Matter (`apps/plugins/matter/backend/devices-provider`) and WAGO (`apps/plugins/wago/backend/devices`).

## When a plugin still adds flow nodes

For devices: never. Nodes of your own remain for things that are not devices, see [Flow nodes](plugins/developing-plugins.md#flow-nodes).

If your plugin had flow nodes for devices, see [From flow nodes to devices](plugins/migrating-to-2.md#from-flow-nodes-to-devices-21).
