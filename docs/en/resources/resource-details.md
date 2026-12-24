# Detail Page

<!-- llms-description: Tour of the page of a resource: start and end a session, see what needs attention, and reach history, people, maintenance and settings. -->

Every resource has its own page. The most important thing comes first: starting or ending a session. Below and beside it you find everything else about the machine.

![The page of a laser cutter as its managers see it: start button on the left, open tasks and tiles on the right](../../_media/app/en/resources-detail.webp)

## What You Find Where

| Place           | What is there                                                                           | Who sees it                                                   |
| --------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Top**         | Name, status, price, next booking and next service                                      | Everybody                                                     |
| **Overview**    | Session, documentation, own sessions; for managers also open tasks                      | Everybody                                                     |
| **History**     | [All sessions](resources/usage-tracking.md#usage-history)                               | Everybody, some only their own sessions                       |
| **People**      | [Introductions](resources/introductions.md) and roles                                   | Introducers, **Update Resources**, **Manage Resource Access** |
| **Maintenance** | [Requests, planned maintenance and schedules](resources/maintenance.md)                 | People who manage maintenance                                 |
| **Settings**    | [All settings](resources/creating-resources.md#changing-the-settings)                   | **Update Resources**                                          |
| **⋮** menu      | Pin to the [dashboard](end-user/dashboard.md), [QR code](resources/qr-codes.md), delete | Pin: everybody. The others: only with the permission for it   |

## Starting and Ending a Session

The first card always shows what is possible right now:

| Card shows                         | Meaning                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Start Using Resource**           | The machine is free                                                                                                                              |
| **End Session**                    | You are using it. Cost, meters and [automatic stop](resources/usage-tracking.md#automatic-stop-and-extending-a-session) are shown here, too      |
| **Resource currently in use by**   | Somebody else is using it. You can contact them, or use [**Takeover Resource**](resources/creating-resources.md#allow-takeover) if it is allowed |
| **In use 2/4**                     | A [shared machine](resources/usage-tracking.md#shared-machines-parallel-sessions) with free places                                               |
| **You need an introduction first** | You need an [introduction](resources/introductions.md#asking-for-an-introduction)                                                                |
| **Under maintenance**              | Nobody can start until the [maintenance](resources/maintenance.md) is done                                                                       |
| **Cannot start**                   | The setup is incomplete. Managers see the reason and how to fix it                                                                               |

**Report a problem** is on the same card. People who manage maintenance see **Instant maintenance** instead. Buttons from your [flows](flows/overview.md) also appear here.

## Running This Machine

Only people who look after the machine see this part. **Needs attention** lists what is wrong or due, the most urgent first, each with a button that leads to the solution. For example:

- an open [maintenance request](resources/maintenance.md#maintenance-requests) or a maintenance in the next 7 days
- a [device](devices/overview.md#devices-on-the-resource-page) that cannot be reached, or a device problem that blocks the machine. When it is solved, you can click **Mark as healthy**
- a [flow](flows/flow-editor.md#a-flow-that-is-stopped) that is stopped
- a missing setup that prevents sessions

The tiles below show the most important figure and open the details:

| Tile            | Shows                                                              | Who sees it                                       |
| --------------- | ------------------------------------------------------------------ | ------------------------------------------------- |
| **Meters**      | [Meters](flows/energy-metering.md) and their readings              | **Update Resources**                              |
| **Devices**     | Devices used in the flows of the machine                           | **Update Resources**                              |
| **Maintenance** | Open requests, next service, progress of schedules                 | People who manage maintenance                     |
| **Prices**      | What a session costs                                               | **Update Resources** or people who manage billing |
| **People**      | How many people are introduced                                     | Same as the **People** tab                        |
| **Usage**       | Sessions and hours this month                                      | People who manage the resource or its maintenance |
| **Settings**    | All settings, also the [documentation](resources/documentation.md) | **Update Resources**                              |

Parts that need the billing or maintenance module are missing without that license.

## On a Phone

The session card comes first in full size. Everything else is shown as small cards that open from the bottom of the screen.

## See Also

- [Creating and setting up resources](resources/creating-resources.md)
- [Using resources](end-user/using-resources.md): the guide for users
