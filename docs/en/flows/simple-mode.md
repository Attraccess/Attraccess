# Simple Mode

<!-- llms-description: How the simple mode wizard sets up a machine's flow (switch devices at usage start and end, watch their health) and how to switch between the wizard and the canvas. -->

Most flows of a machine only switch a device on when a usage session starts, switch it off when it ends, and keep an eye on the device. **Simple mode** sets this up with a short form instead of the [Flow Editor](flows/flow-editor.md) canvas. The form saves an ordinary flow: everything it builds can be seen and changed on the canvas.

New flows of a machine start in simple mode. Flows of [doors](resources/creating-resources.md) and [global flows](flows/global-flows.md) have no simple mode and always open on the canvas.

## The Wizard

Open a flow in the resource's **Settings** > **Flows**. In simple mode the editor shows a form:

- **Which devices does this resource switch?** Pick a device, and its part when the device has several. Use **Add device** to switch more devices. A device with the same part can only be in the list once.
- **At usage start** and **At usage end** -- Pick the action of the device for each moment, or **Do nothing**. At least one of the two needs an action. The wizard preselects `on` at the start and `off` at the end. Devices whose `set` action takes a single on/off switch get that switch turned on at the start and off at the end. Any other action can be picked by hand. Actions with arguments show their inputs below the choice; the wizard takes plain values only, templates are for the canvas.
- **Mark the resource unhealthy while a device is unreachable or faulted** -- When it is checked, a device that cannot be reached or reports a fault marks the resource [unhealthy](resources/creating-resources.md): new sessions are blocked and the maintainers are notified after the grace period. When the device is reachable again, the resource is healthy again. The reason shown is the device's name and health, for example _Laser plug is unreachable_. A device that is in several rows is watched once.

The [flow logs](flows/flow-editor.md) are on the canvas: switch to **Advanced** to read them.

Click **Save** to apply the changes. The unsaved-changes warning protects the form like it does the canvas. Problems the node checks find in the saved flow, such as a device that no longer exists, are listed above the form.

> [!WARNING]
> On a machine that several people can use at once (more than one parallel session), the wizard switches the devices at the start and the end of every session, so a device goes off when the first of several people stops. The wizard then shows a warning. To switch devices off only when the last session ends, use **Advanced** and check the number of active sessions first.

## Advanced

The **Advanced** switch in the header opens the canvas.

- **Simple to Advanced** -- The canvas shows exactly the nodes the wizard built, laid out tidily. If the form has changes that are not saved, you are asked to **Save and switch** first. Changes that cannot be saved yet (a device without an action, or one that is in the list twice) can only be discarded with **Discard and switch**.
- **Advanced to Simple** -- If the flow only holds what the wizard can show, the editor switches at once. Otherwise a warning lists everything that will be removed: nodes the wizard cannot show, extra connections, settings that are removed, and settings that go back to what simple mode uses, for example _Control device 'Laser plug': failure handling resets to the default_. Confirm to remove them and switch, or cancel to change nothing. Unsaved changes on the canvas are saved first, after asking.

> [!NOTE]
> Simple mode never removes anything without this warning. If a flow in simple mode is changed through the API or an import so that the wizard cannot show it, the flow switches to Advanced and stays untouched. When you open such a flow, the canvas opens with a note.

## What the Wizard Builds

For each device, one **Control device** node per action, below a **Usage started** or **Usage stopped** trigger. With health monitoring on, each device also gets two **Device health changed** triggers (unreachable or faulted, and reachable) that each set the resource's health. The health identifier is `device:<provider>:<device>`, so it does not clash with health sources you set up by hand. If switching back to simple mode changes the identifier of a health source that is unhealthy at that moment, clear the old entry on the resource with **Mark as healthy**.

A flow fits simple mode exactly when it holds only this. After an update, existing flows of machines that fit open in simple mode and all others stay on the canvas. Import and export work on the canvas only: importing a file that the wizard cannot show leaves the flow in Advanced.

See also [Overview](flows/overview.md), [Flow Editor](flows/flow-editor.md) and [Device Nodes](flows/device-nodes.md).
