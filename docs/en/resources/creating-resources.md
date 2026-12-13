# Creating Resources

<!-- llms-description: How to create, edit and delete a resource, which requires the Manage Resources permission. -->

You need the **Manage Resources** permission to create new resources.

## Creating a New Resource

1. Navigate to the resource overview (home page)
2. Click the **+** button
3. Fill in the form:

| Field                                                      | Required | Description                                                                                                                               |
| ---------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**                                                   | Yes      | Resource name (e.g. "Laser Cutter Trotec")                                                                                                |
| **Type**                                                   | Yes      | Machine or Door                                                                                                                           |
| **Description**                                            | No       | Detailed description                                                                                                                      |
| **Image**                                                  | No       | Photo of the resource (JPG, PNG)                                                                                                          |
| **Allow Takeover**                                         | No       | Next user can take over session without the previous user ending it. Only takes effect when **Max parallel sessions** is 1                |
| **Max parallel sessions**                                  | No       | Machines only: how many people may use the machine at the same time (1–1000, default 1). Doors ignore this setting                        |
| **Max session time**                                       | No       | Machines only: the longest a session may run (1 minute to 30 days, as hours and minutes). Empty means no limit. Doors ignore this setting |
| **Require duration estimate**                              | No       | Machines only: users must say how long they will use the machine at most when they start. Doors ignore this setting                       |
| **Default estimate for readers that cannot ask (minutes)** | No       | Machines only: used when an estimate is required and no max session time is set. Default 60 minutes                                       |

4. Click **Save**

<!-- TODO: Add screenshot of creation form -->

### Pictures at the reader

