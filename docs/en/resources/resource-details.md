# Detail Page

<!-- llms-description: Describes the resource detail page: the action card, the summary cards and drawers, and the region for people who run the machine. -->

The resource detail page puts the thing you came for first: starting or ending a session. Everything else is a card that shows the most important value and opens the details.

<!-- TODO: Add screenshot of detail page -->

## Header

- **Name** of the resource with a status: **Available**, **In use**, **In use by you**, **Under maintenance** or **Cannot start**
- **Description** of the resource
- One line of facts: price (when [billing](billing/overview.md) applies), next booking (with the Reservations plugin), next service (for people who may see maintenance) and the [resource groups](resources/resource-groups.md)
- The **⋮ menu**: pin the resource to the dashboard, show the QR code, delete the resource (each only if you may)

The tabs are **Overview**, **History**, **People**, **Maintenance** and **Settings**. You see only the tabs you may use; **Settings** needs the permission to manage resources.

## The action card

The first card of the Overview tab holds everything about using the resource.

- **Start Using Resource**, **End Session** and **Takeover Resource** (if the resource allows takeover)
- **Stop Alex's session…** (with the name of the person using the resource) for resource managers, introducers, maintainers and the supervisor of the session; it asks before it ends that person's session
- The cost of your running session and its meter values
- The buttons of the resource's [flows](flows/overview.md)
- **Report a problem**, or **Instant maintenance** for people who may do that
- While a maintenance is active, the maintenance instead of the start button

Depending on configuration, you may need to fill in a [form](forms/overview.md) when starting, taking over or ending a session.

### Without an introduction

The card says **You need an introduction first** and lists the introducers. **Ask …** opens a conversation with them with a first message ready to send, see [Asking for an introduction](resources/introductions.md#asking-for-an-introduction). If the resource has documentation, **Read the safety rules first** opens it.

### Cannot start

If the setup of the resource would refuse every session (for example a billed meter that no flow measures), the status shows **Cannot start**, the start button is disabled and the card says **Sessions cannot start right now**. People who manage the resource see the reason and get a fix button under **Needs attention**. Everybody else reads that the machine is not fully set up yet.

### Machines with parallel sessions

If the machine allows more than one [parallel session](resources/creating-resources.md#max-parallel-sessions), or its limit was lowered while several sessions still run, the action card shows:

- **Your own session** with an **End Session** button
- **Other active sessions** as a list with user, start time and supervisor (if any). Resource managers, introducers, maintainers and the supervisor of a session see an **End Session** button for each entry to end that person's session
- **In use k/N** while other people use the machine, with the **Start Using Resource** button while there is room for another person and you do not have a session yet
- **Full (N/N)** when as many people as allowed are using the machine

Everybody starts and stops their own session. Stopping without picking an entry from the list ends your own session and never someone else's. Maintenance and health state only block new starts; running sessions continue and can be stopped normally. The view updates live without reloading.

> [!WARNING]
> On a machine with parallel sessions, flows run for every session start and stop, and meters and running time are charged to a single session only. See [Shared machines](resources/usage-tracking.md#shared-machines-parallel-sessions).

### Automatic stop

If the machine has a max session time or requires a duration estimate, the action card shows **Stops automatically at HH:MM** with a live countdown and the extend buttons (**+1 h** to **+24 h**, **Extend to maximum**). See [Automatic stop and extending a session](resources/usage-tracking.md#automatic-stop-and-extending-a-session).

## Cards for everyone

| Card                 | Content                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| **This week**        | Bookings, with the [Reservations plugin](plugins/reservations/using-reservations.md)               |
| **Before you start** | The documentation of the resource, with the number of safety steps                                 |
| **You**              | Your balance, the prices, a cost estimate and your own recent sessions, with a link to the history |

Plugins can add their own cards. A card without content is not shown.

## Running this machine

People who run the machine get a second region. It starts with **Needs attention**: everything that is wrong or due, the most urgent first, each with a button that fixes it. The tabs also show **N need attention**, which opens the full list.

Needs attention lists, for example:

- sessions cannot start, or a billed meter is not configured
- operating time tracking is set up but still waiting for its first signal
- an **Unhealthy** [health state](resources/overview.md) entry, with **Mark as healthy**
- open [maintenance requests](resources/maintenance.md#maintenance-requests), maintenance within the next 7 days, and maintenance schedules that are due
- [devices](devices/overview.md#devices-on-the-resource-page) of the flows that are not reachable, report a fault, need attention or no longer exist
- flows that are [stopped](flows/flow-editor.md#a-flow-that-is-stopped) until somebody repairs them
- problems reported by plugins

Meters and operating time tracking are optional. A resource without them gets no item here.

Below it are the tiles. Which ones you see depends on your rights:

| Tile            | Who sees it                                         | Content                                                                                                                |
| --------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Meters**      | Manage resources                                    | The [meters](flows/energy-metering.md) and their readings                                                              |
| **Devices**     | Manage resources                                    | The [devices](devices/overview.md#devices-on-the-resource-page) used in the resource's flows: status, values, problems |
| **Maintenance** | People who may manage maintenance                   | Open requests, next planned maintenance, schedule progress                                                             |
| **Prices**      | Manage resources or billing                         | The price of a session                                                                                                 |
| **People**      | Introducers, resource access or resource management | Introduced users and introducers                                                                                       |
| **Usage**       | Manage resources or maintenance                     | Sessions and operating time this month                                                                                 |
| **Settings**    | Manage resources                                    | Every settings page of the resource, including documentation, flows, forms and groups                                  |

The devices of all plugins (Shelly, Matter, WAGO and others), your HTTP and MQTT devices and Companion PCs share the one tile **Devices**. It appears as soon as a flow of the resource uses a device.

An introducer without other rights sees only **People**. Without the **maintenance** or **billing** license module the parts that need it are not shown.

## Desktop and phone

On a wide screen the action card, **This week** and **Before you start** are in the left column, the manager region and **You** in the right one.

On a phone the name is in the app bar, the status and facts are below it, and the action card follows at full size. All other content appears as small cards in two columns that open a sheet from the bottom. The manager region comes last; its **Needs attention** card quotes the most urgent problem.

## See Also

- [Creating Resources](resources/creating-resources.md)
- [Introductions](resources/introductions.md)
- [Flows](flows/overview.md)
- [Forms](forms/overview.md)
