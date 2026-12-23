# Using Reservations

<!-- llms-description: How members book a machine on the web or at the reader, check in, change or cancel a booking, and how managers approve bookings. -->

> [!NOTE]
> Only available when the **Reservations** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Book a machine in advance, on the web or at the reader, and it is yours for that time.

## Booking on the web

1. Open the page of the machine.
2. Select **Reserve** in the section **This week**.
3. Choose how long you need it.
4. Choose a day. The calendar shows which days are mostly free.
5. Choose one of the free times.
6. Select **Reserve 10:00** (the button names your time).

![The booking dialog with duration, calendar and free times](../../../_media/app/en/reservations-book.webp)

If the button says **Request**, a manager has to approve the booking first. You get a message as soon as they have decided.

**A different time:** select **Other time on this day**. Drag your time along the bar, or enter start and duration.

![The bar of the day with free and reserved times and your own time](../../../_media/app/en/reservations-book-other-time.webp)

If somebody else takes the time while you choose, nothing is booked. The dialog tells you and selects the nearest free time.

### If you can't book

The dialog says why. Usual reasons:

- Your role: a manager decides per machine who can book.
- You already have the highest number of bookings for this machine. Change or cancel one.
- The time is too short, too long, too soon or too far ahead, or outside the bookable hours.

**Maintenance** does not stop you from booking, but the dialog warns you: if it lasts longer, you cannot start the machine and the booking is released.

## Booking at the reader

You can book at an Attractap Touch. You only need your card.

1. Hold up your card and tap the machine.
2. Tap **Reserve**. If you already have bookings here, tap **New booking**.
3. Tap a day.
4. Choose how long and one of the suggested times.
5. Tap the button with the time, for example **Reserve 18:00**.
6. Check the time and confirm.

| Suggested times                                                                                               | Any other time                                                                                                       |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| ![Reader with four durations and four suggested times](../../../_media/attractap/en/reserve-suggestions.webp) | ![Reader with the bar of the day and buttons for start and duration](../../../_media/attractap/en/reserve-time.webp) |

For any other time, tap **Other time** and set start and duration with **-** and **+**.

**Change or cancel:** tap **Reserve** again, then your booking.

| Your bookings                                                                                      | One booking                                                                                                                |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| ![Reader with a list of your own bookings](../../../_media/attractap/en/reserve-own-bookings.webp) | ![Reader with a booking and the buttons Change time and Cancel booking](../../../_media/attractap/en/reserve-booking.webp) |

The reader shows only your own bookings, and you get a message about every change. If it wasn't you, somebody has your card: tell your workshop. More about the reader: [Reserve a machine](attractap/using-the-reader.md#reserve-a-machine).

## Check in: just start the machine

You check in by starting the machine. That works from a few minutes before your booking until it ends.

```mermaid
flowchart LR
  accTitle: Check-in with the preset times for a booking at 14:00
  early[From 13:45: you can start] --> begin[14:00: booking begins]
  begin --> late[14:15: still not started?]
  late --> gone[No show: free for others]
```

The times in the picture are the preset ones; your confirmation names those of your machine. A session of yours that is already running counts too. Doors and some machines need no check-in: there the booking stays until its end.

## Your bookings

**Reservations** in the sidebar shows your bookings as a calendar. Choose **Day**, **Week** or **Month**, and **Row per resource** or **One calendar**. Click a booking to change, cancel or end it.

| Status                   | Meaning                                                                           |
| ------------------------ | --------------------------------------------------------------------------------- |
| **Waiting for approval** | A manager decides. Nobody else can book the time, but the machine can be started. |
| **Confirmed**            | The time is yours.                                                                |
| **Rejected**             | A manager declined.                                                               |
| **Expired**              | Nobody decided before the start.                                                  |
| **No show**              | You did not check in in time.                                                     |
| **Cancelled**            | You or a manager cancelled it.                                                    |
| **Completed**            | It is over.                                                                       |

By default you see only bookings that are pending or confirmed. For the others, choose **All statuses**.

### Changing a booking

1. Open the booking and select **Change time**.
2. Choose the new time and select **Save new time**.

- You keep the old time until the new one is yours.
- If the machine needs approval, select **Request new time**. Until a manager decides, both times are kept for you. **Withdraw change** takes the request back.
- Shortening never needs approval.
- Once it runs, only the end can change, and you can extend it only if the time after it is free.

