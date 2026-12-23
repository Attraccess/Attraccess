# Flows & Automation

<!-- llms-description: What flows are, how to build a first one in simple mode, and how the flows of a resource and global flows work together. -->

A flow does something by itself when something else happens: it switches the power on when a session starts, or writes to your chat when a door opens. You draw it as boxes joined by lines. No programming is needed.

![A flow in the editor: starting a session switches on two plugs, stopping it switches them off](../../_media/app/en/flows-editor.webp)

> [!WARNING]
> Flows are not a safety function. Never rely on a flow to protect people or machines. A flow also unlocks doors and switches machines without asking again.

## How a Flow Works

```mermaid
flowchart LR
  accTitle: A trigger starts the flow, steps in between check or wait, actions do something
  A["Something happens<br/><i>a session starts</i>"] --> B["Check, read or wait<br/><i>optional</i>"] --> C["Do something<br/><i>switch the plug on</i>"]
```

Each box is called a **node**. The first one is the **trigger**: it starts the flow. The lines pass data on, for example who started the session.

## Your First Flow

This switches a plug on when somebody starts the machine, and off when they stop. You need the plug as a [device](devices/overview.md) first.

1. Open the machine and its **Settings**.
2. Open **Flows** and click **Create flow**.
3. Enter a name, for example "Power", and confirm. The flow opens in [simple mode](flows/simple-mode.md).
4. Click **Edit**.
5. Click **Add device** and choose the plug.
6. Choose what happens **At usage start** and **At usage end**.
7. Click **Save**.

Start a session to see whether it works. For anything more, turn on **Advanced** and draw the flow in the [flow editor](flows/flow-editor.md). [Recipes](flows/recipes.md) has flows to copy.

> [!NOTE]
> You need the permission `resources.update` to see and change flows.

## Flows of a Resource

A resource can have as many flows as you like, for example one for the power and one for messages. They are in its settings under **Flows**.

![The flows of a machine with name, switch and number of nodes](../../_media/app/en/flows-list.webp)

- Click a row to open the flow. The **⋮** menu has **Open in editor**, **Edit details** and **Delete**. Deleting also removes the nodes and the flow's own variables.
- **All switched-on flows react** to every event of the resource, at the same time.
- **A switched-off flow never runs.** Its buttons disappear, its devices and timers start nothing. A run that is already going is finished.
- When a session starts or stops or a door is used, the person waits until the flows are done. If a step fails that is set to **Fail flow**, **the start, stop or door action fails too**. See [When a node fails](flows/device-nodes.md#when-a-node-fails).
- Flows can share values through [variables](flows/payloads-variables-templates.md#persistent-flow-variables) and hand over to each other with [Send to flow](flows/node-types.md#send-to-flow).

## Resource Flow or Global Flow?

|               | Flow of a resource                          | [Global flow](flows/global-flows.md)      |
| ------------- | ------------------------------------------- | ----------------------------------------- |
| Reacts to     | This one machine or door                    | Every machine and door                    |
| You find it   | In the settings of the resource, **Flows**  | **Devices** → **Flows**                   |
| Good for      | Power, extraction, meters                   | Messages and rules that apply everywhere  |
| When it fails | Can block starts and stops of this resource | Can block starts and stops **everywhere** |

## Which Page Do I Need?

- [Simple Mode](flows/simple-mode.md): switch devices with a short form
- [Recipes](flows/recipes.md): ready-made flows
- [Flow Editor](flows/flow-editor.md): draw, test and repair flows
- [Global Flows](flows/global-flows.md): one flow for all resources
- [Node Types](flows/node-types.md) and [Device Nodes](flows/device-nodes.md): what each node does
- [Payloads, Variables & Templates](flows/payloads-variables-templates.md): use data in a flow
- [Meters](flows/energy-metering.md): measure and bill electricity, water or anything else
