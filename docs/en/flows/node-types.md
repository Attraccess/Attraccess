# Node Types

<!-- llms-description: Reference of all built-in flow nodes by group: sessions, activity, maintenance, billing, meters, doors, health, devices and flow control. -->

Every node of the flow editor, in the groups of the **Node catalog**. The catalog only shows nodes that fit: session nodes for machines, door nodes for doors. [Plugins](plugins/overview.md) can add groups of their own.

There are three kinds:

```mermaid
flowchart LR
  accTitle: Triggers start a flow, processing nodes check or change data, actions do something
  A["<b>Trigger</b><br/>starts the flow"] --> B["<b>Processing</b><br/>checks, waits, changes data"] --> C["<b>Action</b><br/>does something"]
```

The text under **Data** names what a trigger passes on. How to use it is in [Payloads, Variables & Templates](flows/payloads-variables-templates.md). Every node also passes on the data that came in, unless it says otherwise. Settings marked **{ }** can contain values from the flow.

## Usage Sessions

For machines only.

### Usage started

Starts when a session begins. The person waits until the flow is done. If it fails, the session does not start.

**Data:** the new session: `id`, `startTime`, `startNotes`, `user`, `formSubmissions`, [`activeSessions`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines).

### Usage stopped

Starts when a session ends, for example to switch off the power or to add a billing item. If it fails, the session does not end; if a device is the cause, there is a [way out](resources/usage-tracking.md#if-a-session-cannot-be-ended). It does **not** start when somebody [takes the session over](#resource-usage-takeover).

**Data:** the session with `endTime` and `endNotes`, `formSubmissions`, `activeSessions`. After a [project split](#resource-usage-project-switched-split), `startTime` is the start of the last part and `sessionStartTime` the start of the whole session.

### Usage taken over :id=resource-usage-takeover

Starts when somebody takes over a running session. **Usage started** and **Usage stopped** do not run then.

- Leave the power on: the machine stays in use.
- Do you add billing items at the end of a session? Add the same node here. The items go to the person who hands over.

**Data:** the session that ends, plus `newUser`, `oldUser`, `takeOverTime`, `activeSessions`. There is no `endTime`. `formSubmissions` has the answers of the new person.

### Project switched (split) :id=resource-usage-project-switched-split

Starts when somebody [splits a running session](resources/usage-tracking.md#changing-the-project-of-a-running-session) between two projects. The machine keeps running, so do not switch anything off. If the flow fails, the session stays with the old project. Billing items go to the part that ends.

**Data:** the part that ends, plus `previousUsageId`, `newUsageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `switchTime`, `formSubmissions`, `activeSessions`.

### Project changed (whole session)

Starts when somebody moves the whole running session to another project. If the flow fails, the project stays as it was.

**Data:** the running session, plus `usageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `changeTime`, `formSubmissions`, `activeSessions`.

### End active session :id=end-usage-session

Action. Ends a session, for example after a long time without activity.

| Setting           | Meaning                                                                  |
| ----------------- | ------------------------------------------------------------------------ |
| **Which session** | See below                                                                |
| **User id** { }   | Only for **The session of a user**, for example `{{user.id}}`            |
| **Notes** { }     | Saved as the end notes of the session                                    |
| **On failure**    | Default **Log and continue**. See [When a Node Fails](#failure-behavior) |

| **Which session**          | Ends                                                                  |
| -------------------------- | --------------------------------------------------------------------- |
| **The triggering session** | The session this run is about. Without one, the node fails            |
| **The session of a user**  | The session of the person in **User id**. Without one, the node fails |
| **All sessions**           | Every session of the machine                                          |

The form people fill in at the end is skipped. Every session that ends starts **Usage stopped**. In a start or stop flow, the last two choices take effect right after that start or stop, and never end the session that is just starting. In the flow of a project change, **The triggering session** is refused.

## Operation & Activity

### Inactivity timeout reached

Starts when nothing has happened at a machine in use for **Minimum inactivity (minutes)**. Checked once a minute. Starts again after the same time if the session is still running and still nothing happens. **Record activity** and a new session start the time again, and so does a restart of Attraccess.

**Data:** only the resource.

### Record activity

Action. Tells Attraccess that somebody is working at the machine and starts the time of **Inactivity timeout reached** again. Connect it to something that shows work, such as a change in power. Nothing can follow it.

### Record operation started

Action. Notes that the machine is really running, from now on. The time counts as [operating time](resources/usage-tracking.md), which can be billed. Connect it to a measured signal, not to the start of a session. See the [recipe](flows/recipes.md#record-when-the-machine-really-runs).

### Record operation stopped

Action. Notes that the machine stands still. Until this happens the operating time keeps running, also after the end of a session.

### Maintenance created

Starts when somebody plans a maintenance or a maintenance schedule creates one. For machines and doors.

**Data:** `maintenance.id`, `maintenance.reason`, `maintenance.startTime`, `maintenance.endTime` (the expected end, may be empty), `event.timestamp`.

### Maintenance finished

Starts when somebody marks a maintenance as done. The expected end passing starts nothing.

**Data:** as above. `maintenance.endTime` is the time it was finished.

### Maintenance request created

Starts when somebody reports a problem with a resource.

> [!WARNING]
> Everybody who can sign in can create a request. Only connect what everybody may cause.

**Data:** `maintenanceRequest.id`, `.reason`, `.status`, `.createdAt`, `.createdByUser`, and `event.timestamp`.

## Billing

### Add billing item :id=set-billing-items

Action, for machines. Adds one item to the bill of the session, for example a consumable. Nothing can follow it. Which session that is depends on the flow:

- **Usage stopped**, **Usage taken over**, **Project switched (split)**: the session or part that ends.
- Another flow whose data names a session (`usageId` or `id`), for example after a button pressed during it: that session, as long as it is still running and not billed yet. If the session was split between projects in the meantime, the item goes on the bill of the part that is running now. It never goes to a session that somebody else started later.
- A flow whose data names none, for example started by a device, a variable or a meter: the newest running session.

| Setting                | Meaning                                                                                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**               | Shown on the bill                                                                                                                                                                  |
| **Unit price**         | Price of one piece                                                                                                                                                                 |
| **Quantity**           | A whole number. A value `quantity` in the data replaces it                                                                                                                         |
| **Description**        | Optional                                                                                                                                                                           |
| **External reference** | Optional, for example an article number. The value `externalReference` in the data is used when this field is empty. If both exist, the field can contain values from the flow { } |

To bill what somebody entered in a form: **Usage stopped** → **Set payload** (`quantity` = the answer) → **Add billing item**. The same item twice adds up the quantity.

### Metering start

Starts when a [meter](flows/energy-metering.md) needs its value at the beginning of a session. Continue to **Metering ready**. A meter with a price that cannot be read stops the session from starting. Only in the flow of a machine.

| Setting               | Default | Range                |
| --------------------- | ------- | -------------------- |
| **Meter**             |         | Choose or create one |
| **Timeout (seconds)** | 30      | 1–600                |

**Data:** `metering.meterId`, `.usageId`, `.userId`, `.kind` (`start`), `.sessionId`, `.operationId`, `.resourceId`, `.requestedAt`.

### Metering collection

Starts when Attraccess wants to know the value of a meter: regularly and at the end of a session. Continue to **Report meter**. Only in the flow of a machine.

| Setting                         | Default | Range                       |
| ------------------------------- | ------- | --------------------------- |
| **Meter**                       |         | Choose or create one        |
| **Timeout (seconds)**           | 30      | 1–600                       |
| **Interim interval (minutes)**  | 1       | 0–1440, 0 = only at the end |
| **Final attempts**              | 3       | 1–10                        |
| **Final retry delay (seconds)** | 5       | 0–120                       |

**Data:** as above, with `metering.kind` = `interim`, `final` or `boundary` (somebody starts or stops on a shared machine). Outside a session `usageId` is empty.

### Metering ready

Action. Answers **Metering start** with the value of the meter at the beginning. Nothing can follow it.

| Setting                | Meaning                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------- |
| **Meter**              | The same as in **Metering start**                                                                   |
| **Baseline value** { } | The value now, for example `{{device.value}}`. Leave it empty only if you set the meter to 0 before |
| **Source** { }         | Optional: which physical meter it was                                                               |

### Report meter

Action. Gives a value to a meter, in answer to **Metering collection** or whenever you like. Only in the flow of a resource. Nothing can follow it.

| Setting             | Meaning                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Meter**           | Which meter                                                                                                       |
| **Reporting mode**  | **Cumulative total**: what the counter shows. **Increment**: how much was added                                   |
| **Value** { }       | A number of 0 or more                                                                                             |
| **Observed at** { } | Optional: when it was measured. Empty means now                                                                   |
| **Source** { }      | Optional: which physical meter it was                                                                             |
| **Usage ID** { }    | Only for meters [measured per session](flows/energy-metering.md#meters-on-shared-machines) outside a metering run |

## Access & Doors

For doors only. The person at the door waits until the flow is done, and sees an error if it fails. The action stays in the history. A door that is only used to check access has only **Door unlocked**.

**Data of all three:** `user` (also with `user.externalIdentifier`), `event.timestamp`, `usage.start`, `usage.end`.

### Door unlocked

Starts when somebody unlocks the door. Connect **Control device** to unlock the lock.

### Door locked

Starts when somebody locks the door.

### Door unlatched

Starts when somebody opens the latch for a moment, for example for an electric strike.

## Health Monitoring

### Health changed

Starts when a machine or door becomes unhealthy or healthy again, at once and without the [grace period](resources/creating-resources.md#health-notifications).

**Data:** `health.status` (`healthy` or `unhealthy`), `health.previousStatus`, `health.reason`, `health.identifier` (which check), `event.timestamp`.

For a single device use [Device health changed](flows/device-nodes.md#device-health-changed).

### Set health state

Action. Marks the resource as healthy or unhealthy. Nobody can start a session on an unhealthy machine.

| Setting                    | Meaning                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| **Status**                 | **Healthy** or **Unhealthy**                                                                        |
| **Reason (optional)** { }  | Shown on the resource                                                                               |
| **Name of this check** { } | Under **Advanced**. With several checks give each a name: the resource is healthy only when all are |

Values `health.status`, `health.reason` and `health.identifier` in the data replace the settings. Names that begin with `plugin:` belong to plugins and are ignored.

### Send health heartbeat

Action. Says "I am still there". If it does not come again within **Timeout (seconds)**, the resource becomes unhealthy, with the **Reason on timeout (optional)**. Checked once a minute. Connect it to a message a controller sends regularly.

## Devices :id=device-nodes

Six nodes work with every [device](devices/overview.md). They have [a page of their own](flows/device-nodes.md).

| Node                                                                 | What it does                                                |
| -------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Device state changed](flows/device-nodes.md#device-state-changed)   | Starts when a value changes or crosses a limit              |
| [Device event](flows/device-nodes.md#device-event)                   | Starts when something happens, such as a button press       |
| [Device health changed](flows/device-nodes.md#device-health-changed) | Starts when a device goes offline or comes back             |
| [Read device state](flows/device-nodes.md#read-device-state)         | Reads a value, such as an energy counter                    |
| [Wait for device](flows/device-nodes.md#wait-for-device)             | Waits for a value or an event                               |
| [Control device](flows/device-nodes.md#control-device)               | Does something, such as switch on, unlock or send a message |

## Flow Control

### Button

Trigger, for machines. Shows a button with your **Label** on the page of the machine and on its reader. Only somebody with a running session can press it. Only in the flow of a resource.

**Data:** the resource and `usageId`, the session of the person who pressed it.

### Variable changed

Starts when a [stored value](flows/payloads-variables-templates.md#persistent-flow-variables) changes or is created. Writing the same value again or deleting it starts nothing.

| Setting               | Meaning                                                                                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Watched variables** | One or more variables with their scope                                                                                  |
| **Trigger source**    | Under **Advanced**. **Any change (including this flow and resource)** or **Skip changes made by this flow or resource** |

**Data:** `change.key`, `change.scope`, `change.previousValue`, `change.newValue`, `change.changedAt`, `change.sourceResourceId`, and the watched values under `variables`.

> [!WARNING]
> A flow that changes the variable it watches can start itself again and again. Choose **Skip changes made by this flow or resource** then.

### Wait

Waits for a number of seconds, minutes or hours, then continues with the same data. A restart of Attraccess ends the wait.

> [!WARNING]
> After **Usage started**, **Usage stopped** or a door trigger the person waits too. Use the [recipe with a variable](flows/recipes.md#run-the-extraction-two-minutes-longer) to do something later.

### If

Compares two values and continues at **True** or **False**.

| Setting                                     | Meaning                                                            |
| ------------------------------------------- | ------------------------------------------------------------------ |
| **Value from the data**                     | The path of the value, for example `device.value`, without `{{ }}` |
| **Operator**                                | Equal, not equal, greater, less, and so on                         |
| **Comparison value**                        | A fixed value, such as `40`                                        |
| **Read the comparison value from the data** | Then the comparison value is a path too                            |

Equal and not equal compare texts, the others compare numbers. A switch that is on has the value `true`. To compare a stored variable, put **Get variables** before it.

### Set payload

Adds values to the data, for the nodes that follow. Each entry has a **Key (path)**, such as `reading.temperature`, and a **Value** { }. The values are always text. The entries of one node do not see each other; use a second node if one builds on another.

### Set variables

Stores values that stay after the flow has ended. Each has a **Key** { }, a **Value** { } and a **Scope**: **Flow**, **Resource** or **Global**. See [variables](flows/payloads-variables-templates.md#persistent-flow-variables).

### Get variables

Copies stored values into the data, under the **Name in the data** you choose. A variable that does not exist gives an empty value, not an error.

### Receive from flow

The place where a run from another flow arrives. It has a **Name** of up to 100 characters.

### Send to flow

Continues in another flow, at one or more **Receive from flow** nodes. Nothing can follow it here.

| Setting           | Meaning                                                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Targets**       | Only in global flows: **Chosen receivers**, or **By name** for every receiver with this name in the flows of the machine the run is for |
| **Receivers**     | The receivers, at most 64                                                                                                               |
| **Receiver name** | For **By name**                                                                                                                         |

- The flow of a machine can send to its own flows and to global flows, not to other machines. You only see flows you may edit.
- A target that is switched off, stopped or deleted **fails the run**. The editor warns about it. A target somebody is editing is skipped, with a warning in the logs.
- **By name** without a match only gives a warning. So one global flow can serve machines that do not have the receiver.
- A run can pass 16 links in a row and start 256 receivers in all. More fails.

Example: a global flow sends **By name** to `Power off` after every session. Each machine with a receiver `Power off` switches itself off in its own way.

### Error

Stops the flow with your **Error message** { }. After **Usage started** the session does not start and the person sees the message. Example: `The extraction is not running` after an **If** → **False**.

## When a Node Fails :id=failure-behavior

The device nodes, **End active session** and some plugin nodes have the setting **On failure**, usually under **Advanced**:

| Choice                 | What happens                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Fail flow**          | The flow stops. A start, stop or door action **fails too**. Default of the device nodes                     |
| **Use failure output** | Continues at the failure output. Connect it, or the flow ends there. `{{flowError.message}}` has the reason |
| **Log and continue**   | Continues as if nothing happened. Good for messages. Default of **End active session**                      |

All other nodes stop the flow when they fail. Device nodes pass on more details; see [When a node fails](flows/device-nodes.md#when-a-node-fails).

## See Also

- [Recipes](flows/recipes.md): flows to copy
- [Payloads, Variables & Templates](flows/payloads-variables-templates.md): use the data
- [Developing Plugins](plugins/developing-plugins.md#flow-nodes): add nodes of your own
