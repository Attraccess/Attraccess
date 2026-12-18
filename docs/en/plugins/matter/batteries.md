# Matter: Batteries and Alarms

<!-- llms-description: Battery levels of Matter devices, the Batteries tab, low and critical battery notifications in the app and by email, replacement tracking, and alarms from smoke, CO, leak and other sensors. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Many Matter devices run on batteries: sensors, door locks, smoke alarms. Attraccess shows every battery in one place
and tells you before one runs out. The same overview shows every alarm the devices report right now.

## What a battery reports

A battery comes from the device's Power Source cluster. Depending on the device it reports:

| Value                          | Meaning                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| **Battery level**              | The charge in percent                                                                   |
| **Battery status**             | The device's own level: **OK**, **Low** or **Critical**. Low is yellow, critical red    |
| **Battery replacement**        | Whether the device says the battery needs replacing (yellow)                            |
| **Battery type**               | The battery the device names and how many, shown together, such as "4 × AA" or "CR2032" |
| **Rechargeable**, **Charging** | Whether it is rechargeable, and whether it is charging now                              |
| **Charging fault**             | A fault while charging (yellow)                                                         |
| **Voltage**                    | The battery voltage in V                                                                |
| **Last replaced**              | When Attraccess last saw the battery replaced (see below)                               |

A value the device does not report is **unknown**, never 0. A device without a percentage shows only its battery
status.

## Where you see batteries

- **Device list**: a chip with the device's weakest battery, such as **Battery 8%**, or its status (**OK**, **Low**,
  **Critical**) when the device reports no percentage. Red when the battery is critical, yellow when it asks for
  attention: low, due for replacement or with a charging fault.
- **Batteries tab** of the **Matter** section under **Settings** (with `matter.devices.read`): every battery in the fabric, lowest charge first, unknown charges
  last. See [Batteries](plugins/matter/admin-ui.md#batteries).
- **Device page**: all values of each battery.

## Notifications

Attraccess notifies **everyone with `matter.devices.read` or `matter.devices.manage`** in the app and by email, in each
person's language:

| Notice               | When                                                        |
| -------------------- | ----------------------------------------------------------- |
| **Battery low**      | The charge is at or below the low level (default 20 %)      |
| **Battery critical** | The charge is at or below the critical level (default 10 %) |
| **Replace battery**  | The device says the battery needs replacing                 |
| **Charging fault**   | The device reports a fault while charging                   |

Users with `matter.devices.manage` set the two levels under **Infrastructure → Battery notifications**. Both are whole
numbers with 0 < critical < low ≤ 100. When a device reports no percentage, its own battery status (**Low**, **Critical**)
decides instead, and the notice names the level the device reports, with **no percentage reported** in place of a
percentage.

**Each notice is sent once**, until the battery recovers:

- A low and a critical notice re-arm when the charge rises 5 points above their level (or, without a percentage, when
  the device's status is OK again). With a critical level of 10 %, the critical notice re-arms at 15 %.
- Critical after low is sent; low after critical is not.
- **Replace battery** re-arms when the device no longer asks for a replacement, **Charging fault** when the fault is
  gone.
- What was sent is stored before sending, so a restart of Attraccess never sends a notice twice.
- Only devices that are reachable or sleeping are checked. An unreachable device, or a stale value, sends nothing.

The emails use the templates **Matter: battery low**, **Matter: battery critical**, **Matter: replace battery** and
**Matter: charging fault**, which you can change under [Email Templates](setup/email-templates.md). The in-app
notices have the category `battery`.

## Battery replacement

When the charge jumps up by 30 points or more, or a notice re-arms because the battery recovered, Attraccess records
the battery as replaced. **Last replaced** shows that time on the device page and in the Batteries tab; until then
the tab says **Not seen yet**. The time is stored with the plugin's data, so it survives a restart of Attraccess.

## Alarms

Some values are alarms: smoke or CO, a water leak, rain, frost, a jammed lock, a valve fault, and a smoke alarm's
warning or critical state. While a device reports one, the value is red on the device page and the device list
shows a red **Alarm: …** chip naming it. Values that ask for attention, such as a sensor at the end of its service
life, a door left ajar or forced open, or air quality that is poor or worse, are yellow. Which values count is listed in the
[profile catalogue](plugins/matter/profiles.md#the-catalogue).

## API

`GET /api/matter/overview` (needs `matter.devices.read`) returns `batteries`, lowest charge first with unknown charges
last, and `alarms`, every value that is an alarm now. A device that cannot be read right now is left out.
`GET` and `PUT /api/matter/battery-settings` (need `matter.devices.manage`) read and change the two levels.
