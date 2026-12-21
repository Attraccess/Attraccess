# Flow Editor

<!-- llms-description: How to use the visual flow editor to add, connect and configure nodes and auto-layout automation workflows. -->

The Flow Editor is a visual drag-and-drop tool for building automation workflows. It edits one flow at a time; a resource can have [several flows](flows/overview.md#flows-of-a-resource).

## Opening the Editor

1. Navigate to a resource's [detail page](resources/resource-details.md) and open its **Settings**
2. Open **Flows**
3. Click on a flow in the list to edit it, or click **Create flow** to start a new one

The editor shows the flow's name, description and on/off switch above the canvas. **Edit details** changes name and description, and the back arrow returns to the list. Saving, import and export, the logs and the checks of the nodes apply to this flow only.

> [!TIP]
> Flows of a machine that only switch devices at usage start and end open in [simple mode](flows/simple-mode.md), a short form instead of the canvas. Use the **Advanced** switch in the header to get to the canvas.

<!-- TODO: Screenshot of the Flow Editor -->

## Viewing and Editing

A flow opens **view only**: you can look at the canvas, open nodes and read their settings, but not change anything. Click **Edit** to change the flow. Editing needs the same permission as saving it.

While you edit, the flow is **paused for everyone**. Its saved version reacts to no event, and events in that time are dropped, not queued: a card scanned at the machine or a device message during your edit does not start the flow later. The flow runs again as soon as one of these happens:

- you click **Save**: from then on the saved version runs,
- you click **Stop editing**: the last saved version runs again,
- you leave the page (or close the tab, or lose the connection): the flow runs again about one and a half minutes later.

> [!WARNING]
> Do not edit a flow that controls a machine or a door while people use it: nothing in the flow reacts until you are done. Test changes in a quiet moment.

Only one person can edit a flow at a time. Everyone else sees who edits it and since when, and can only view it until that person is done. Nobody can take over an edit.

## Editor Overview

The editor consists of:

- **Canvas** -- The main area where you build your flow by placing and connecting nodes
- **Node Palette** -- A panel listing all available node types, organized by category
- **Execution Logs** -- A panel showing real-time execution status

## Adding Nodes

1. Find the desired node in the **Node Palette** on the left
2. Drag the node onto the canvas
3. The node appears with its configuration options

> [!TIP]
> You can also double-click a node in the palette to add it to the canvas automatically.

## Connecting Nodes

Nodes have **handles** (small circles) on their edges:

- **Output handles** are on the right side of a node
- **Input handles** are on the left side of a node

To connect two nodes:

1. Click and hold on an **output handle** of the source node
2. Drag the connection line to an **input handle** of the target node
3. Release to create the connection

> [!NOTE]
> Not all node combinations are valid. The editor will prevent invalid connections (e.g. connecting two input nodes directly).

## Configuring Nodes

Click on any node to open it. A large dialog shows three columns. Input and Output sit on a darker background at the sides; the settings sit in the middle on a raised card with the node's name, its description and the buttons:

| Column       | Shows                                                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| **Input**    | The data that reached this step in the latest test or with **Load input data**. Triggers have no input: they start the flow. |
| **Settings** | The settings of the node                                                                                                     |
| **Output**   | The data this step passed on in the latest test                                                                              |

On a narrow screen the columns become tabs, and the dialog opens on **Settings**. A trigger has no Input column or tab. **Tree** and **JSON** switch how Input and Output show the data. As long as there is no test data yet, the columns say so.

**Load input data** (in edit mode) fills the Input column without running the node itself: it waits for the flow's next real event, runs only the steps on the way to this node and stops before it. Those steps really run, as in a [test](#testing-a-flow). Once there is input data, the reload button next to where it came from loads it again.

**Apply** takes over the changed settings, **Cancel** discards them. Applied settings are part of the flow only once you save it.

Each setting shows its name, then a short help text, then the field. Rarely needed settings are in the collapsed **Advanced** section. It opens by itself when one of its settings differs from its default, so a changed value is never hidden. Some settings can come from the data reaching the step: the box **Values from incoming data** lists them. If the data reaching this step contains one of these values, it is used instead of the setting.

Settings that accept values from the data (templates) have **{ } Insert value**: pick a value of the incoming data, of the resource or a variable, or drag a value from the Input column into the field. See [Inserting Values](flows/payloads-variables-templates.md#inserting-values).

Each node type has its own settings -- see [Node Types](flows/node-types.md) and [Device Nodes](flows/device-nodes.md) for details.

For data paths, template syntax and the difference between payload fields and stored values, see [Payloads, Variables & Templates](flows/payloads-variables-templates.md). Use **Variables** in the editor to inspect or edit persistent variables: those of this flow, of its resource (resource flows) and the global ones.

## Auto-Layout

Click the **Arrange nodes** button in the toolbar to automatically arrange all nodes in a clean, readable layout. This is useful after adding many nodes or when the canvas becomes cluttered.

## Import & Export

You can copy a flow to another flow or resource, or back it up:

| Action     | How                                                                    |
| ---------- | ---------------------------------------------------------------------- |
| **Export** | Click the **Export** button to download the flow as a JSON file        |
| **Import** | Click the **Import** button and select a previously exported JSON file |

> [!NOTE]
> Imported flows may need adjustment if the target resource has different settings than the source.

The export file of a resource flow is named after the resource and the flow. An import replaces the canvas of the open flow and gives every node a new ID, so the same file can be imported into several flows. The file contains no passwords. Devices are named by their ID in this Attraccess: in another installation, choose the devices again in the marked nodes.

A file starts with `"version": 2`. **Files exported before Attraccess 2.1 are rejected**, because their nodes no longer exist in this form. Nothing is changed then: the editor shows what is wrong and helps to repair the text, as for [a flow that is stopped](#a-flow-that-is-stopped).

## Linking Flows

Lines on the canvas stay inside one flow. To continue a run in another flow, add **Send to flow** and pick the **Receive from flow** nodes to send to; see [Send to flow](flows/node-types.md#send-to-flow). The picker lists the receivers grouped by **This resource** and **Global flows** (in a global flow: **Global flows** and **Resources**), and you only see flows you are allowed to edit. The editor warns when a target no longer exists or is in a flow that is switched off, and the **Open flow "…" in a new tab** icon next to a target opens that flow in a new tab. Without any receiver yet, add a **Receive from flow** node to the target flow and save it first; receive nodes of the open flow can be picked before it is saved. The **Receive from flow** node shows its name on the canvas.

## Execution Logs

Flow logs are recorded automatically while someone works in the flow editor; resource flows and global flows behave the same. A resource's flows share one recording, and all global flows share another, so a run that continues from one flow into another flow of the same owner stays in one log. A run that crosses between a resource flow and a global flow is split: the global part is recorded with the global flows, and **All flows** in a resource flow does not show it. Opening the editor starts recording, and it continues as long as anyone has the editor open and is active. After 15 minutes without mouse, keyboard or touch input, the page shows a warning. After 30 minutes without input, the page stops keeping logging on; logging continues only if someone else is working on the same flow. Move the mouse or press a key to resume. After everyone has left the editor, logging continues for up to 15 minutes, then the server discards the entries it collected. Entries already shown in an open page stay visible there.

Open **Flow logs** to see the entries. By default the viewer shows the flow you have open. Switch the filter ("Show logs of") to **All flows** or **Choose…** to follow several flows of the same owner (the resource, or the global flows); the choice is remembered in your browser. Every entry names its flow (with several flows shown, in the row itself; otherwise when you expand it), and the name of another flow opens that flow's editor. A run that crosses a link shows its entries under the flows they ran in. The logs show each node's input, output and failures. They remain visible until you leave or reload the page. To keep them, click **Download** before leaving the page and choose **NDJSON (.ndjson)** or **Plain text (.txt)**. The file contains only the entries the drawer currently holds, and their payloads can contain personal data, so check it before sharing. See [Inspecting and Troubleshooting a Run](flows/payloads-variables-templates.md#inspecting-and-troubleshooting-a-run) for examples.

Node colors indicate their current state:

| Color     | Status                             |
| --------- | ---------------------------------- |
| **Gray**  | Idle -- not yet executed           |
| **Blue**  | Processing -- currently running    |
| **Green** | Completed -- finished successfully |
| **Red**   | Failed -- an error occurred        |

<!-- TODO: Screenshot of execution logs with color indicators -->

## MQTT Messages Next to the Flow

Click the **MQTT explorer** button in the toolbar to open a panel next to the canvas. It shows live messages and lets you publish test messages while you edit the flow. With **Use topic in this flow** you turn a topic into a state or an event of a device and place the matching node on the canvas. See [MQTT Message Explorer](devices/mqtt/message-explorer.md#in-the-flow-editor).

## A Flow That Is Stopped

The update to Attraccess 2.1 [converts older flows](installation/updating.md#flows-now-use-devices). A flow that it could not convert with certainty is **stopped**: nothing in it runs, no trigger, no button and no metering, until you repair it. Other flows go on, but a flow that sends to it with **Send to flow** fails there. The flow lists show such a flow as **Stopped**.

Open the flow. Instead of the canvas you see:

- **Problems**: each node that could not be converted, why, and what to do. **Show in JSON** marks the place in the text.
- **Flow as JSON**: the flow as it was. Passwords are replaced by `[redacted]`.
- **Fix with AI**: writes a request for an AI chat such as ChatGPT or Claude. Describe what the flow should do, click **Create request** and **Copy request**, paste it into the chat and copy the answer. Attraccess sends nothing to an AI itself. The request contains no passwords or other login data, but it names the nodes, devices and topics of this flow.
- **Repaired flow**: paste the answer of the AI or the JSON you corrected yourself and click **Check**. Nothing is saved or run by checking. When there are no problems left, or only such that can be solved on the canvas, **Show on the canvas** appears.

Check every node on the canvas, especially those that switch machines or unlock doors: an AI makes mistakes. Then click **Save**. Only then does the flow run again.

**Discard and start empty** deletes the stopped flow for good and gives you an empty canvas. Copy the JSON first if you want to keep it.

## Testing a Flow

**Test flow** in the toolbar (in edit mode) runs your unsaved flow once, without saving it. The editor then waits up to 10 minutes for the next real event that one of the flow's triggers reacts to, for example a card at the reader or a message of a device. That event runs the flow as you see it on the canvas.

> [!WARNING]
> A test is real: every step runs, as in a saved flow. Devices switch, sessions start and end, and billing items are booked.

When the run is over, every node that ran shows ✓ or ✕. Open a node to see the data it received (Input) and passed on (Output). The data of a test, each node's input and output, is not saved: it is kept in memory only, like the [execution logs](#execution-logs).

## Saving Your Flow

Click **Save** in the toolbar to save your changes. Saving ends edit mode: the flow is active immediately and runs whenever its triggers react.

## See Also

- [Node Types](flows/node-types.md) -- All available nodes and their settings
- [Device Nodes](flows/device-nodes.md) -- React to devices, read and control them
- [MQTT Message Explorer](devices/mqtt/message-explorer.md) -- Watch and publish MQTT messages next to your flow
- [Flows Overview](flows/overview.md) -- What flows are and how they work