### Cancelling a booking

Open the booking, select **Cancel booking** and confirm. The time is free for others right away. This cannot be undone.

### Finished early?

If you stop the machine before your booking ends, you are asked whether you want to keep the rest:

- **Keep the rest:** the booking stays, for example during a break. This also happens if you don't answer.
- **Free rest:** others can use the machine now.

You can also open the booking and select **End now and free the rest**.

## If a machine is reserved

```mermaid
flowchart TD
  accTitle: Can I start a machine that others have booked?
  start[You want to start] --> running{Does somebody's booking run now?}
  running -- Yes --> no[You cannot start]
  running -- No --> soon{Does one start soon?}
  soon -- No --> go[Machine starts]
  soon -- Yes --> ask[You are asked: Start anyway?]
```

- "Soon" is one hour unless a manager set something else. Please finish before the booking starts.
- A booking of your own never stops you.
- Managers and maintainers can start despite a booking after a confirmation. The person who booked is told.
- If a supervisor starts the machine for you, nobody can answer the question. The start is then refused.

### Who sees who booked

Whoever may see [who is using a machine](settings/overview.md#resource-activity-visibility) also sees who booked it. Everyone else only sees **Reserved**. Notes and reasons are only for you and the managers.

### Machines with several places

If several people can use a machine at the same time, a booking takes **one place**. The machine is only blocked for you once all places are in use or reserved. You cannot hold two bookings for the same time.

## Approval

For managers of a machine:

1. Open **Reservations → To approve**.
2. Open the **⋮** menu of a request, or click it to see the details.
3. Select **Approve** or **Reject**. You can add a reason.

![The list of requests that wait for approval](../../../_media/app/en/reservations-approvals.webp)

A request that nobody decides on expires when the booking should start. With **All** above the calendar you see every booking of your machines. If you change somebody's booking, it applies at once and the person is told.

## Attractap readers

A reader with a display shows when the machine is reserved, also before anybody holds up a card:

| The reader shows            | Meaning                                  |
| --------------------------- | ---------------------------------------- |
| **Free until 14:00**        | The next booking starts at 14:00.        |
| **Reserved until 16:00**    | A booking is running.                    |
| **Res., check in by 14:15** | It is released if nobody starts by then. |
| **2 of 3 slots reserved**   | One place is still free.                 |

- Names appear only after you hold up your card, and only if you may see them.
- If a booking starts soon, the reader asks before it starts the machine. No answer means no.
- If you stop early, it asks whether to keep the rest. No answer keeps the booking.

**Readers without a display** (Attractap Lite) cannot ask. By default they refuse the start if a booking begins soon; managers can [change that](attractap/reader-ui.md#readers-without-a-screen).

## Messages

You get messages in the app, on your phone and by email, as set in your notification preferences.

| When                            | Message                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| After booking or a decision     | Confirmed, rejected or expired, with the rules for the check-in                                         |
| Two days before                 | **Are you still coming?** with **Yes, I'm coming** and **Cancel booking**. No answer keeps the booking. |
| One day before                  | Reminder                                                                                                |
| Booking changed or cancelled    | What happened, also if it was you                                                                       |
| Maintenance or a problem        | If it affects your booking. The booking stays.                                                          |
| Another booking starts soon     | If you are using the machine: please finish in time                                                     |
| Somebody still uses the machine | At the start of your booking, to both of you                                                            |
| Somebody started despite it     | Who it was                                                                                              |

The question two days before also appears on the page **Reservations**. If you booked at shorter notice, you don't get it.

A link in an email only opens the page. Nothing changes until you confirm there.

## Calendar feeds (iCal)

A feed shows bookings in your own calendar app, such as the one on your phone.

1. Open your account page or **Reservations** and select **New feed**.
2. Enter a name and choose what the feed contains, for example **Only my own bookings**.
3. Select **Create feed**.
4. Select **Copy link** right away: it is shown only once.
5. In your calendar app, add a calendar from a web address and paste the link.

![The dialog for a new feed with a name and a choice of bookings](../../../_media/app/en/reservations-feed.webp)

> [!WARNING]
> Anybody who has the link can read the calendar without signing in. If it gets into the wrong hands, choose **Regenerate** (new link, the old one stops) or **Revoke** (the feed ends).

Requests that still wait for approval appear as tentative. You can have up to 20 feeds, and they show only machines you may see. All times follow the clock of the server.
