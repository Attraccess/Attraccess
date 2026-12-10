# WAGO diagnostics

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Open **WAGO → Diagnostics** on a controller row. The view polls every five seconds and provides an **Open configuration** action. The controller list continues to poll permanent heartbeat connectivity independently of commissioning.

Applied configuration is not proof of physical I/O readiness. Diagnostics consumes canonical source timestamps and optional `state.readiness.hardwareAvailable` when supplied. Reported availability is shown separately: `false` invalidates samples, while `true` does not prove physical I/O readiness, which remains **unknown**. Concrete legacy payloads without source timestamps have **missing** source freshness and are never current. Retained output state can be old. Recent faults remain visible for the retention window; their disappearance is not evidence of recovery.

## On the resource page

If the flows of a resource use WAGO nodes, people with `resources.update` get a **WAGO controller** tile in the region **Running this machine** of its [detail page](resources/resource-details.md). The tile says **Online**, **Offline** or how many setup problems there are, and opens the diagnostics with the connection state of each controller.

**Needs attention** lists **Controller … not reachable** (with the last heartbeat) and every setup problem, such as a missing channel or conflicting flows, with a button to the controller or the flow. The connection is judged like on the controller's diagnostics page; a controller that is not enrolled or is being updated is shown as unknown, not offline. The data refreshes on its own.

## Reusable integration contracts

- `GET /api/wago/controllers/:id/diagnostics`: requires `resources.update`; missing controllers return 404. Registered through `WagoDiagnosticsController` in `backend/plugin.ts`, independently of the main controller.
- `WagoDiagnostics` in `apps/plugins/wago/diagnostics-types.ts`: shared response contract for connectivity, draft/publication/application, runtime metadata, channels, disabled channels, faults, correlated acknowledgements, flow references, recent events and `dropCounts` (messages the controller dropped unanswered, by reason; `null` for runtimes without `bounded-messages-v1`).
- `useWagoDiagnostics(controllerId: number | null)` in `frontend/src/diagnostics/diagnostics.ts`: TanStack query result; null disables requests; key `['wago', 'diagnostics', controllerId]`; five-second polling; one retry. Hosts must provide the existing QueryClient context.
- `WagoStatus({ diagnostics: WagoDiagnostics })`: pure status view for embedding in commissioning/configuration screens; it does not fetch.
- `ControllerDiagnostics({ controllerId: number, onConfigure?: () => void })`: complete polling view with its own render-error boundary and request-error presentation.
- `WagoDiagnosticsBoundary`: isolates an embedded diagnostics subtree. Remount to retry after a render failure. This boundary does not cover failures loading the plugin bundle itself.
- `WagoService.diagnostics`: process-local store. `ingest(controllerId, suffix, Buffer)` accepts only the existing runtime topic suffixes; `command(controllerId, channelId, commandId)` registers outbound correlation; `read(controllerId)` returns a detached snapshot. The command-handler callback `onCommand` runs before MQTT publication, allowing even immediate acknowledgements and publish-only commands to be correlated.

## Bounds and protocol behavior

Diagnostics list the enabled channels of the applied configuration (at most 256, the same limit the controller enforces). Channels with `enabled: false` are listed separately under `disabledChannels` with `availability: 'disabled'` and no samples, because the controller neither polls nor publishes them; the view shows how many are configured, and the front panel shows such readings as **Disabled**. Servers before this change do not send `disabledChannels`; the front panel then still shows disabled readings from the applied configuration.

The store retains at most 256 controllers, 256 entries per channel collection (input, output, live measurement, cumulative measurement), 1,024 command correlations, and 50 events per controller for 15 minutes. Individual messages above 64 KiB are ignored. It stores no raw payloads, device error messages, pairing codes, enrollment secrets or MQTT credentials. Known fault codes are allowlisted; unknown codes become `runtime_fault`. The store creates no telemetry database writes or asynchronous message queue. Existing heartbeat persistence is checkpointed at 30 seconds using the receipt checkpoint, with immediate writes for metadata changes. Canonical heartbeat source time is persisted unchanged; legacy ordering has an independent process-local watermark between checkpoints.

Legacy producer shapes remain supported: `state` with `connected`, `revision`, `contentHash`, and boolean `outputs`; `measurements` with `channelId`, numeric `value`, and `unit`; `faults` with `channelId`, `code`, and `message`; and `acknowledgements` with `id` and `status`. Canonical consumer support additionally validates source timestamp, boot UUID and category sequence, boolean inputs, and integer live/cumulative measurements with their transmitted units. Fresh heartbeats establish liveness independently of channel state. Boot tracking retains 16 retired UUIDs and six category counters and fails closed when exhausted. Samples still require fresh, connected state and matching configuration. Acknowledgements must match both the controller and a locally issued command. Legacy wall-clock heartbeat sequences do not support contiguous gap counting. In-memory rejection summaries match both revision and hash and expire after 15 minutes; persisted revision rejection records remain configuration history.

Flow references are derived from existing `plugin.wago.*` nodes and validated against the applied mapping. Publication divergence is a separate warning. Only `plugin.wago.command` nodes with different owners (a resource or a global flow) generate control-conflict warnings. Missing channels and operations the channel no longer supports are flagged. Each reference links to the resource's or global flow's editor and displays its node ID. Results are capped at 1,000 references with explicit truncation. These warnings never block resource usage.

## Dropped messages

The controller counts the messages it drops without handling them, by reason: `oversized` (over its byte cap) and
`overload` (arriving while its subscription already had 100 messages waiting). The counts shown are those from the
latest fresh heartbeat; with a stale or missing heartbeat the view says there is no current report instead of showing
old numbers. They are shown only for runtimes that advertise `bounded-messages-v1`; for older runtimes the view says
the runtime version does not report them. The same counts appear in the controller details. A dropped message gets no
reply: a dropped command times out like a command to an offline controller. Limits:
[production support](plugins/wago/production-support.md#limits-the-integration-enforces).

## Explicit remaining scope

Event-node integration remains outside this slice. Canonical input and source-envelope consumption are implemented; producer integration and deployment verification remain separate work. Configuration and commissioning owners can embed the shared status view without editing their screens here. Producers must supply actual source timestamps for source freshness and actual hardware availability for that reported field. Full host plugin-load isolation remains the host's responsibility. Synthetic diagnostics tests and browser checks provide no physical hardware proof.

The base service still parses heartbeats through `parseAnnouncement`, which requires the discovery pairing field. The simulator/protocol owner is providing a separate `parseHeartbeat` correction for permanent heartbeats without discovery credentials. When integrating that correction, preserve its import/call together with this service's source-time persistence, receipt checkpoints and legacy sequence guard. A producer with only partial canonical metadata (for example timestamp/sequence without a boot UUID) is rejected, not relabelled fresh. Verify the final producer/parser/diagnostics combination before claiming the complete controller journey.
