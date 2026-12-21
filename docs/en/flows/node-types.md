# Node Types

<!-- llms-description: Reference of all built-in flow nodes, grouped into input triggers, processing nodes and output actions. -->

This reference covers all built-in flow nodes. The editor groups them by purpose, such as Billing, Devices and Flow control, and shows nodes supported by the resource type. Usage, activity and billing nodes are for **machines**; door triggers are for **doors**. Plugins can add further nodes with their own settings. To read or control a device (plug, lock, sensor, PC, your own HTTP or MQTT device), use the six [device nodes](#device-nodes).

Nodes can be used in **resource flows**, in [global flows](flows/global-flows.md), or in both. Nodes marked **Resource flows only** are hidden in global flows, and a global flow that contains one cannot be saved or imported. All other nodes work in both. Nodes that act on a resource (for example **End Usage Session** or **Record activity**) need a triggering resource in a global flow; see [The triggering resource](flows/global-flows.md#the-triggering-resource).

Read [Payloads, Variables & Templates](flows/payloads-variables-templates.md) first for paths, typed values and examples. **Template** below means a Handlebars template evaluated against the current input. Other settings are literal unless stated otherwise. Object payloads also receive resource context, and templates can read stored variables.

Template-enabled fields also support `add`, `subtract`, `multiply` and `divide`. See [Arithmetic and Unit Conversion](flows/payloads-variables-templates.md#arithmetic-and-unit-conversion) for syntax and examples.

In the [node dialog](flows/flow-editor.md#configuring-nodes) rarely needed settings, such as **On failure**, identifiers and timeouts, are in the collapsed **Advanced** section; it opens by itself when one of them differs from its default. Settings that a value of the incoming data can replace (written below as "`<path>` can override it") are listed in the box **Values from incoming data**.

## Input Nodes (Triggers)

Triggers start a run and pass their event data through **Output**. They have no input: their dialog shows the settings and the output only, and there is no **Load input data**.

### Button

Type: `input.button` · Machines · Resource flows only

Adds a manual button to the resource detail page. **Label** is required, literal button text. The payload starts with resource context; it does not include the user who pressed the button.

Only the owner of an active usage session can press the button.

Example: connect a button labeled `Test relay` to [**Control device**](flows/device-nodes.md#control-device).

### Resource Usage Started

Type: `input.resource.usage.started` · Machines

Runs during a usage start. No settings. Payload contains the new usage session's root fields (`id`, `startTime`, `user`, `formSubmissions`, etc.) and [`activeSessions`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines). Use `{{user.username}}` for the session owner. A flow failure can prevent the start; choose **On failure** of the device nodes accordingly.

### Resource Usage Stopped

Type: `input.resource.usage.stopped` · Machines

Runs during a usage stop. No settings. Payload contains the outgoing session, submitted forms, stop fields such as `endTime` and `endNotes`, and [`activeSessions`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines). Example: switch off a relay or add a billing item before settlement. It does not run for a session that ends through a takeover; see [Resource Usage Takeover](flows/node-types.md#resource-usage-takeover). After a [project split](flows/node-types.md#resource-usage-project-switched-split) it runs once, for the last part only: `startTime` is that part's start, while `sessionStartTime` is the start of the whole session (`null` if it was never split). See [What a trigger provides](flows/payloads-variables-templates.md#what-a-trigger-provides).

### Resource Usage Takeover

Type: `input.resource.usage.takeover` · Machines

Runs when an active session is taken over. No settings. Payload contains the outgoing usage session plus `newUser`, `oldUser`, `takeOverTime` and `activeSessions` (always 1 to 1). Use `{{newUser.username}}` for the incoming owner. A takeover uses this trigger instead of the ordinary Usage Started trigger. The outgoing session ends here, and **Usage Stopped** does not run for it. Add billing items for the outgoing session (for example consumables you normally add on stop) with [**Add billing item**](flows/node-types.md#set-billing-items) in this flow; they are billed on the outgoing session. If stop charges should also apply to takeovers, add the same billing branch to both triggers. The takeover payload has no `endTime` or `endNotes` (use `takeOverTime`), and its `formSubmissions` are the new user's takeover form answers, not stop form answers, so a copied branch must read its values from there. Do not copy physical effects such as switching a relay off onto this trigger, because the machine stays in use by the new user.

### Resource Usage Project Switched (split)

Type: `input.resource.usage.project-switched` · Machines

The editor calls it **Project switched (split)**. Runs when the owner of a running session [splits it between projects](resources/usage-tracking.md#changing-the-project-of-a-running-session) with **Split from now**. No settings. The machine keeps running: **Usage Started**, **Usage Stopped** and **Usage Takeover** do not run, so a flow that must also react to a project change needs this trigger and **Resource Usage Project Reassigned**. Do not switch power off here.

The payload contains the part that ends (`id` is its ID) plus `previousUsageId` (the same), `newUsageId` (the continuation), `previousProjectId` and `newProjectId` (`null` without a project), `previousProject`, `newProject`, `switchTime`, `activeSessions` (the same before and after) and `formSubmissions` with the answers to the [project switch forms](forms/overview.md). [**Add billing item**](flows/node-types.md#set-billing-items) adds to the part that ends.

If this flow fails, the whole switch is refused and the session keeps running under the old project. [**End usage session**](flows/node-types.md#end-usage-session) with **The triggering session** is refused for the same reason (it would stop a machine that keeps running); **The session of a user** and **All sessions** end the chosen sessions after the switch, the switched one as its continuation.

### Resource Usage Project Reassigned

Type: `input.resource.usage.project-reassigned` · Machines

The editor calls it **Project changed (whole session)**. Runs when the owner of a running session [moves the whole session](resources/usage-tracking.md#changing-the-project-of-a-running-session) to another project. No settings. The usage record keeps running; nothing starts, stops or is billed. **Project switched (split)** does not run then. Do not switch power off here.

The payload contains the running session (as it was before the change) plus `usageId`, `previousProjectId` and `newProjectId` (`null` without a project), `previousProject`, `newProject`, `changeTime`, `activeSessions` (the same before and after) and `formSubmissions` with the answers to the [whole-session project change forms](forms/overview.md). [**Add billing item**](flows/node-types.md#set-billing-items) adds to the running session.

If this flow fails, the change is refused and the session keeps its project. [**End usage session**](flows/node-types.md#end-usage-session) with **The triggering session** is refused for the same reason; **The session of a user** and **All sessions** end the chosen sessions after the change.

### Door Unlocked

Type: `input.resource.door.unlocked` · Doors

Runs for a door-unlock action. No settings. Payload contains `event.timestamp`, `usage.start`, `usage.end`, `user.id`, `user.username` and `user.externalIdentifier`. Example: unlock the lock with [**Control device**](flows/device-nodes.md#control-device).

A door action waits for its flows. When a node set to **Fail flow** fails, or an **Error** node runs, the person who used the door sees the error in the web app, on the Attractap or on the plugin's reader. The action stays in the usage history. The same applies to **Door Locked** and **Door Unlatched**.

### Door Locked

Type: `input.resource.door.locked` · Doors

Runs for a door-lock action. No settings. Uses the same payload shape as **Door Unlocked**. Example: lock the lock with **Control device**.

### Door Unlatched

Type: `input.resource.door.unlatched` · Doors

Runs for a brief door-unlatch action. No settings. Uses the same payload shape as **Door Unlocked**. Example: send a pulse to an electric strike with **Control device**.

### Health Changed

Type: `input.resource.health.changed` · All resources · Resource and global flows

Runs when a resource's health status really changes; a report with the same status does not fire. It is not delayed by the resource's [health notification grace period](resources/creating-resources.md#health-notifications). No settings. Payload contains the resource context and `health: { identifier, status, previousStatus, reason }`. Example: in a global flow, notify a [web service you defined](devices/http-devices.md#a-device-with-a-web-interface) when any resource becomes unhealthy. For the state of a device, use [Device health changed](flows/device-nodes.md#device-health-changed).

| Field                   | Description                             |
| ----------------------- | --------------------------------------- |
| `health.identifier`     | Identifier of the health source         |
| `health.status`         | New status                              |
| `health.previousStatus` | Status before the change                |
| `health.reason`         | Reason reported with the change, if any |

### Maintenance Created

Type: `input.resource.maintenance.created` · All resources · Resource and global flows

Runs when a maintenance is created, either manually or from a maintenance schedule. No settings. Payload contains the resource context and `maintenance: { id, reason, startTime, endTime }`, where `endTime` is the expected end (or `null`).

### Maintenance Finished

Type: `input.resource.maintenance.finished` · All resources · Resource and global flows

Runs when a maintenance is completed (marked as done). A maintenance never ends by time: passing its start or its expected end does not run any trigger. No settings. Uses the same payload shape as **Maintenance Created**, with `endTime` set to the completion time.

### Maintenance Request Created

Type: `input.resource.maintenance-request.created` · All resources · Resource and global flows

Runs when a maintenance request is submitted for a resource. No settings. Payload contains the resource context and `maintenanceRequest: { id, reason, status, createdAt, createdByUser }`, where `createdByUser` is `{ id, username }` or `null`. Only user-visible fields are included.

> [!WARNING]
> Any signed-in user can create a maintenance request for a resource, so any authenticated user can fire this trigger. Do not connect it to actions you would not let any user cause.

### No Activity

Type: `input.resource.activity.no-activity` · Machines · Editor: **Inactivity timeout reached**

**Minimum inactivity (minutes)** (`minInactivityMinutes`) is a positive integer. Runs only while a finalized usage session is active. Checks happen once per minute, so this is not a precise timer. Payload starts with resource context only.

**Track Activity** resets the timer of every no-activity node on the machine. Each no-activity node keeps its own schedule per machine and fires again while the session stays inactive: with a 5-minute and a 10-minute node, the first fires at 5, 10, 15 … minutes and the second at 10, 20 … minutes. Firing one node does not reset the others, and nodes in [global flows](flows/global-flows.md) and in the resource's own flow do not affect each other. Earlier versions reset the machine's timer for all its no-activity nodes whenever any of them fired, so in this example the 10-minute node never fired. Activity timestamps are kept in memory and initialized again after a server restart. Example: connect to **End Usage Session** for automatic shutdown.

### Variable Changed

Type: `input.variable.changed`

| Setting                           | Description                                                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Watched variables** (`watches`) | One or more literal key/scope pairs (`flow`, `resource` or `global`)                                                   |
| **Trigger source** (`source`)     | `any` (default) or `exclude-self`, which skips changes originating from this resource (this flow, for a flow variable) |

Payload contains `change: { scope, key, previousValue, newValue, changedAt, sourceResourceId }` and the variables the node can see under `variables.flow` / `variables.resource` / `variables.global`. Creation counts as a change; identical writes and deletion do not trigger a run. Flow watches apply to this flow only, resource watches to this resource; global watches can react across resources.

Example: watch global `workshopOpen`, then copy it with **Get Variables** and branch with **If**. See [persistent variables](flows/payloads-variables-templates.md#persistent-flow-variables) for loop prevention and template access.

### Metering Start

Type: `input.resource.metering.start` · Machines · Resource flows only

Select a predefined **Meter**, or create one with a name. Prepares that meter before a tracked session starts or is taken over. **Timeout (seconds)** is 1–600, default **30**. The branch must reach **Metering Ready**. A priced meter that cannot initialize prevents the session from starting.

Payload contains `metering: { sessionId, meterId, operationId, resourceId, usageId, userId, kind, requestedAt }`, with `kind: "start"`. `userId` is the person of the session. Example: read a lifetime counter with [**Read device state**](flows/device-nodes.md#read-device-state), then submit its baseline. See [Meters](flows/energy-metering.md).

### Metering Collection

Type: `input.resource.metering.collect` · Machines · Resource flows only

| Setting                         | Range / default                                |
| ------------------------------- | ---------------------------------------------- |
| **Meter**                       | Select a predefined meter, or create one       |
| **Timeout (seconds)**           | 1–600 / **30**                                 |
| **Interim interval (minutes)**  | 0–1440 / **1**; `0` disables periodic readings |
| **Final attempts**              | 1–10 / **3**                                   |
| **Final retry delay (seconds)** | 0–120 / **5**                                  |

Runs for periodic readings, including while idle, and final readings at session end. Payload has the same metering fields as **Metering Start**, with `kind: "interim"`, `"final"` or `"boundary"` (a shared-meter reading at a session start or stop on a shared machine). While idle, `sessionId` and `usageId` are null. Connect the branch to **Report Meter** for the same meter. Periodic readings update lifetime and active-session totals; only session consumption is billed. See [Meters](flows/energy-metering.md) for freshness and pending charges.

## Processing Nodes

### Wait

Type: `processing.wait`

**Duration** is a positive integer; **Unit** is `seconds`, `minutes` or `hours`. Pauses this branch, then forwards the unchanged payload through **Output**. Settings are literal, not templates.

### If

Type: `processing.if`

| Setting                                     | Description                                                   |
| ------------------------------------------- | ------------------------------------------------------------- |
| **Value from the data** (`path`)            | Literal path into the input, such as `device.value`           |
| **Operator** (`comparisonOperator`)         | `=`, `!=`, `>`, `<`, `>=`, `<=`                               |
| **Comparison value**                        | Literal text, or a second path if the switch below is enabled |
| **Read the comparison value from the data** | Default **off**                                               |

Forwards unchanged payload through **True** (`output-true`) or **False** (`output-false`). Equality compares string representations; ordered comparisons convert both values to numbers. A missing path resolves to empty text; invalid numeric input becomes `NaN` and ordered comparisons are false. These fields do not render templates.

Example: path `device.value`, operator `>`, literal comparison `40`. A switch that is on has the value `true`: compare with `=` and `true`. To compare a stored variable, copy it into the payload with **Get Variables** first.

### Set Payload

Type: `processing.set-payload`

Configure **Entries**, each with a literal **Key (path)** and a **Value template**. Preserves existing fields and writes rendered **strings** at those paths, then forwards through **Output**.

Example: key `reading.temperature`, value `{{device.value}}`. All entries read the incoming payload, so dependent assignments need separate nodes. This node does not persist variables or parse JSON. See [Changing the Payload](flows/payloads-variables-templates.md#changing-the-payload).

### Set Variables

Type: `processing.variables.set`

Configure one or more **Variables**, each with a **Key template**, **Value template** and literal **Scope** (`flow`, `resource` or `global`). Parses rendered values as JSON when valid, otherwise stores text. Forwarded payload is unchanged; stored values are available to following nodes' templates.

Example: resource key `lastReading`, value `{{json device.value}}` saves a value of a device with its type preserved. Changes can trigger **Variable Changed**. Separate dependent writes into multiple nodes. See [Writing Typed Values](flows/payloads-variables-templates.md#writing-typed-values).

### Get Variables

Type: `processing.variables.get`

Configure one or more **Variables**, each with a **Key template**, literal **Scope** and literal **Name in the data**. Copies the stored value, with its original type, into that path. Preserves other fields and forwards through **Output**.

Example: resource key `targetTemperature` → `limits.temperature`. A missing variable yields an undefined field and a server warning; it does not stop the flow.

### Receive from flow

Type: `link.in`

An entry point for runs sent from another flow. It has no input and does not start a run on its own. **Name** (required, at most 100 characters) is what **Send to flow** nodes look for. Names do not have to be unique: a send node by name reaches every receiver with that name. **Output** emits the payload the sending node received.

### Send to flow

Type: `link.out`

Continues the run at one or more **Receive from flow** nodes. It has an input and no output; the lines on a canvas stay inside one flow, and links connect flows.

| Setting           | Description                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Targets**       | **Chosen receivers** (default): pick receivers yourself. **By name** (global flows only): all receivers with a name in the flows of the run's resource |
| **Receivers**     | Chosen receivers: the receivers, at least one. With several the run continues at each of them, like a node with several outgoing lines                 |
| **Receiver name** | By name: the name to look for, required                                                                                                                |

A resource flow can send to receivers in the flows of **its own resource** (including its own flow) and in **global flows**, but never to another resource's flows. A global flow can send to receivers in other global flows and in resource flows. Saving a target in another resource's flow is rejected, and so is a target the signed-in person cannot manage.

Each receiver gets its own copy of the payload and runs in the same run and transaction as the sender; its log entries name the flow they ran in. A receiver in a resource flow acts on that flow's resource; a receiver in a global flow acts on the resource this run is for. Receivers run side by side.

- **Switched-off target flow:** the run fails at the send node, like any failing node, and none of the targets runs.
- **Deleted receiver or flow:** deleting a receiver does not stop you from saving, so a send node can be left pointing at it. The run fails when it reaches that target. The editor warns about targets that no longer exist and about targets in switched-off flows.
- **By name without a match:** the run ends with a warning in the log and does not fail, so one global flow can serve resources that do not have the receiver. If a matching receiver is in a switched-off flow, the run fails. A run without a resource fails too.
- **Loops and fan-out:** a run path may pass at most 16 links in a row, and one run may start at most 256 receivers in all. One more fails the run.

Example: a global flow sends by name `Power off` when any machine's session ends; each machine that has a **Receive from flow** named `Power off` switches itself off in its own flow.

### Error

Type: `processing.error`

**Error message template** is required. Renders the message and throws a flow error. There is no output. Example: `Meter unavailable for {{resource.name}}` on an **If → False** branch.

## Device Nodes

Six nodes work with every [device](devices/overview.md). They have [a page of their own](flows/device-nodes.md), with all settings, outputs and the data they pass on.

| Node                                                                 | Type                           | What it does                                                                    |
| -------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------- |
| [Device state changed](flows/device-nodes.md#device-state-changed)   | `input.device.state-changed`   | Starts a flow when a value changes or crosses a limit                           |
| [Device event](flows/device-nodes.md#device-event)                   | `input.device.event`           | Starts a flow when something happens, such as a button press or an MQTT message |
| [Device health changed](flows/device-nodes.md#device-health-changed) | `input.device.health-changed`  | Starts a flow when a device becomes unreachable or reachable                    |
| [Read device state](flows/device-nodes.md#read-device-state)         | `processing.device.read-state` | Reads a value, for example an energy counter                                    |
| [Wait for device](flows/device-nodes.md#wait-for-device)             | `processing.device.wait`       | Waits for a value or an event                                                   |
| [Control device](flows/device-nodes.md#control-device)               | `output.device.control`        | Runs an action, such as "Turn on" or an HTTP request you defined                |

The former nodes for MQTT messages, HTTP requests and PCs no longer exist: the update to Attraccess 2.1 converted them. The nodes of the Matter, Shelly and WAGO plugins were removed and have to be built again with device nodes. See [Updating](installation/updating.md#flows-now-use-devices).

## Output Nodes (Actions)

Actions with an **Output** connection can continue into further nodes. Billing items, activity recording and metering completion nodes have no outgoing connection in the core catalog.

### Failure Behavior

**Read device state**, **Wait for device**, **Control device** and **End active session** have the setting **On failure** (`failureBehavior`). Nodes of plugins can offer it too:

| Choice                                    | Result                                                                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Fail flow** (`fail-flow`)               | Stops the flow with an error; can abort the start or end of a session or fail the door action. The default of device nodes |
| **Use failure output** (`failure-output`) | Continues at the failure output with `flowError: { kind, message }`                                                        |
| **Log and continue** (`log-and-continue`) | Logs the failure and continues at the normal output. The default of **End active session**                                 |

`flowError.kind` is `transport-dispatch`, `acknowledgement-timeout`, `controller-rejection` or `node-failure`. Use `{{flowError.message}}` after the failure output. Connecting the failure output alone does not turn it on; choose it in **On failure**. If it is chosen but not connected, the branch ends there. The editor warns under a node whose failure output is connected while **On failure** does not use it, and its **Use failure output** button switches the setting in one click.

A device node also sets its result with what is known about the failure, so a value from before never passes for a new one; see [When a node fails](flows/device-nodes.md#when-a-node-fails).

### Set Billing Items

Type: `output.resource.billing.calculation.set-additional-items` · Machines · Editor: **Add billing item**

Each node adds **one item**, not a list.

| Setting                      | Description                                                |
| ---------------------------- | ---------------------------------------------------------- |
| **Name**                     | Required literal text                                      |
| **Unit price** (`unitPrice`) | Integer billing amount; the editor displays it as currency |
| **Quantity**                 | Positive integer; root field `quantity` overrides it       |
| **Description**              | Optional literal text                                      |
| **External reference**       | Optional; see the special override rule below              |

Uses the usage ID in root `id` when supplied, otherwise the active session on this resource. Requires pending billing or a usage lifecycle operation; fails if no eligible session/transaction exists. Matching existing items have their quantities added. Output data is the item object, replacing the original payload; the catalog exposes no outgoing connection.

The external reference uses a root string `externalReference` override when present. If that field is present **and** a nonempty reference is configured on the node, the configured reference is rendered as a template instead. Without the payload field, the configured reference stays literal. Name, description and unit price do not render templates.

Example: use **Set Payload** to map a form answer to `quantity`, then add a consumable item during **Usage Stopped**. A takeover does not run **Usage Stopped**, so add the same node to the [**Usage Takeover**](flows/node-types.md#resource-usage-takeover) flow if taken-over sessions should be charged too; its items are billed on the outgoing session.

### End Usage Session

Type: `output.resource.usage.end-session` · Machines · Editor: **End active session**

**Notes** is an optional template. **On failure** follows the shared policy. **Which session** chooses what is ended:

- **The triggering session** (default, and what older nodes do): the session that started this run; a missing active session fails.
- **The session of a user**: the session of the user whose id is in **User id** (template, e.g. `{{user.id}}`). A user without a session fails.
- **All sessions**: every running session of the machine. Without sessions nothing happens.

Sessions that are already being ended are skipped. Each ended session runs its own [Usage Stopped](flows/node-types.md#resource-usage-stopped) flow, so only the last one reports `activeSessions.after` = 0. Inside a usage start or stop flow, **The session of a user** and **All sessions** pick the sessions when the node runs and end them right after that start or stop has finished, before the next start or stop on the machine; the session being started is never among them. If the start or stop fails, these ends are dropped; if the start flow ends its own new session with **The triggering session**, they still run (see [Active sessions on shared machines](flows/payloads-variables-templates.md#active-sessions-on-shared-machines)). Ends the session using its owner. The audit entry of each session it ends records the user who caused the flow run (**Triggering user ID**: who started, stopped or took over a session, or pressed the button; for sessions ended by a chain of flow ends, the user who started the chain). Flows started without a user (e.g. by a device or by inactivity) record none. Forwards unchanged payload on success. During a pending usage start/takeover, it can end that lifecycle's candidate session.

Example notes: `Automatically ended after inactivity on {{resource.name}}`. This action skips required end-form submissions and note notifications.

### Track Activity

Type: `output.resource.activity.track-activity` · Machines · Editor: **Record activity**

No settings. Records activity at server time and resets the **No Activity** timer. Leaves the payload unchanged; the catalog exposes no outgoing connection. Example: connect a [**Device state changed**](flows/device-nodes.md#device-state-changed) here that starts when the power of the machine changes. This does not assign machine operating state.

### Machine Operating State

Feed these actions from an observed signal interpreted by your flow. Sending a command or starting a usage session does not itself prove physical operation.

Repeated assignments of the same state do nothing. An operating interval stays open across session boundaries and restarts until a flow assigns idle. Changes record server time and the flow node/run. Server time earlier than the last accepted transition causes failure.

Accepted observations remain recorded if a later node fails. A failed usage start or takeover still aborts its session and billing changes. Pending usage changes interrupted by a server stop are canceled on restart; physical commands are not replayed.

### Record Operation Started

Type: `output.resource.activity.operating` · Machines

No settings. Assigns **operating**, starting an interval at server time if the machine was idle. Forwards unchanged payload through **Output**. Example: connect **Device state changed** on the power of the machine's plug, **Rises above limit** ([example](flows/device-nodes.md#is-the-machine-running)).

### Record Operation Stopped

Type: `output.resource.activity.idle` · Machines

No settings. Assigns **idle**, closing an open operating interval at server time. Forwards unchanged payload through **Output**. Example: connect a second **Device state changed** with **Falls below limit** for the same power.

### Health Heartbeat

Type: `output.resource.health.heartbeat` · Editor: **Send health heartbeat**

| Setting                                   | Description                                                       |
| ----------------------------------------- | ----------------------------------------------------------------- |
| **Identifier**                            | Optional literal subsystem label; empty uses the resource default |
| **Timeout (seconds)**                     | Positive integer                                                  |
| **Reason on timeout** (`unhealthyReason`) | Optional literal text; default `Heartbeat timed out`              |

Marks the subsystem healthy and records last-seen time. A once-per-minute check marks it unhealthy after the timeout. Timer state is held in memory and initialized again after restart. Forwards unchanged payload through **Output**. No settings render templates. Example: connect a [**Device event**](flows/device-nodes.md#device-event) for a status message that a controller sends regularly over MQTT.

### Set Health State

Type: `output.resource.health.set`

| Setting        | Description                                                       |
| -------------- | ----------------------------------------------------------------- |
| **Identifier** | Optional template; path `health.identifier` can override it       |
| **Status**     | Literal `healthy` or `unhealthy`; `health.status` can override it |
| **Reason**     | Optional template; `health.reason` can override it                |

Overrides must be nonempty strings; an invalid status fails. Identifiers starting with `plugin:` belong to plugins: a report for one is ignored and logged. An identifier `device:<provider>:<device>`, as [simple mode](flows/simple-mode.md) sets it for a device's health, is shown in the editor with the name of the device. For healthy reports the reason is cleared. Forwards unchanged payload through **Output**. Example: **Set Payload** with key `health.status`, value `unhealthy`, and key `health.reason`, value `{{device.deviceName}} is {{device.health}}`, then connect here.

### Metering Ready

Type: `output.resource.metering.ready` · Machines · Resource flows only

| Setting            | Description                                                |
| ------------------ | ---------------------------------------------------------- |
| **Meter**          | Select the meter matching the start request                |
| **Baseline value** | Optional template for a cumulative counter's current total |
| **Source**         | Optional template naming the physical meter                |

Completes a **Metering Start** operation. Fails outside a start branch. Leave the baseline empty after resetting the source to zero; a configured baseline that renders empty fails. The catalog exposes no outgoing connection.

Example after [**Read device state**](flows/device-nodes.md#read-device-state) of an energy counter: baseline `{{device.value}}`. No unit is required. See [Meters](flows/energy-metering.md).

### Report Meter

Type: `output.resource.metering.report` · Resource flows only

| Setting         | Description                                                       |
| --------------- | ----------------------------------------------------------------- |
| **Meter**       | Select a predefined meter, or create one with a name              |
| **Mode**        | **total** for a cumulative counter; **increment** for an increase |
| **Value**       | Required non-negative numeric value or template                   |
| **Observed at** | Optional ISO timestamp template; defaults to reporting time       |
| **Source**      | Optional template naming the meter                                |
| **Usage ID**    | Optional template rendering the usage ID the reading belongs to   |

Reports values in collection branches and ordinary flows, including outside sessions. A reply in a collection branch must match the requested meter. No unit is required. The first unsolicited cumulative reading establishes a baseline; subsequent increases update lifetime consumption. Increments directly increase consumption. During an active session, accepted increases also update that session's total. A configured observed-at template that renders empty fails; final readings must be fresh. The catalog exposes no outgoing connection.

A reading pushed outside a metering run to a meter set to **Measured per session** must name the usage it belongs to: in a session lifecycle flow (start, stop, takeover, project change) the lifecycle's usage is used (in a **Project switched (split)** flow, the continuation), otherwise set **Usage ID** to a template that renders a usage ID, such as `{{ id }}` in a flow started by **Usage started** or **Usage stopped**, or `{{ metering.usageId }}` in a metering flow. A **Usage ID** that names a different usage than the lifecycle the flow runs in is rejected. With more than one running session, a reading that names no usage is rejected with a flow error and never guessed. Readings of a **Shared and split** meter belong to the meter and need no usage ID. See [Meters on shared machines](flows/energy-metering.md#meters-on-shared-machines).

Example after **Read device state** of a counter: mode **total**, value `{{device.value}}`. See [Meters](flows/energy-metering.md) for baselines and retries.

## See Also

- [Payloads, Variables & Templates](flows/payloads-variables-templates.md) — Data paths and worked examples
- [Flow Editor](flows/flow-editor.md) — Place and connect nodes
- [Device Nodes](flows/device-nodes.md) — Read and control devices
- [Devices](devices/overview.md) — Plugs, locks, sensors, PCs and your own HTTP and MQTT devices
- [Meters](flows/energy-metering.md) — Record and bill arbitrary consumption
- [Billing](billing/overview.md) — Billing system details
