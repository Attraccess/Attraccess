# Matter: Door Locks

<!-- llms-description: Matter door locks in Attraccess: lock state, door state and alarms, Lock, Unlock and Unbolt with confirmation, PIN-protected locks, changes made outside Attraccess and the lock history. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Attraccess can lock and unlock any Matter door lock (Door Lock cluster). It does not depend on the brand: every lock
that implements the cluster gets the same values and commands. Attraccess does not manage the lock's users, PINs,
credentials or schedules.

> [!WARNING]
> A door lock is **physical security**. Whoever can run Unlock opens a door. Give `matter.devices.command-direct` only
> to people who may open that door, and check who can edit or trigger a flow with a lock command.

## What the device page shows

| Value                                 | Meaning                                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Lock**                              | Locked, unlocked, unlatched or not fully locked (yellow). Only what the lock reports: Attraccess never shows "unlocked" because a command was accepted.                                    |
| **Condition**                         | OK, jammed (red), asleep or offline (both yellow). Offline means the lock cannot take a command now, whatever it last reported.                                                            |
| **Door**                              | Open, closed, ajar or forced open (both yellow), jammed (red). Only for a lock with a door sensor.                                                                                         |
| **Last alarm**                        | The last alarm the lock sent, such as a jammed bolt, a door forced open or too many wrong codes. Only a jam is an alarm (red); a forced door and a forced user ask for attention (yellow). |
| **Last change**                       | Attraccess, when the report matches a command Attraccess sent to that part of the lock; otherwise **external** (yellow): someone used the lock in another app, on its keypad or by hand.   |
| **PIN required for remote unlocking** | Yes means Attraccess cannot unlock this lock (see below).                                                                                                                                  |

Every lock shows the physical-security warning to everyone who can see the device. A jam also appears as a red
**Alarm** chip in the device list; a forced door or a forced user does not raise an alarm, it is shown in yellow.

## Lock, Unlock and Unbolt

| Command    | What it does                                        | Asks first |
| ---------- | --------------------------------------------------- | ---------- |
| **Lock**   | Locks the door                                      | no         |
| **Unlock** | Unlocks the door                                    | yes        |
| **Unbolt** | Pulls the latch so that the door can be pushed open | yes        |

On the device page, **Unlock** and **Unbolt** ask in a dialog on every press ("Unlock this door?", "Unbolt this
door?"), even after the controls have been unlocked. The **Test actions** on the **Overview** ask as well, because the Matter plugin marks Unlock and Unbolt as guarded. In the Matter API they need `confirm: true`, in the device API `confirmed: true`. A flow has no confirmation
step (see [Matter: Devices in Flows](plugins/matter/flow-node.md)).

- **Unbolt** needs a lock with the unbolting feature. Without it the page shows **This lock cannot unbolt.**
- A command is **confirmed** only when the lock reports the new state: Unlock when it reports unlocked (or unlatched),
  Unbolt when it reports unlatched (or unlocked), Lock when it reports locked.
- Lock commands wait up to **30 seconds** for an answer, because a battery-powered lock may be slow to wake up. A
  command that gets no answer ends as uncertain.
- A lock command is **never repeated**: not after a timeout, a lost connection or a restart.
- When the lock refuses or cannot move, the outcome reads **Blocked**.
- While the lock reports a fault, such as a jammed bolt, its commands are unavailable (reason `faulted`). The page
  says **Not available while the device reports a fault, such as a jammed lock. Clear it at the device first.** A
  command sent anyway, through the API or a flow, is refused before anything is sent, with its own reason
  `device_faulted` (not `device_unreachable`).

## Locks that require a PIN

A lock can require a PIN for every remote unlock. Attraccess never stores or sends a PIN. Such a lock refuses
**Unlock** and **Unbolt** before anything is sent, with the reason `pin_required`; **Lock** still works. To let
Attraccess unlock it, switch off the PIN requirement for remote operation in the lock's own app, if the lock allows
it.

## Changes outside Attraccess

A state change counts as Attraccess only when it matches a command Attraccess sent to the same part of the lock: the
command asked for exactly that state and is still pending, or was sent in the last 2 minutes and this is its own change
(the report that confirmed it, or the first change after it). A command accounts for one change only: when someone locks
the door by hand after an Attraccess unlock and then unlocks it in another app, that unlock is external. Every other
change counts as **external**: someone used another app, the keypad or the knob. **Last change** then reads external,
and the audit log records `matter.lock_state_changed`. When the lock's own operation event says who operated it (the
keypad, by hand), that event decides, not the state report that follows it.

## History

Every lock operation, failed operation, alarm, door state change and command outcome is in the device's **History**
and in the [audit log](settings/audit-log.md). The history stays readable after the lock has been removed from the
fabric. See [Actuation History](plugins/matter/data-model.md#actuation-history).
