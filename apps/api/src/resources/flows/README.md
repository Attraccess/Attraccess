# Flows API

This module provides CRUD operations for managing flows - visual workflow configurations that define automated actions triggered by events. A flow is either a **resource flow** (bound to one resource) or a **global flow** (a named flow that reacts to events from any resource and other sources).

## Overview

Flows consist of:

- **Nodes**: Individual workflow steps (events or actions)
- **Edges**: Connections between nodes that define the flow sequence

## API Endpoints

### Flows of a Resource

A resource has any number of named flows. All routes require `resources.update` (and the resource must be visible to the caller); a `:flowId` that does not exist, is a global flow or belongs to another resource is a 404.

```
GET    /resources/:resourceId/flows                                  # id, name, description, enabled, nodeCount, createdAt, updatedAt; ordered by id
POST   /resources/:resourceId/flows                                  # { name (1-200), description? (<=2000), enabled? (default true) }
GET    /resources/:resourceId/flows/:flowId
PATCH  /resources/:resourceId/flows/:flowId                          # name, description, enabled
DELETE /resources/:resourceId/flows/:flowId                          # with its nodes and edges
GET    /resources/:resourceId/flows/:flowId/canvas                   # nodes, edges, validationErrors
PUT    /resources/:resourceId/flows/:flowId/canvas                   # replaces all nodes and edges of this flow
GET    /resources/:resourceId/flows/:flowId/link-receivers           # the "Receive from flow" nodes this flow can send to
GET    /resources/:resourceId/flows/:flowId/variables                # global, resource and this flow's variables
PUT    /resources/:resourceId/flows/:flowId/variables/:scope/:key    # scope flow | resource | global
DELETE /resources/:resourceId/flows/:flowId/variables/:scope/:key
GET    /resources/:resourceId/flows/logs[?flowId=..&flowId=..]       # all flows of the resource, or the ones asked for
GET    /resources/:resourceId/flows/logs/recording
POST   /resources/:resourceId/flows/logs/recording/keep-alive
SSE    /resources/:resourceId/flows/logs/live
POST   /resources/:resourceId/flows/:flowId/node-schemas/:nodeType
POST   /resources/:resourceId/flows/:flowId/node-previews/:nodeType
GET    /resources/:resourceId/flows/:flowId/repair                   # what a stopped flow held, without secrets, and its problems
DELETE /resources/:resourceId/flows/:flowId/repair                   # discards that; the flow is empty and no longer stopped
POST   /resources/:resourceId/flows/validate                         # { document, flowId? }: checks a flow file or a pasted flow
POST   /resources/:resourceId/flows/repair-prompt                    # { document, problems, description? }: a prompt for an AI
```

Node and edge ids are unique across all flows: saving a canvas with an id another flow uses (also another flow of the same resource) is a 400.

Logs are recorded per owner: one recording for all flows of a resource and one for all global flows, so a run that continues from one flow into another (see links below) stays in one log. Entries carry `flowId`, `flowName` and the run id. The editor receives live log entries over the shared live-update stream, topic `{ topic: 'flow-logs', resourceId }`, and filters by flow itself.

These replaced `GET|PUT /resources/:resourceId/flow` (the one canvas of a resource) and `/resources/:resourceId/flow/logs*`.

### Edit Mode and Tests

The editor opens a flow view-only and enters edit mode to change it (`edit-session/`). Same permission as saving (`resources.update`); global flows have the same routes under `/flows/:flowId/edit-session`.

```
GET    /resources/:resourceId/flows/:flowId/edit-session          # { lease: { holder, startedAt, expiresAt, test } | null, isMine, leaseMs }
POST   /resources/:resourceId/flows/:flowId/edit-session          # enter edit mode (or extend the own lease)
POST   /resources/:resourceId/flows/:flowId/edit-session/renew    # editor heartbeat, about every 15 s; never starts edit mode (409 once released or run out)
DELETE /resources/:resourceId/flows/:flowId/edit-session          # leave edit mode ("Stop editing"); the flow runs again at once
POST   /resources/:resourceId/flows/:flowId/edit-session/test     # { nodes, edges, targetNodeId? }: test the unsaved canvas
DELETE /resources/:resourceId/flows/:flowId/edit-session/test     # end the test
```