The **Image** of a resource also shows on an [Attractap Touch reader](attractap/using-the-reader.md#pictures-of-resources) with firmware 2.25.0 or later. The server prepares it for the small screen and cuts it around the main object: a saliency model (U²-Netp, Apache-2.0 licence) looks for the thing that stands out in the photograph, and each size of the picture is cut with a little space around it. When it finds nothing, the picture is cut from the centre. Nothing leaves your server; the model runs on its CPU.

- Photograph the **machine or door itself**, filling most of the picture, in good light and **without people** in the frame: the model picks whatever stands out, and a person in front of the machine can take its place.
- Use a landscape or square photo of at least 480 x 480 pixels. JPEG, PNG and WebP work, up to 50 megapixels.
- After you replace or remove the picture, readers show the new one within moments.

![Two test pictures, one per row: the photograph with the box the model found in green, then a square cut from the centre and one cut around the box, and on the right a wide header cut from the centre above one cut around the box. The cuts around the box keep the machine in view; the tall machine of the upper row is still cut at the top and bottom in the wide header.](../../_media/attractap/resource-pictures-crop-example.png)

> [!NOTE]
> The header of the details on the reader is wide (480 x 190 pixels). A tall machine does not fit into it: the header shows the middle of the machine, cut at the top and bottom. There is no setting for the cut. If you want a different one, upload a different picture, for example one taken from further away or with the machine filling a landscape frame.

### Max Parallel Sessions

By default, a machine can be used by one person at a time. If a machine can safely be used by several people simultaneously (for example a workbench or a shared tool station), raise **Max parallel sessions** in the resource settings under **Resource type and behavior** (with **Machine** selected), next to **Allow Takeover**.

- With the limit at **1** (the default), only one person can use the machine at a time.
- With a limit of **N**, up to N different people can each have their own active session at the same time. Each person can only have one active session per machine.
- When as many people as allowed are using the machine, further starts are refused with the message **Machine is full**.
- **Allow Takeover** only applies when the limit is 1. On a machine with a higher limit, takeover is not offered.
- Introduction, permission, [supervision mode](resources/introductions.md), forms, balance, maintenance and health state are checked for each person individually.

You can lower the limit at any time. Running sessions are never ended automatically; new starts are blocked until fewer sessions than the limit are active. If the new limit is below the number of currently active sessions, the settings page shows a hint. Raising the limit above 1 also shows a warning about flows.

> [!WARNING]
> [Flows](flows/overview.md) run for every session start, stop and project change, so a flow that switches power off when a session ends cuts the power for everybody on the machine unless it checks the number of active sessions. Meters and running time are split fairly between the people using the machine at the same time; the per-use fee and session time stay per person. Read [Shared machines](resources/usage-tracking.md#shared-machines-parallel-sessions) before enabling parallel sessions on a machine with power control or metered billing.

### Max Session Time and Duration Estimate

These settings stop people from blocking a machine for ever. You find them in the resource settings under **Resource type and behavior** (with **Machine** selected), next to **Max parallel sessions**. Doors ignore them and do not show them.

- **Max session time** is the longest a session may run. The server ends every session that reaches it, automatically.
- **Require duration estimate** makes the web app and capable readers ask, when a session starts (also on takeover, QR link and supervised start), how long the person will use the machine at most. The machine stops automatically when that time is up at the latest. While the session runs, the person can extend it with **+1 h**, **+2 h**, **+4 h**, **+6 h**, **+12 h**, **+24 h** or **Extend to maximum**.
- When both are set, neither the estimate nor any extension can take the session past the max session time. An estimate above the max is refused.
- **Default estimate for readers that cannot ask (minutes)** applies only when an estimate is required and no max session time is set. Readers that cannot ask (Attractap Lite Ethernet, the GL-S10 bridge, plugin readers and touch readers with older firmware) never refuse a start for a missing estimate. Their sessions end at the max session time, or at the default estimate when there is no max (60 minutes if you leave it empty). The default estimate must not be longer than the max session time.

The deadline is fixed when a session starts. Changing these settings affects only sessions started afterwards; running sessions are not changed. With parallel sessions, every person's session has its own deadline; a takeover gives the new person a fresh deadline (and requires their estimate). API clients that start sessions must send `estimatedDurationMinutes` on resources that require an estimate (see the [API reference](developer/api-reference.md#session-duration-and-extension)).

> [!WARNING]
> The automatic stop is a normal session end: [flows](flows/overview.md) run their stop branch, so a flow that switches power off cuts the power at the deadline, even in the middle of a job. Be careful with long jobs such as 3D prints and with shared machines (parallel sessions), where one person's automatic end runs the stop flow for the machine. Set generous limits, or make the flow check the number of active sessions. Billing is unchanged: the session simply ends at that time.

### Door Options

A door offers **Lock** and **Unlock** by default. In the resource settings under **Resource type and behavior** (with **Door** selected) you can change that:

- **Separate Unlock and Unlatch** adds a third action, **Unlatch**, for doors whose lock and latch are opened in two steps.
- **Access only** is for doors that cannot stay unlocked, for example one that opens briefly and closes again by itself. The door then has a single action, **Open**. Lock and unlatch are not offered and are refused from every place: the web app, readers and the API.

The two options cannot be combined: while one is on, the other is disabled. Only doors can be access only.

An Open is recorded as an unlock, so the usage history shows it as **Opened** and [flows](flows/overview.md) with the **Door unlocked** trigger run for it. The flow editor of an access-only door offers only that door trigger: its **Door locked** and **Door unlatched** triggers would never run. The history label follows the door's current setting: while a door is access only, the unlocks recorded before also show as **Opened**, and once the option is off again, its Opens show as **Unlocked**. Attractap readers with older firmware show **Unlock** for an access-only door; it opens the door. Their **Lock** is refused.

### Health Notifications

A resource that reports a [health](flows/node-types.md#health-changed) problem notifies the users with the **Manage Resource Maintenance** permission and the introducers and maintainers of the resource and its groups. They are notified by email, browser push and a message in the open app, as each of them chose under **Account** → **Notifications** → **Resource health**. A device that drops off for a few seconds would send "degraded" and "recovered" right after each other. The grace period prevents that.

In the resource settings under **Automation and support** → **Health notifications**, set the **Grace period (seconds)**. It applies to machines and doors. The default is 60 seconds, the maximum 86400 (24 hours).

- A problem must last the whole grace period before **Resource degraded** is sent. The message shows the reason that applies at that moment.
- If the problem is over within the grace period, nothing is sent: neither "degraded" nor "recovered".
- After "degraded" was sent, **Resource recovered** is sent immediately when the problem is over.
- **0** notifies every change immediately.
- The period counts the time without interruption and starts again with every new problem. A device that keeps dropping off for less than the grace period is never reported. Lower the value if you want to hear about that.
- A resource can have several health sources. Each has its own grace period timer and its own messages, so "recovered" for one source can arrive while another one still has a problem.
- A changed value applies from the next problem on.

Only the notifications wait. The health state, the block on new sessions, the [Health Changed](flows/node-types.md#health-changed) flow trigger, Attractap readers, plugins, SCADA (Sparkplug B), the user interface and the audit log change immediately.

> [!NOTE]
> Waiting notifications are kept in the memory of the API. A restart drops them: that problem is not reported as degraded, although its later recovery can still be reported. With several API instances, a recovery that another instance processes can send "recovered" although no "degraded" was sent.

## Editing a Resource

1. Open the resource [detail page](resources/resource-details.md)
2. Open the **Settings** tab (people who may manage resources)
3. Change the desired fields
4. Save the changes

## Deleting a Resource

1. Open the resource detail page
2. Click **Delete**
3. Confirm the deletion

> [!WARNING]
> Deleting a resource also removes all associated introductions, usage history and flows. This action cannot be undone.

## See Also

- [Detail Page](resources/resource-details.md)
- [Adding Documentation](resources/documentation.md)
- [Managing Introductions](resources/introductions.md)
