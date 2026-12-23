# Matter: Batteries and Alarms

<!-- llms-description: See the battery of every Matter device in one place, get notified before one runs out, and see alarms from smoke, water and other sensors. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Sensors, door locks and smoke alarms often run on batteries. Attraccess shows all of them in one place and tells you before one runs out. It also shows every alarm that your devices report.

![The Batteries tab: each device with its charge, status, battery type and the date of the last replacement](../../../_media/app/en/matter-batteries.webp)

## Where you see batteries

- **All batteries**: **Settings → Matter → Batteries**, the emptiest first.
- **One device**: on its page, with the battery type and whether it is charging.
- **A weak battery**: a notice at the top of the device page, yellow for low and red for critical.

Some devices report no percentage, only **OK**, **Low** or **Critical**. A value the device does not report is **unknown**, never 0.

## Notifications

Everyone who may [view or manage Matter devices](plugins/matter/permissions.md) gets a notice in the app and by email:

| Notice               | When                                          |
| -------------------- | --------------------------------------------- |
| **Battery low**      | 20 % or less, or the device says **Low**      |
| **Battery critical** | 10 % or less, or the device says **Critical** |
| **Replace battery**  | The device asks for a new battery             |
| **Charging fault**   | The device reports a problem while charging   |

You get each notice once. It can come again only after the battery has recovered. A device that cannot be reached sends no notice.

To change the two levels (you need the permission **Manage Matter devices**):

1. Open **Settings → Matter → Infrastructure**.
2. Under **Battery notifications**, enter **Low battery at or below (%)** and **Critical at or below (%)**.
3. Select **Save levels**.

You can change the texts of the emails under [Email Templates](setup/email-templates.md).

## After replacing a battery

You don't have to do anything. When the charge jumps up by 30 points or more, Attraccess notes the day under **Last replaced**. Until then it says **unknown**.

## Alarms

While a device reports an alarm, its page shows a red notice at the top, for example **Smoke: Critical**. Values that only ask for attention are yellow.

| Colour | Examples                                                                        |
| ------ | ------------------------------------------------------------------------------- |
| Red    | Smoke or carbon monoxide, water leak, rain, frost, a jammed lock, a valve fault |
| Yellow | A sensor at the end of its life, a door left ajar or forced open, poor air      |

> [!WARNING]
> Attraccess sends no message for these alarms by itself. To be told, start a [flow](plugins/matter/flow-node.md) with the value, for example with **Device state changed**. This does not replace a fire alarm system.