- **Pause**: while a lease lasts, the flow's saved version reacts to no event, and events in that time are dropped, not queued. The lease is stored on the `flow` row (`editLeaseUntil`, `editLease`, `editTestDraft`), so it holds across instances and restarts. It runs out `leaseMs` (90 s) after the last renewal, so a closed tab resumes the flow about a minute and a half later; a background tab whose timers the browser throttles to one a minute still renews in time. A lease that ran out is over, with its test: a renewal after that answers 409 `FLOW_NOT_IN_EDIT_MODE` and pauses nothing; the editor enters edit mode anew. Saving the canvas or `DELETE` ends it at once.
- **One editor**: entering, saving and testing while someone else holds the lease answer 409 `FLOW_EDITED_BY_OTHER` with the holder; there is no take-over. A flow nobody edits can be saved as before (scripts, API tokens). Testing without the lease answers 409 `FLOW_NOT_IN_EDIT_MODE`.
- **Test**: the trigger nodes of the posted canvas stand in for the paused flow's. The first matching event within 10 minutes, on any instance, claims the test and runs the canvas once through the normal engine, with real effects (devices, sessions, billing); later events are dropped. With `targetNodeId` only the nodes on the way from a trigger to that node run and the run stops before it ("Load input data"); 400 when the canvas cannot run or nothing leads to the target. Log entries of a test carry `testRunId`, keep payloads up to 500k characters and are broadcast to every instance; like all flow logs they are held in memory only.
- **Buttons of a test**: while a test waits, the buttons of its canvas are listed in place of the paused flow's, on the resource page and on Attractap readers, and pressing one runs the test (`FlowTriggerStore.findButtons` and `findButton` decide both). When the test is claimed and when its run ends, `ResourceFlowChangedEvent` makes the page and the readers fetch the list again. A test that runs out unclaimed raises no event: its buttons stay listed until the next refresh, and pressing one answers 404 `UNKNOWN_BUTTON_ID`.

### Across the Flows of a Resource

```
GET  /resources/:resourceId/flow/buttons                    # buttons of enabled flows nobody edits, plus those of a waiting test; data holds only the label
POST /resources/:resourceId/flow/buttons/:buttonId/press    # runs that button's flow; 404 UNKNOWN_BUTTON_ID for a disabled flow
GET  /resources/:resourceId/flow/node-schemas
```

### Shared Machine Flow Warnings

```
GET /resources/:resourceId/flow/shared-machine-warnings
```

Lists the session start, stop, takeover and project change triggers, of the resource's enabled flows and the enabled global flows, that lead to an external effect (device actions, plugin outputs) without an IF node that checks `activeSessions`. The resource settings page shows it in the "Resource type and behavior" section when the limit is raised above 1.

## Session Counts

