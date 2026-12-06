# Flows & Automation

<!-- llms-description: Introduces flows, visual automations for resources, with use cases, resource versus global flows and creating a first flow. -->

Flows are visual automation workflows that you can attach to a resource, or run for all resources as a [global flow](flows/global-flows.md). They let you automate actions when something happens -- for example, sending an MQTT message when a machine is turned on, or triggering billing when a session ends.

## What is a Flow?

A flow is a named chain of connected nodes on its own visual canvas. Each flow belongs to a specific resource (or is a [global flow](flows/global-flows.md)) and is built from three types of nodes:

| Node Category       | Purpose                              | Examples                                           |
| ------------------- | ------------------------------------ | -------------------------------------------------- |
| **Input (Trigger)** | Starts the flow when an event occurs | Button press, usage started, MQTT message received |
| **Processing**      | Transforms data or controls the flow | Wait, If (condition), Set Payload                  |
| **Output (Action)** | Performs an action                   | HTTP request, MQTT message, Set Billing Items      |

> [!NOTE]
> A flow always starts with at least one **Input** node and typically ends with one or more **Output** nodes.

## How Flows Work

1. An **event** occurs (e.g. a user starts using a resource)
2. The matching **Input node** fires
3. Data passes through any **Processing nodes** (delays, conditions, variable assignments)
4. One or more **Output nodes** perform the final action (e.g. send an HTTP request)

<!-- TODO: Screenshot of a simple example flow -->

## Use Cases

Here are some common examples:

- **Machine control** -- Send an MQTT message to power on a machine when usage starts, and power it off when usage ends
- **Billing** -- Automatically set billing items based on form data when a session ends
- **Notifications** -- Send an HTTP webhook to Slack or email when a resource is unlocked
- **Safety** -- End a usage session automatically after a period of inactivity

## Flows of a Resource

A resource can have any number of flows, for example one for the power supply and one for notifications. The **Flows** tab in the resource settings lists them with their name, an on/off switch and the number of nodes. The menu at the end of a row opens the flow in the editor, changes its name and description, or deletes it with all its nodes and its flow variables (after a confirmation).

- Every event a resource flow reacts to reaches **all of that resource's flows that are switched on**: usage and door events, health, maintenance, MQTT, Companion, variables, metering, plugin triggers, no activity, heartbeats and buttons.
- On a start, stop, takeover or door action, all switched-on flows of the resource (and all switched-on global flows) run at the same time and in the same run. A node with failure behavior **Fail flow** in any of them aborts the start or stop.
- A flow that is **switched off never runs**. Its buttons are not shown to users or on readers, its heartbeat and no-activity nodes are skipped, and incoming MQTT messages do not start it. A run that is in progress when you switch it off finishes.
- Think of the flows of a resource as **pages of one big canvas**: splitting into flows organises the logic, it does not isolate it. Lines stay inside one flow; **Send to flow** and **Receive from flow** [link](flows/node-types.md#send-to-flow) a run from one flow into another. Values are shared through [variables](flows/payloads-variables-templates.md#persistent-flow-variables): **Flow** variables belong to one flow, **Resource** variables are shared by all flows of the resource, **Global** variables by all resources.
- The [flow logs](flows/flow-editor.md#execution-logs) of a resource show the open flow by default, and can show all of its flows together.
- [Meters](flows/energy-metering.md) are read from all flows of the resource, so turning a flow off does not archive or change them. But its metering nodes do not run: if the only start or collection branch of a meter is in a turned-off flow, a requested reading is never reported. The meter then shows a notice that some of its nodes are in a turned-off flow.

Flows that existed before resources could have several of them are in one flow named **Main flow**, switched on.

## Resource Flows and Global Flows

A **resource flow** belongs to one resource and reacts to that resource's events. A [**global flow**](flows/global-flows.md) is not tied to a resource: administrators create it under **Devices** → **Flows**, and it reacts to events from any resource, for example to notify a channel whenever any machine starts. Global flows use the same editor and nodes, but they run inside every start, stop and project change, so a failing or slow global flow affects all machines.

## Creating Your First Flow

1. Open the [detail page](resources/resource-details.md) of a resource and its **Settings**
2. Open **Flows**
3. Click **Create flow**, enter a name and an optional description, and confirm
4. Use the [Flow Editor](flows/flow-editor.md) to add and connect nodes

> [!TIP]
> Start simple -- try a **Button** trigger connected to an **HTTP Request** output to test your setup before building complex automations.

## See Also

- [Flow Editor](flows/flow-editor.md) -- How to use the visual editor
- [Payloads, Variables & Templates](flows/payloads-variables-templates.md) -- Work with node data and stored values
- [Global Flows](flows/global-flows.md) -- Flows that react to every resource
- [Node Types](flows/node-types.md) -- All available node types
- [MQTT & IoT](devices/mqtt/overview.md) -- Connect your hardware
- [Billing](billing/overview.md) -- Automate cost tracking
