# Using the Attractap Reader

<!-- llms-description: How to use an Attractap touch reader: sign in with a card, start or stop machines, open doors, view usage and complete forms. -->

Use your RFID card and the Attractap touch display to start or stop a machine, open a door, or request supervision. The reader shows the machines and doors assigned to it and the actions available to you.

You need an RFID card linked to your Attraccess account. If you do not have one yet, ask your administrator to register a card for you.

## Sign in with your card

1. Hold your card against the reader until your name appears at the top of the screen.
2. Remove your card. You stay signed in and can choose a machine or door from the list.
3. Tap the action on the **right** to use a resource, or its name or picture on the **left** to see details.

![Signed-in reader showing resource names on the left and Start, Einweisung and Öffnen buttons on the right](../../_media/attractap/resource-list-signed-in.png)

_Your name and the remaining sign-in time appear at the top. The screenshots show the German display labels used in this guide._

The reader shows your display name: your first and last name when your account has them, otherwise your username. This applies to the header, the lock screen, enrollment and reset screens, mass introductions, supervision and the session summary. Readers on an older firmware or server keep showing the username. Characters outside the reader font (Latin-1) are replaced, and very long names are shortened on screen.

You can also choose a resource **before** signing in. Tap its name, then hold your card against the reader when prompted. Its details open after you sign in. The left-arrow button at the far left of the header returns to the list.

![Card prompt for a selected resource, with a back arrow in the top-left corner](../../_media/attractap/card-prompt.png)

### Time and date

