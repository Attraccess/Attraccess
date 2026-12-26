# Meters

<!-- llms-description: Meters of a resource for electricity, water or anything else: create one, measure sessions with a flow, bill the use, and split it on shared machines. -->

A meter counts what a machine uses: electricity, water, material or anything else you can put a number on. You can just watch it, or give it a price so that every session pays for what it used.

```mermaid
flowchart LR
  accTitle: A flow reads the counter of a device, the meter works out the use of the session, and the bill multiplies it with the price
  A["Device<br/>counter: 142.6 kWh"] --> B["Flow<br/>reads the counter"] --> C["Meter<br/>this session: 1.8 kWh"] --> D["Bill<br/>1.8 × price"]
```

Meters have no unit. Put it into the name, such as "Energy (kWh)", and report values in this unit.

## Create a Meter

1. Open the machine. In the card **Meters** click **Create meter**.
2. Enter a name and confirm.
3. Build a flow that gives the meter its values, see [below](#bill-a-session-from-the-counter-of-a-device).
4. To charge for it, open the billing settings of the machine and enter a **price** for this meter. With 0 it only counts.

The card shows the **Lifetime total** and the use of the **Current session**.

## Bill a session from the counter of a device

This works with every device that has a counter: a plug from Shelly, Matter or [Zigbee](plugins/zigbee2mqtt/overview.md), an [HTTP device](devices/http-devices.md) or an [MQTT device](devices/mqtt-devices.md). The flow has two branches: one reads the counter when a session starts, the other during the session and at its end.

![The two branches of a metering flow](../../_media/app/en/flows-metering.webp)

1. Create the meter, such as "Energy (kWh)".
2. Create a flow on the machine, open it on the canvas and click **Edit**.
3. First branch: **Metering start** → [**Read device state**](flows/device-nodes.md#read-device-state) → **Metering ready**.
4. Second branch: **Metering collection** → **Read device state** → **Report meter**.
5. Choose your meter in all four metering nodes.
6. In both **Read device state** nodes choose the device and its **counter** ("Energy", not "Power"). Choose **Device, now** if it is offered.
7. In **Metering ready** enter `{{device.value}}` as **Baseline value**.
8. In **Report meter** choose **Cumulative total** and enter `{{device.value}}` as **Value**.
9. Click **Save**.
10. Enter the price per unit in the billing settings, and check a short session.

Leave **On failure** on **Fail flow** and **Unavailable** without a connection: no value must never become 0.

### Check Before You Charge

- **Unit.** The price is per unit of the counter. If the device counts in Wh, enter `{{divide device.value 1000}}` in both nodes to get kWh.
- **Fresh values.** Devices that only report by themselves (MQTT) can be minutes behind, which makes the start and the end inexact. Let them report often, and set **Outdated after** in the MQTT device.
- **Never reset the counter**, not in the app of the device and not with a flow. Use a device that keeps its counter during a power cut.

> [!WARNING]
> **Known limit:** a device that loses its counter during a session starts at 0 again. Attraccess only notices this while the new value is below the last one; then the cost stays pending. If the counter has already passed the old value, **too little** is charged, without a message. Read often (**Interim interval**), and do not use such devices for large amounts. Older Shelly plugs are an example, see [Shelly](plugins/shelly/overview.md).

### When the Device Cannot Be Read

| When             | What happens                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **At the start** | With a price, the session does not start. Without a price it starts and is not measured                                                       |
| **At the end**   | The session ends, everything else is billed, and the cost of the meter is **pending**. You can **Read meter again** or **Waive meter charge** |

A retry only works while the flow can deliver the value from the exact end of the session. A device that only knows its current value cannot, so such a cost can only be waived. Set **Final attempts** high enough for a short interruption.

If a meter has a price but no switched-on flow measures it, the machine shows **Cannot start** and **Needs attention** links to the fix.

## Count Without a Counter

Some devices do not count, they only say "one more". Then you need no two branches: whatever starts your flow, end it with **Report meter**, choose **Increment** and enter the amount, for example `1` for each pressed button. Without a session it only adds to the total.

- Do not report the same use as a total and as an increment.
- Values are 0 or more. A total that goes down is refused.
- A **Cumulative total** without the two branches only counts for the lifetime total, not for sessions.

## How Meters Are Billed

Use of the session × price, rounded once to the smallest unit of your currency. Name and price are taken when the session starts; later changes count from the next session. Several meters give several lines on one bill. Use outside a session is charged to nobody. See [Billing](billing/overview.md).

**Metering collection** also reads regularly between and during sessions, normally every minute. This only updates what you see. Set **Interim interval (minutes)** to `0` to read at the end only.

## Archive or Delete a Meter

You need the permission to edit the resource. Every meter in the card **Meters** has a **⋮** menu:

- **Archive** retires a meter. New sessions no longer measure or charge it. Its total, readings and bills stay, and you can **Restore** it from **Archived meters** at any time.
- **Delete** removes a meter for good. It is only offered while the meter has never been used.

Neither is possible while a running session uses the meter. Pending costs stay and can still be retried or waived. Nodes that use the meter are marked **Meter archived or deleted**; choose another meter there, because **Report meter** fails for an archived one. To restore a meter, its name must be free.

## Meters on Shared Machines

If several people can use the machine at once ([Max parallel sessions](resources/creating-resources.md#max-parallel-sessions) above 1), choose in the billing settings under **Allocation** how a meter is shared:

| **Allocation**                 | Meaning                                                                                   | Use it when                          |
| ------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------ |
| **Shared and split** (default) | The machine is measured once, and everybody who is working at the time pays an equal part | There is one counter for the machine |
| **Measured per session**       | Every session is measured on its own                                                      | Everybody has a counter of their own |

A change counts for new sessions.

### How Shared Use Is Split

Whenever somebody starts or stops, Attraccess reads the counter and begins a new section. The use of each section is split equally between those who were active in it.

```mermaid
flowchart LR
  accTitle: Three sections of a day with one, two and one active person and how the use is split
  A["<b>A alone</b><br/>2 kWh<br/>A pays 2"] --> B["<b>A and B</b><br/>2 kWh<br/>each pays 1"] --> C["<b>B alone</b><br/>4 kWh<br/>B pays 4"]
```

A pays for 3 kWh, B for 5 kWh. Operating time is split the same way. The fee per use and the session time are never split. Nothing gets lost by rounding: the parts always add up to the whole section.

The bill marks such an amount as "your share" and lists the sections with the number of people. During the session the share is provisional.

### If the Counter Cannot Be Read in Between

- **When somebody starts:** the start is refused. Those already working are not affected.
- **When somebody stops:** the session ends. The section goes on until the next reading and is then split between all who were in it. Those who have left get their part later as a correction on their bill; until then it says **pending**.

### Meters That Cannot Be Split

A meter that only gets increments cannot be read at a certain moment, so it cannot be split. With a price, only one session at a time can use it, and another start is refused. Choose **Measured per session**, add the two branches, or set the price to 0.

With **Measured per session**, a report from any other flow must say whose use it is: set **Usage ID** in **Report meter**, for example to `{{id}}` after **Usage started**, or `{{usageId}}` after a **Button**. Without it, the report is refused when more than one session is running.
