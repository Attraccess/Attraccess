# Matter: Door Locks

<!-- llms-description: Lock, unlock and open doors with a Matter lock: what the page shows, locks with a PIN, changes made outside Attraccess and the history. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Attraccess can lock and unlock every Matter door lock, for example so that a card at the reader opens the door. You manage users and PINs of the lock in its own app.

> [!WARNING]
> Whoever can unlock opens a real door. That includes everybody who may edit flows, and everybody who can start a flow that unlocks. Check both (see [Permissions](plugins/matter/permissions.md)).

## Open the door from a flow

1. [Add the lock](plugins/matter/commissioning.md) to Attraccess.
2. Open the flow of the door and add **Control device**.
3. Choose the lock and **Unlock**, or **Unbolt (open door)** to also pull the latch.
4. Connect **Failed**, for example to notify somebody.

A flow opens the door **without asking again**. More in [Devices in Flows](plugins/matter/flow-node.md#controlling-a-device).

## Lock, unlock and unbolt by hand

On the page of the lock, [unlock the test controls](plugins/matter/admin-ui.md#testing-a-device) first.

| Command                | What it does                                      | Asks first |
| ---------------------- | ------------------------------------------------- | ---------- |
| **Lock**               | Locks the door                                    | No         |
| **Unlock**             | Unlocks the door                                  | Every time |
| **Unbolt (open door)** | Also pulls the latch: the door can be pushed open | Every time |

- Not every lock can unbolt. The page then says **This lock cannot unbolt.**
- A battery lock may take up to 30 seconds. If no answer comes, it may have moved or not: look at the door. The command is never repeated.
- If the bolt is jammed, no command works. Free it at the door first.

## What the page shows

| Value                                 | Meaning                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| **Lock**                              | Locked, unlocked, unlatched or not fully locked, as the lock itself reports it |
| **Condition**                         | OK, jammed, asleep or offline. Offline: it can't take a command now.           |
| **Door**                              | Open, closed, ajar or forced open. Only with a door sensor.                    |
| **Last alarm**                        | For example a jammed bolt, a forced door or too many wrong codes               |
| **Last change**                       | **Attraccess**, or **external**: by hand, at the keypad or with another app    |
| **PIN required for remote unlocking** | Yes: Attraccess cannot unlock it                                               |

A jam is an alarm and shown in red. A forced door is shown in yellow, without an alarm.

## Locks that require a PIN

Some locks want a PIN every time they are opened from afar. Attraccess never stores or sends PINs, so it can lock such a lock but not unlock it. Switch the requirement off in the app of the lock, if it allows that.

## History

**History · Matter** lists every lock operation, failure and alarm, with where it came from. It also stays in the [audit log](settings/audit-log.md) after you remove the lock.
