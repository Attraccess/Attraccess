# Using Resources

<!-- llms-description: How to find a machine, get introduced, start, extend and end a session, use it under supervision, pay, open doors and report a problem. -->

A **resource** is a machine, a tool, a workstation or a door. You start a session when you begin to work and end it when you are done.

```mermaid
flowchart LR
  accTitle: From finding a machine to ending the session
  find[Find the machine] --> intro[Get introduced once]
  intro --> start[Start your session]
  start --> stop[End your session]
```

If there is a card reader at the machine, you can also use your card: see [Using the Reader](attractap/using-the-reader.md).

## Find a machine

1. Open **Resources**
2. Type a name into the search field, or select a machine in the list

| All your machines                                                                                                 | The filter                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Resource list on a phone with search field and status per machine](../../_media/app/en/end-user-resources.webp) | ![Filter with the switches for machines in use by you and machines you are introduced to](../../_media/app/en/end-user-resources-filter.webp) |

> [!TIP]
> **Is a machine missing, or is the list empty?** At first the list shows only machines you are already introduced to. If it is empty, select **Show all machines**. Otherwise select the filter button next to the search field and switch off **I am already introduced / authorized**.

**Is there a QR code on the machine?** Scan it with your phone's camera, or with the QR button next to the search field. It takes you straight to the machine. Some codes start or stop it right away.

The status says whether you can start:

| Status             | Meaning                                            |
| ------------------ | -------------------------------------------------- |
| **Available**      | Nobody is using it                                 |
| **In Use**         | Somebody is using it                               |
| **In use 2/3**     | Two of three places are taken, you can still start |
| **Full**           | All places are taken                               |
| **In Maintenance** | It is being repaired or serviced, you cannot start |
| **Out of Order**   | A connected device or a check reports a problem    |

## Get introduced

For most machines somebody has to show you first how to use them safely. This is called an introduction, and the person who gives it is an introducer.

1. Open the machine
2. Select **Read the safety rules first**, if the button is there
3. Select **Ask …** with the name of the introducer, or **Ask the introducers** if there are several
4. A message is already written for you. Change it if you like and select **Send** (the arrow)
5. Meet the introducer at the machine. Afterwards they confirm the introduction in Attraccess, and you can start

| You need an introduction                                                                                            | The message to the introducer                                                                                   |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| ![Machine page with the note that an introduction is needed](../../_media/app/en/end-user-introduction-needed.webp) | ![Conversation with a prepared request for an introduction](../../_media/app/en/end-user-introduction-ask.webp) |

**In a group briefing** you scan a QR code with your phone, sign in and enter the six-digit code from the screen. You are introduced right away.

Some machines need no introduction. If a machine says **Retraining due**, let an introducer show it to you again soon, before it is blocked for you.

## Start a session

1. Open the machine
2. Choose a **Project** if the work belongs to one
3. Select **Start Using Resource**
4. Fill in the form or say how long you will need, if the machine asks for it

| Start                                                                                                | How long will it take?                                                                                 |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| ![Machine page with project field and start button](../../_media/app/en/end-user-session-start.webp) | ![Dialog asking how long you will use the machine](../../_media/app/en/end-user-session-duration.webp) |

To leave a note, open the menu next to the button and select **Start with Notes**.

## While your session runs

![Running session with elapsed time, automatic stop and the button to end the session](../../_media/app/en/end-user-session-running.webp)

**More time:** some machines stop by themselves. The page shows when, and Attraccess warns you 15 and 5 minutes before. Select one of the **+** buttons or **Extend to maximum** if you need longer.

**Another project:** select **Change project**. **Whole session** corrects a wrong choice, **Split from now** books only the time from now on to the new project. More in [Usage Tracking](resources/usage-tracking.md#changing-the-project-of-a-running-session).

## End your session

1. Open the machine
2. Select **End Session**
3. Answer the question whether the machine is OK, or fill in the form, if the machine asks for it

> [!WARNING]
> Always end your session when you are done. Otherwise it blocks the machine for others and may keep costing you money.

**“Session not ended”?** A device at the machine did not react, so your session is still running.

1. Select **Retry**
2. If that does not help, select **Contact manager**. A finished message goes to the people who look after the machine
3. If Attraccess says that the machine **may still be on**, make sure that it is switched off

## Work under supervision

Some machines may also be used while an introducer stands next to you, for example during training.

1. Select **Start Using Resource** and fill in what the machine asks for
2. Choose an introducer in the list. They get a request and have 30 seconds to accept it
3. Or choose a reader and let the introducer hold their card to it
4. The session starts by itself as soon as the introducer has agreed

![Dialog for choosing an introducer as supervisor](../../_media/app/en/end-user-supervision.webp)

The supervisor can also end the session. On some machines you are introduced automatically after enough supervised sessions.

## Use a shared machine

Several people can work at some machines at the same time. Everybody has a session of their own, one per machine.

- You can start as long as the status is not **Full**
- **End Session** ends your own session, never that of somebody else
- Below your session you see who else is working at the machine

## If somebody else is using the machine

Select **Contact current user** to write to that person. On some machines you can also select **Takeover Resource**: this ends their session and starts yours.

## Open a door

Open the door in the resource list and select **Open**. Some doors show **Unlock**, **Lock** and **Unlatch** instead. For most doors you need an introduction too.

## Prices and your balance

If using a machine costs something, the price is at the top of its page. The **You** card shows your balance and an example of what a session costs.

Under **Billing** you find your balance and all bookings. If your workshop has a card terminal for payments, you top up your balance there; otherwise ask your workshop staff.

![Billing page with balance and transactions](../../_media/app/en/billing-own.webp)

If your balance is too low, the machine does not start and shows **Insufficient Balance**.

## Report a problem

Something is broken or needs cleaning? Select **Report a problem** on the machine's page, describe it and select **Send request**. The people who look after the machine are told.

![Dialog for reporting a problem](../../_media/app/en/end-user-report-problem.webp)

## See your past sessions

Open the machine and choose **History**. You see your own sessions there. If you chose the wrong project, you can still change it.

## See also

- [Messages and Notifications](end-user/messages.md)
- [Projects](projects/overview.md)
- [Common Issues](faq/common-issues.md)
- [Reserve a machine](plugins/reservations/using-reservations.md), if your workshop offers reservations
