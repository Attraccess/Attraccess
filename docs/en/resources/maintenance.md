# Maintenance

<!-- llms-description: Block a machine for maintenance, let people report problems, and set up schedules that start a maintenance by usage hours, sessions or time. -->

Keep track of what needs care: block a machine at once, plan work ahead, let people report problems, and let Attraccess remind you by itself.

![The Maintenance tab: the numbers at a glance, an open request with the buttons Start maintenance and Dismiss, and the upcoming maintenance](../../_media/app/en/resources-maintenance.webp)

> [!NOTE]
> Everything on this page needs the **Maintenance** module (`maintenance`) in your license. While the module is missing or [switched off](settings/overview.md#modules), maintenance blocks nothing and is shown nowhere. The entries are kept and apply again when the module returns.

While a maintenance is active, nobody can start a session, except the people who may manage maintenance. They can still use the machine to repair and test it. A session that is already running continues.

## Permissions

You can manage the maintenance of a resource if you are its [introducer or maintainer](resources/introductions.md#roles), directly or through a group, or if you have the **Manage Resource Maintenance** permission.

## Blocking a Machine Right Now

1. Open the resource.
2. Click **Instant maintenance**.
3. Enter a reason if you like. Everybody can read it, also at the reader.
4. Click **Start now**.

![The Instant maintenance dialog with a reason](../../_media/app/en/resources-instant-maintenance.webp)

When the work is done, open the **Maintenance** tab and click **Mark as done**. Only then can others use the machine again. You can also [do both at a Touch reader](attractap/using-the-reader.md#maintenance-at-the-reader).

## Planning a Maintenance

1. Open the **Maintenance** tab of the resource.
2. Click **New maintenance**.
3. Choose the **Start time**. If you know how long it takes, turn on **Expected end known?** and enter the **Expected end**.
4. Enter a reason if you like and click **Save**.

The machine is blocked from the start time on. The expected end is only information for others: the machine stays blocked until somebody clicks **Mark as done**, and is marked **Overdue** in the meantime.

## Maintenance Requests

Everybody who notices a problem can report it. You then decide what to do.

```mermaid
flowchart TD
  accTitle: What happens to a reported problem
  A[Somebody reports a problem] --> B[Introducers and maintainers are notified]
  B --> C{Your decision}
  C -->|Start maintenance| D[Machine is blocked]
  C -->|Dismiss| E[Machine stays in use]
  D -->|Mark as done| F[Machine is free again]
```

- **To report:** click **Report a problem** on the page of the resource, describe **What's wrong?** and click **Send request**. This also works [at a Touch reader](attractap/using-the-reader.md#report-a-problem).
- **To decide:** open the **Maintenance** tab, then click **Start maintenance** or **Dismiss**.

![The Request maintenance dialog with a short description of the problem](../../_media/app/en/resources-report-problem.webp)

> [!NOTE]
> If you start a maintenance from a request, the text of the request becomes its reason. Everybody can read it.

### “Is the machine OK?” when a session ends

When people end their own session, Attraccess asks **Is the machine OK?** With **Needs maintenance** they describe the problem, and it reaches you as a request as soon as the session has ended.

![The question Is the machine OK with the answers Machine is OK and Needs maintenance](../../_media/app/en/resources-machine-ok.webp)

- The question comes in the web app and on Attractap Touch readers. It does not come when a session ends by itself, through **End all**, a QR code or a flow.
- People who manage the maintenance of the machine are not asked.
- To turn it off, open **Settings** → **Resource type and behavior** and switch off **Ask 'Machine OK?' when a session ends**.

### When a session cannot be ended

A device that should switch the machine off can be unreachable. The session then keeps running, and people can try again. If the second try fails too, Attraccess ends the session, so nobody keeps paying for it. The machine may still be on, so somebody should look after it. You choose what happens:

| Choice                          | After the second failed try                                        |
| ------------------------------- | ------------------------------------------------------------------ |
| **End and start maintenance**   | The session ends, and the machine is blocked at once               |
| **End and request maintenance** | The session ends, and you get a request. This is the normal choice |
| **Keep the session running**    | Nothing ends. People can try as often as they like                 |

Set it under **Settings** → **Resource type and behavior** → **When a device keeps a session from ending**. While a flow locks an [iPad](devices/companion-ipad.md) at the end of a session, the choice is fixed on **Keep the session running**. More about it: [If a session cannot be ended](resources/usage-tracking.md#if-a-session-cannot-be-ended).

## Maintenance Schedules

With a schedule, nobody has to keep a list of when the next service is due. It counts hours, sessions or days and starts a maintenance by itself when the limit is reached.

```mermaid
flowchart LR
  accTitle: When a scheduled maintenance becomes due
  A[Schedule counts] -->|limit reached| B[Machine is blocked]
  B -->|Mark as done| C[Count starts at zero]
  C --> A
```

> [!WARNING]
> When the limit is reached, the machine is blocked right away. A running session continues, but nobody can start a new one until you click **Mark as done**.

### Creating a Schedule

1. Open the **Maintenance** tab of the resource.
2. Click **New schedule**.
3. Enter a **Name**, for example "Clean the lens".
4. Choose the **Trigger type** and the limit.
5. Click **Save**.

![The form for a new schedule with name, trigger type and limit](../../_media/app/en/resources-maintenance-schedule.webp)

| Trigger type      | Counts                             | Example            |
| ----------------- | ---------------------------------- | ------------------ |
| **Usage hours**   | How long the machine has been used | Every 50 hours     |
| **Usage count**   | How many sessions there have been  | Every 200 sessions |
| **Time interval** | How much time has passed           | Every 90 days      |

For **Usage hours** you also choose what counts as use:

- **Session duration**: the time of all sessions.
- **Operating duration**: the time the machine was really running, even without a session. A [flow](flows/overview.md) must report when the machine runs.

A machine can have several schedules, for example every 50 hours and every 6 months. Attraccess checks them every few minutes. The first count starts when the resource was created.

In the menu of a schedule you can **Edit**, **Pause**, **Resume** or **Delete** it. A paused schedule does not block the machine, but keeps counting.

## What Needs Attention

People who manage maintenance see the progress of every schedule on the page of the resource. From 85 % the bar changes its color. **Needs attention** lists open requests, maintenance in the next 7 days and schedules that are due.

## See Also

- [The page of a resource](resources/resource-details.md)
- [Health notifications](resources/creating-resources.md#health-notifications): when a device reports a problem
