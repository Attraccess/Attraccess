# Bluetooth Transport for Plugins

<!-- llms-description: The BLE transport contract for backend plugins on Attractap readers: profiles, advertisement service data, endpoints, sessions, watches, errors, limits and testing with the fake. -->

Your plugin wants to talk to a device that speaks Bluetooth Low Energy (BLE), such as a door lock. The server is usually too far away for Bluetooth. An Attractap reader is not: it hangs next to the door. So your plugin asks the server, and the reader does the radio work.

```mermaid
flowchart LR
  accTitle: The way from a plugin to a Bluetooth device
  P[Your plugin] -->|context.ble| A[Attraccess]
  A -->|encrypted link| R[Attractap reader<br>or BLE Bridge]
  R -->|Bluetooth| D[Device]
```

There are four words to know:

| Word         | Meaning                                                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------- |
| **Profile**  | What your plugin may do with a kind of device: which values it reads and writes. You register it once |
| **Scan**     | The reader looks around and lists the devices that fit the profile                                    |
| **Endpoint** | One device at one reader, stored for your plugin                                                      |
| **Session**  | A connection to an endpoint, open for a short time                                                    |

It is deliberately **not** a raw GATT API: every operation goes through a profile and an endpoint of your plugin. Attraccess enforces the boundaries, and your plugin knows the device.

## The smallest example

Add `BLE_TRANSPORT` to `permissions` in `plugin.json`, and ask an administrator to turn on **Allow plugins to use Bluetooth** for a reader. Then, with `const ble = context.ble`:

```ts
// In register(context): say what you want to do with this kind of device.
ble.registerProfile({
  id: 'thermometer',
  advertisement: { namePrefix: 'Thermo' },
  services: [
    { uuid: '1809', characteristics: [{ key: 'temperature', uuid: '2a1c', operations: ['read'], maxReadBytes: 13 }] },
  ],
});

// Later, for example from your administration page: find it, remember it, read it.
const [reader] = await ble.listReaders();
const [found] = await ble.scan(reader.readerId, 'thermometer');
const endpoint = await ble.createEndpoint({
  readerId: reader.readerId,
  address: found.address,
  addressType: found.addressType,
  profileId: 'thermometer',
});
const bytes = await ble.withSession(endpoint.id, (session) => session.read('temperature'));
```

> [!NOTE]
> Readers need Attractap firmware **2.5.0 or later** for plugin Bluetooth. On older firmware `scan` and `openSession` reject with `READER_UNSUPPORTED`. Service data (below) is negotiated separately as `capabilities.ble.serviceData`, not by version. `TRANSPORT_UNAVAILABLE` only occurs on hosts that run without the reader transport (for example a test host); do not retry it in a tight loop.

## Trust boundary

