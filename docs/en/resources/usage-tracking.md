# Usage Tracking

<!-- llms-description: How sessions work: start and end, automatic stop and extending, takeover, shared machines, projects, and who sees the usage history. -->

Attraccess records every use of a machine as a **session**: who, from when to when, and for which project. This page explains how sessions behave. A step-by-step guide for users is under [Using resources](end-user/using-resources.md).

```mermaid
flowchart TD
  accTitle: The life of a session
  A[Start] --> B[Session runs]
  B -->|extend| B
  B -->|the user ends it| E[Session is in the history]
  B -->|the time is up| E
  B -->|somebody takes over| E
  B -->|a manager ends it| E
```

## Starting and Ending

- **Start Using Resource** starts a session, **End Session** ends it. Both are on the page of the resource, on [Attractap readers](attractap/using-the-reader.md) and through a [QR code](resources/qr-codes.md).
- The arrow next to the button offers **Start with Notes** and **End with Notes**.
- Depending on your settings, people also choose a project, estimate the duration, fill in a [form](forms/overview.md) or need a [supervisor](resources/introductions.md#supervision-mode).

If the button is disabled and the status says **Cannot start**, the setup is incomplete, for example because no flow measures a [meter](flows/energy-metering.md) that is billed. People who manage the resource see the reason and a button that leads to the fix.

### Ending Somebody Else's Session

Introducers, maintainers, people with **Update Resources** and the supervisor of a session can end it: click **Stop …'s session…** on the page of the resource. The session ends at once.

If the machine asks for a [form](forms/overview.md) at the end, you can click **Skip form**: you often do not know the answers. For your own session you always have to fill it in.

If [takeover](resources/creating-resources.md#allow-takeover) is allowed, everybody who may use the machine can click **Takeover Resource**. This ends the other session and starts their own.

### If a Session Cannot Be Ended

Often a [flow](flows/device-nodes.md#when-a-node-fails) switches the machine off when a session ends. If the device does not answer or refuses, the session keeps running, and a dialog says why.

```mermaid
flowchart TD
  accTitle: What happens when a device keeps a session from ending
  A[First try fails] --> B[Session keeps running]
  B -->|Retry| C{Device reacts?}
  C -->|yes| D[Session ends as usual]
  C -->|no| E[Session ends, the machine gets maintenance]
```

| Button              | What it does                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| **Retry**           | Tries again. Notes and form answers are kept                                                              |
| **Contact manager** | Sends a ready-made message to everybody who manages the machine                                           |
| **Force end**       | Ends the session at once, without maintenance. Only for introducers, maintainers and **Update Resources** |

- What happens after the second failed try is a [setting of the machine](resources/maintenance.md#when-a-session-cannot-be-ended). Without the **maintenance** module in your license, the session keeps running until a try works or somebody forces the end.
- If a flow locks an [iPad](devices/companion-ipad.md) at the end, the session always keeps running until the iPad is locked. Open the Attraccess app on it, then try again.
- It does not matter who tries, or where. A try at the reader counts like one in the web app.
- If the time is up, Attraccess tries by itself every minute, by the same rules.
- A flow that refuses the end on purpose, with the node [**Error**](flows/node-types.md#error), always wins. Then not even **Force end** helps. The same goes for a mistake in the flow, such as a template that does not work.

> [!WARNING]
> After a session has ended this way, **the machine may still be on**. Go there and check.

## Automatic Stop and Extending a Session

A session ends by itself if the machine has a [max session time or asks for an estimate](resources/creating-resources.md#max-session-time-and-duration-estimate).

- The page shows **Stops automatically at …** with a countdown.
- **+1 h** to **+24 h** and **Extend to maximum** extend the session, up to the max session time.
- The person gets a message 15 and 5 minutes before the end. A Touch reader at the machine [warns, too](attractap/using-the-reader.md#warnings-before-an-automatic-stop).
- When the time is up, the session ends within about a minute and is billed as usual. Forms for the end are skipped.
- A machine whose flow locks an [iPad](devices/companion-ipad.md) is an exception: while the Attraccess app on the iPad is closed, the session keeps running and may keep costing money.

> [!WARNING]
> A flow that switches off the power at the end of a session also does so at an automatic stop, even in the middle of a print.

After a takeover, the new person starts with the full time.

## Shared Machines (Parallel Sessions)

If a machine allows [several sessions at once](resources/creating-resources.md#max-parallel-sessions), everybody starts and ends their own session. The page shows **In use 2/4** and the list **Other active sessions**. People who may end other sessions find **End Session** next to each entry.

### Who Pays for What

- **Session time and the fee per use** are charged to each person for their own session.
- **Energy, other meters and running time** are shared equally between the people working at that moment.

For example, a machine uses 8 kWh, and one kWh costs 30 credits:

| Who is working | Energy used | Person A       | Person B        |
| -------------- | ----------- | -------------- | --------------- |
| Only A         | 2 kWh       | 2 kWh          |                 |
| A and B        | 2 kWh       | 1 kWh          | 1 kWh           |
| Only B         | 4 kWh       |                | 4 kWh           |
| **To pay**     | **8 kWh**   | **90 credits** | **150 credits** |

The receipt shows each person's share, see [Billing transactions](billing/transactions.md#shared-sessions). How to give each person their own meter is described under [Meters on shared machines](flows/energy-metering.md#meters-on-shared-machines).

### Machine Hours and Person Hours

Say A works from 10:00 to 12:00 and B from 11:00 to 13:00 on the same machine:

| Figure                           | Meaning                                                   | Example |
| -------------------------------- | --------------------------------------------------------- | ------- |
| **Person hours**                 | All sessions added up                                     | 4 hours |
| **Machine hours with a session** | Time in which at least one session was running            | 3 hours |
| **Machine running time**         | Time the machine was really running, if a flow reports it |         |

You find these figures in the **Usage** tile of the resource, in the statistics of a [project](projects/overview.md#usage-statistics) and in the [CSV export](resources/csv-export.md#resource-hours-summary).

## Linking Sessions to Projects

People can choose one of their [projects](projects/overview.md) when they start. After the session, its owner can still change the project in the history.

### Changing the Project of a Running Session

1. Open the page of the resource.
2. In your running session, click **Change project**.
3. Choose another project, or **No project**.
4. Choose what the change applies to, and confirm.

![The Change project dialog with the choice between Whole session and Split from now](../../_media/app/en/resources-change-project.webp)

|                      | **Whole session**                 | **Split from now**                               |
| -------------------- | --------------------------------- | ------------------------------------------------ |
| **Use it when**      | You chose the wrong project       | You start working on something else              |
| **New project gets** | Everything so far and from now on | Only what you use from now on                    |
| **History shows**    | One entry                         | Two entries, the second marked as a continuation |
| **Billing**          | Nothing changes                   | The part so far is billed now                    |

The machine keeps running in both cases, and the automatic stop stays the same. Only the person whose session it is can change its project. You can also do this [at a Touch reader](attractap/using-the-reader.md#change-the-project-of-a-running-session).

#### Split From Now

- Whether the second part costs a new fee per use is set in the [billing settings](billing/configuration.md#charging-when-a-session-is-split-between-projects).
- If a meter that is billed cannot be read at that moment, the split is refused and the session continues under the old project.
- Later, **Whole session** changes only the part since the last split. You can change earlier parts in the history.

## Usage History

The **History** tab lists all sessions of a resource, the newest first. Click a row to see its details, notes and form answers.

![The History tab with a list of sessions](../../_media/app/en/resources-history.webp)

| Who                                                                                                                  | Sees                                                                            |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| People introduced to the resource, its introducers and maintainers, **Update Resources**, **Manage Resource Access** | All sessions                                                                    |
| Everybody else                                                                                                       | Their own sessions and those of [projects](projects/overview.md) they belong to |

People with **Update Resources** first see only their own sessions. Set **Sessions of** to **All users** to see the others.

Whether people can see that a machine is in use right now, and by whom, is a [separate setting](settings/overview.md#resource-activity-visibility).

## See Also

- [CSV Export](resources/csv-export.md): evaluate sessions in a spreadsheet
- [Projects](projects/overview.md)
- [Billing](billing/overview.md)
