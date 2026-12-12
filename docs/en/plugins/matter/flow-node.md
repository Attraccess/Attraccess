# Matter: Flow Node

<!-- llms-description: The Matter control flow node: send a command to one or more parts of a Matter device from a flow and continue on what the device confirmed, rejected or left uncertain. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The **Matter control** node sends one command to a Matter device from a [flow](flows/overview.md) and continues on
what the device did. It works in resource flows and in [global flows](flows/global-flows.md). Use it, for example, to
switch on a machine's extraction fan when a usage starts, to close a valve at the end of the day or to unlock a door.

## Settings

You set the node up from top to bottom. Each choice narrows the next:

| Setting        | What you choose                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Device**     | A device in the fabric. While the sidecar is unreachable, the list is empty and says so.                                                                 |
| **Parts**      | One or more parts of the device, such as the sockets of a power strip. Every selected part gets the command.                                             |
| **Command**    | A command that **every** selected part offers, named by profile and command (such as "Switch (On/Off): On"). Parts that are unreachable now still count. |
| Arguments      | The command's arguments, if it has any: the same fields, ranges and choices as on the [device page](plugins/matter/admin-ui.md#controls).                |
| **On failure** | What happens when the node itself fails: **Fail flow** (default), **Use failure output** or **Log and continue**.                                        |

The node shows the device, the parts and the command on the canvas.

> [!WARNING]
> Switches, lights and other actuators are convenience controls, **not a safety function**: a flow must never be what
> keeps a person or a machine safe. A lock command grants access to a door: check who can trigger the flow, and its
> conditions. The node itself does not repeat this.

The flow cannot be saved while the device, a part or the command is missing. It also reports a device that left the
fabric, a part that no longer exists and a part that no longer offers the command. While the sidecar is unreachable,
the saved choice stands.

## Outputs

| Output        | When                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **confirmed** | The device reported the requested state                                                                                                                                                                                               |
| **rejected**  | The device refused the command, or it reported a different state                                                                                                                                                                      |
| **uncertain** | No clear answer: the device may or may not have acted. This includes a device still on its way at the end of the confirmation window, such as a valve that still reports that it is moving                                            |
| **refused**   | The command was not sent: Attraccess refused it, for example because the device is unreachable, a lock is jammed (reason `device_faulted`) or requires a PIN, or it could not be sent (the sidecar is down, no session to the device) |
| **failure**   | The node itself failed and **On failure** is **Use failure output**                                                                                                                                                                   |

With several parts, the node continues on the **worst** outcome: refused, then rejected, then uncertain. It continues
on confirmed only when every part confirmed. The parts are controlled at the same time.

The outcomes are those of a [direct command](plugins/matter/data-model.md#phases-and-results), and so are the waits: a
lock may take up to 30 seconds to answer.

## Never sent twice

A command is **never repeated**: not on a timeout, a lost connection, a restart or a retry of the flow run. The
command ID comes from the flow run, the node and the part, so a run that is retried does not send the command again. A
node that runs twice within the same flow run gets the same command ID for each part and so sends the command only
once.
Design the flow so that an **uncertain** outcome is handled, for example by notifying someone.

## Permissions

The node needs no Matter permission. It runs as the system: whoever may edit the flow decides what it sends, under the
[flow permissions](flows/overview.md). Those are `resources.update`, as for the WAGO plugin: a user with it sees every
Matter device of the fabric in the node's settings and can control any of them, door locks included, without a Matter
key (see [Matter: Permissions](plugins/matter/permissions.md)). There is no confirmation step, so Unlock and Unbolt run without asking. Keep
this in mind for flows that lock or unlock a door (see [Matter: Door Locks](plugins/matter/door-locks.md)).

The node is also what links a Matter device to a resource: the resource's [Matter devices tile](plugins/matter/overview.md#on-the-resource-page)
lists the devices its flows name in this node. The plugin reads those nodes with the host permission `TRIGGER_FLOWS`,
which an administrator approves when updating to version 0.5.3.

## Payload

The node adds a `matter` object to the payload and passes everything else on:

```json
{
  "matter": {
    "outcome": "confirmed",
    "command": "onOff.on",
    "nodeId": "12",
    "endpoints": [{ "endpointId": 1, "commandId": "…", "outcome": "confirmed", "result": "confirmed", "reason": null }]
  }
}
```

`result` is the command's result (see [Phases and results](plugins/matter/data-model.md#phases-and-results)), `reason`
the refusal reason of a refused part, or `unexpected_error` when a part failed unexpectedly: that part is refused when
its command was never sent, and otherwise takes its command's result (uncertain while it has none). All parts of one run share one correlation ID, derived from the flow run, and the
command's audit entries carry the flow run and the node (`flowRunId`, `flowNodeId`), so the commands of a run can be
found together.
