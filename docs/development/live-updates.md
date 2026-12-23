# Live updates of the user interface

A machine is started at the reader, and every open browser shows it at once, without reloading. This page explains how that works and how to add a topic of your own.

```mermaid
sequenceDiagram
  accTitle: How a browser gets live updates
  participant B as Browser tab
  participant A as API
  B->>A: GET events (one stream per tab)
  A-->>B: ready
  B->>A: PUT subscriptions: resource 7, messaging
  Note over A: checks the permission<br>of every topic
  A-->>B: event: resource 7 is in use
  loop every 10 seconds
    A-->>B: heartbeat
    B->>A: PUT subscriptions again
  end
```

- Each tab opens **one** stream of server-sent events (SSE): `GET /api/live-updates/:id/events`.
- `PUT /api/live-updates/:id/subscriptions` says which **topics** the tab wants. It replaces the whole set and does not restart the stream.
- One stream for everything keeps the number of open connections small and uses the normal session cookie.

## Use it in the frontend

```tsx
useLiveUpdates({
  topic: 'resource',
  resourceId,
  onUpdate: (event) => setStatus(event),
});
```

| Option                 | Meaning                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| `topic` and its fields | What to listen to, see [Topics](#topics)                                                                |
| `onUpdate`             | Called for each event. Heartbeat, readiness and rejection packets never get here                        |
| `enabled`              | `false` pauses the subscription                                                                         |
| `onReconnect`          | After an interruption, for state **outside** React Query. The host itself refetches active queries once |
| `onUnavailable`        | Once per outage: the topic was rejected or the connection is interrupted. Not on unsubscribe or logout  |

The hook returns `abort` (safe to call twice) and `owner`. `owner` identifies the current sign-in: clear state you collected, such as flow logs, when it changes. Several components may subscribe to the same topic; the client counts them and sends one subscription. An error in one callback does not affect the others.

## Topics

| Topic                     | Fields                   | Who may subscribe     | Content                                                                             |
| ------------------------- | ------------------------ | --------------------- | ----------------------------------------------------------------------------------- |
| `resource`                | `resourceId`             | Every signed-in user  | Usage and health of one resource                                                    |
| `resources-status`        | none                     | Every signed-in user  | That a machine's status changed, for the machines whose activity the person may see |
| `flow-logs`               | `resourceId`             | `resources.update`    | Log of the flows of one resource                                                    |
| `device`                  | `provider`, `deviceId`   | `resources.update`    | Values, health and events of one device                                             |
| `mqtt-messages`           | `mqttServerId`, `filter` | `resources.update`    | Messages for the MQTT explorer                                                      |
| `billing`                 | none                     | The person themselves | Their transactions                                                                  |
| `messaging`               | none                     | The person themselves | Their messages, and that they are online                                            |
| `notifications`           | none                     | The person themselves | Notifications to show now                                                           |
| `notification-centre`     | none                     | The person themselves | Changes in their notification centre                                                |
| `supervision`             | none                     | The person themselves | Requests to the chosen supervisor                                                   |
| `mass-introduction`       | none                     | The person themselves | Progress of a mass introduction                                                     |
| `release-denied`          | none                     | The person themselves | A reader refused their card                                                         |
| `plugin:<plugin>:<topic>` | `identifier`             | The plugin decides    | See [Plugin live updates](#plugin-live-updates)                                     |

Topics without fields always belong to the signed-in user. Nobody can ask for those of somebody else.

## Rules of the connection

| Rule                                | Value                                                      |
| ----------------------------------- | ---------------------------------------------------------- |
| Topics per connection               | 256                                                        |
| Heartbeat from the server           | every 10 s                                                 |
| The client renews its subscriptions | every 10 s; without renewal the connection ends after 30 s |
| The client calls a stream dead      | after 35 s without a packet                                |
| Waiting time before a new attempt   | doubles from 0.5 s, at most 30 s, with random variation    |

- **Every renewal checks again** whether the session is valid and each topic is allowed. A role that was taken away therefore ends its topics within seconds.
- **A refused topic does not harm the others.** The browser gets a `rejected` packet with a reason for that topic only.
- **Order.** Each set carries a revision number, so a late, older set never replaces a newer one.
- **Missed events.** The server does not repeat events. After a reconnect the current topics are restored and the host refetches active queries. Notifications and supervision requests that are not stored are lost.
- **Start value.** `resource` begins with whether the resource is in use. The client keeps this one value for components that join later. Other topics have no start value.
- **Another sign-in.** A connection belongs to one user and one session. If the session of the same user changed, the control answers 403 with the code `LIVE_UPDATES_SESSION_CHANGED`, and the client opens a new connection with the same topics. Any other 401 or 403 ends the client. Logout closes the stream before the logout request.
- **Presence.** `messaging` marks a person as online. The set also says whether the tab is visible (`present`); a person counts as present while any of their tabs is visible.

> [!WARNING]
> A connection lives in the memory of one API process. With several API instances, a load balancer has to send the stream and its controls to the same instance (sticky sessions). Events of `supervision` and `mass-introduction` reach every instance through Valkey; events of the other topics stay on the instance where they happen.

Metrics: `attraccess_sse_active_connections{stream="live_updates"}` counts open streams, `attraccess_live_update_active_topics{topic=...}` counts subscriptions. Some modules also have SSE endpoints of their own (`@Sse` in `apps/api/src`) for other clients; the user interface does not use them.

## Registering a backend topic provider

The code is in `apps/api/src/live-updates`. A feature adds its topic itself:

1. Import `LiveTopicsModule` in the feature's module.
2. Write a provider that implements `LiveTopicProvider`.
3. Call `registry.register(this)` in `onModuleInit`.
4. Add the topic to `LiveTopicDefinition`, to the shared type `LiveSubscription` and to the payload types of the frontend.

```ts
@Injectable()
export class BillingLiveTopicsProvider implements LiveTopicProvider, OnModuleInit {
  readonly topics = [{ topic: 'billing', scope: 'user' }] as const;

  constructor(
    private readonly registry: LiveTopicsService,
    private readonly billing: LiveNotificationsService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  source(_subscription: LiveSubscription, user: AuthenticatedUser) {
    // An Observable<{ data: object }>, created when somebody listens and released when nobody does.
    return defer(() => this.billing.getTransactionSubject(user.id).asObservable()).pipe(
      finalize(() => this.billing.deleteSubjectIfUnobserved(user.id)),
    );
  }
}
```

| Member                   | Purpose                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `topics`                 | Names and scope (`user`, `resource`, `device`, ...). A topic that two providers claim stops the start of the API                                                                |
| `source`                 | Returns an Observable, or a promise of one. Create subjects only when needed and release them when nobody listens                                                               |
| `authorize` (optional)   | Gets all subscriptions of this provider at once, on every renewal. Returns the refused ones with a reason, keyed by `liveSubscriptionKey`. Without it a valid session is enough |
| `setPresence` (optional) | Tells whether a tab is visible, and `false` when a topic ends                                                                                                                   |

> [!IMPORTANT]
> The reasons `authorize` returns are shown to the user, so never put secrets in them. Exceptions are not shown: the browser only learns `Topic unavailable`.

## Plugin live updates

Backend plugins register during `onModuleInit` through the SDK's
`context.liveUpdates.register` facade. It is optional in the SDK type, because older hosts do not have it: declare a
compatible host version and check for it. No host-provider resolution
permission is needed: registration can only claim this plugin's namespace.

```ts
context.liveUpdates.register({
  topic: 'status',
  identifier: 'required', // 'none' and 'optional' are also supported
  authorize: async ({ identifier }, user) => {
    // Required; throw for invalid identifiers, missing entities or denied access.
    // Revalidated on every subscription set and lease renewal.
    if (!user.effectivePermissions?.has('resources.update')) throw new Error('Forbidden');
    await validateDevice(identifier);
  },
  source: ({ identifier }, user) => deviceUpdates(identifier, user.id),
});
```

The source is an RxJS `Observable<{ data: object }>`; `data.eventType` (or
`data.type`) supplies the envelope's event type. It should allocate lazily and
stop work when unsubscribed. Registration returns an idempotent unregister
function that completes active sources. The host also removes a plugin's
registrations at module teardown. Duplicate ownership fails; other plugins and
core subscriptions continue independently. Authorization and source errors are redacted.
User-specific sources must derive identity from the supplied authenticated user.

The wire topic is `plugin:<encoded manifest name>:<local topic>`, with an optional
string `identifier` (1–128 characters), never a caller-supplied user ID. Local
topic names match `[a-z][a-z0-9-]{0,63}`. Plugins validate the meaning of their
identifiers in `authorize`. Resource fields and unexpected fields are rejected.
Plugins do not need changes to the core topic/payload types.

Frontend plugins import `usePluginLiveUpdates<T>` from the frontend SDK:

```tsx
usePluginLiveUpdates<DeviceStatus>({
  plugin: 'my-plugin', // backend manifest name
  topic: 'status',
  identifier: String(deviceId),
  enabled: isOpen,
  onUpdate: (status) => updateStatus(status),
  // Optional: refresh local state that is not stored in React Query.
  onReconnect: () => refreshLocalStatus(),
});
```

The hook shares the authenticated host client, reference counts identical topics,
supports idempotent `abort`/unmount, and uses the latest callbacks without
resubscribing. A realm-wide React context bridges independently bundled SDK
copies in federation remotes; it contains no transport or global credential.
The host wraps plugin routes and embedded slots in
`PluginLiveUpdatesIdentityProvider` using the loaded manifest name. This identity
overrides the hook's `plugin` fallback so npm packages (including scoped names)
and legacy ZIP manifests subscribe to the same namespace their backend registers.
Standalone consumers without that provider use the explicit `plugin` name.
Logout and session replacement use the same host lifecycle as core consumers.
The host alone invalidates React Query state on reconnect, including plugin
queries. Plugins do not need their own query invalidation callback.

Plugins that sample status can import `createSharedLiveSampler` from the backend
SDK. Create one sampler per service, then call it with a key, interval in
milliseconds and an asynchronous read function. It shares reads for that key,
replays the latest sample to new subscribers, skips overlapping reads and
releases its source, replay buffer and timers when the final subscriber leaves.
A per-key in-flight guard survives teardown until an uncancellable read actually
settles. A recreated source skips that key while busy, then samples afresh on an
eligible tick; abandoned results/errors are never delivered to its consumers.
Other keys remain independent. Reads emit
`{ data: { eventType: 'snapshot', value } }`; failures emit
`{ data: { eventType: 'unavailable' } }` without exposing device errors.

### WAGO sampling schedule

The state of a WAGO controller has no "finished" signal, so the plugin reads it at intervals. One sampler per topic and identifier serves all browsers, and it stops when the last one leaves (`WagoLiveUpdatesService`).

| Topic                        | Interval   |
| ---------------------------- | ---------- |
| `controllers`                | 10 seconds |
| `commissioning-sessions`     | 2 seconds  |
| `diagnostics`                | 2 seconds  |
| `configuration-baseline`     | 2 seconds  |
| `configuration-revisions`    | 2 seconds  |
| `commissioning-verification` | 5 seconds  |
| `runtime-update`             | 5 seconds  |
| `managed-access`             | 5 seconds  |
| `network-change`             | 2 seconds  |

When a read fails, the page keeps the last values and shows that the status is unavailable. The next good reading clears this. If the configuration baseline is unavailable, the configuration page shows "Could not load controller configuration." instead of the panel.

The progress of a Shelly firmware update uses the shared stream too. The credentials for the update stay on the server for at most five minutes and are never part of an event.
