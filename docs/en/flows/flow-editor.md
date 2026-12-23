# Flow Editor

<!-- llms-description: How to draw a flow: edit mode, adding and joining nodes, their settings, testing, logs, import and export, and repairing a stopped flow. -->

In the flow editor you draw a flow: you place nodes on a canvas and join them with lines. A flow reads from top to bottom.

![The flow editor in edit mode: node catalog on the left, canvas in the middle, toolbar at the top right](../../_media/app/en/flows-node-catalog.webp)

## Draw a Flow

1. Open the **Settings** of the machine or door, then **Flows**, and click a flow or **Create flow**. Global flows are under **Devices** → **Flows**.
2. If you see a short form ([simple mode](flows/simple-mode.md)), click **Edit** and turn on **Advanced**.
3. Click **Edit**. The **Node catalog** appears on the left.
4. Click a node to add it, or drag it to where you want it. Start with a trigger, such as **Usage started**.
5. Drag a line from the dot at the **bottom** of one node to the dot at the **top** of the next.
6. Double-click a node to open its [settings](#configuring-nodes).
7. [Test the flow](#testing-a-flow), then click **Save**. The flow runs from now on.

On a phone, **Add node** in the toolbar opens the catalog.

## Viewing and Editing

A flow opens in **View only**: you can look at everything but change nothing. **Edit** lets you change it.

> [!WARNING]
> **While you edit, the flow is paused for everybody.** What happens in the meantime starts nothing, also not later. Do not edit the flow of a machine or door while somebody uses it.

| You …                                 | The flow runs again                            |
| ------------------------------------- | ---------------------------------------------- |
| click **Save**                        | at once, with your changes                     |
| click **Stop editing**                | at once, as it was last saved                  |
| close the page or lose the connection | about a minute and a half later, as last saved |

Only one person can edit a flow at a time. Everybody else sees who it is and since when, and nobody can take over.

## The Toolbar

| Button                     | What it does                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Pan canvas**, **Select** | Move the canvas, or draw a frame around several nodes                                                                        |
| **Test flow**              | [Run the unsaved flow once](#testing-a-flow)                                                                                 |
| **Save**                   | Save and end editing                                                                                                         |
| **Import**, **Export**     | [Copy a flow as a file](#import-and-export)                                                                                  |
| **Flow logs**              | [See what the flow did](#execution-logs)                                                                                     |
| **Variables**              | See and change [stored values](flows/payloads-variables-templates.md#persistent-flow-variables)                              |
| **MQTT explorer**          | [Watch MQTT messages](devices/mqtt/message-explorer.md) next to the flow. Only with an MQTT server and the permission for it |
| **Arrange nodes**          | Tidy up the canvas                                                                                                           |

Shortcuts (with Ctrl, or Cmd on a Mac): **C** copy, **X** cut, **V** paste, **A** select all. **Shift** and click selects several nodes. **Delete** or **Backspace** removes what is selected.

## Configuring Nodes

Double-click a node to open it, or click it once and then the pencil above it. While you only view a flow, an eye takes the place of the pencil: you can look, but not change anything.

![A node dialog with input data, settings and output data](../../_media/app/en/flows-node-data.webp)

| Column       | Shows                                                               |
| ------------ | ------------------------------------------------------------------- |
| **Input**    | The data that arrived here in the last test. Triggers have no input |
| **Settings** | What the node does. Rarely needed settings are under **Advanced**   |
| **Output**   | The data the node passed on in the last test                        |

- **Apply** takes over your settings, **Cancel** drops them. They only count after you save the flow.
- **Load input data** waits for the next real event and runs the flow up to this node, so you see real data while you set it up. The steps before it really run, as in a [test](#testing-a-flow).
- **{ } Insert value** puts data from earlier nodes into a text. See [Payloads, Variables & Templates](flows/payloads-variables-templates.md#put-a-value-into-a-text).
- **Values from incoming data** names settings that a value in the arriving data can replace.

On a narrow screen the columns are tabs. What each node does is in [Node Types](flows/node-types.md) and [Device Nodes](flows/device-nodes.md).

## Testing a Flow

> [!WARNING]
> A test is real. Every step runs: devices switch, sessions start and end, and billing items are booked.

1. Click **Edit**, then **Test flow**.
2. Make the event happen within 10 minutes: hold a card to the reader, start the session, press the button of the device.
3. The flow runs once as you see it on the canvas, also when you have not saved it.

![A test that ran: nodes with a green border were completed](../../_media/app/en/flows-test.webp)

Every node that ran shows ✓ or ✕. Open it to see the data it received and passed on. **Test again** repeats the test, **Stop test** ends it.

| Border of a node | Meaning                                      |
| ---------------- | -------------------------------------------- |
| Pulsing          | Running at the moment                        |
| Green            | Done                                         |
| Red              | Failed. Open the node or the logs to see why |
| Yellow           | Something is missing in the settings         |
| Grey, dashed     | This node cannot be used here                |

## Execution Logs

**Flow logs** shows what the flow did, live: every node that ran, what came in, what went out, and errors.

![The flow logs of one run, newest line first](../../_media/app/en/flows-logs.webp)

- Attraccess only records while somebody has the editor open. Entries are deleted about 15 minutes after the last person left.
- After 30 minutes without mouse or keyboard, your page stops recording. You are warned after 15 minutes.
- **Show logs of** chooses **This flow**, **All flows** of the resource, or **Choose…**.
- **Download** saves the entries shown, as **NDJSON** or **Plain text**. Leaving the page clears them.

> [!WARNING]
> Logs can contain personal data, such as names. Check a file before you pass it on.

A run that a flow of a resource hands over to a global flow is recorded in two places: the second part is in the logs of the global flows.

## Import and Export

**Export** saves the flow as a JSON file. **Import** replaces the canvas of the open flow with a file. Use both to copy a flow to another machine.

- The file contains no passwords.
- In another Attraccess the devices are different. Choose them again in the marked nodes.
- Files exported before Attraccess 2.1 are refused. Nothing is changed then, and the editor helps to [repair the text](#a-flow-that-is-stopped).

## Join Two Flows

Lines stay inside one flow. To continue in another one, add **Receive from flow** there, give it a name and save. Then add **Send to flow** here and choose that receiver. The icon next to it opens the other flow in a new tab. See [Send to flow](flows/node-types.md#send-to-flow).

## A Flow That Is Stopped

**Stopped** in the list means that the [update to Attraccess 2.1](installation/updating.md) could not convert this flow for certain. Nothing in it runs until you repair it: no trigger, no button, no meter.

1. Click the flow (or **Repair**). **Problems** lists what could not be converted and what to do. **Show in JSON** jumps to the place in the text.
2. Correct the text yourself, or let an AI help: open **Fix with AI**, describe what the flow should do, click **Create request** and **Copy request**, and paste it into a chat such as ChatGPT or Claude. Attraccess sends nothing itself. The request contains no passwords, but the names of your nodes, devices and topics.
3. Paste the result under **Repaired flow** and click **Check**. This saves and runs nothing.
4. Click **Show on the canvas**. Check every node, above all those that switch machines or unlock doors: an AI makes mistakes.
5. Click **Save**. Only now does the flow run again.

**Discard and start empty** deletes the stopped flow for good. Copy the JSON first if you may need it.

## See Also

- [Recipes](flows/recipes.md): flows to copy
- [Node Types](flows/node-types.md) and [Device Nodes](flows/device-nodes.md): all nodes
- [Payloads, Variables & Templates](flows/payloads-variables-templates.md): work with data