While nobody is signed in, the reader doubles as a clock. The card prompt shows the current time and date in large type with **RFID-Karte auflegen** (Hold your RFID card here) below it, and the resource list shows them at the top. The reader shows the time in the [time zone](attractap/reader-ui.md#time-and-time-zone) of your Attraccess server. While you are signed in, a small clock in the footer bar shows the current time. After a restart, the clock appears once the reader has connected to the server; until then, the reader shows its usual sign-in text. If the connection drops later, the clock continues advancing internally, but the display shows the initialization screen until the reader reconnects.

During an outage, UTC continues advancing with the last time zone offset the server sent. That offset stays fixed: daylight-saving changes or a change of the server's time zone take effect only after another valid server time sample arrives.

The signed-out card prompt keeps showing the clock when the selected resource is in use. Its header still shows the current user's name. Signing in opens the existing resource details and session controls.

## Pictures of resources

If a resource has a [picture](resources/creating-resources.md#pictures-at-the-reader) in Attraccess, a Touch reader with firmware 2.26.0 or later shows it:

- In the **list**, as a square at the left of each row. From firmware 2.29.0, a resource without a picture shows the default Attraccess picture (the logo) instead; older firmware shows its initials. A resource under maintenance is greyed.
- Behind the **card prompt** of a resource, under the clock.
- Behind the **header** of the details, under the name and the status line.
- In a round frame with a green check in the result **Nutzung gestartet** (Usage started). From firmware 2.29.0, a resource without a picture shows the default Attraccess picture there as well.

![The resource list with a picture at the left of each row](../../_media/attractap/resource-pictures-list.png)

![The details of a resource with its picture behind the header](../../_media/attractap/resource-pictures-details.png)

![The card prompt of a resource with its picture darkened behind the clock and RFID-Karte auflegen (Present RFID card)](../../_media/attractap/resource-pictures-lock.png)

![The result Nutzung gestartet (Usage started) with the picture of the resource in a round frame and a green check](../../_media/attractap/resource-pictures-usage-started.png)

The pictures arrive a moment after the list, one at a time, so a picture can be missing for a few seconds after the reader connected or after you opened a resource. Until it is there, and for every picture the reader cannot load, the list and the result **Nutzung gestartet** show the default picture and the other screens look as they did without pictures. When an administrator changes or removes a picture, the reader follows by itself.

## The page of a resource

Tap the name or the picture of a resource in the list to open its page (the details). From firmware 2.28.0 it is always built the same way, whatever state the machine is in:

![The page of a free machine: name and status line, then the card with the price, the tiles, and Ressource verwenden at the bottom](../../_media/attractap/resource-page.png)

1. **Name and status.** One line below the name says what applies right now, for example **Verfügbar** (Available), **Von dir belegt · seit 18:30** (In use by you · since 18:30), **Belegt von Kim Sommer** (In use by Kim Sommer) or **In Wartung · bis Do 18:00** (In maintenance · until Thu 18:00). Tap the name to read the description of the resource, and the whole name if it was cut. The gear next to it is only there for people who may [manage something](#manage-a-machine) here.
2. **The card.** It shows what matters most: the price, your running session, the missing introduction or the reason of a maintenance. With an arrow on the right it can be tapped and shows more.
3. **The tiles.** Everything else you can do is here, for example **Projekt** (Project), **Verlängern** (Extend), **Reservieren** (Reserve), **Anleitung** (Documentation) and **Problem melden** (Report a problem). The card and the tiles scroll together when not everything fits on the screen.
4. **The main action.** The large button at the bottom always stays visible, for example **Ressource verwenden** (Use resource) or **Sitzung beenden** (End session). It is missing when there is nothing you can do right now.

Older firmware shows the same information and buttons below each other in one long list.

## Start a machine or open a door

In the resource list, tap **Start** next to a machine or **Öffnen** (Open) next to a door. Complete any form or supervision step that appears, then wait for the result on the display.

A door with the [access only](resources/creating-resources.md#door-options) option has a single action: its details show one **Öffnen** (Open) button at the bottom instead of **Abschließen** (Lock), **Aufschließen** (Unlock) and **Falle öffnen** (Release latch). On an Attractap Lite reader (without a display), any tap of your card opens such a door, short or long, and the reader gives no long-tap signal there.

While the reader processes an action, the controls are temporarily unavailable. Wait until the resource status has updated before tapping again. After a machine starts, its row shows your name and a **Stop** button.

### Choose a project

To record machine usage against a project, tap the machine's name to open its details, tap the **Projekt** (Project) tile, and select your project before starting there. The tile names the chosen project or says **Keins gewählt** (None chosen). To remove a chosen project, tap **Projekt** again and then **Kein Projekt** (No project), or tap the chosen project once more. Starting directly from the list records the usage without a project.

### Change the project of a running session

On a Touch reader with current firmware (the capability **projectSwitch**), the details of your own running session show the tile **Projekt wechseln** (Change project) with the current project or **Kein Projekt** (No project). It is offered when the session already has a project or you have one to switch to.

1. Tap the machine's name to open its details, then tap **Projekt wechseln**
2. Pick a project from the list (it can be searched and paged), or tap **Kein Projekt** (No project) next to the title. The current choice cannot be picked.
3. Choose what the change applies to. Each button says where your usage goes:
   - **Ganze Sitzung** (Whole session), listed first and highlighted: everything used in the session so far, and from now on, goes to the new project. If the session was split before, this covers only the time since the last split.
   - **Ab jetzt** (From now on): the time so far stays on the current project and is billed now; the session continues under the new one.

   **Abbrechen** (Cancel) changes nothing.

4. Complete any form required for your choice
5. The reader confirms with **Projekt gewechselt** (Project changed) and the new project

The machine keeps running, and the start time shown stays that of your session. If your session ends or its project changes elsewhere while the project list, the choice or a form is open, the reader closes it and shows the current status.

If the change is refused, the session keeps its project:

- **Ab jetzt** only: a meter cannot be read. The button shows **⚠ Zähler nicht lesbar. Projekt unverändert.** (Meter not readable. Project unchanged.)
- **Ab jetzt** only: the balance does not cover a new session where the resource [charges a split like one](billing/configuration.md#charging-when-a-session-is-split-between-projects). The reader reports [insufficient balance](#results-messages-and-low-balance)
- Your session ended just as you made your choice: a warning screen titled **Projekt nicht gewechselt** (Project not changed) says **Ihre Sitzung läuft nicht mehr.** (Your session is no longer running.) Tap **OK** or wait.
- The machine or your session is busy with another change, for example while the session is just being ended: the button shows **⚠ Server ausgelastet, bitte erneut versuchen** (⚠ Server busy, please try again)
- Other refusals, such as a failed flow or a project that was changed elsewhere just as you made your choice, show no specific reason: the button shows **⚠ Fehlgeschlagen – erneut tippen** (⚠ Failed – tap to retry)

If **Projekt wechseln** is already gone when the reloaded status appears, for example because the session ended meanwhile, any other reason a button would show moves to the [**Etwas ist schiefgelaufen** (Something went wrong) screen](#results-messages-and-low-balance).

Older firmware, Attractap Lite, the BLE Bridge and plugin readers do not offer this. See [Changing the project of a running session](resources/usage-tracking.md#changing-the-project-of-a-running-session).

### Results, messages and low balance

The reader reports results on a full screen of its own and returns to the screen you were on:

- A green check with **Nutzung gestartet** (Usage started) or **Nutzung beendet** (Usage ended) and the resource name, or **Aktion bestätigt** (Action confirmed) after a door or flow button. Tap anywhere to continue, or wait a moment.
- The **Gesamtkosten dieser Sitzung** (Total cost of this session) screen with the amount, when a stop is billed. Tap **OK** or wait.
- A red cross with **Anmeldung fehlgeschlagen** (Sign-in failed) when the card is not accepted. Tap **OK** or hold your card against the reader again.
- A warning with an explanation, for example **Status nicht verfügbar** (Status unavailable) after the reader signed you out because the machine status did not load. Tap **OK**, wait, or hold your card against the reader to sign in again.

![Usage started: a green check with the resource name](../../_media/attractap/usage-started.png)

![Total cost of the session on its own screen](../../_media/attractap/billing-total.png)

![Sign-in failed: a red cross, the reason and an OK button](../../_media/attractap/sign-in-failed.png)

When a single button's action fails, for example **Start**, the button itself turns red for about four seconds and reads **⚠ Fehlgeschlagen – erneut tippen** (⚠ Failed – tap to retry), or the reason, for example **⚠ Karte ist nicht aktiv** (⚠ Card is inactive). It keeps its size and place, and nothing else on the screen moves. Tap the button to retry. While the reader reloads the machine status after the failure, the message waits until the status is back. If the button now means something else, for example because someone else started the machine meanwhile, the message is dropped. If the button is no longer there, the reader shows a **Etwas ist schiefgelaufen** (Something went wrong) screen with the error code and a **Zurück** (Back) button.

The same applies to usage forms: if the server cannot take a page, the reason appears on **Weiter** (Next) or **Absenden** (Submit); if the form cannot be loaded at all, it closes and the reason appears on the button that opened it.

![A failed Start button, in red and in place](../../_media/attractap/button-error.png)

![Something went wrong, with the error code and a Back button](../../_media/attractap/generic-error.png)

If an action fails because your balance is too low and there is a payment terminal, the reader opens **Unzureichendes Guthaben** (Insufficient balance) on its own, with the amounts to [top up](#top-up-your-balance). **Abbrechen** (Cancel) takes you back. After topping up, start the action again yourself. Without a payment terminal, the same title comes with your balance and the note that you cannot top up here; please contact the administration. Usage forms and the project selection are screens of their own as well. If the reader signs you out meanwhile, whichever screen is open is replaced like any other.

Rebooting from the maintenance drawer and powering the reader off (on devices with a power button) ask for confirmation on a full screen with **Abbrechen** and the action next to each other.

![Reboot confirmation with Abbrechen and Neustart side by side](../../_media/attractap/reboot-confirm.png)

## Balance, prices and cost

If your organization charges for machine usage, the reader shows your balance, the prices and the cost of your running session after you sign in. All amounts come from the server and are the same as in the web app. While nobody is signed in, the reader shows none of this.

This works on readers with a touch display. Attractap Lite, BLE Bridge and plugin readers show none of it. The reader and the server need a version with this feature (reader firmware 2.27.0 or later), and Attraccess needs a license with billing. Otherwise the **€** button and the prices are missing. With another currency, the button shows its code, for example **CHF**.

### My balance

Tap **€** at the top of the **resource list**. The button is not on a resource's own page. **Mein Guthaben** (My balance) shows your current balance; a negative one is red. The cost of running sessions is not deducted yet. The arrow takes you back.

![The Mein Guthaben page with the current balance and the Guthaben aufladen button](../../_media/attractap/balance.png)

### Prices before you start

In the list, the price is below **Start**, **Übernehmen** (Take over) and **Aufsicht** (Supervision), for example `1,00 EUR + 0,25 EUR/Min.` If not everything fits, it ends with **+ weitere** (+ more) or the list points to the details with **Preis: siehe Details** (Price: see details). If a machine costs only by consumption, it says **Preis nach Zähler** (Metered price). Machines without a price are free.

In the details, tap the card with the price to see every price: per use, per minute, per operating minute, per meter unit, and extra items. Started minutes count in full. If a billing factor makes you pay a different share, it follows the price (`· 50 %`) and is named on the page; the prices themselves are the full prices. If you can start the machine while the card shows something else, for example a maintenance, there is a **Preis** (Price) tile instead.

![The Preise page with each price of a machine](../../_media/attractap/prices.png)

### Cost of the running session

In the details of your own session, the card shows the estimated amount on the right, for example `ca. 7,09 EUR`. It refreshes every 10 seconds. Tap the card to see how it adds up. If the machine is under maintenance or faulty during your session, the amount is on the tile **Kosten bisher** (Cost so far). You are charged only when you end the session.

![The Kosten bisher page with each part and the estimated amount](../../_media/attractap/running-cost.png)

| Display                                      | Meaning                                                                                               |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Warte auf Messwert** (Waiting for reading) | A meter you are charged by has not sent a reading yet.                                                |
| **Erst nach der Nutzung** (Only after use)   | Every cost is known only at the end, for example the operating time.                                  |
| **Nicht verfügbar** (Not available)          | The amount cannot be calculated, or the reader got none for 25 seconds. It does not show old amounts. |

Parts that are known only at the end are listed under **Noch nicht enthalten** (Not included yet). On a shared machine, only your share of the consumption counts. If the session was split between projects, the reader shows the cost since the last split; the parts before it are already charged.

### Top up your balance

1. Tap **€**, then **Guthaben aufladen** (Top up balance). If the button is missing, there is no payment terminal; contact the administration.
2. Tap **10**, **20**, **50** or **100**. The amount goes to the payment terminal right away. For other whole amounts, tap **Anderer Betrag** (Other amount).
3. Pay at the terminal named on the screen. The reader waits for up to two minutes and does not sign you out meanwhile.

![The amounts to top up](../../_media/attractap/top-up.png)

Then you see the result:

- **Aufgeladen** (Topped up): the amount is on your account, with your new balance.
- **Nicht bezahlt** (Not paid): the payment was cancelled or declined. **Nochmal** (Again) takes you back to the amounts.
- **Zahlung noch offen** (Payment still open): there is no result after two minutes. Once the payment is confirmed, it appears in your balance. Unless you tap **OK**, the reader signs you out after 8 seconds.

**Zurück** (Back) and **Abmelden** (Sign out) do not cancel the payment; only the terminal does. A confirmed payment is credited to you even if you have already left the reader. If the server cannot start a top-up, the reason appears on the button you tapped.

## View live usage stats

While signed in, tap the name of the machine you are using. The card shows how long your session has lasted, what it has cost so far, when it stops automatically, the first meter, and whether the machine is running (**läuft**) or idle (**Leerlauf**). If there is a booking to mention, for example **Kim ab 14:00** (Kim from 14:00), the card shows that instead of the meter.

The **Verbrauch** (Consumption) tile opens a page with all meters, their prices and the operating time. It is there when the machine has meters or an operating time. Readings refresh every 10 seconds.

![The Verbrauch page with the meters of a running session and the operating time](../../_media/attractap/consumption.png)

Energy readings require configured metering; operating time requires operating-state tracking. **Warte auf Messwert** means no current energy reading is available, and **Keine Daten** means operating-time data is unavailable. Missing readings are not counted as zero. The page closes when your session ends or you sign out.

## Stop a machine

1. If you have been signed out, scan your card again.
2. Tap **Stop** next to the machine you are using. You can also open its details and tap **Sitzung beenden** (End session).
3. If the reader asks whether the machine is OK, answer it (see below).
4. Complete any required end-of-use form and wait until the display confirms that the usage has ended.

![The details during your own session: the card with duration, cost and automatic stop, the tiles, and Sitzung beenden at the bottom](../../_media/attractap/usage-details.png)

_**Sitzung beenden** is always at the bottom and needs no scrolling. The back arrow returns to the resource list. You remain signed in when you move between the list and details._

> [!IMPORTANT]
> **Abmelden** (Sign out) ends your sign-in on the reader. It does **not** stop machine usage. Use **Stop** or **Sitzung beenden** when you have finished using a machine.

### Your sessions on other machines

When you sign in while you have a session running on a machine that is **not** at this reader, a line under your name says so, for example **Läuft noch: Tischkreissäge · 1 h 48 min** (Still running: …). With several sessions it shows how many there are. It turns yellow when one of them stops automatically within 15 minutes. The list always shows the line, the details (from firmware 2.28.0) only while it is yellow. It disappears when nothing of yours runs elsewhere anymore.

Tap the line to see your sessions and to stop one:

![Page with the signed-in person's running sessions on other machines and a Stop button for each](../../_media/attractap/sessions-elsewhere.png)

1. Tap **Stop** next to the machine.
2. Confirm with **Beenden** (End). The reader always asks, because the machine is out of sight: it can lose power at once, even in the middle of work.
3. Answer the machine check and fill in the end form, if the machine has them. You then see the same summary as for a machine at the reader and return to the page.

If stopping fails, the button shows the reason for a few seconds; tap it to try again. The page lists up to 10 sessions. You can only see and stop **your own** sessions there. To extend one, use the reader at that machine or the web app.

This needs a Touch reader with firmware 2.24.0 or newer and a server that was released together with this firmware or later.

### “Is the machine OK?”

With the maintenance license module, the reader asks **Ist die Maschine in Ordnung?** (Is the machine OK?) before it ends your own session, unless your administrator turned the [question off for the resource](resources/maintenance.md#is-the-machine-ok-when-a-session-ends) or you can manage its maintenance yourself.

- **Maschine ist in Ordnung** (Machine is OK) ends the session.
- **Wartung nötig** (Needs maintenance) opens a text field with the on-screen keyboard. Describe the problem (3 to 500 characters) and tap **Weiter** (Next). The session ends, and the maintainers are notified.
- **Abbrechen** (Cancel) keeps the session running.

The session ends only once you answer. If you walk away, the reader signs you out after [30 seconds without interaction](#sign-out-when-you-are-finished), and the session keeps running.

End-of-use forms follow the answer; the reader does not ask again after them. The session summary or the confirmation says **Wartungsteam benachrichtigt** (Maintainers have been notified), or **Meldung nicht gesendet. Bitte erneut melden.** (Report not sent. Please report it again.) if the session ended but the request could not be filed. If the session is ended elsewhere while you type the reason, the reader says **Meldung nicht gesendet** (Report not sent) and asks you to report the problem again. Ending someone else's session never asks.

### Session finished summary

After you successfully stop your own machine session, the reader shows **Danke, {name}!** with your display name (your name, or your username when none is set). **Dauer** is the elapsed session time in hours, minutes and seconds, not machine operating time or billed minutes. Hours can exceed 24. **Abgerechnet** shows the final formatted charge when there is a nonzero charge; otherwise only the centered duration appears. If the [project was switched](#change-the-project-of-a-running-session) during the session, both are about the whole session: **Dauer** counts from its original start, and **Abgerechnet** adds up the charges of all its parts, also when the last part cost nothing.

![Full-screen goodbye with elapsed duration and final charge](../../_media/attractap/session-summary-billed.png)

![Unbilled goodbye with centered duration](../../_media/attractap/session-summary-unbilled.png)

The summary stays visible for about **3.5 seconds** (about **6 seconds** when it also says what became of a maintenance request), then signs you out. Tap anywhere or present a card again to dismiss it sooner. A finger or card already held when the summary opens does not dismiss it. The dismissing card is consumed; remove it and scan again to sign in. Other running machine sessions continue.

Stopping from the list, details or after submitting a required end form produces the same summary. A failed stop does not show it. If you end another person's session as a resource manager, introducer or maintainer, the reader asks for confirmation first, and you remain signed in. Readers using an older server without summary metadata keep the previous confirmation behavior.

The device currently uses German labels, including **Bis bald!**. Future English equivalents are **Thanks, {name}!**, **Duration**, **Charged**, and **See you soon!**.

## Report a problem

You can report a problem at any time, whether or not a session is running and even while the resource is under maintenance:

1. Sign in with your card and tap the resource's name to open its details.
2. Tap the tile **Problem melden** (Report a problem). It is the last tile; scroll the tiles up if you do not see it.
3. Describe the problem (3 to 500 characters) and tap **Senden** (Send).

The reader confirms with **Wartungsteam benachrichtigt** (Maintainers have been notified), or shows **Meldung nicht gesendet** (Report not sent) on the button so you can try again. If you can no longer report there, for example because the resource is now hidden from you, the reader says so on a screen of its own. The text you typed is kept for you: it is offered again the next time you open the problem report or the reason after **Wartung nötig** on the same resource, until it was sent, you tap **Abbrechen** (Cancel) on that text screen, or you end your own session there without a maintenance request. The keyboard's hide key only hides the keyboard; tap the text field to bring it back. The button appears only with the maintenance license module, only on resources you can see, and only if you cannot manage the resource's maintenance yourself. Attractap Lite readers have no screen, so they have neither the button nor the question.

## Maintenance at the reader

Touch readers with firmware 2.20.0 or later show why a machine is under maintenance and until when. People who may manage the machine's maintenance also do the everyday work there, without a computer. Older firmware, or a server that does not support it yet, keeps the short **In Wartung** (In Maintenance) notice.

### See why a machine is under maintenance

In the details, the status line shows the maintenance, for example **In Wartung · bis Do 18:00** (In maintenance · until Thu 18:00), and an amber card shows the reason. Tap the card to read everything: the whole reason, **Seit** (Since), **Voraussichtlich bis** (Expected end) and the maintenance team. The lists show it in one line, for example **In Wartung bis 16:00** (Maintenance until 16:00), and the lock screen of the machine shows the reason as well, so nobody has to sign in to read it.

![Machine details with the amber card that gives the reason of the maintenance, and the expected end in the status line](../../_media/attractap/maintenance-card.png)

- Once the expected end has passed, the status line says **überfällig** (overdue). A maintenance never ends by itself; somebody has to finish it.
- Without a reason the card says **Kein Grund angegeben** (No reason given); without an expected end the status line says **noch offen** (end not known).
- With several maintenances at once, the latest expected end counts, or **noch offen** if one of them has no expected end. The page behind the card shows each maintenance on its own.
- A fault reported by a device shows as **Außer Betrieb** (Out of Order) in the status line, and a red card gives its reason. If there is also a maintenance, the amber card names the fault in its second line.
- If you may use the machine anyway, the button at the bottom says **Trotz Wartung verwenden** (Use despite maintenance) or **Trotz Störung verwenden** (Use despite fault).

> [!IMPORTANT]
> Everybody at the reader can read the reason, also without signing in. Do not write names or confidential details into it.

### Manage a machine

With the maintenance license module, the details of a machine whose maintenance [you may manage](resources/maintenance.md#permissions) show a gear next to the name. It opens the page **Verwalten** (Manage). The number at the gear counts the open problem reports. Up to firmware 2.27.0 it is a button **Verwalten**. It works with every card that signs you in.

![The Manage screen with the tiles for starting a maintenance and for reported problems](../../_media/attractap/manage.png)

**Start a maintenance**

1. Tap the gear, then **Wartung starten** (Start maintenance).
2. Pick a reason or tap the text field to write your own (up to 500 characters). Pick when you expect to be done. Both are optional.
3. Tap **Jetzt starten** (Start now).

The machine is blocked for others at once. A running session is not ended; the form says so when somebody is using the machine.

![The form for starting a maintenance with quick picks for reason and duration](../../_media/attractap/maintenance-start.png)

**Finish a maintenance**

Tap the gear, then **Wartung beenden** (Finish maintenance), and confirm. If several maintenances are active, pick one first. The question tells you when problem reports are still open or a fault keeps the machine blocked.

**Handle reported problems**

Tap the gear, then **Gemeldete Probleme** (Reported problems). The newest report comes first; a single one opens directly. In a report you can:

- tap **Wartung starten** to turn it into a maintenance. Its text becomes the reason, and you can change it.
- tap **Ablehnen** (Dismiss) to remove it. This cannot be undone.

While a maintenance is running, a report can only be dismissed. The resource list also shows you the number of open reports, for example **3 gemeldete Probleme** (3 reported problems).

![A problem report with the buttons to dismiss it or start a maintenance](../../_media/attractap/maintenance-report.png)

### Mark a machine as healthy

In the details, tap the card with the fault. The page behind it shows every fault; if you may manage the maintenance, each has the button **Als gesund markieren** (Mark as healthy). Check the machine first, then confirm with **Ist in Ordnung** (It works). If the device reports the fault again, the machine is blocked again. This does not need the maintenance license module. Up to firmware 2.27.0 the button is on the red card in the details itself.

![The Störungen page with a reported fault and the button to mark the machine as healthy](../../_media/attractap/fault-card.png)

If somebody else was faster, for example by finishing the same maintenance, the reader says so and shows the current status.

## Ask for an introduction

If you are not introduced to a resource, an amber card in its details names the introducers, and **Einweisung anfragen** (Request introduction) is at the bottom. If you can start the machine under supervision, **Ressource verwenden** is at the bottom and the request is a tile. You need a Touch reader with firmware 2.22.0 or later.

> **No button?** With the [machine list visibility](settings/overview.md#machine-list-visibility) **Only people introduced to a machine** (the default of new installations), the reader offers people without an introduction neither **Einweisung anfragen** nor the documentation, as on the web. With **Everyone with Read Resources** both appear.

1. Sign in with your card and tap the resource's name to open its details.
2. Tap **Einweisung anfragen**. A message is already written; tap it to change it (up to 500 characters).
3. Tap **Anfrage senden** (Send request).

![Details of a machine with the introducers and the button that asks for an introduction](../../_media/attractap/introduction-request.png)

Your message goes to all introducers of the resource, into the same conversation that [asking in the web app](resources/introductions.md#asking-for-an-introduction) uses. They are notified, and you find their answers in Attraccess under **Messages**. The card then shows when you last asked, and the button changes to **Erneut anfragen** (Ask again).

If the request was not sent, the reader says so and keeps your text for **Nochmal** (Try again). After several requests in a short time, wait about a minute. If the resource has no introducer, the details say so; please contact the team.

## Read the documentation

If a resource has [documentation](resources/documentation.md), its details show the tile **Anleitung** (Documentation), also without an introduction, during maintenance and while a session runs.

- The documentation is split into chapters at its headings. Pick one under **Inhalt** (Contents), or read on with **Weiter** (Next) at the end of a chapter.
- Pictures appear in the text once they are loaded. Tap a picture, or the description of one the reader cannot show, to open the documentation on your phone.
- **Aufs Handy** (On the phone) shows a QR code for the page in Attraccess. Tapping a link in the text shows a QR code for that link. If the resource has a link instead of a text, you always get its QR code (for addresses over 200 characters, the one of the page in Attraccess).
- A very long text ends with **Auf dem Handy weiterlesen** (Keep reading on the phone).

![A chapter of the documentation with a safety note and the buttons Contents and Next](../../_media/attractap/documentation-chapter.png)

While you read you stay signed in for **2 minutes** after the last touch. The reader warns you 15 seconds before it signs you out.

## Give introductions at the reader

[Introducers](resources/introductions.md#roles) of a resource or of one of its groups, and users with **Manage Resource Access**, find two tiles behind the gear in the details of a resource. They are offered on resources and on groups you may give introductions for, and they need firmware 2.22.0 or later.

### Introduce one person by card

1. Tap the gear, then **Einweisung geben** (Give introduction).
2. Have the person tap their card. You stay signed in.
3. Check the name on the screen and choose what the introduction is for: only this resource, or one of its groups (the reader offers up to 8).
4. Tap **Einweisung geben**.

![The person's name and the choice between the machine and its group](../../_media/attractap/introduction-give.png)

The reader confirms with **Eingewiesen** (Introduced). Tap **Nächste Person** (Next person) to go on. Until you confirm, nothing is saved; **Andere Karte** (Other card) starts over. Without a card, the screen closes after 60 seconds.

The reader refuses an unknown or blocked card and your own card. A [UID-only card](attractap/rfid-cards.md#uid-only-cards-insecure) works only while an administrator allows such cards. If the person is already introduced, the reader says so and changes nothing.

### Introduce several people one after the other

A mass introduction gives the introduction to everybody who taps their card or joins with their phone during the next 15 minutes.

1. Tap the gear, then **Sammeleinweisung** (Mass introduction).
2. Choose the resource or one of its groups and tap **Starten** (Start). **You are signed out**, so nobody can use the reader in your name.
3. Everybody taps their card, one after the other. The reader names each person it introduced. With the phone, people scan the QR code, sign in to Attraccess and enter the six-digit number beside the code; it changes every 15 seconds.
4. Tap **Beenden** (End). This ends the mass introduction everywhere, also for the QR code. The reader lists who took part; the list closes after 30 seconds.

![The running mass introduction with QR code, six-digit number and the prompt for the next card](../../_media/attractap/mass-introduction.png)

> [!WARNING]
> Anybody who taps a card while the mass introduction runs is introduced without a further question, and so is anybody who scans the code and enters the number from the screen. Stay at the reader, and end it when everybody is done.

A machine session that is running at the same time goes on, and its user can end it as usual afterwards. The mass introduction also ends after 15 minutes, when you are no longer allowed to give introductions, and when the reader loses its connection to the server. If you start another one for the same resource or group yourself, it replaces your running one; another introducer's goes on.

If the screen shows no QR code, Attraccess does not know its own web address; an administrator enters it as the **Application URL** in the [settings](settings/overview.md). Cards work without it.

## Session duration and extending

On a machine that [requires a duration estimate](resources/creating-resources.md#max-session-time-and-duration-estimate), touch readers with firmware that supports it (the capability **sessionDuration**) open a full-screen input after the project selection and before the start request, so before any forms. Set hours and minutes with the steppers or use a quick pick. The screen shows the max session time, if the machine has one, and does not accept more. It also says that the machine stops automatically after this time at the latest. **Cancel** aborts the start. The same applies to takeover and to a supervised start.

While you use the machine, the card in the details shows the remaining time and the time it stops automatically. The tile **Verlängern** (Extend) opens a screen with **+1 h**, **+2 h**, **+4 h**, **+6 h**, **+12 h**, **+24 h** and **Extend to maximum**. In the last 15 minutes the card and the tile turn amber. Buttons that would pass the max session time are disabled. You need the same card identity as for stopping: the session owner, or a manager who may end that session (where the reader offers to stop someone else's session, it also offers to extend it). On a machine shared by several people, the details extend your own session; other sessions are extended on the page [Other sessions](#manage-the-sessions-of-other-people). Extensions made in the web app update the reader live.

Readers that cannot ask never refuse a start for a missing estimate: Attractap Lite Ethernet, the GL-S10 bridge, plugin readers and touch readers with older firmware. Your session starts normally and ends at the max session time. Without a max, it ends at the machine's default estimate (60 minutes if the admin did not set one). Extend it in the web app.

> [!WARNING]
> At the end time the server stops the machine itself, even without a reader and even in the middle of a job such as a 3D print. Flows run, so power may be cut. You get a warning 15 and 5 minutes before: in the app, as push or by email, and on a Touch reader with firmware 2.24.0 or newer (see below).

### Warnings before an automatic stop

The Touch reader at the machine warns everybody nearby:

- **15 minutes before**, it gives two long beeps, and the machine's row turns yellow, for example **Stoppt in 15 min · Alex** (Stops in 15 min). The row stays yellow until the session stops or is extended. A machine in maintenance or out of order keeps showing that status in its row.
- **5 minutes before**, it gives three long beeps. If nobody is signed in, a full-screen warning counts down. **Ausblenden** (Hide) closes it; it also closes after a minute, or when the session is extended or ended somewhere else. While somebody is signed in, their screen is not covered.

![Full-screen warning with the machine, a countdown, the stop time, the person and the request to hold a card against the reader to extend](../../_media/attractap/stop-warning.png)

Hold your card against the reader while the warning is shown. If it is your session, the extension screen opens at once. If the warning is about one machine and you may manage the session there, the machine's details open. The lock screen of the machine shows the countdown too, during the last 15 minutes.

When the max session time is reached, the warning says that extending is not possible. The reader does not beep when its beeper is switched off. A warning whose time had already passed when the session started, or when the reader restarted or reconnected, does not beep. Extending a session arms the warnings again.

## Shared machines

Some machines allow several people to work at the same time (see [Using Resources](end-user/using-resources.md#use-a-shared-machine)). On the touch reader:

- The list shows who is using the machine, for example **Alex, Sam · 2/3**: your own session first (as **Du** (You), for example **Du, Sam · 2/3**), then the others, then how many places are taken. Names that no longer fit are summed up as **+N** (**Alex, Sam +2 · 4/6**); a single name too long for the line is cut with **...**. When no place is left, **Voll** (Full) replaces the count (**Alex, Sam, Robin · Voll**). With an older server that sends no names, the list shows **In Verwendung k/N** (In use k/N). The details show **Verfügbar · In Verwendung k/N** (Available · In use k/N) while other people are using it and a place is free. A **Start** action stays available in the list (**Ressource verwenden** in the details) as long as there is room for another person and you have no session of your own. When as many people as allowed are using it, the button in the list shows **Voll** (Full), and the details show **Voll · N/N** without a start button.
- If you have a session on the machine, the list names you (**Du**, You) and offers **Stop**; the details show **Von dir belegt** (In use by you) and **Sitzung beenden** (End session). The card and **Verbrauch** (Consumption) are for your own session.
- Resource managers, introducers, maintainers and supervisors extend and end other people's sessions on a page of their own (see [below](#manage-the-sessions-of-other-people)).
- The lock screen shows who is using the machine and the count (**Alex, Sam · 2/3**), or **Voll** (Full) instead of the count when no place is left.
- While the machine is under maintenance or reports a problem, the list and the lock screen show **In Wartung** (In Maintenance, with the expected end) or **Außer Betrieb** (Out of Order) instead of the names and count, even while sessions are running. Maintenance comes first. Your own **Stop** stays available. Readers on firmware older than 2.18.0 still show the names.

On machines with a limit of 1, the reader works as described in the sections above, including takeover and ending another person's session. If the limit was lowered to 1 while several sessions are running, the reader treats it like a shared machine, so each one can be ended.

### Manage the sessions of other people

On a shared machine, open its details, tap the gear and then **Andere Sitzungen** (Other sessions). With firmware 2.24.0 or newer, this page replaces the list **Andere Sitzung beenden:** that was on the details before.

![Page with the other people's sessions of a shared machine, when each one stops, and the buttons Verlängern and Beenden](../../_media/attractap/other-sessions.png)

The page lists each session you may manage, the one that stops next first. Your own session is not on it.

- **Verlängern** (Extend) opens the extension screen for that person's session, with the same steps and limits as for your own. It is greyed out at the max session time and missing when the session has no automatic stop.
- **Beenden** (End) always asks for confirmation.

Resource managers, introducers and maintainers see every other session. If you supervise a session, you see the sessions you supervise. Nobody else has this entry. The reader lists at most 16 sessions; manage further sessions on the [detail page](resources/resource-details.md) in the web interface.

On a machine for one person at a time, you manage the session right in the details: **Sitzung von … beenden** (End the session of …) with the name of the person is at the bottom, next to **Übernehmen** (Take over) if taking over is allowed. The tile **Verlängern** (Extend) is for that session. Ending also asks for confirmation there.

### Attractap Lite readers

On Attractap Lite readers (without a display), a short tap of your card starts your session. To stop your own session, hold the card against the reader until the reader signals the long tap (about 1.5 seconds, with a beep and an LED flash), then remove it. On a shared machine, a long tap never ends someone else's session. On a machine with a limit of 1, a long tap also ends another person's running session if you are a resource manager, introducer, maintainer or that session's supervisor and have no session there yourself. If the machine is full or you already have a session, the reader plays the error beep.

## Reserve a machine

With the [Reservations](plugins/reservations/overview.md) plugin, a Touch reader with firmware 2.23.0 or newer lets you book a resource, change your booking and cancel it. Reservations must be switched on for the resource.

1. Sign in with your card and tap the resource's name to open its details. Tap the tile **Reservieren** (Reserve). If you already have bookings there, they come first; then tap **Neu reservieren** (New booking).
2. Tap a day in the calendar. The marks show which days are mostly free (for the default duration) and which have only some times left.
3. Choose how long you need it and one of the suggested times on that day. The button at the bottom names the chosen time, for example **10:00 reservieren** (Reserve 10:00), and opens the confirmation screen (step 5); nothing is booked yet. The back arrow returns to the calendar.
4. For any other time, tap **Andere Zeit** (Other time). Change the start and the duration with **-** and **+**, tap the bar to put the middle of the booking at that time of the day, or tap the date to pick another day in the calendar. From firmware 2.30.0, with the matching version of the server and the plugin, you can also slide your finger along the bar: the booking follows it, and when you let go, the closest free time is chosen. Only free times can be chosen. The button at the bottom opens the confirmation screen here too.
5. The confirmation screen asks **Diese Zeit reservieren?** (Reserve this time?) and shows the day, the time and the resource. If a manager has to approve the booking first, it says so, and the question and the button say **anfragen** (Request), for example **10:00 anfragen** (Request 10:00). It warns when the time overlaps a maintenance (with "Ende unbekannt", no known end, if there is none). A maintenance never stops you from booking. **Zurück** (Back) returns to the time you chose; **10:00 reservieren** (Reserve 10:00) books it.
6. Once it is booked, the reader confirms the booking and says by when you have to start the machine. If the resource needs approval, it says that a manager decides first.

![Durations and four suggested times, with a button that books the chosen one](../../_media/attractap/reserve-suggestions-en.png)

![The day as a bar of free and reserved times, with start and duration below](../../_media/attractap/reserve-time-en.png)

> [!NOTE]
> The first two screenshots show the earlier flow, where the suggestions came before the day. The calendar step and the confirmation screen are not shown in them yet.

If you have bookings for this resource, the tile **Reservieren** says how many, for example **2 eigene Buchungen** (2 bookings of yours). Tap it to see them. Tap a booking and then **Zeit ändern** (Change time) or **Buchung stornieren** (Cancel booking). While a booking is running, you can change its end or end it and free the rest; from firmware 2.30.0 you can also slide the end along the bar. A new time goes through the confirmation screen too, which asks **Diese neue Zeit speichern?** (Save this new time?), or **Diese neue Zeit anfragen?** (Request this new time?) when a manager has to approve it; until then you keep the current time. It warns about a maintenance in the new time like for a new booking. Changing a time, cancelling and ending always ask first. If you may not book anything new here, the tile is called **Deine Buchungen** (Your bookings).

![The list of your own bookings with the New booking button](../../_media/attractap/reserve-own-bookings-en.png)

![A booking with its time, check-in note and the buttons to change or cancel it](../../_media/attractap/reserve-booking-en.png)

If somebody else takes the time while you choose, nothing is booked: the reader says so and moves to the nearest free time. You receive a notification when you change, cancel or end a booking. If you did not do that yourself, somebody may be using your card; tell the people who run your workshop.

The details also say when the next reservation starts, without tapping: in the status line (**frei bis 14:00**, free until 14:00) and on the card. The list of your bookings and these texts need firmware 2.28.0 and the matching version of the server and the plugin; otherwise the bookings are listed one by one below **Reservieren**.

The reader uses your language. For the rules, approval and check-in, see [Using Reservations](plugins/reservations/using-reservations.md). Attractap Lite and Touch readers with older firmware do not offer this; book in the web app.

## Complete a required form

Your organization may ask for information before a machine starts or stops, such as a condition check or material used.

1. Tap the field to enter or select your answer. Fields marked with **\*** are required.
2. Tap **Weiter** (Next) to move through the questions, if there is more than one.
3. Tap **Absenden** (Submit) on the last question and wait for the action to finish.

![End-of-use form with a required visual inspection field and Absenden button](../../_media/attractap/usage-end-form.png)

To cancel, tap the **×** in the top-right corner. You return to the list or details where you began. Cancelling a required form cancels the start or stop request; it does not complete it.

### Add photos with your phone

A photo field shows a QR code, the instruction **Mit dem Handy scannen, um Fotos hinzuzufügen** (Scan with your phone to add photos) and a count such as **0 von 3 Fotos** (0 of 3 photos).

1. Scan the QR code with your phone. The page opens without signing in.
2. Take photos or upload them from your phone.
3. The count on the reader updates within a few seconds. Then tap **Weiter** or **Absenden** as usual.

If the field is required and no photo has arrived, the reason appears on the button. Anyone who scans the QR code while the link is valid can add or remove photos in this field, so the link is short-lived: it stops working after 15 minutes, or earlier when you submit or cancel the form, sign out or someone else signs in. It takes no more photos once the maximum number is uploaded (removing a photo makes room for another). If it has expired, open the form on the reader again. A reader with older firmware cannot show photo fields: it skips optional ones, and for a required one it shows **Form with photo** (German: **Formular mit Foto**) and asks you to complete the form in the web app.

## Ask for supervision

If the action says **Aufsicht** (Supervision), tap it to request a supervised session. Ask an authorized introducer for that resource to supervise you.

The supervisor can hold their card against the reader or confirm the request in Attraccess on their phone or computer. Follow any further prompts and wait for confirmation that the machine usage has started.

![Supervision request asking for the supervisor's card or confirmation in the app](../../_media/attractap/supervision-request.png)

Tap **Abbrechen** (Cancel) if you do not want to continue. You stay signed in and can choose another resource.

## Understand the other buttons

The available action depends on your access and the resource's current status. You can tap the resource name to see its details even when you cannot start it.

| Display label                 | What to do                                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Einweisung** (Introduction) | You need an introduction before you can use this resource. Open its details to [ask for one](#ask-for-an-introduction).                        |
| **Belegt** (Occupied)         | Someone else is using the machine. Wait until they finish.                                                                                     |
| **Übernehmen** (Take over)    | Taking over the current usage is allowed. Tap to open the details, then choose the takeover action there.                                      |
| **Gesperrt** (Blocked)        | The resource is unavailable to you because of maintenance or a reported problem. Contact the resource maintainer or resource manager for help. |
| **Laden ...** (Loading)       | The reader is checking which actions are available to you. Wait for the button to update.                                                      |

## Sign out when you are finished

Tap **Abmelden** at the top of the screen. The reader also signs you out after **30 seconds without interaction**. The countdown and bar show how much time remains; touching the display resets the countdown. It pauses while the reader processes an action.

After signing out, you can scan your card again to continue. Any running machine usage remains active, including when the reader signs you out automatically.

## If something does not work

| What you see                       | What to do                                                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Your card does not sign you in     | Try again and keep the card in place until sign-in finishes. If it still fails, ask your administrator to check that the card is registered to your account. |
| A start, stop or door action fails | Read the message and check the resource's current status before trying again. If the problem continues, contact the resource maintainer or resource manager. |
| The reader loses its connection    | Wait for the connection to return, then sign in again. A lost connection does not end running machine usage.                                                 |

### Network badge and connection status

While the connection to the server is good, the reader shows no network badge. A badge in the top right corner appears only when there is a problem:

| Badge     | Meaning                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **! NET** | The connection is degraded: messages arrive late, pings are slow or lost, or sending failed. The reader keeps working but may react slowly. |
| **x NET** | The reader is offline and cannot reach the server. It reconnects automatically.                                                             |

For details, open the maintenance drawer (pull down the handle at the top edge), tap **Network** and enter the device PIN. The **Network status** screen shows the live connection health and refreshes every second. The reader stays connected while it is open, so you can watch the connection change. The back arrow returns to the previous screen, or to the start screen if the connection dropped in the meantime:

| Value                       | Meaning                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| Connection quality          | **Good**, **Degraded** or **Offline**, the same assessment as the badge.                 |
| Time since last message     | How long ago the reader last received anything from the server or connected to it.       |
| Latest ping / Average ping  | Round-trip time of the most recent ping and the average over the last minute.            |
| Ping trend                  | Change between the oldest and newest ping of the last minute; positive means slower.     |
| Reconnects (1 min)          | How often the connection was re-established in the last minute.                          |
| Send queue                  | Messages waiting to be sent.                                                             |
| Queue full (1 min)          | How often a message could not be queued because the send queue was full.                 |
| Send failures (1 min)       | Messages that could not be sent.                                                         |
| Connection timeouts (1 min) | Times the server stayed silent for too long and the reader dropped the connection.       |
| Ping timeouts / Ping loss   | Pings without an answer, as a count and as a share of all pings sent in the last minute. |
| Missed heartbeats (1 min)   | Heartbeats the reader could not send on time.                                            |

**Not available** means there is no measurement: the pings show it until the first ping is answered after the reader starts, and the average and trend also show it when no ping was answered in the last minute.

> [!NOTE]
> Reader firmware and server ship together. The server updates readers automatically to its bundled firmware version (see [Firmware Updates](attractap/firmware-updates.md)).

## Related guides

- [Using Resources](end-user/using-resources.md) – Use machines and tools from the Attraccess app
- [RFID Cards](attractap/rfid-cards.md) – Register and manage cards
- [Introductions](resources/introductions.md) – How access to a resource is granted
