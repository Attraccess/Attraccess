# Using the Attractap Reader

<!-- llms-description: Picture guide for the Attractap touch reader: sign in with a card, start and stop machines, open doors, and what the colours and messages mean. -->

The reader next to a machine or door knows your card. Hold it up, tap what you want to do, and you're done.

| 1. Hold up your card                                                                                                 | 2. Tap the button on the right                                                                                                                        | 3. Wait for the green check                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| ![The reader before signing in: time, date and the request to tap an RFID card](../../_media/attractap/en/lock.webp) | ![The list after signing in: machines and doors on the left, one coloured button for each on the right](../../_media/attractap/en/resource-list.webp) | ![A green check, "Usage started" and the name of the machine](../../_media/attractap/en/usage-started.webp) |

You need an RFID card that belongs to your Attraccess account. You [register it yourself](attractap/rfid-cards.md#register-a-card), in Attraccess and at a reader with a screen.

_As soon as you have signed in, the reader shows everything in your language. A reader without a display works with [light and sound](attractap/led-guide.md)._

## Sign in with your card

1. Hold your card against the reader until your name appears at the top.
2. Take the card away. You stay signed in.

The bar next to your name shows how long: after **30 seconds** without a touch the reader signs you out. Every touch starts the time again.

If you tap a machine first and then hold up your card, the reader opens that machine directly.

## Start a machine or open a door

1. Sign in with your card.
2. Tap the green **Start** button next to the machine, or the blue **Open** button next to the door.
3. If the reader asks something, for example how long you need, answer it.
4. Wait for the green check.

The button next to the name shows what you can do right now:

| Button                   | Colour | What it means                                                                                            |
| ------------------------ | ------ | -------------------------------------------------------------------------------------------------------- |
| **Start**                | Green  | The machine is free, and you may use it. Below it: what it costs.                                        |
| **Stop**                 | Red    | You are using this machine. Tap to finish.                                                               |
| **Open**                 | Blue   | Opens the door.                                                                                          |
| **Introduction**         | Amber  | You need an introduction first. Tap the name to [ask for one](#ask-for-an-introduction).                 |
| **Supervision**          | Amber  | You may use it while somebody [supervises you](#ask-for-supervision).                                    |
| **Take over**            | Amber  | Somebody is using it, but you may take over. Their session ends.                                         |
| **Unavailable (locked)** | Amber  | Blocked by a maintenance or a fault. Tap the name to [see why](#see-why-a-machine-is-under-maintenance). |
| **In use** or **Full**   | Grey   | Somebody else is using it, or all places are taken. Wait until they finish.                              |
| **Loading ...**          | Grey   | The reader is still checking. Wait a moment.                                                             |

### The page of a resource

Tap the name or picture on the **left** to see more about a machine or door:

![The page of a free machine with its status, the price card, four tiles and the button for using it](../../_media/attractap/en/resource-page.webp)

- **Below the name:** what is going on right now, for example _Available_ or _In use by Anna_. Tap the name for the description.
- **The card with the arrow:** the price, your running session or the reason of a maintenance. Tap it for details.
- **The tiles:** everything else, for example **Project**, **Reserve**, **Documentation** and **Report a problem**. Swipe up if there are more.
- **The big button at the bottom:** **Use resource** or **End session**. For a door: **Lock**, **Unlock** and **Release latch**, or only **Open**.

### Pictures of resources

A machine or door shows the [picture your workshop chose](resources/creating-resources.md#pictures-at-the-reader), or the Attraccess logo. Pictures appear a moment after the text. During a maintenance the picture is grey.

## Stop a machine

1. Sign in with your card.
2. Tap the red **Stop** button next to the machine. On the machine's own page the button is called **End session**.
3. Answer **Is the machine OK?** if the reader asks. **Machine is OK** ends the session. **Needs maintenance** lets you write what is wrong; the session then ends and the maintenance team is told.
4. The reader thanks you, shows how long you worked and what it cost, and signs you out.

| Your running session                                                                                                                                        | The end of your session                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| ![The page of a machine during your own session: time, cost, automatic stop and the red button for ending it](../../_media/attractap/en/usage-details.webp) | ![Thank you, with the duration of the session and what was charged](../../_media/attractap/en/session-summary.webp) |

> [!WARNING]
> **Sign out** does **not** stop the machine. Your session keeps running, and so does its cost, until you tap **Stop** or **End session**.

### Your sessions on other machines

If you still have a session somewhere else, a line under your name says so, for example **Still running: Festool Kapex KS 120 · 1 h 48 min**. Tap it and then **Stop** to end that session from here. The machine may lose power at once, so the reader asks first.

![Your running sessions on other machines, each with a Stop button](../../_media/attractap/en/sessions-elsewhere.webp)

## If something goes wrong

| You see                                                                                                                 | What to do                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![A red cross and "Sign-in failed"](../../_media/attractap/en/sign-in-failed.webp)                                      | **Sign-in failed.** The reader does not accept this card. Hold it up again and keep it still. If it still fails, ask your workshop to check the card. |
| ![A Start button that turned dark red, with a warning sign and the reason](../../_media/attractap/en/button-error.webp) | **A button turns dark red.** That action failed; the button says why. Tap it to try again.                                                            |
| ![A red warning triangle, "Something went wrong" and a code](../../_media/attractap/en/generic-error.webp)              | **Something went wrong.** Tap **Back** and check the machine. If it happens again, tell your workshop the code.                                       |

- **Insufficient balance:** [top up](#top-up-your-balance), then start again.
- **! NET** or **x NET** in the top right corner: the reader has a weak connection, or none. Wait a moment; it reconnects by itself. A session that is already running goes on.
- **Status unavailable:** the reader could not load the machines and signed you out. Hold up your card again.

### The session cannot be ended

If the device that switches the machine off does not do its part, the reader shows **Session not ended**. Your session is still running, and so is its cost.

!["Session not ended" with the reason and the buttons Try again, Contact manager, Back and End anyway](../../_media/attractap/en/session-not-ended.webp)

1. Tap **Try again**. Depending on the machine, the second failed try ends the session anyway, and the machine goes into maintenance or its team is asked to look at it.
2. Tap **Contact manager** to send a ready-made message to the people who manage the machine.
3. Do you manage the machine yourself? Then **End anyway** ends the session without the device.

> [!WARNING]
> After such an end the machine may still be on. Switch it off by hand.

## Balance, prices and cost

If your workshop charges for machines, you see the price on the **Start** button and everything else on these pages:

| My balance                                                                          | Prices                                                             | Cost so far                                                                                |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| ![Your balance and the button to top it up](../../_media/attractap/en/balance.webp) | ![Every price of a machine](../../_media/attractap/en/prices.webp) | ![The parts of the cost of a running session](../../_media/attractap/en/running-cost.webp) |
| Tap **€** at the top of the list (or your currency).                                | Tap the card with the price on the machine's page.                 | Tap the card with your session on the machine's page.                                      |

- A started minute counts as a full minute. Machines without a price are free.
- The cost of a running session is an estimate. You pay when you end the session.
- **Waiting for reading** means that a meter has not sent a value yet. **Only after use** means that the amount is only known at the end.
- The **Consumption** tile shows the meters of your running session, for example electricity.

### Top up your balance

1. Tap **€** in the list, then **Top up balance**. No such button? Then there is no payment terminal; ask your workshop.
2. Tap an amount, or **Other amount**. It goes to the payment terminal at once.
3. Pay at the terminal named on the screen, within two minutes.

**Topped up** means that the money is on your account. After **Not paid** you can try **Again**. With **Payment still open** the money appears in your balance as soon as the payment is confirmed. Leaving the page does not cancel the payment; only the terminal can do that.

![The amounts to choose from when topping up](../../_media/attractap/en/top-up.webp)

## Session duration and extending

Some machines ask before the start how long you need them. The machine then **stops by itself** at that time.

To get more time:

1. Tap the machine's name.
2. Tap the **Extend** tile. In the last 15 minutes it is amber.
3. Choose **+1 h** to **+24 h** or **Extend to maximum**.

> [!WARNING]
> When the time is up, the machine stops even in the middle of a job, for example a 3D print. The power may go off.

### Warnings before an automatic stop

![Full-screen warning with a countdown, the machine, the person and the request to tap a card to extend](../../_media/attractap/en/stop-warning.webp)

- **15 minutes before:** two long beeps, and the row of the machine turns yellow.
- **5 minutes before:** three long beeps and a countdown on the whole screen, unless somebody is signed in.

Hold up your card while you see the warning: you can extend right away. At the longest time the machine allows, extending is not possible. You are also warned [in the app, as a push message or by email](resources/usage-tracking.md).

## Projects

### Choose a project

Tap the machine's name, then the **Project** tile, choose the project and start the machine from this page. If you start from the list, the usage has no project.

### Change the project of a running session

1. Tap the machine's name, then **Change project**.
2. Choose another project, or **No project**.
3. Choose what goes to the new project: **Whole session**, or only the time **From now on**. With **From now on**, the time so far is charged now.

The machine keeps running. If the reader says **Project not changed**, or the button turns red, your session stays with the old project. More about this: [Changing the project of a running session](resources/usage-tracking.md#changing-the-project-of-a-running-session).

## Report a problem

1. Sign in and tap the machine's name.
2. Tap the **Report a problem** tile. It is the last one.
3. Write what is wrong and tap **Send**.

**Maintainers have been notified** confirms it. The machine stays usable until somebody starts a maintenance. If the tile is missing, your workshop does not use maintenance reports, or you look after this machine yourself.

## Ask for an introduction

![The page of a machine that names who gives introductions, with the button for asking](../../_media/attractap/en/introduction-request.webp)

1. Sign in and tap the machine's name. An amber card shows who gives introductions.
2. Tap **Request introduction**. A message is already written; tap it to change it.
3. Tap **Send request**.

The introducers get your message and answer in Attraccess under **Messages**. If the button is missing, your workshop shows machines [only to people with an introduction](settings/overview.md#machine-list-visibility); ask the team.

## Read the documentation

Tap the **Documentation** tile on the machine's page. **Contents** lists the chapters, **Next** goes on reading, and **On the phone** shows a QR code to continue there. While you read you stay signed in for 2 minutes after the last touch.

![A chapter of the documentation with the buttons for the contents and the next chapter](../../_media/attractap/en/documentation-chapter.webp)

## Reserve a machine

If your workshop uses [reservations](plugins/reservations/overview.md):

1. Sign in, tap the machine's name and then **Reserve**. If you already have bookings here, tap **New booking** next.
2. Tap a day in the calendar.
3. Choose how long you need the machine and one of the times shown, or tap **Other time** and set it with **-** and **+** or by sliding along the bar.
4. Tap the button at the bottom, for example **Reserve 10:00**.
5. Check the day and time and confirm. Nothing is booked before that.

| Choose another time                                                                                                        | Your bookings                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| ![A day as a bar with free and reserved times, with start and duration below](../../_media/attractap/en/reserve-time.webp) | ![The list of your own bookings and the button for a new one](../../_media/attractap/en/reserve-own-bookings.webp) |

The reader then says by when you must start the machine. If you come later, the booking is released. If the button says **Request**, a manager has to agree first.

To move or cancel a booking, tap **Reserve** again, then the booking, then **Change time** or **Cancel booking**. During the booking you can also change its end or end it early. For the rules see [Using reservations](plugins/reservations/using-reservations.md).

> [!NOTE]
> You get a message whenever a booking of yours is changed, cancelled or ended. If that was not you, somebody may be using your card. Tell your workshop.

## 3D printers

With the [3D Printers](plugins/printers/overview.md) plugin a machine with a printer shows the progress and the time left of a print while no session is running. On a touch reader, hold up your card and tap **3D printer** to see the print, pause, resume or cancel it, change the filament, move and heat the printer, or start a file you uploaded in the web app. See [At the reader](plugins/printers/overview.md#at-the-reader).

## Shared machines

Some machines can be used by several people at the same time. The list then shows who is there and how many places are taken, for example **You, Anna · 2/3**. You only ever stop **your own** session; the others keep working.

## Forms, photos and supervision

### Complete a required form

Some machines ask questions before the start or the end.

1. Tap each field and answer. Fields with **\*** are required.
2. Tap **Next**, and **Submit** after the last question.

Some number fields only accept numbers in a certain range. If your number is outside it, the reader stays on the question and shows what is allowed, for example "Enter a number from 1 to 10". Tap the field, change the number, confirm it with the check mark and tap **Next** or **Submit** again. Readers with firmware older than 2.32.0 only ask for a valid number.

**Cancel** at the top left leaves the form. The machine then does not start, or your session does not end.

![A form at the end of a session with a required question](../../_media/attractap/en/usage-end-form.webp)

### Add photos with your phone

1. Scan the QR code on the reader with your phone. You don't have to sign in.
2. Take the photos. The reader counts them.
3. Continue on the reader.

The link works for 15 minutes and only while the form is open. Everybody who scans it can add or remove photos.

### Ask for supervision

1. Tap **Supervision**.
2. Ask the person who supervises you to hold up **their** card, or to confirm in Attraccess on their phone. You have 30 seconds.

![The request for the supervisor's card](../../_media/attractap/en/supervision-request.webp)

## For introducers and maintainers

If you look after a machine, a **gear** next to its name opens the **Manage** page. The number on it counts open problem reports.

![The Manage page with its tiles](../../_media/attractap/en/manage.webp)

### Give introductions at the reader

**One person:**

1. Tap the gear, then **Give introduction**.
2. Let the person hold up their card. You stay signed in.
3. Check the name, and choose this machine or one of its groups.
4. Tap **Give introduction**. Until then nothing is saved.

**A whole group:**

1. Tap the gear, then **Mass introduction**.
2. Choose this machine or one of its groups and tap **Start**. You are signed out, so that nobody can act in your name.
3. Everybody holds up their card, one after the other. Without a card: scan the QR code and enter the six-digit number next to it.
4. Tap **End** when everybody is done. It also ends by itself after 15 minutes.

| One person                                                                                                              | A whole group                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ![The person's name and the choice between the machine and its group](../../_media/attractap/en/introduction-give.webp) | ![QR code, six-digit number and the request for the next card](../../_media/attractap/en/mass-introduction.webp) |

> [!WARNING]
> While a mass introduction runs, **everybody** who holds up a card is introduced without another question. Stay at the reader until you have ended it.

The reader refuses your own card and cards it does not know. Who may give introductions: [Introductions](resources/introductions.md#roles).

### Maintenance at the reader

#### See why a machine is under maintenance

![A machine under maintenance: the expected end below the name, the reason on an amber card](../../_media/attractap/en/maintenance-card.webp)

The line below the name shows until when, and the amber card shows the reason. Tap the card to read everything. **overdue** means that the expected end has passed; somebody still has to finish the maintenance. A red card shows a fault that the machine itself reported.

If you may use the machine anyway, the button says **Use despite maintenance** or **Use despite fault**.

> [!WARNING]
> Everybody at the reader can read the reason, even without a card. Don't write names or anything confidential in it.

#### Manage a machine

| To do this                | Tap the gear, then                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a maintenance       | **Start maintenance**. Choose a reason and the expected end if you like, then **Start now**. The machine is blocked at once; a running session goes on. |
| Finish a maintenance      | **Finish maintenance**, and confirm. A maintenance never ends by itself.                                                                                |
| Handle a reported problem | **Reported problems**. **Start maintenance** turns the report into a maintenance; **Dismiss** removes it for good.                                      |

| Start a maintenance                                                                                              | A reported problem                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| ![The form with quick choices for the reason and the duration](../../_media/attractap/en/maintenance-start.webp) | ![A report with the buttons for dismissing it and for starting a maintenance](../../_media/attractap/en/maintenance-report.webp) |

#### Mark a machine as healthy

Check the machine first. Then tap the red card with the fault, **Mark as healthy**, and confirm with **It works**. If the machine reports the fault again, it is blocked again.

### Manage the sessions of other people

- **On a shared machine:** tap the gear, then **Other sessions**. You can **Extend** or **End** each of them.
- **On all other machines:** tap the machine's name. **End the session of …** and **Extend** are right there.

The reader always asks before it ends somebody else's session. You can do this as resource manager, introducer or maintainer of the machine, and for sessions you supervise.

![The sessions of other people on a shared machine, each with the buttons Extend and End](../../_media/attractap/en/other-sessions.webp)

## Related guides

- [Using resources in the web app](end-user/using-resources.md)
- [Your RFID cards](attractap/rfid-cards.md)
- [LED guide for the reader without a display](attractap/led-guide.md)
- [Settings and network status of the reader](attractap/setup.md) (for administrators)