Start, stop and takeover payloads carry `activeSessions: { before, after, limit }`, the published usage sessions around the event (supervisors do not count). On a machine with a limit above 1 these events run one at a time per machine, each from start through its flow to commit or abort; a waiter gets `MachineBusyError` after 30 s (the turn is a Valkey lock when `VALKEY_URL` is set, so it holds across API instances; a start or stop interrupted by a restart gets `SessionChangeInterruptedError`, 503; heartbeats and lock tokens carry `<instance name>|<boot id>`, where the instance name is `ATTRACCESS_INSTANCE_NAME` or else `<hostname>:<PORT>`, so a restarted instance cancels its own previous run's attempts and lock at once, and the attempts of an instance that stays down are swept by the others after about 30 s; with Valkey unreachable a booting instance waits 10 s, then cleans up as the only instance; concurrent instances need distinct instance names), so a slow start or stop flow (Wait, waiting for a device, an action without a time limit) blocks the machine. Outside a start, stop, takeover or project change flow, the billing-item node bills the session its payload names, after a project split the part that runs now, and never a session somebody else started later; without a named session it bills the newest one. The end-session node can end the triggering session, one user's session (`target: user`, `userId` template) or all sessions (`target: all`); inside a start or stop flow those other ends are picked when the node runs and run once that start or stop has finished, before the next one, and their audit entry records the user who caused the flow run (`triggeredByUserId`, from the run's `actorUserId` option, never from the payload; none for runs without a user such as those a device starts); they are dropped if it fails, unless a start flow ended its own new session.

## Node Types

`ResourceFlowNodeType` in `@attraccess/application-models` lists all types: `input.*` starts a flow, `processing.*` works on its data, `output.*` does something outside of it. Everything outside Attraccess (Companion PCs, plugs, controllers, devices with an HTTP or MQTT interface) is a device and is used through six nodes:

- `input.device.state-changed`, `input.device.event`, `input.device.health-changed` start a flow
- `processing.device.read-state` and `processing.device.wait` read or wait for a state or an event
- `output.device.control` does one action on one or several parts of a device

Types of the form `plugin.<plugin>.<node>` come from plugins.

## Request/Response Format

### Save Canvas Request

```json
{
  "nodes": [
    {
      "id": "node-1",
      "type": "input.resource.usage.started",
      "position": { "x": 100, "y": 100 },
      "data": {}
    },
    {
      "id": "node-2",
      "type": "output.device.control",
      "position": { "x": 300, "y": 100 },
      "data": { "provider": "companion", "deviceId": "7", "parts": ["main"], "action": "unlock" }
    }
  ],
  "edges": [
    {
      "id": "edge-1",
      "source": "node-1",
      "target": "node-2"
    }
  ]
}
```

### Response Format

```json
{
  "nodes": [
    {
      "id": "node-1",
      "type": "input.resource.usage.started",
      "position": { "x": 100, "y": 100 },
      "data": {},
      "createdAt": "2023-01-01T00:00:00Z",
      "updatedAt": "2023-01-01T00:00:00Z"
    }
  ],
  "edges": [
    {
      "id": "edge-1",
      "source": "node-1",
      "target": "node-2",
      "createdAt": "2023-01-01T00:00:00Z",
      "updatedAt": "2023-01-01T00:00:00Z"
    }
  ]
}
```

## Stopped Flows

An update that replaces node types converts every saved flow it can convert without changing what the flow does. It stops the others: the flow keeps its old nodes and edges in `flow.stopped`, its canvas is empty and nothing in it runs. Other flows that send to it fail with an error. The flow lists carry `stopped: { stoppedAt, problemCount } | null`.

Saving a canvas with `repairsStoppedFlow: true` ends the stop. Without it the API answers 409 with the code `FLOW_STOPPED` and saves nothing, so a script or an old browser tab cannot delete what the flow held. Every save with a node type the update replaced is refused with 400 and the code `FLOW_NODES_REPLACED`; a repair with an unknown node type with `FLOW_NODES_UNKNOWN`. `GET .../repair` returns the old canvas as JSON with secrets replaced by `[redacted]`, and each problem with its node, field and code. `POST .../validate` saves nothing: it answers with `canvas` (null when the text is not a flow) and all `problems`, for pasted JSON and for flow files.

A flow file is `{ "version": 2, "nodes": [{ "id", "type", "position", "data" }], "edges": [{ "id", "source", "sourceHandle", "target", "targetHandle" }] }`. A file with a lower version or none gets the problem `old_file_version`, and each node of a replaced type `old_node_type`.

## Global Flows

Global flows are named flows not tied to a resource. They use the same canvas, payloads and execution engine as resource flows.

### Endpoints

All `/flows` endpoints require `resources.update`.

- `GET /flows`, `POST /flows`, `GET|PATCH|DELETE /flows/:flowId` - CRUD of global flows (name, optional description, `enabled`, default `true`)
- `GET|PUT /flows/:flowId/canvas` - read and save the nodes and edges of a flow
- `GET /flows/node-schemas` - node schemas including plugin nodes; each carries `supportedFlowScopes: ('resource' | 'global')[]` (`supportedByResource` stays and applies to resource flows only)
- resolve/preview of dynamic node schemas, `GET /flows/:flowId/link-receivers` and `GET|PUT|DELETE /flows/:flowId/variables[/:scope/:key]` (scope `flow` or `global`; `resource` is a 400)
- `GET|DELETE /flows/:flowId/repair`, `POST /flows/validate` and `POST /flows/repair-prompt` - as for the flows of a resource
- logs, recording and live SSE under `/flows/logs[...]`, mirroring the resource endpoints; `/flows/:flowId/logs[...]` stay as the same routes narrowed to one flow, for clients written before flows shared a log

### Data Model

Resource flows and global flows are rows of the `flow` table (name, description, enabled, scope, `resourceId`). A `resource` flow has `resourceId` set, a `global` flow has it NULL (check constraint). Every row of `resource_flow_node` and `resource_flow_edge` belongs to a flow (`flowId NOT NULL`) and carries a copy of the flow's `resourceId`, which the stores always write. Tell the kinds apart by `flow.scope` or `resourceId`, never by `flowId`.

### Node Scopes

Every node declares `flowScopes` (`'resource'`, `'global'` or both). The resource-only core nodes are `input.button`, `input.resource.metering.start`, `input.resource.metering.collect`, `output.resource.metering.ready` and `output.resource.metering.report`; all other core nodes support both. Saving or importing a flow with an unsupported node fails validation and names the node. Plugin nodes default to resource-only until the plugin sets `flowScopes`. `resolveConfigSchema` receives `{ flowScope, resourceId, flowId, purpose? }`; `flowId` is set in both, `resourceId` is `null` in global flows. `supportedByAllResources` filters resource flows only.

### Execution Semantics

- A disabled flow never runs: no trigger matches, and no-activity and heartbeat evaluation skip it; its buttons are hidden and cannot be pressed. This holds for resource flows and global flows alike. Meter definitions are read from all flows of a resource, enabled or not; metering nodes of a disabled flow do not run. Its devices are no longer listened to on its behalf. Disabling during a run lets that run finish.
- Every trigger that concerns a resource reaches the matching nodes of all its enabled flows. Flows triggered by one event run concurrently and are settled together, so a lifecycle-fatal error wins over an ordinary one across all of them.
- A trigger in a global flow fires once per matching event for any resource of the right type. The new triggers `input.resource.health.changed`, `input.resource.maintenance.created`, `input.resource.maintenance.finished` and `input.resource.maintenance-request.created` exist in both flow types. Health fires only on a real status change.
- For usage start/stop/takeover and door events the matching trigger nodes of enabled global flows run in the **same run** as the resource's enabled flows: same transaction, same per-machine session-change turn, concurrent with them and awaited together. A failing global node (failure behavior `fail-flow`, or an error) therefore aborts and rolls back the start, stop or takeover, and a slow global flow delays it. All other triggers (health, maintenance, devices, variables, plugin, no activity) run as in resource flows.
- No activity checks every minute with each node's `minInactivityMinutes`. Every no-activity node keeps its own schedule per (node, resource), measured from the later of the last activity and its own last firing, so a 5-min and a 10-min node fire at 5, 10, 15… and 10, 20…; firing one node does not reset the others, and global and resource nodes do not affect each other.
- A global heartbeat node only watches resources that have beaten through it since startup; after a restart a resource that never beats again is not marked unhealthy. Global and resource heartbeat nodes are tracked separately. While someone edits the flow, a global node reports nothing but keeps the resources it watches; when the edit ends, each has its full timeout again. The run of a test canvas watches nothing. The API instance that holds the edit notices its end at once, others at their next minute check.
- `input.resource.maintenance-request.created` can be fired by any authenticated user, since any signed-in user can create a maintenance request.
- Variable changed: `global` scope fires on that global variable; `resource` scope fires when the key changes on any resource, which becomes the triggering resource. A flow that sets the variable it watches can loop, as in resource flows. The runs one change starts are independent: they start in lookup order, and a run that waits or fails holds up none of the others.
- `context.flows.trigger(...)` from plugins also matches the plugin's trigger nodes in enabled global flows with the same `matches` callback.

### Triggering Resource

For resource events the payload contains `resource: { id, name, type, metadata }`. Triggers that are not resource events (devices, global-scope variable change, plugin triggers) have no triggering resource: the payload has no `resource` key. Nodes that act on a resource (end session, billing additional items, activity track, operating/idle, health heartbeat/set, `resource`-scope variable get/set) fail as a normal node error when the run has no triggering resource or the resource has the wrong type.

### Shared Machine Warnings

The shared-machine warning covers the resource's enabled flows and the enabled global flows, each entry labelled with the flow's name and linking to `/resources/:resourceId/flows/:flowId` or `/devices/flows/:flowId`.

## Authentication

All endpoints require the `resources.update` permission.

## Database Schema

Resource flows and global flows share the tables:

- `flow` - one row per named flow; a resource flow is deleted with its resource (CASCADE)
- `resource_flow_node` - Stores individual flow nodes
- `resource_flow_edge` - Stores connections between nodes

Nodes and edges are deleted with their flow (CASCADE).

## Flow Variables and Links

**Variable scopes.** `flow` (owned by the flow of the node that reads or writes it), `resource` and `global` are separate namespaces: a key may exist in all three, a lookup never falls back to another scope, and templates name the scope (`{{variables.flow.x}}`). `resource_flow_variable` has a nullable `flowId` (ON DELETE CASCADE), a check constraint per scope on `resourceId`/`flowId` and one partial unique index per scope. A Variable Changed watch on a `flow` key only wakes the nodes of that flow; its `exclude-self` means "changed by this flow". The resource-level routes `resources/:id/flow-variables` stay for `resource` and `global` (scope `flow` is a 400).

**Links.** `link.in` ("Receive from flow", `name`) is an entry point, `link.out` ("Send to flow", `mode` fixed | byName, `targets`, `name`) continues the run at receivers in the same run and transaction, each with a copy of the payload, hop counter at most 16. A resource flow reaches receivers in its own resource's flows and in global flows; a global flow reaches other global flows and resource flows, fixed or by name (resource of the run). Receivers in a switched-off flow fail the run at the send node, none of the targets runs. A global receiver acts on the run's current resource. Saving checks the reach rules (400) and that the user can see the target resource (403); dangling targets are allowed and fail at run time.
