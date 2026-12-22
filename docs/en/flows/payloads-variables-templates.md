# Payloads, Variables & Templates

<!-- llms-description: Explains flow payloads, trigger data, templates, arithmetic and unit conversion, and persistent flow variables. -->

Each flow node receives data from the previous node and produces data for the next one. This data is called the **payload**. Templates read that payload to build messages or other settings. **Flow variables** store values that must survive a flow run.

## Three Different Kinds of Data

| Data               | Lifetime                                        | How to use it                                                             |
| ------------------ | ----------------------------------------------- | ------------------------------------------------------------------------- |
| **Node settings**  | Saved with the flow                             | Configure a node, such as its device or wait duration                     |
| **Payload**        | Passed along the current branch                 | Read a path such as `device.value`; change it with **Set Payload**        |
| **Flow variables** | Stored in the database across runs and restarts | Write with **Set Variables**; read in templates or with **Get Variables** |

A payload is usually a JSON object. A path names the place of a value in it: `resource.name` is the name of the resource, `device.value` the value that a device node read.

## What a Trigger Provides

The starting data depends on the trigger. For object payloads, Attraccess adds `resource.id`, `resource.name`, `resource.type` and `resource.metadata`. Metadata contains the resource's configured custom data and can be `null`.

| Trigger                                           | Useful payload paths                                                                                                                                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Button**, **No Activity**                       | Resource context only; no user or message data                                                                                                                                                                                 |
| **Usage Started / Stopped**                       | Usage fields at the root: `id`, `startTime`, `endTime`, `startNotes`, `endNotes`, `user.id`, `user.username`, `user.firstName`, `user.lastName`, `user.displayName`, `formSubmissions`, `activeSessions`                       |
| **Project switched (split)**                      | Fields of the part that ends (`id`), plus `previousUsageId`, `newUsageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `switchTime`, `formSubmissions`, `activeSessions`                             |
| **Project changed (whole session)**               | Fields of the running session (`id`), plus `usageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `changeTime`, `formSubmissions`, `activeSessions`                                                  |
| **Usage Takeover**                                | Outgoing usage fields (`id` is the outgoing session), plus `newUser`, `oldUser`, `takeOverTime` and `activeSessions`                                                                                                           |
| **Door Unlocked / Locked / Unlatched**            | `event.timestamp`, `usage.start`, `usage.end`, `user.id`, `user.username`, `user.firstName`, `user.lastName`, `user.displayName`, `user.externalIdentifier`                                                                    |
| **Device state changed / event / health changed** | One object under the name of the result, `device` by default: `device.deviceName`, `device.value`, `device.unit`, `device.data`, `device.health` …; see [What the nodes pass on](flows/device-nodes.md#what-the-nodes-pass-on) |
| **Variable Changed**                              | `change.scope`, `change.key`, `change.previousValue`, `change.newValue`, `change.changedAt`, `change.sourceResourceId`; watched values under `variables.flow` / `variables.resource` / `variables.global`                      |
| **Metering Start / Collection**                   | `metering.sessionId`, `metering.operationId`, `metering.resourceId`, `metering.usageId`, `metering.userId`, `metering.kind`, `metering.requestedAt`                                                                            |

Wherever a payload or template context carries a user (`user`, `supervisorUser`, the `owner` of a project, the `newUser` and `oldUser` of a takeover, and the `createdByUser` of a maintenance request), the user has exactly `id`, `username`, `firstName`, `lastName` (both may be empty) and `displayName`: "First Last", or the username when no name is set. Door events add `externalIdentifier` for the door system. Use `{{user.displayName}}` in messages meant for people; `username` stays the stable identifier.

Flow payloads carry no e-mail addresses and no billing data: no credit balance, no billing factor and no bill of the session. Flows pass their data on to web services, MQTT and plugins, so this data stays in Attraccess.

After a [project split](resources/usage-tracking.md#split-from-now), **Usage Stopped** describes only the last part of the session: `id` and `startTime`, and so a duration worked out from `startTime` and `endTime`, are those of that part, and `previousUsageId` names the part before it. `sessionStartTime` holds the start of the whole session; it is `null` on a session that was never split. For a message about the whole session, take the start from `{{#if sessionStartTime}}{{sessionStartTime}}{{else}}{{startTime}}{{/if}}` and the end from `endTime`.

Usage form answers are addressed by form ID and field ID, for example `formSubmissions.12.answers.34.value`. Only submitted forms are present. Notes, end times and optional user fields may be empty or absent. Usage and door triggers have different shapes; inspect the actual run before choosing paths.

The examples on this page use an [MQTT device](devices/mqtt-devices.md) named "Laser status" with the event "Status" for the MQTT topic `workshop/laser/status`. When the message `{"temperature":42,"running":true}` arrives, **Device event** passes on:

```json
{
  "device": {
    "provider": "mqtt",
    "deviceId": "7",
    "deviceName": "Laser status",
    "part": "main",
    "event": "status",
    "data": {
      "topic": "workshop/laser/status",
      "payload": {
        "temperature": 42,
        "running": true
      }
    },
    "observedAt": "2026-12-12T14:00:00.000Z"
  },
  "resource": {
    "id": 7,
    "name": "Laser cutter",
    "type": "machine",
    "metadata": {
      "location": "Hall 2"
    }
  }
}
```

(shortened). The content of an MQTT message is parsed as JSON when possible, including numbers, booleans and arrays. Otherwise `payload` is the raw text, such as `ON`.

For a single value such as a temperature, a **state** of the device is easier than an event: then the value is simply `device.value`.

### Active Sessions on Shared Machines

Usage Started, Stopped and Takeover add `activeSessions` to the payload. **Project switched (split)** and **Project changed (whole session)** add it too, with equal `before` and `after`, because no session starts or ends for the machine. It counts the published usage sessions of the machine (supervisors do not count):

| Path                    | Meaning                                                          |
| ----------------------- | ---------------------------------------------------------------- |
| `activeSessions.before` | Sessions before this start, stop or takeover                     |
| `activeSessions.after`  | Sessions after it. A stop has `before - 1`; a takeover is 1 to 1 |
| `activeSessions.limit`  | The machine's **Max parallel sessions**                          |

Use an [If](flows/node-types.md#if) node on `activeSessions.before` = `0` to detect the first start, and on `activeSessions.after` = `0` to detect the last stop. If a start flow ends its own new session, the stop that follows reports `after` as the number of sessions that were already running (0 for the first one).

On a machine with a limit above 1, starts, stops, takeovers and [project changes](resources/usage-tracking.md#changing-the-project-of-a-running-session) run one at a time, each from start through its flows to the end, so two simultaneous stops give exactly one `after` = 0. A start or stop holds the machine until its whole flow has finished. Someone who has to wait longer than 30 seconds gets the **Machine is busy** error and can try again. This also holds with several API instances: when `VALKEY_URL` is set, the turn per machine is a lock in Valkey (renewed while the change runs, released when it ends, and expiring about 15 seconds after an instance crashes), so the 30 seconds count across instances. Without Valkey only one API instance may run. If Valkey cannot be reached, each instance queues only its own changes, and a booting instance waits up to 10 seconds for Valkey, then cancels unfinished starts and stops as if it were the only instance. Instances running at the same time need different instance names. The instance name is `ATTRACCESS_INSTANCE_NAME`, or host name and port when it is not set. When containers get a new host name each time they are recreated, give each instance a fixed `ATTRACCESS_INSTANCE_NAME`, so a recreated instance cancels its own unfinished starts and stops at once instead of after about 30 seconds. Never give two running instances the same instance name. A start or stop cut off by a server restart is cancelled and was not recorded: a waiting browser gets **Start or stop interrupted**, and its flows may already have run, so check the machine before trying again. An instance that restarts (same instance name) cancels its own unfinished starts and stops right away, so a retry works at once. With Valkey, a booting instance leaves the unfinished starts and stops of other running instances alone; without Valkey, a newly started instance cancels whatever the old one was still doing. If one of several instances crashes and does not come back, the others cancel its unfinished start or stop after about 30 seconds; until then starting or stopping that session again reports **Machine is busy**. Browsers wait for the answer without a shorter timeout; a reader waits up to 60 seconds, stays signed in while its start or stop waits, and shows its generic error ("Something went wrong") for a busy machine or an interrupted start or stop. A failed start or stop does not change the next count. With a limit of 1 nothing changes: a second start is refused immediately.

Keep start and stop flows short: a [Wait](flows/node-types.md#wait) node, a [Wait for device](flows/device-nodes.md#wait-for-device) node or a device that answers slowly makes everyone else on the machine wait, and after 30 seconds they get the **Machine is busy** error.

An [End Usage Session](flows/node-types.md#end-usage-session) node set to **The session of a user** or **All sessions** inside a start or stop flow picks the sessions when it runs and ends them right after that start or stop has finished, before the next start or stop on the machine. The session being started is never among them. If the start or stop fails, these ends are dropped; if a start flow ends its own new session (End Usage Session with **The triggering session**), they still run. In a [project change flow](flows/node-types.md#resource-usage-project-switched-split), they likewise run after the change, and are dropped if it fails.

#### Example: power on at the first start, off at the last stop

1. **Usage Started** → **If** `activeSessions.before` `=` `0` → (true) **Control device**: turn the plug on.
2. **Usage Stopped** → **If** `activeSessions.after` `=` `0` → (true) **Control device**: turn the plug off.

Without the If nodes the machine would be switched on again at every start and switched off while others are still working. When an admin raises the limit above 1, the resource settings list the flows that act on starts, stops or takeovers without such a check, in the **Resource type and behavior** section.

## Paths and Templates

A **path** selects a value. A **template** produces text. Use the form expected by the setting:

| Setting                                     | Example                                            | Meaning                               |
| ------------------------------------------- | -------------------------------------------------- | ------------------------------------- |
| **If → Value from the data**                | `device.data.payload.temperature`                  | Read the temperature directly         |
| **Set Payload → Key**                       | `reading.temperature`                              | Write a nested field                  |
| **Get Variables → Name in the data**        | `limits.temperature`                               | Copy the stored value into this field |
| **Control device → an input of the action** | `Temperature: {{device.data.payload.temperature}}` | Render text using the current data    |

Do not put `{{ }}` around an **If** path. Its comparison value is either literal text or another payload path, depending on **Read the comparison value from the data**. It is not a template.

### Template Syntax

Template-enabled settings use [Handlebars expressions](https://handlebarsjs.com/guide/expressions.html).

| Template                              | Result with the example above       |
| ------------------------------------- | ----------------------------------- |
| `{{resource.name}}`                   | `Laser cutter`                      |
| `{{device.data.payload.temperature}}` | `42`                                |
| `{{resource.metadata.location}}`      | `Hall 2`                            |
| `{{device.data.payload.missing}}`     | Empty text                          |
| `{{json device.data.payload}}`        | `{"temperature":42,"running":true}` |

Nested values use dots. Keys containing dots or spaces use brackets: a variable whose key is `machine.mode` is read with `{{variables.resource.[machine.mode]}}`, and a device field named `outdoor temp` with `{{device.data.payload.[outdoor temp]}}`. A numeric form-answer path can be written as `{{formSubmissions.[12].answers.[34].value}}`.

Handlebars supports [built-in helpers](https://handlebarsjs.com/guide/builtin-helpers.html), for example:

```handlebars
{{#if device.data.payload.running}}RUNNING{{else}}STOPPED{{/if}}
```

Use **If** nodes for flow comparisons and branching. Templates render text; they do not evaluate JavaScript expressions such as `{{device.value > 40}}`.

### Inserting Values

You do not have to type templates. A setting that accepts them has **{ } Insert value** in the node dialog. It lists:

- the data reaching the step, taken from the [latest test](flows/flow-editor.md#testing-a-flow) or from **Load input data**,
- the triggering resource (`resource.*`),
- the flow, resource and global variables.

Pick a value and the editor inserts the matching template, such as `{{resource.name}}`, at the cursor. Keys with spaces or dots get brackets. You can also drag a value from the **Input** column of the dialog into the field. Settings that are not text, such as numbers or on/off switches, have a switch between a fixed value and a template.

### Escaping and JSON

`{{value}}` HTML-escapes characters such as `&` and quotes. `{{{value}}}` emits raw text. For JSON messages and HTTP bodies, use Attraccess's **`json` helper**, which serializes a value and emits it without HTML escaping:

```handlebars
{ "resourceId":
{{json resource.id}}, "resourceName":
{{json resource.name}}, "reading":
{{json device.data.payload}}
}
```

Do not add quotes around `{{json resource.name}}`: the helper already supplies JSON string quotes. It handles objects, arrays, numbers, booleans and `null`. Ensure referenced values exist; missing fields can leave the rendered JSON invalid. Triple braces alone do not escape text for JSON or encode a value for a URL.

Put a space or newline between a template's closing `}}` and a JSON object's closing `}`. Writing them together as `}}}` can cause a Handlebars parse error.

## Arithmetic and Unit Conversion

Template-enabled fields support four arithmetic helpers. Each takes exactly two operands, in left-to-right order:

| Helper     | Example            | Result |
| ---------- | ------------------ | ------ |
| `add`      | `{{add 2 3}}`      | `5`    |
| `subtract` | `{{subtract 2 3}}` | `-1`   |
| `multiply` | `{{multiply 2 3}}` | `6`    |
| `divide`   | `{{divide 3 2}}`   | `1.5`  |

Operands can be literal numbers, payload paths or stored-variable paths, such as `{{divide device.value variables.resource.scale}}`. Numbers and numeric strings such as `"1500"` are accepted. Use a decimal point, not a decimal comma. These helpers are available wherever a node setting supports templates; **If** paths and literal settings still do not evaluate templates.

### Example: Convert Wh to kWh

Suppose **Read device state** read a counter that gives `1500` in watt hours. In **Set Payload**, configure:

| Key                  | Value template                 |
| -------------------- | ------------------------------ |
| `reading.energy_kwh` | `{{divide device.value 1000}}` |
| `reading.unit`       | `kWh`                          |

The result has `reading.energy_kwh: "1.5"` and `reading.unit: "kWh"`. **Set Payload** still writes text. Use **Set Variables** with the same value template to store the result as a JSON number, then **Get Variables** if you need that number in the payload.

To send the result directly as a JSON number in the message or body of an action, use:

```handlebars
{ "energy_kwh": {{json (divide device.value 1000)}} }
```

This produces `{ "energy_kwh": 1.5 }`.

For consumption billing, select or create **Energy (kWh)** in **Report Meter**, choose **total**, and use **Value** `{{divide device.value 1000}}`. Meters do not store or convert units: choose names and rates that match the reported values. To keep the original values, report `{{device.value}}` to a meter named **Energy (Wh)** and price each reported value accordingly. See [Meters](flows/energy-metering.md) for cumulative readings, increments and session tracking.

### Combining Operations

Use parentheses for nested helpers. For example, convert Celsius to Fahrenheit with:

```handlebars
{{add (divide (multiply device.value 9) 5) 32}}
```

For the value `20`, the result is `68`. Parentheses pass the inner numeric result to the outer helper; they do not evaluate arbitrary JavaScript. `{{device.value / 1000}}` is not valid arithmetic syntax, and `{{device.value}} / 1000` only produces text such as `1500 / 1000`.

### Invalid Values and Precision

Missing values, empty text, booleans, `null`, objects, arrays and nonnumeric strings cause a node error. Division by zero and non-finite results such as overflow also cause an error instead of rendering a misleading value. The node's normal failure behavior applies; **Set Payload** stops the flow on such an error.

Arithmetic uses JavaScript floating-point numbers. Decimal calculations can show rounding artifacts, such as `{{add 0.1 0.2}}` producing `0.30000000000000004`. When possible, pass the original decimal value or numeric string directly to **Report Meter** and configure its rate for those values. Meter tracking and billing use exact arithmetic with nine decimal places.

### Exact Scaling and Value Mappings

Use `{{scaleDecimal device.data.payload.count "1/1000"}}` to scale decimal values without floating-point intermediates. The factor can be a decimal or a fraction, such as `"5/18"`. The result is text, rounded to nine decimal places, with half values rounded away from zero. Set `precision=2` for two decimal places (supported range: 0–18), or `min=0` to reject negative input before rounding.

Use `{{mapValue device.data.payload.kind '{"box":"12","bag":"3"}'}}` to look up a value in a JSON object. Keys are trimmed; `foldCase=true` tries the exact key first, then its lowercase form. Missing mappings cause a node error. For example, `{{scaleDecimal device.data.payload.count (mapValue device.data.payload.kind '{"box":"12","bag":"3"}')}}` converts counts of boxes or bags to individual pieces.

`{{render "{{#if ready}}{{count}}{{else}}0{{/if}}"}}` evaluates a template string against the current payload. It lets an existing complete template become an operand inside another helper. These helpers work in all template-enabled node settings and contain no built-in unit definitions.

## Changing the Payload

**Set Payload** preserves existing fields and writes each configured **Key → Value** entry. Keys are literal paths; values are templates. With the example above:

| Key                   | Value                                                     |
| --------------------- | --------------------------------------------------------- |
| `reading.temperature` | `{{device.data.payload.temperature}}`                     |
| `command`             | `{{#if device.data.payload.running}}ON{{else}}OFF{{/if}}` |

This adds `reading.temperature` as the **string** `"42"` and `command` as `"ON"`. Even `true`, `42` or `{{json device.data.payload}}` becomes text in **Set Payload**, not a boolean, number or object.

All entries in one **Set Payload** node read the same incoming payload. An entry cannot read a value created by an earlier entry in that node. Use a second node when a template depends on the first node's result.

### What Nodes Add and Replace

| Node                                  | Downstream payload                                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| [Device nodes](flows/device-nodes.md) | Incoming fields, plus the result under the **Name of the result**. An older object with the same name is replaced completely |
| A device node after a failure         | The same, plus `flowError`; see [When a node fails](flows/device-nodes.md#when-a-node-fails)                                 |
| **Add billing item**                  | Only the item: `name`, `description`, `externalReference`, `unitPrice`, `quantity`                                           |
| All other nodes                       | Incoming fields, with the changes the node is for                                                                            |

Two device nodes with the same name of the result overwrite each other. Give them different names, such as `meter` and `door`, when a later node needs both.

When an output connects to several nodes, its branches run concurrently. Connecting those branches to the same node runs that node once per incoming edge; it does not merge their payloads or wait to combine them. Avoid relying on ordering between branches.

## Persistent Flow Variables

Open **Variables** in the flow editor to inspect, create, edit or delete stored values. The dialog lets you choose Text, Number, Boolean, Object, Array or Null.

| Scope        | Visibility                                         | Template                                   |
| ------------ | -------------------------------------------------- | ------------------------------------------ |
| **Flow**     | Only the nodes of the flow the variable belongs to | `{{variables.flow.step}}`                  |
| **Resource** | All flows of the same resource                     | `{{variables.resource.targetTemperature}}` |
| **Global**   | Flows across all resources                         | `{{variables.global.workshopOpen}}`        |

The three scopes are separate. A key named `mode` can exist as a flow, a resource and a global variable at once, and each is read only with its own scope: a lookup never falls back to another scope. Keys are literal names, so storing `machine.mode` does not create a nested object.

A **Flow** variable belongs to the flow of the node that reads or writes it. Two flows of one resource that write the key `step` with the **Flow** scope each keep their own value, and a flow variable is deleted together with its flow. Use the **Resource** scope to share a value between the flows of a resource, for example when the flows are pages of one larger automation. After a [link](flows/node-types.md#send-to-flow) into another flow, the nodes of that flow see their own flow's variables.

Open **Variables** in a resource flow to see the global variables, the resource's variables and those of this flow. In a [global flow](flows/global-flows.md) the dialog offers **Flow** and **Global**; a global flow has no **Resource** variables of its own, but its nodes can still read and write the resource scope of the triggering resource.

For object payloads, templates can read stored variables without a **Get Variables** node. These values are loaded around each node execution. They are additional template context and are not normally fields in the payload shown in logs. **If** reads only the payload, so use **Get Variables** to copy a variable into the payload before comparing it.

### Writing Typed Values

**Set Variables** renders both the key and the value, then tries to parse the value as JSON. If parsing fails, it stores the rendered text.

| Value template                 | Stored value                                            |
| ------------------------------ | ------------------------------------------------------- |
| `42`                           | Number `42`                                             |
| `true`                         | Boolean `true`                                          |
| `null`                         | Null                                                    |
| `{"limit":40}`                 | Object                                                  |
| `["ready","busy"]`             | Array                                                   |
| `ready`                        | Text `ready`                                            |
| `"42"`                         | Text `42`                                               |
| `{{json device.data.payload}}` | The message of the example with its JSON type preserved |

Use `{{json someTextField}}` to preserve arbitrary text as a JSON string. Values within one **Set Variables** node render against its incoming context; use separate nodes if a later assignment must read an updated stored variable. Writes replace the stored value, and concurrent runs can overwrite each other's updates; this is not an atomic counter operation.

### Reading and Reacting to Changes

**Get Variables** copies a stored value, preserving its type, into a configured payload path. A missing key produces an undefined value and a warning in the server log; it does not fail the node. Check or initialize required values before using them.

**Variable Changed** starts a new run when a watched value is created or changes. Writing the same value again does not trigger it; deleting a variable does not trigger it. **Trigger source** decides which writes count. **Any change (including this flow and resource)** also counts writes made by this flow and its resource. **Skip changes made by this flow or resource** (`exclude-self`) skips writes originating from the trigger's resource, not just from the same node. A watch on a **Flow** variable only fires for nodes of that flow, and `exclude-self` then skips writes made by that same flow. Avoid a cycle that repeatedly changes the watched value.

## Example: Compare a Reading with a Stored Limit

1. In **Variables**, create a resource variable `targetTemperature` of type **Number**, value `40`.
2. Add **Device event** with the device "Laser status" and its event "Status".
3. Connect **Get Variables**: scope **Resource**, key `targetTemperature`, payload path `limits.temperature`.
4. Connect **If**: **Value from the data** `device.data.payload.temperature`, operator `>`, enable **Read the comparison value from the data**, comparison value `limits.temperature`.
5. Connect **True** to **Control device** with an action that has a text input, for example a [web service](devices/http-devices.md#actions) or an [MQTT message](devices/mqtt-devices.md#actions) you defined. Choose **Use a value from the flow** for the text and enter `Laser at {{device.data.payload.temperature}} °C, limit {{limits.temperature}} °C`.

With the example reading of `42`, the True branch sends `Laser at 42 °C, limit 40 °C`. **If** uses numeric conversion for `>`, `<`, `>=` and `<=`; equality and inequality compare string representations.

With a fixed limit you need none of this: make the temperature a state of the device and let [**Device state changed**](flows/device-nodes.md#device-state-changed) start the flow with **Rises above limit**.

## Inspecting and Troubleshooting a Run

Logs are recorded automatically while the flow editor is open and in use, so trigger the flow and open **Flow logs**. Inspect the node entries' `input` and `output` data to find the exact paths and see where fields change. If you do not use the editor for 30 minutes, your page stops keeping logging on; move the mouse or press a key to resume. See [Execution Logs](flows/flow-editor.md#execution-logs) for details. Logs remain in the page until you leave or reload. Before that, **Download** saves them as NDJSON or plain text, for example for a bug report. The file can contain personal data from the payloads.

| Symptom                                       | Check                                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A template renders empty                      | Field exists in this node's input; correct trigger shape and variable scope                                 |
| A JSON message is invalid                     | Use `json`, avoid extra quotes around it, and ensure each referenced value exists                           |
| An object becomes `[object Object]`           | Serialize it with `{{json device.data.payload}}`                                                            |
| **If** always takes the wrong branch          | Use paths without braces; check the comparison-path switch and numeric values                               |
| A value of an earlier device node is gone     | A later node has the same **Name of the result**. Give each its own name                                    |
| `{{device.value}}` is empty                   | The value is not available: look at `device.available` and `device.reason`. `false` and `0` are real values |
| A field appears as `"true"` instead of `true` | **Set Payload** writes strings; use **Set Variables** and **Get Variables** for typed values                |
| A failure connection never runs               | Set **On failure** to **Use failure output**; see [failure behavior](flows/node-types.md#failure-behavior)  |

## See Also

- [Device Nodes](flows/device-nodes.md) — The exact data of every device node
- [Node Types](flows/node-types.md) — Settings, template support and payload behavior for every core node
- [Flow Editor](flows/flow-editor.md) — Build and connect your flow
- [Meters](flows/energy-metering.md) — Reading and reporting meter values
