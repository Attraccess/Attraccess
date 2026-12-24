# Creating Resources

<!-- llms-description: How to create, set up and delete a machine or door: shared use, takeover, time limits, door options, pictures and health messages. -->

Before anybody can start a machine or open a door with Attraccess, Attraccess has to know it, as a **resource**. That takes only a name and a type. Everything else is set afterwards in its settings.

Which settings suit which machine: [Setting Up Machines Well](best-practices/machines.md).

## Creating a New Resource

You need the **Create Resources** permission.

1. Open **Resources** in the sidebar.
2. Click **Create resource**.
3. Enter a **Name** and choose **Machine** or **Door**.
4. Click **Create and open**. To add several in a row, open the arrow next to it and choose **Create and add another**.

![The Create resource panel with a name and the choice between Machine and Door](../../_media/app/en/resources-create.webp)

> [!TIP]
> Nobody can use the new resource yet, except people who manage resources. The next step is to [introduce people](resources/introductions.md).

## Changing the Settings

You need the **Update Resources** permission.

1. Open the resource and its **Settings** tab.
2. Choose a setting, or type a word into **Find a setting…**.
3. Change it and click **Save changes**.

![The Settings page of a resource with a search field and the groups General and Access and usage](../../_media/app/en/resources-settings.webp)

| Setting                        | What you do there                                                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| **Details**                    | Name, description and [picture](#pictures-at-the-reader)                                                                      |
| **Resource type and behavior** | Shared use, takeover and time limits of a [machine](#machine-options), or the options of a [door](#door-options)              |
| **Metadata**                   | Your own notes as name and value, for example a cost center. The [CSV export](resources/csv-export.md) and flows can use them |
| **Retraining**                 | When [introductions expire](resources/introductions.md#retraining)                                                            |
| **Supervision**                | Whether people may or must work [under supervision](resources/introductions.md#supervision-mode)                              |
| **Attractap display**          | What plugins show on Attractap readers                                                                                        |
| **Groups**                     | The [groups](resources/resource-groups.md) of the resource                                                                    |
| **Forms**                      | [Forms](forms/overview.md) people fill in                                                                                     |
| **Flows**                      | [Flows](flows/overview.md), for example to switch the power                                                                   |
| **Health notifications**       | When a device problem is [reported](#health-notifications)                                                                    |
| **Diagnostics**                | When the machine was recorded as running or idle                                                                              |

## Machine Options

Open **Settings** → **Resource type and behavior**.

![Machine options: the Machine OK question, takeover, number of parallel sessions, maximum session time and duration estimate](../../_media/app/en/resources-behavior-machine.webp)

### Allow Takeover

With **Allow Takeover**, the next person can take over the machine without waiting for the current one to end their session. Good for machines where people forget to sign off. The old session ends, a new one starts, and the previous person is notified.

Takeover only works while **Max parallel sessions** is 1.

### Max Parallel Sessions

Raise **Max parallel sessions** when several people can safely work at the same machine at the same time, for example at a workbench. The default is 1, the maximum 1000.

- Everybody has their own session, and only one per machine.
- When all places are taken, others see **Full** and cannot start.
- You can lower the number at any time. Running sessions continue.

> [!WARNING]
> [Flows](flows/overview.md) run for every single session. A flow that switches off the power at the end of a session cuts it for everybody else, too, unless it checks the [number of active sessions](flows/payloads-variables-templates.md#active-sessions-on-shared-machines). The settings page warns you and offers **Check the flows**.

How costs are shared is explained under [Shared machines](resources/usage-tracking.md#shared-machines-parallel-sessions).

### Max Session Time and Duration Estimate

Both settings keep a machine from being blocked forever.

- **Max session time** is the longest a session may run, up to 720 hours (30 days). Empty means no limit.
- **Require duration estimate** asks everybody at the start how long they need. The session ends after that time. People can [extend it](resources/usage-tracking.md#automatic-stop-and-extending-a-session) while it runs, but never past the max session time.
- **Default estimate for Attractaps that cannot ask (minutes)** is used by readers without a screen when there is no max session time. Empty means 60 minutes.

Changes apply to sessions started afterwards.

> [!WARNING]
> When the time is up, the session ends like any other. A flow that switches off the power does so even in the middle of a job. Set generous limits for long jobs such as 3D prints.

### Ask 'Machine OK?' When a Session Ends

This question is on for every machine. See [“Is the machine OK?”](resources/maintenance.md#is-the-machine-ok-when-a-session-ends).

### When a Device Keeps a Session From Ending

Choose what happens when a session cannot be ended for the second time, because a device does not react: start a maintenance, request one, or keep the session running. See [When a session cannot be ended](resources/maintenance.md#when-a-session-cannot-be-ended).

## Door Options

A door has the buttons **Unlock** and **Lock**. You can change that under **Settings** → **Resource type and behavior**:

| Option                          | Buttons                           | Use it for                                           |
| ------------------------------- | --------------------------------- | ---------------------------------------------------- |
| None                            | **Unlock**, **Lock**              | A door that stays unlocked until somebody locks it   |
| **Separate Unlock and Unlatch** | **Unlock**, **Lock**, **Unlatch** | A door whose lock and latch open in two steps        |
| **Access only**                 | **Open**                          | A door that opens briefly and closes again by itself |

![The page of a door with the buttons Lock, Unlock and Unlatch](../../_media/app/en/resources-door.webp)

You can choose only one of the two options. What the buttons do is set in a [flow](flows/overview.md). An **Open** runs the flows for **Door unlocked** and appears in the history as **Opened**.

## Pictures at the Reader

The picture of a resource also appears on [Attractap Touch readers](attractap/using-the-reader.md#pictures-of-resources). Attraccess cuts it to fit the small screen and looks for the main object by itself. This happens on your own server.

- Photograph the machine itself, large in the frame, in good light and without people.
- Use a landscape or square photo of at least 480 × 480 pixels (JPEG, PNG or WebP).
- If a tall machine is cut off, upload a photo taken from further away.

![Two photos with the found machine marked by a green box, and next to each the cut from the center and the better cut around the box](../../_media/attractap/resource-pictures-crop-example.png)

## Health Notifications

When a connected device [reports a problem](flows/node-types.md#health-changed), the resource is blocked at once. Attraccess then tells its introducers and maintainers and everybody with **Manage Resource Maintenance**.

Some devices drop off for a few seconds and come back. The **Grace period (seconds)** under **Settings** → **Health notifications** keeps such short dropouts from causing messages:

- A problem is reported only when it lasts longer than the grace period. The default is 60 seconds, the maximum 86400 (24 hours).
- **0** reports every problem at once.
- A device that keeps dropping off for less than the grace period is never reported. Lower the value if you want to know.

> [!NOTE]
> Restarting the server drops messages that are still waiting.

## Deleting a Resource

You need the **Delete Resources** permission.

1. Open the resource.
2. Open the **⋮** menu and choose **Delete**.
3. Confirm.

> [!WARNING]
> You cannot undo this. The resource, its history and its settings disappear from the app. Its past hours still count in the [Resource Hours Summary](resources/csv-export.md#resource-hours-summary) export.

## See Also

- [The page of a resource](resources/resource-details.md)
- [QR codes](resources/qr-codes.md)