| Your plugin owns                             | Core owns                                                             |
| -------------------------------------------- | --------------------------------------------------------------------- |
| Parsing advertisements and choosing a device | Which readers plugins may use (an administrator opt-in per reader)    |
| Credentials, keys and the command protocol   | Device identity: the address a plugin may talk to is bound to it      |
| What a read, write or notification means     | The profile: only registered services, characteristics and operations |
| Deciding when to connect and when to give up | Payload bounds, deadlines, session leases and cancellation            |
| Deleting the endpoints it no longer needs    | Ownership (plugins never see each other's endpoints) and cleanup      |

Enforcement always runs in the host. The validation helpers are exported from the SDK so the fake behaves identically, but a plugin cannot skip them.

Plugin Bluetooth works only on [paired readers](attractap/pairing.md), which talk to the server over the encrypted reader link. The reader firmware refuses BLE commands on the pairing channel and before the reader has signed in. A reader that is not paired cannot connect at all, so the host reports it as `READER_OFFLINE` without detail.

> [!WARNING]
> The radio link between the reader and the device has **no Bluetooth-level security**. The reader firmware is built without BLE security (`CONFIG_BT_NIMBLE_SECURITY_ENABLE` is off): it never pairs or bonds with a device, and the BLE link is not encrypted. Anyone in radio range can record the traffic. If payloads are sensitive (user codes, keys, unlock commands), your plugin must encrypt and authenticate them itself, for example with the device's own protocol security.

Administrators stay in control: a reader is closed to plugins by default (an [Attractap BLE Bridge](attractap/ble-bridge.md) starts open, see below). An administrator enables **Allow plugins to use Bluetooth** in the reader editor (General tab). Turning it off ends all plugin BLE sessions on that reader immediately; existing endpoints stay, but scans, new endpoints and sessions fail with `READER_ACCESS_DENIED`.

> [!WARNING]
> `BLE_TRANSPORT` does not fence off the escape hatches of other permissions. A plugin has no database access, so it cannot read the endpoint table directly, but `RESOLVE_HOST_PROVIDERS` (`context.get`) can reach internal host services. Only install plugins you trust with that permission. The `plugin_ble_endpoint` rows belong to the host: use `context.ble` instead of any other route. Never use `context.get` to reach the BLE transport either: that skips every check on this page.

## Lifecycle

`context.ble` is available when the plugin declares `BLE_TRANSPORT`; without it the getter throws `PluginPermissionError`. The property is optional in the type so a plugin still type-checks against hosts that predate it.

```ts
import type { PluginBackendModule } from '@attraccess/plugins-backend-sdk';

const plugin: PluginBackendModule = {
  register(context) {
    const ble = context.ble;
    if (!ble) throw new Error('This plugin needs a host with BLE transport support');
    ble.registerProfile({/* ... */});
    return { module: MyModule };
  },
};
```

The examples below use this `ble`.

- **`registerProfile` is synchronous.** It needs no host service, so you may call it from `register(context)`, a provider constructor or module scope, in any plugin load order.
- **Every other method is asynchronous and never throws synchronously.** Called before the host finished bootstrapping, it rejects with `PluginBleError('NOT_READY')` (retryable). It never waits. Call it from a lifecycle hook, a request handler or an event handler, or retry on `NOT_READY`.
- **The host builds your plugin twice.** At start-up a throwaway configuration app loads your plugin modules and is closed again, then the real application loads them. Your registrations run in both. Registering an identical definition again is idempotent, so this works without any code on your side. Registering a _different_ definition under an existing id throws `PROFILE_CONFLICT` and your plugin fails to load.
- Profiles are kept in memory per plugin id. Endpoints are stored by core in its database and survive restarts. After a restart an endpoint whose profile your plugin has not registered (yet) can be listed, updated and deleted, but opening a session fails with `PROFILE_NOT_REGISTERED`.
- **A profile cannot change while the API runs.** Once registered, a profile id keeps its definition until the API restarts (installing or updating plugins restarts it). A plugin that builds a profile from its settings gets `PROFILE_CONFLICT` after a settings change until the next restart.
- **Profiles have no version.** When a plugin update changes a profile under the same id, existing endpoints are interpreted with the new definition. Use a new profile id for incompatible changes.

## Profiles

A profile is immutable and lists exactly what your plugin may do with a kind of device.

```ts
const profile = ble.registerProfile({
  id: 'door-lock', // /^[a-z0-9][a-z0-9-]{0,63}$/, unique per plugin
  advertisement: { serviceUuids: ['fff0'], namePrefix: 'Lock' }, // optional; needed to scan
  services: [
    {
      uuid: 'fff0',
      characteristics: [
        { key: 'command', uuid: 'fff1', operations: ['write'], maxWriteBytes: 20 },
        { key: 'status', uuid: 'fff2', operations: ['read', 'notify'], maxReadBytes: 4, maxNotificationBytes: 20 },
        { key: 'firmware', uuid: 'fff3', operations: ['writeWithoutResponse'], maxWriteBytes: 244 },
      ],
    },
  ],
  limits: { maxSessionMs: 120_000, maxNotificationQueue: 64 },
});
```

- **UUIDs** may be 16-bit (`"180f"`), 32-bit or 128-bit. They are normalized to lowercase 128-bit with dashes. Malformed or duplicate UUIDs are rejected.
- **Keys** (`/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/`) are profile-local names. **Operations always name a characteristic by key, never by UUID.** An unknown key rejects with `UNKNOWN_CHARACTERISTIC`.
- **Operations** are a non-empty list without duplicates from `read`, `write`, `writeWithoutResponse`, `notify`, `indicate`. Using an operation a key does not allow rejects with `OPERATION_NOT_ALLOWED`.
- **List order does not matter.** `registerProfile` sorts `operations` and the advertisement filter lists into a canonical order, so registering the same definition with the lists in another order is idempotent.
- **Bounds** (`maxReadBytes`, `maxWriteBytes`, `maxNotificationBytes`, 1..512) are required for every allowed operation. A bound you set for an operation the key does not allow must still be within 1..512. A write above its bound rejects with `PAYLOAD_TOO_LARGE` **before** anything reaches the reader. A read result above its bound also rejects with `PAYLOAD_TOO_LARGE`; a notification above its bound fails its stream (see [Sessions](#sessions)).
- **`advertisement`** filters scans: a scan returns only advertisements that match every criterion you set (any listed service UUID, any listed manufacturer id from 0 to 0xffff, any listed service data UUID, and the name prefix). A filter must set at least one of the four, otherwise `INVALID_PROFILE`. `serviceDataUuids` lists at most 8 UUIDs. A profile without an advertisement filter cannot scan (`OPERATION_NOT_ALLOWED`).
- **`limits`** set the session lease cap (`maxSessionMs`, 1 ms up to 15 minutes, default 30 s; the default lease is 30 s or `maxSessionMs` if that is lower) and the notification queue up to 256 (`maxNotificationQueue`, default 32). Because `maxSessionMs` defaults to 30 s, a `leaseMs` above 30 s needs `limits.maxSessionMs` in the profile. Values above the host caps are rejected with `INVALID_PROFILE`.

The returned profile is deep-frozen. Invalid definitions throw `PluginBleError('INVALID_PROFILE')` with a message that names the field, for example `services[0].characteristics[1].maxReadBytes: is required for the allowed operations`.

## Readers and scanning

```ts
const readers = await ble.listReaders();
// [{ readerId: 3, name: 'Workshop door', available: true }]

const advertisements = await ble.scan(readers[0].readerId, 'door-lock', {
  durationMs: 5000, // default 5 s, max 15 s
  signal,
});
// [{ address: 'AA:BB:CC:DD:EE:01', addressType: 'public', rssi: -48, name: 'Lock 12',
//    serviceUuids: ['0000fff0-...'], manufacturerData: [{ companyId: 0x1234, data: Uint8Array }],
//    serviceData: [{ uuid: '0000fff6-...', data: Uint8Array }] }]
```

`listReaders` returns only readers an administrator opened for plugins. `available` is true while the reader is online and its firmware supports plugin Bluetooth. It is false when the host has no transport driver, the reader is offline, or its firmware is too old. A reader that is busy with another plugin's session stays `available`.

A reader runs **one BLE job at a time**: one scan or one session, for all plugins together. A `scan` or `openSession` while another scan or session uses the reader rejects at once with `READER_BUSY` (retryable). Nothing is queued. A scan returns at most 32 advertisements, deduplicated by address (on the reader and again in the host).

`scan` has a host-side deadline: if the transport does not answer within `durationMs` plus 5 s, it rejects with `TIMEOUT`. Advertisements the reader reports in a malformed form are skipped; they do not fail the scan.

### BLE bridges

An [Attractap BLE Bridge](attractap/ble-bridge.md) is a headless reader on a GL.iNet GL-S10 that only relays Bluetooth, for places where no Attractap reader is near the device. The host treats it as a reader with the Bluetooth capability: it is listed by `listReaders` and wherever readers with **Allow plugins to use Bluetooth** appear, and your plugin uses it exactly like a reader. No code change is needed. A bridge starts with **Allow plugins to use Bluetooth** on; an administrator can turn it off like on any reader.

Like a reader, a bridge holds **one BLE connection at a time**. It runs on a classic ESP32 where Wi-Fi and Bluetooth share one radio: over Wi-Fi, throughput and range are lower than over Ethernet, so a chunked transfer takes longer. Show the RSSI to administrators so they can place the bridge close enough to the device.

### Service data

An advertisement can carry service data, the payload a device puts next to a service UUID. Matter, for example, puts the device's discriminator, vendor and product into the service data of service `fff6`; such a device does not appear in `serviceUuids` at all.

Scan results and watch events include it as `serviceData: [{ uuid, data }]`:

- **Sources.** The fields of AD types `0x16`, `0x20` and `0x21`. The reader reports at most 4 entries, each at most 27 bytes (one legacy 31-byte advertisement has room for one such field). A longer entry is skipped, never truncated.
- **UUIDs** are normalized to lowercase 128-bit, like all UUIDs.
- **Filter** with `advertisement.serviceDataUuids` (at most 8 UUIDs). A device matches when at least one of its service data entries names a listed UUID. At least one of `serviceUuids`, `manufacturerIds`, `serviceDataUuids` or `namePrefix` is required.
- **Watches.** `changed` also considers service data: a device that changes only its service data reports `changed: true` with the new data.
- **Capability.** Firmware that can report service data announces `READER_FIRMWARE_INFO.capabilities.ble.serviceData: 1`. The host negotiates it, so do not gate on a firmware version.
- **Old firmware.** A `scan` with a `serviceDataUuids` filter rejects with `READER_UNSUPPORTED` and detail `no-service-data`; a watch reports the reader `unsupported` with that detail. Profiles without a service data filter are unaffected.
- **Updating.** Readers and BLE Bridges get service data with the same firmware release; update them over the air.

## Advertisement watch

A scan is a short, exclusive job. To follow devices continuously, for example to see a state a device puts into its advertising data, use an **advertisement watch**: the readers scan passively with your profile's advertisement filter and report a device whenever its advertising payload changes, without a session and beside other plugins' scans and sessions.

```ts
if (ble.watch) {
  const watch = await ble.watch(
    'sensor',
    async (event) => {
      // { readerId: 3, address: 'AA:BB:CC:DD:EE:01', addressType: 'public', rssi: -61, name: 'dev-1A2B',
      //   serviceUuids: [...], manufacturerData: [{ companyId: 0xffff, data: Uint8Array }],
      //   serviceData: [{ uuid: '0000fff6-...', data: Uint8Array }],
      //   changed: true, receivedAt: Date }
      if (event.changed) await handleState(event);
    },
    {
      readerIds: [3, 4], // optional; default: every reader open for plugins, also ones opened later
      signal, // aborting closes the watch
      onReaderStatus: ({ readerId, status, detail }) => log(readerId, status, detail),
    },
  );
  // later: await watch.close();
}
```

- **Feature detection.** `watch` is optional on `PluginBleContext`: hosts that predate it do not have it. Check `if (ble.watch)` and fall back to periodic `scan` calls.
- **Profile.** The profile needs an `advertisement` filter, otherwise `watch` rejects with `INVALID_PROFILE`. An unknown profile (or another plugin's) rejects with `PROFILE_NOT_REGISTERED`.
- **Events.** The handler gets every advertisement of a matching device on the watched readers. `changed` is `true` when the payload (manufacturer data, name, service UUIDs or service data, not the RSSI) differs from the last one the reader reported for the address, or the reader reports the address for the first time. While the payload stays the same, the reader still reports the device every 30 s (`PLUGIN_BLE_WATCH_LIMITS.keepaliveMs`) with `changed: false`, so you can tell that it is still near. `receivedAt` is when the server received the event.
- **Serial handler.** The handler runs one event at a time. While it runs, up to 64 events queue up (`maxQueuedEvents`); beyond that the oldest queued event is dropped. Keep the handler short and hand longer work off. A handler that throws is logged and the watch goes on.
- **Readers.** `watch.readers()` returns the status of each reader in the watch, and `onReaderStatus` is called (serially) whenever one changes, starting with the first status of each reader:
  - `watching`: the reader watches.
  - `offline`: the reader is not connected. When it comes back, the watch resumes on its own.
  - `access-denied`: the reader is not (or no longer) open for plugins. It starts watching once an administrator opens it.
  - `unsupported`: the reader cannot watch, with a `detail`: `no-watch-capability` (its firmware has no advertisement watch; update it), `no-ble-capability` and the other details of `READER_UNSUPPORTED`, `too-many-filters` (the reader already watches as many different filters as it can, for all plugins together), `filter-too-large` (the filter exceeds the reader's scan filter limits) or `no-transport`.
- **Limits.** A plugin can hold 8 watches (`PLUGIN_BLE_WATCH_LIMITS.maxWatchesPerPlugin`); one more rejects with `READER_BUSY` (detail `watch-limit`, retryable once you closed one). Watches with the same filter share one filter on the reader.
- **Isolation.** A plugin only receives devices that match its own profile filter. The host checks every event against the profile again, whatever the reader matched.
- **End.** `close()` is idempotent; `closed` resolves with `closed`, `cancelled` (the signal aborted) or `shutdown` (your plugin module was destroyed). Queued events are discarded.

## Endpoints

An endpoint binds one device address on one reader to one of your profiles. Core stores it, and exactly one plugin owns it.

```ts
const endpoint = await ble.createEndpoint({
  readerId: 3,
  address: 'aa:bb:cc:dd:ee:01', // normalized to AA:BB:CC:DD:EE:01
  addressType: 'public',
  profileId: 'door-lock',
  label: 'Workshop door', // optional, max 100 characters
});
// endpoint.id is an opaque UUID: store it in your own records.

await ble.listEndpoints(); // your endpoints only
await ble.getEndpoint(endpoint.id);
await ble.updateEndpoint(endpoint.id, { label: null, readerId: 4 }); // profileId is immutable
await ble.deleteEndpoint(endpoint.id);
```

- `profileId` must be registered by **your** plugin, otherwise `PROFILE_NOT_REGISTERED`.
- The reader must exist and be opted in: `READER_NOT_FOUND` or `READER_ACCESS_DENIED`.
- One physical address belongs to at most one plugin; another plugin binding it gets `ENDPOINT_CONFLICT`. One plugin may bind the same address on several readers, but only once per reader.
- Another plugin's endpoint id behaves exactly like a missing one (`ENDPOINT_NOT_FOUND`), so the existence of endpoints never leaks.
- Endpoints are removed when their reader is deleted and when your plugin's data is deleted (on uninstall or later).
  Uninstalling with the data kept closes your sessions and keeps your endpoints.

## Sessions

```ts
const result = await ble.withSession(
  endpoint.id,
  async (session) => {
    const events = await session.subscribe('status');
    await session.write('command', Uint8Array.of(0x01));
    const confirmation = await events.next({ timeoutMs: 3000 });
    await session.unsubscribe('status');
    return confirmation.value;
  },
  { leaseMs: 20_000 },
);
```

```mermaid
sequenceDiagram
  accTitle: What happens during a session
  participant P as Your plugin
  participant R as Reader
  participant D as Device
  P->>R: open the session
  R->>D: connect
  P->>R: subscribe to "status"
  P->>R: write "command"
  R->>D: write
  D-->>R: notification
  R-->>P: next() has the value
  P->>R: function ends
  R->>D: disconnect
```

`openSession(endpointId, { signal, leaseMs, connectTimeoutMs })` returns a session; `withSession` opens one, runs your function and **always closes the session**, also when your function throws or the signal aborts. Prefer it.

| Member                                        | Behaviour                                                                                                                                                                                                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `endpointId`                            | Identify the session and its endpoint.                                                                                                                                                                                                                              |
| `mtu`                                         | The negotiated ATT MTU (23..517). A write without response carries at most `mtu - 3` bytes; a larger one rejects with `PAYLOAD_TOO_LARGE` (detail `exceeds-mtu`). Writes with response use the long-write procedure up to the profile bound.                        |
| `read(key, { signal, timeoutMs })`            | Reads a characteristic; resolves with a copy of the bytes.                                                                                                                                                                                                          |
| `write(key, value, { withoutResponse, ... })` | Writes. An empty value rejects with `INVALID_ARGUMENT`. `withoutResponse` needs the `writeWithoutResponse` operation; otherwise `write` is required, so a key that allows only `writeWithoutResponse` needs `{ withoutResponse: true }`. Use it for bulk transfers. |
| `subscribe(key, { signal })`                  | Starts notifications (`notify` or `indicate`). Returns a stream with `next({ timeoutMs, signal })`, an async iterator and `unsubscribe()`.                                                                                                                          |
| `unsubscribe(key)`                            | Stops a subscription. Unsubscribing without a subscription does nothing.                                                                                                                                                                                            |
| `close()`                                     | Idempotent. Disconnects and ends the session.                                                                                                                                                                                                                       |
| `closed`                                      | A promise that resolves (never rejects) with `{ reason }` once the session ended and the host finished disconnecting the link.                                                                                                                                      |

Rules:

- **One open session per endpoint.** A second `openSession` rejects with `ENDPOINT_BUSY` (retryable). There is no queue.
- **One session per reader.** A reader holds one BLE connection at a time, for all plugins. While a session or scan uses it, `openSession` and `scan` through that reader reject with `READER_BUSY` (retryable). A long session, such as a firmware update of a device, blocks that reader for every plugin until it ends, so keep sessions as short as the job allows.
- **Writes without response are pipelined.** `write(..., { withoutResponse: true })` resolves once the reader link queued the write in order, not after a round trip, so bulk transfers are fast. If the reader later fails one of them, the next `read`, `write` or `subscribe` your plugin starts on the session rejects with that error's code. If no such operation follows, the failure is only logged when the session closes; your plugin does not learn about it. End a transfer with an operation that has an answer (a write with response, a read, or the device's acknowledgement notification) to know that it arrived. Chunk bulk data to `session.mtu - 3` bytes, at most the characteristic's `maxWriteBytes`.
- **Operations run one at a time, in call order.**
- **Notifications** arrive in order per subscription, only to the owning session, in a bounded queue (default 32, profile maximum 256). Consume them promptly. Subscribing to a key that is already subscribed rejects with `INVALID_ARGUMENT`.
- **A failing stream never drops data silently.** When the queue overflows, the host discards the queued notifications and fails the stream at once with `NOTIFICATION_OVERFLOW`. A notification above `maxNotificationBytes` fails the stream the same way with `PAYLOAD_TOO_LARGE`. Every pending and later `next()` then rejects with that code, while the session stays open. Call `session.unsubscribe(key)` and subscribe again to resume.
- **How a stream ends.** The async iterator ends quietly when the stream is unsubscribed or the session closes normally (`close()`, lease expiry, revocation, shutdown). It throws when the device disconnects (`DISCONNECTED`), on overflow and on an oversized notification. `stream.unsubscribe()`, like breaking out of `for await`, does nothing once the stream has ended or the session is closed. It only ever tears down that stream, never a newer subscription on the same key.
- **After `close`**, every further operation rejects with `SESSION_CLOSED`. Operations that were pending when the session closed reject immediately, exactly once: `DISCONNECTED` if the device disconnected, `CANCELLED` if the signal passed to `openSession` aborted, `SESSION_CLOSED` otherwise.
- **`closed` waits for the disconnect.** It resolves once the host has finished disconnecting the link (bounded by a host deadline), so opening a new session right after `closed` resolves does not hit `ENDPOINT_BUSY`. After a connect timeout or a cancelled open, the endpoint stays busy (`ENDPOINT_BUSY`, retryable) until the reader's connect attempt has ended, at most 10 s.
- **`closed` reasons:** `closed`, `lease-expired`, `cancelled`, `disconnected`, `reader-access-revoked`, `endpoint-deleted`, `shutdown`, `error`.
- **Cancellation.** `scan`, `openSession`, `withSession`, `read`, `write`, `subscribe` and `next` accept an `AbortSignal`. Aborting rejects that pending call with `CANCELLED`. Aborting the signal you passed to `openSession` closes the session. A timed-out or cancelled operation does **not** close the session, unless the transport reports the link lost. On a real reader the cancellation reaches the reader: a scan stops, a pending connect is cancelled and the reader is released. A read or write the radio has already started cannot be aborted mid-air: your call rejects at once, the reader discards the late result, and the next operation starts when the radio finished.

## Errors

Every failure is a `PluginBleError` with a stable `code`, a `retryable` flag, an optional `operation` and an optional `detail`. `detail` is a safe diagnostic and never contains payload bytes. Permission failures stay `PluginPermissionError`. Input validation errors (`INVALID_PROFILE`, `INVALID_ARGUMENT`) name the offending field in the message. `retryable` means a later attempt can succeed, not that you should retry at once: back off between attempts.

| Code                     | Retryable | Meaning                                                                |
| ------------------------ | --------- | ---------------------------------------------------------------------- |
| `NOT_READY`              | yes       | The host has not finished bootstrapping.                               |
| `TRANSPORT_UNAVAILABLE`  | yes       | The host runs without a reader transport (for example a test host).    |
| `READER_NOT_FOUND`       | no        | The reader does not exist.                                             |
| `READER_ACCESS_DENIED`   | no        | An administrator has not opened the reader for plugins.                |
| `READER_OFFLINE`         | yes       | The reader is not connected or cannot do BLE now.                      |
| `READER_UNSUPPORTED`     | no        | The reader's firmware does not support plugin BLE (`detail` says why). |
| `READER_BUSY`            | yes       | Another scan or session uses the reader, or it updates its firmware.   |
| `PROFILE_NOT_REGISTERED` | no        | Your plugin did not register this profile in this process.             |
| `PROFILE_CONFLICT`       | no        | A different definition is already registered under this id.            |
| `INVALID_PROFILE`        | no        | The profile definition is invalid.                                     |
| `INVALID_ARGUMENT`       | no        | An argument is invalid (the message names the field).                  |
| `ENDPOINT_NOT_FOUND`     | no        | The endpoint does not exist or belongs to another plugin.              |
| `ENDPOINT_CONFLICT`      | no        | The address is already bound (to another plugin, or on this reader).   |
| `ENDPOINT_BUSY`          | yes       | The endpoint already has an open session.                              |
| `UNKNOWN_CHARACTERISTIC` | no        | The key is not in the profile.                                         |
| `OPERATION_NOT_ALLOWED`  | no        | The profile does not allow this operation on the key (or on scanning). |
| `PAYLOAD_TOO_LARGE`      | no        | A payload exceeds its profile bound.                                   |
| `TIMEOUT`                | yes       | A deadline passed.                                                     |
| `CANCELLED`              | no        | The call was cancelled through its `AbortSignal`.                      |
| `SESSION_CLOSED`         | no        | The session is closed.                                                 |
| `DEVICE_NOT_FOUND`       | yes       | The device was not found near the reader.                              |
| `CONNECTION_FAILED`      | yes       | The connection attempt failed.                                         |
| `DISCONNECTED`           | yes       | The device disconnected.                                               |
| `GATT_ERROR`             | no        | The device answered with a GATT error.                                 |
| `NOTIFICATION_OVERFLOW`  | no        | The notification queue overflowed.                                     |
| `INTERNAL`               | no        | An unexpected host error. The message never contains payload data.     |

## Limits and caps

| Limit                                | Default    | Maximum                                               |
| ------------------------------------ | ---------- | ----------------------------------------------------- |
| Operation timeout (`timeoutMs`)      | 10 s       | 60 s                                                  |
| Connect timeout (`connectTimeoutMs`) | 15 s       | 60 s                                                  |
| Session lease (`leaseMs`)            | 30 s       | profile `maxSessionMs` (default 30 s), at most 15 min |
| Scan duration (`durationMs`)         | 5 s        | 15 s                                                  |
| Notification queue per subscription  | 32         | 256 (profile `maxNotificationQueue`)                  |
| Payload per characteristic           | -          | 1..512 bytes, set in the profile                      |
| ATT MTU (`session.mtu`)              | negotiated | 23..517                                               |
| Endpoint label                       | -          | 100 characters                                        |
| Advertisement watches per plugin     | -          | 8 (`PLUGIN_BLE_WATCH_LIMITS.maxWatchesPerPlugin`)     |
| Queued watch events per watch        | -          | 64; the oldest is dropped beyond it                   |

Values above a cap are rejected with `INVALID_ARGUMENT` (or `INVALID_PROFILE` in a profile); they are never silently clamped. The constants are exported as `PLUGIN_BLE_LIMITS`.

Real readers add these limits:

| Limit                                 | Maximum                                                                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Scan filter (profile `advertisement`) | 8 service UUIDs, 8 service data UUIDs, 8 manufacturer ids, name prefix of 64 bytes (UTF-8); a larger filter rejects with `INVALID_ARGUMENT` |
| Characteristics per profile           | 16 (more reject with `READER_UNSUPPORTED`, detail `allowlist-too-large:<n>`)                                                                |
| Requests waiting for one reader       | 16, the lower of the host cap (32) and the limit the firmware announces; more reject with `READER_BUSY`, detail `queue-full`                |
| Notification buffer on the reader     | 128 notifications or 32 KiB per session                                                                                                     |
| Advertisement watch filters           | 8 different filters per reader, for all plugins together (as the firmware announces); more report `unsupported`, `too-many-filters`         |
| Advertisement watch events            | at most 20 per second per reader (as the firmware announces); the host drops events far above the announced rate                            |

An advertised name is at most 31 bytes, so a name prefix longer than that never matches.

## Real readers

The reader firmware (2.5.0 or later) announces plugin Bluetooth when it connects. The host and the reader both enforce the rules:

- **Compatibility.** A reader without the capability, or with a protocol version the host does not support, makes `scan` and `openSession` reject with `READER_UNSUPPORTED`. `detail` is `no-ble-capability`, `no-service-data`, `protocol-version:<n>` or `missing-operation:<op>`. `no-service-data` means the firmware cannot report service data, and only profiles that filter on `serviceDataUuids` are refused. A profile with more characteristics than the reader accepts (16) rejects with `READER_UNSUPPORTED`, detail `allowlist-too-large:<n>`. Update the reader firmware (OTA from the server) to fix the first cases.
- **Enforcement on the reader.** With each session the host sends the reader the profile as an allowlist: the bound address and, per characteristic, the service, the operations and the payload bounds. The reader refuses anything else before it touches the radio. This protects against host bugs, not against a compromised server, which could send any allowlist.
- **Deadlines on the reader.** The reader keeps its own deadlines, so it disconnects the device on its own when the server goes silent:
  - Each operation has a reader deadline of its `timeoutMs` plus 2 s. An operation that passes it rejects with `TIMEOUT` and the session stays open, as on the host.
  - The reader ends the session itself only when a GATT operation is stuck in the radio stack (about 35 s) or when the reader's lease expires (your lease plus 10 s, counted from when the connection was established).
  - When the reader loses its connection to the server, it disconnects the device at once.
- **Bytes from the reader** are checked before the host decodes them. A read result above its bound rejects with `PAYLOAD_TOO_LARGE` (detail `max-read`); a malformed one (bad encoding or no value) rejects with `INTERNAL` (detail `malformed-result`).
- **Notifications** are buffered on the reader (128 notifications or 32 KiB per session) and forwarded in order with a sequence number. Each failure fails the stream:
  - a full reader buffer: `NOTIFICATION_OVERFLOW` (detail `reader-buffer`); a full host queue for the subscription: `NOTIFICATION_OVERFLOW`;
  - a notification above `maxNotificationBytes`: `PAYLOAD_TOO_LARGE` (detail `max-notification`);
  - a gap or duplicate in the sequence, or a malformed notification: `INTERNAL` (detail `malformed-notification`).

  Nothing is dropped silently.

- **Diagnostics.** Radio failures map to the codes above; `detail` carries the raw reason as safe text, for example `nimble:rc=13`, `hci:0x3e`, `att:0x0a` or `reason:0x08`. `READER_OFFLINE` has these details:
  - `firmware-info-pending`: the reader connected but has not announced its firmware yet. Retry after a moment.
  - `ble-init-failed`: the reader could not start its Bluetooth stack. Restart the reader if the error persists.
  - no detail: the reader is not connected (a reader that is not paired never connects; see [Trust boundary](#trust-boundary)).
- **Latency.** Every operation you await travels from the server to the reader and back, typically 0.2 s over Wi-Fi (reader firmware 2.5.1 or later; 0.3 s before). A protocol that waits for an acknowledgement after every chunk is limited by that round trip: with 512-byte chunks, each acknowledged by a notification, it reaches about 2.7 KiB/s (1.8 KiB/s before 2.5.1). Send bulk data as writes without response in chunks of `session.mtu - 3` bytes (at most the characteristic's `maxWriteBytes`), and keep several chunks unacknowledged: with 8 in flight the same transfer reaches about 18 KiB/s (12 KiB/s before 2.5.1), roughly 1 MB per minute.
- **Cancelling on the reader.** A cancelled `scan` or `openSession` rejects at once, but the reader stays busy until it answered the cancelled request (the cancel itself has no answer), usually one round trip (0.2 s; 0.3 s before firmware 2.5.1). A `scan` or `openSession` in that window rejects with `READER_BUSY` (retryable); retry after a short pause.
- **Firmware updates.** A reader that starts a firmware update ends its BLE session (`disconnected`) and refuses new BLE work with `READER_BUSY` (detail `ota`) until it restarted.

## Cleanup obligations

Your plugin should:

- Use `withSession`, or close every session you open in a `finally` block.
- Unsubscribe streams you no longer read, and handle `closed` to learn why a session ended.
- Delete endpoints you no longer need (for example when the user removes the lock in your plugin).
- **Never log payload bytes, keys or credentials.** Log operation names and outcomes.
- Keep session leases short. Long leases are for long transfers, such as firmware updates.

The host cleans up for you:

| Event                                                                                                          | What happens                                                                                        |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Your plugin module is destroyed                                                                                | Its sessions and watches close with `shutdown`. Endpoints stay.                                     |
| An administrator turns off **Allow plugins to use Bluetooth** on the reader                                    | Its sessions close with `reader-access-revoked`. Endpoints stay. Watches report it `access-denied`. |
| A reader is deleted                                                                                            | Sessions close with `reader-access-revoked`; its endpoints are deleted.                             |
| An endpoint is deleted, or its reader, address or address type changes (a label-only update keeps the session) | Its session closes with `endpoint-deleted`.                                                         |
| A lease expires                                                                                                | The session closes with `lease-expired`.                                                            |
| Your plugin is uninstalled                                                                                     | Its sessions and watches close. Its endpoints stay, unless its data is deleted too.                 |

Every close aborts pending operations and subscriptions, tells the transport to disconnect and settles each pending promise exactly once.

## Testing with the fake

`createFakeBleHost` is a deterministic fake of the host. It has no Nest, database or network dependency, uses the same validation, error codes and close reasons as the host, and moves time only when you call `advance`. Several plugins can share one fake host, so you can test cross-plugin behaviour.

```ts
import { createFakeBleHost } from '@attraccess/plugins-backend-sdk';

it('unlocks and waits for the confirmation', async () => {
  const host = createFakeBleHost();
  host.addReader({ readerId: 1, name: 'Door reader', allowPluginBle: true });
  host.addPeripheral({
    readerId: 1,
    address: 'AA:BB:CC:00:00:01',
    addressType: 'public',
    advertisement: { name: 'Lock 1', serviceUuids: ['fff0'] },
    characteristics: {
      fff1: { onWrite: () => host.notify('AA:BB:CC:00:00:01', 'fff2', Uint8Array.of(2)) },
      fff2: { value: Uint8Array.of(1) },
    },
  });

  const ble = host.contextFor('my-plugin');
  ble.registerProfile({
    id: 'door-lock',
    advertisement: { serviceUuids: ['fff0'] },
    services: [
      {
        uuid: 'fff0',
        characteristics: [
          { key: 'command', uuid: 'fff1', operations: ['write'], maxWriteBytes: 20 },
          { key: 'status', uuid: 'fff2', operations: ['read', 'notify'], maxReadBytes: 4, maxNotificationBytes: 20 },
        ],
      },
    ],
  });
  const [found] = await ble.scan(1, 'door-lock');
  const endpoint = await ble.createEndpoint({
    readerId: 1,
    address: found.address,
    addressType: found.addressType,
    profileId: 'door-lock',
  });

  const confirmation = await ble.withSession(endpoint.id, async (session) => {
    const events = await session.subscribe('status');
    await session.write('command', Uint8Array.of(1));
    const first = (await events.next()).value[0];
    await session.unsubscribe('status');
    return first;
  });

  expect(confirmation).toBe(2);
  expect(host.transcript.map((entry) => entry.op)).toEqual([
    'scan',
    'connect',
    'subscribe',
    'write',
    'unsubscribe',
    'disconnect',
  ]);
});
```

Control surface of the fake host:

| Member                                              | Purpose                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contextFor(pluginId)`                              | A `PluginBleContext` for one plugin.                                                                                                                                                                                                                                                                                                  |
| `addReader(reader)`, `setReaderAccess(id, allowed)` | Readers (`readerId`, `name`, `allowPluginBle?`, `available?`) and the administrator opt-in (default off).                                                                                                                                                                                                                             |
| `removeReader(id)`                                  | Deletes a reader: sessions close with `reader-access-revoked`, its endpoints are deleted.                                                                                                                                                                                                                                             |
| `setReaderAvailable(id, available)`                 | `false`: scans and sessions on the reader fail with `READER_OFFLINE`.                                                                                                                                                                                                                                                                 |
| `setTransportAvailable(available)`                  | `false`: a host without a transport (`TRANSPORT_UNAVAILABLE`).                                                                                                                                                                                                                                                                        |
| `setReaderSupported(id, supported, detail?)`        | `false`: reader firmware without plugin BLE; scans and sessions fail with `READER_UNSUPPORTED` and `detail` (default `no-ble-capability`).                                                                                                                                                                                            |
| `setReaderServiceDataSupported(id, supported)`      | `false`: reader firmware without service data; scans with a `serviceDataUuids` filter and watches on it fail with `READER_UNSUPPORTED` or report `unsupported`, detail `no-service-data`; advertisements carry no service data.                                                                                                       |
| `setMtu(mtu)`                                       | The ATT MTU of connections opened from now on (default 247, also settable as `createFakeBleHost({ mtu })`).                                                                                                                                                                                                                           |
| `addPeripheral(peripheral)`                         | A device: `readerId` or `readerIds`, `address`, `addressType`, `advertisement`, `characteristics`. Characteristics are keyed by UUID and take `value`, `onRead`, `onWrite` and `delayMs`.                                                                                                                                             |
| `notify(address, uuid, bytes)`                      | The device sends a notification.                                                                                                                                                                                                                                                                                                      |
| `disconnect(address)`                               | The device drops the link: sessions close with `disconnected`.                                                                                                                                                                                                                                                                        |
| `failNext(op, code, { detail })`                    | The next `scan`, `connect`, `read`, `write`, `subscribe`, `unsubscribe` or `disconnect` fails.                                                                                                                                                                                                                                        |
| `advance(ms)`                                       | Moves the manual clock: fires timeouts and lease expiry. No real timers are used.                                                                                                                                                                                                                                                     |
| `transcript`, `openSessions()`                      | Every validated primitive that reached the transport, in order, and the open sessions.                                                                                                                                                                                                                                                |
| `createFakeBleHost({ ready })`, `setReady(ready)`   | Simulate calls before bootstrap (`NOT_READY`).                                                                                                                                                                                                                                                                                        |
| `createFakeBleHost({ startTime })`                  | Wall-clock start of the fake clock in ms (default 2026-01-01T00:00:00Z).                                                                                                                                                                                                                                                              |
| `shutdownPlugin(pluginId)`                          | The plugin module is destroyed: its sessions and watches close with `shutdown`.                                                                                                                                                                                                                                                       |
| `uninstallPlugin(pluginId)`                         | The plugin is uninstalled with its data deleted: its sessions and watches close, its endpoints are deleted.                                                                                                                                                                                                                           |
| `advertise(readerId, advertisement, { changed? })`  | The reader sees an advertisement (`address`, `addressType?`, `name?`, `rssi?`, `serviceUuids?`, `manufacturerData?`, `serviceData?`): watches whose profile matches get an event. `changed` defaults to whether the payload differs from the last one the reader reported for the address; pass it to simulate a keepalive (`false`). |
| `setReaderWatchSupported(id, supported, detail?)`   | `false`: reader firmware without the advertisement watch; watches report the reader `unsupported` with `detail` (default `no-watch-capability`).                                                                                                                                                                                      |
| `openWatches()`                                     | The open watches (`id`, `pluginId`, `profileId`).                                                                                                                                                                                                                                                                                     |

To test a timeout, give a characteristic a `delayMs` longer than the timeout, start the call, then `await host.advance(timeoutMs)`.

To test an advertisement watch, start it, then let a reader report a device. `setReaderAccess`, `setReaderAvailable` and `setReaderSupported` change the reader statuses of open watches as they would on a real host:

```ts
const events: PluginBleWatchEvent[] = [];
const watch = await ble.watch!('sensor', (event) => void events.push(event));
await host.advertise(1, {
  address: 'AA:BB:CC:00:00:01',
  name: 'dev-1',
  manufacturerData: [{ companyId: 0xffff, data: Uint8Array.of(1) }],
});
await host.advertise(1, {
  address: 'AA:BB:CC:00:00:01',
  name: 'dev-1',
  manufacturerData: [{ companyId: 0xffff, data: Uint8Array.of(1) }],
});
expect(events.map((event) => event.changed)).toEqual([true, false]);
host.setReaderAvailable(1, false);
expect(watch.readers()).toEqual([{ readerId: 1, status: 'offline' }]);
```

## The fake and real readers

The fake uses the same validation, error codes and close reasons as the host, so what your plugin learns from the fake also holds on a real reader. For a real reader you need three things:

- firmware 2.5.0 or later;
- **Allow plugins to use Bluetooth**, turned on by an administrator;
- for profiles with a service data filter, firmware that announces `capabilities.ble.serviceData`.
