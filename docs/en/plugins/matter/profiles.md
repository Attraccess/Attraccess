# Matter: What Matter Devices Can Do

<!-- llms-description: Every kind of Matter device Attraccess understands, with the values it shows, the commands it takes and the values that raise an alarm. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Attraccess looks at what a device can do, not at its brand. Every device of a kind below gets the same values and commands, on its page and in [flows](plugins/matter/flow-node.md).

One device can be several things at once: a plug that measures is a switch, a power meter and an energy meter.

## Things you switch

| Kind                                          | Values                                    | Commands                                          |
| --------------------------------------------- | ----------------------------------------- | ------------------------------------------------- |
| **Switch** (plug, lamp, relay)                | On or off                                 | **On**, **Off**, **Toggle**                       |
| **Dimmer**                                    | Level                                     | **Set level**                                     |
| **Colour light**                              | Colour, white tone                        | **Set colour**, **Set white tone**                |
| **Blinds and shutters**                       | Position, tilt, moving or not             | **Open**, **Close**, **Stop**, **Go to position** |
| **Fan**                                       | Mode, speed                               | **Set mode**, **Set speed**                       |
| **Valve**                                     | Open or closed, how far, time left, fault | **Open** (also for a time), **Close**             |
| **[Door lock](plugins/matter/door-locks.md)** | Lock, door, last alarm, last change       | **Lock**, **Unlock**, **Unbolt (open door)**      |

> [!WARNING]
> Switches, lights, blinds, valves and fans are for convenience, **not a safety function**. Never let the safety of people or machines depend on them. A lock opens a real door.

## Things that measure

| Kind                                                             | Values                                          |
| ---------------------------------------------------------------- | ----------------------------------------------- |
| **Power meter**                                                  | Power (W), voltage (V), current (A)             |
| **Energy meter**                                                 | Energy imported and exported (kWh)              |
| **Temperature sensor**, **Humidity sensor**                      | °C, %                                           |
| **Contact sensor**                                               | Open or closed, for example a door or window    |
| **Occupancy sensor**                                             | Somebody is there or not                        |
| **Air quality**, **CO₂**, **PM1**, **PM2.5**, **PM10**, **TVOC** | Measured value and a level from low to critical |
| **Illuminance**, **Pressure**, **Flow**                          | lx, kPa, m³/h                                   |
| **[Battery](plugins/matter/batteries.md)**                       | Charge, type, replacement needed                |

## Things that warn

**Smoke and CO alarm**, **Leak detector**, **Rain sensor** and **Frost detector** raise an [alarm](plugins/matter/batteries.md#alarms), shown in red.

## Support

- **Supported:** everything of this kind works.
- **Partially supported:** the device leaves out some information. What it does report still works.
- A device of a kind not listed here appears without values or commands.

Devices behind a **bridge** (a box that connects other devices to Matter) appear as parts of the bridge.

## Values

- A value the device does not report reads **unknown**, never 0.
- Energy counts up all the time. If it suddenly starts at 0 again, for example after a reset, Attraccess notices and never calculates a negative amount.

## Commands

A command counts as done when the device **reports** the new state, not when it merely accepts it. Attraccess never repeats a command by itself, with one exception: [after an interruption](devices/overview.md#after-an-interruption) it restores what flows set last, such as on, off or a brightness, but never opens or unlocks anything.

A command is greyed out if

- the device does not have this function,
- the device is not reachable or asleep,
- it reports a fault, such as a jammed lock. Clear it at the device first.

Some lamps never go to the lowest level. The page then says that the device reports a different value than requested. The same happens if you ask for a slow change of more than about 10 seconds.

---

For developers: `GET /api/matter/profiles` returns this list with all keys, units, limits and arguments. How commands run is described in the [data model](plugins/matter/data-model.md#direct-commands).
