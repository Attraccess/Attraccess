# Matter: Standard Capability Profiles

<!-- llms-description: Matter standard capability profiles (switches, lights, locks, coverings, valves, fans, sensors, battery, energy): matching, values and units, alarms, commands and support. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

A **capability profile** describes something an endpoint can do in Attraccess terms: switch a load, measure a
temperature, report a battery level. The Matter plugin derives the profiles of every endpoint from its standard Matter
clusters, features and attributes. No vendor or product list is involved: any device that implements the clusters
gets the same profiles, whoever made it.

The profiles **describe** devices: they show normalized values on the device page and in the API and list the typed
commands a profile knows. Those commands, and nothing else, can be sent as [direct commands](plugins/matter/data-model.md#direct-commands)
or used as actions in [flows](plugins/matter/flow-node.md); raw cluster and command IDs can never be executed.

### One manifest

Every profile is declared once, in one manifest: its clusters, values, units, commands, arguments, control kinds,
groups, alarms and warnings. The controls on the device page and the states and actions of the device in flows are both generated from
it. A new profile therefore appears in both without further work, and both always offer the
same commands with the same bounds and choices.

A profile can only read and write the attributes the sidecar forwards (see
[Architecture](plugins/matter/architecture.md)). A new cluster or attribute is added to that set in the contract first;
otherwise a plugin test fails.

## The catalogue

| Profile               | Group        | Matched from                                                            | Values (unit)                                                                                                                                                                                      |
| --------------------- | ------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `colorLight`          | Actuator     | Color Control (0x0300)                                                  | `colorMode` (`hueSaturation`, `xy`, `colorTemperature`), `colorTemperature` (K)                                                                                                                    |
| `dimmable`            | Actuator     | On/Off and Level Control (0x0008). Variants: light, plug, load control  | `level` (0 to 254)                                                                                                                                                                                 |
| `doorLock`            | Actuator     | Door Lock (0x0101)                                                      | `lockState`, `condition` (`ok`, `jammed`, `asleep`, `offline`), `doorState`, `lastAlarm`, `lastChange` (`attraccess`, `external`), `requirePinForRemoteOperation`                                  |
| `fan`                 | Actuator     | Fan Control (0x0202)                                                    | `mode` (`off`, `low`, `medium`, `high`, `on`, `auto`, `smart`), `speed` (%), `speedSetting` (%)                                                                                                    |
| `onOff`               | Actuator     | On/Off (0x0006). Variants by device type: plug, light, relay            | `on` (on/off)                                                                                                                                                                                      |
| `valve`               | Actuator     | Valve Configuration and Control (0x0081)                                | `state` (`closed`, `open`, `transitioning`), `level` (%), `remainingDuration` (s), `fault`                                                                                                         |
| `windowCovering`      | Actuator     | Window Covering (0x0102)                                                | `liftPosition` (%), `tiltPosition` (%), `movement` (`stopped`, `moving`)                                                                                                                           |
| `airQuality`          | Sensor       | Air Quality (0x005B)                                                    | `airQuality` (`good` to `extremelyPoor`)                                                                                                                                                           |
| `co2`                 | Sensor       | Carbon Dioxide Concentration Measurement (0x040D)                       | `measuredValue` (the unit the device names: ppm, ppb, ppt, mg/m³, µg/m³, ng/m³, particles/m³ or Bq/m³), `level` (`low`, `medium`, `high`, `critical`)                                              |
| `contact`             | Sensor       | Boolean State (0x0045), not on a freeze, leak or rain detector          | `closed` (`true` means the contact is closed)                                                                                                                                                      |
| `flow`                | Sensor       | Flow Measurement (0x0404)                                               | `flow` (m³/h)                                                                                                                                                                                      |
| `freeze`              | Sensor       | Boolean State on a Water Freeze Detector                                | `detected` (an alarm)                                                                                                                                                                              |
| `humidity`            | Sensor       | Relative Humidity Measurement (0x0405)                                  | `humidity` (%)                                                                                                                                                                                     |
| `illuminance`         | Sensor       | Illuminance Measurement (0x0400)                                        | `illuminance` (lx)                                                                                                                                                                                 |
| `leak`                | Sensor       | Boolean State on a Water Leak Detector                                  | `detected` (an alarm)                                                                                                                                                                              |
| `occupancy`           | Sensor       | Occupancy Sensing (0x0406)                                              | `occupied`                                                                                                                                                                                         |
| `pm1`, `pm25`, `pm10` | Sensor       | PM1, PM2.5 and PM10 Concentration Measurement (0x042C, 0x042A, 0x042D)  | `measuredValue` and `level`, as for `co2`                                                                                                                                                          |
| `pressure`            | Sensor       | Pressure Measurement (0x0403)                                           | `pressure` (kPa)                                                                                                                                                                                   |
| `rain`                | Sensor       | Boolean State on a Rain Sensor                                          | `detected` (an alarm)                                                                                                                                                                              |
| `smokeCoAlarm`        | Sensor       | Smoke CO Alarm (0x005C)                                                 | `expressedState`, `smokeState`, `coState`, `batteryAlert` (`normal`, `warning`, `critical`), `testInProgress`, `hardwareFaultAlert`, `endOfServiceAlert`                                           |
| `temperature`         | Sensor       | Temperature Measurement (0x0402)                                        | `temperature` (°C)                                                                                                                                                                                 |
| `tvoc`                | Sensor       | Total Volatile Organic Compounds Concentration Measurement (0x042E)     | `measuredValue` and `level`, as for `co2`                                                                                                                                                          |
| `battery`             | Battery      | Power Source (0x002F) with the battery feature                          | `percent` (%), `chargeLevel` (`ok`, `warning`, `critical`), `replacementNeeded`, `type` (type and number, "4 × AA"), `rechargeable`, `chargeState`, `chargingFault`, `voltage` (V), `lastReplaced` |
| `electricalEnergy`    | Energy       | Electrical Energy Measurement (0x0091)                                  | Imported and exported energy, cumulative and periodic (kWh), each with its period                                                                                                                  |
| `electricalPower`     | Energy       | Electrical Power Measurement (0x0090)                                   | `activePower` (W), `voltage` (V), `current` (A)                                                                                                                                                    |
| `reachability`        | Reachability | Bridged Device Basic Information (0x0039) or Basic Information (0x0028) | `reachable`, from the Reachable attribute and the node's health                                                                                                                                    |
| `health`              | Health       | Every endpoint                                                          | `state` (the node's health), `valueQuality` (the worst quality of the endpoint)                                                                                                                    |

Leak, rain and freeze detectors use the same cluster as a contact sensor: the device type decides which one it is. A
value whose attribute depends on a feature (a lock's `doorState`, a covering's tilt, a valve's level) is shown only
when the device has the feature. Door locks are described in [Matter: Door Locks](plugins/matter/door-locks.md),
batteries in [Matter: Batteries and Alarms](plugins/matter/batteries.md).

`GET /matter/profiles` returns the catalogue in this order: for each profile its clusters, device types, features,
values with units and constraints, commands with their arguments, confirmation requirement (`confirmation`) and availability rules (`availabilityRules`), safety class, label keys and `testedByAttraccess`
(the products Attraccess tested it with).

### Actuators are never safety functions

Switches, lights, coverings, valves and fans are convenience controls. Their safety class is `non_safety`: switching a
plug on is never a machine-safety authorization. The device page says so on every one of them.

A door lock is different: its safety class is `physical_security`. Whoever can run Unlock opens a door. The device page
shows a physical-security warning on every lock.

## Matching

An endpoint can match several profiles: a smart plug with power metering is `onOff`, `electricalPower`,
`electricalEnergy` and `health` at once. Profiles are listed in a fixed order (actuators, sensors, battery, energy,
reachability, health; ties by key), so the same endpoint always gives the same list.

The **primary profile** comes from the first group that matches (Reachability and Health do not count). Inside that
group the endpoint's device types decide: a Temperature Sensor that also measures humidity is `temperature`, and when
the endpoint lists several matching device types, the one it lists first wins. Without a matching device type the
order above decides. The primary profile names the endpoint in plain words on the device page, on each endpoint. A door
lock keeps the primary profile `lock` and a bridge's aggregator endpoint `bridge_aggregator`; an endpoint without any
profile is `generic`. Device types pick the variant (plug, light, relay), the primary profile and exclude a few
meanings of a shared cluster; they never decide whether a profile matches.

## Support and tested

| Field     | Values                                                           | Meaning                                                                                                                                                                                                       |
| --------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `support` | `supported`, `partial`, `unsupported`                            | Whether the plugin can serve the profile on this endpoint. `partial`: an expected attribute (such as a sensor's measuring range) is missing; the values that are there still work.                            |
| `missing` | `attribute:<cluster>.<attribute>`, `feature:<cluster>.<feature>` | What the endpoint lacks for the profile. An optional attribute (such as Basic Information `Reachable` on endpoint 0) is listed here but keeps `supported`                                                     |
| `tested`  | `tested_by_attraccess`, `not_tested`                             | Information only: whether Attraccess tested this product with this profile. It never limits what you can do with a device. See [Tested on real hardware](plugins/matter/operator.md#tested-on-real-hardware). |

## Values

Each value of a profile comes with:

- `value`: the normalized value, or `null` with `unknownReason`: `not_reported` (nothing reported yet),
  `null_from_device` (the device sent no value), `malformed` (unreadable), `out_of_range` or `unsupported_feature` (the
  device does not list the attribute),
- `unit`: `Cel`, `%`, `W`, `V`, `mV`, `A`, `kWh`, `ppm`, `ppb`, `ppt`, `mg/m3`, `ug/m3`, `ng/m3`, `1/m3`, `Bq/m3`,
  `lx`, `kPa`, `m3/h`, `mired`, `K` or `s`. The page shows each with its symbol (°C, µg/m³, m³/h),
- `alarm` and `attention`: an alarm (smoke, CO, a leak, rain, frost, a jammed lock, a valve fault) stands out in red on
  the device page and as a chip in the device list. A value that asks for attention (a low battery, a door left ajar,
  a sensor's end of service) stands out in yellow,
- `quality`, `freshness` (`fresh`, `stale`, `unknown`) and `observedAt`, with the same rules as the
  [state entries](plugins/matter/data-model.md#state); a sleeping device stays fresh while it is within its sleep
  window,
- `constraints`: minimum, maximum and step. Sensors narrow them to the range the device reports,
- `raw`: the cluster, attribute, state key, raw value and its source. The device page shows it only in **Diagnostics**.

A value the device does not report is **unknown**, never 0: an unreported battery level reads "unknown", not 0 %.

Conversions: temperature and humidity arrive in hundredths, battery percentage in half percent, power, voltage and
current in milliwatts, millivolts and milliamperes, energy in milliwatt hours, covering positions in hundredths of a
percent, colour temperature in mireds (shown in kelvin), illuminance on a logarithmic scale (shown in lux), pressure in
tenths of a kilopascal and flow in tenths of a cubic metre per hour. Large counters arrive as strings and
keep their precision. A malformed value of one attribute makes only that value unknown; everything else on the
endpoint keeps working.

### Reachability

Reachability belongs to the endpoint that carries a Reachable attribute: the root endpoint 0 (Basic Information) and
each bridged endpoint (Bridged Device Basic Information). A node that is unreachable is not reachable, whatever
the attribute last said. When the root endpoint does not have the optional attribute, its node's health
decides. Other endpoints of the node show only the `health` profile.

### Energy counters

Cumulative energy only grows. When a device reports a smaller cumulative value, Attraccess records a **counter event**
with the value before it and the time: `wrap` when the counter was in the upper half of its range (Matter allows 0 to
2^62 mWh), otherwise `reset` (also when the device reports a new start time). The new value is shown as it is;
Attraccess never computes a negative amount. Counter events are held in memory, so they are gone after a restart of
Attraccess. Periodic energy is the energy of one period, shown with its start and end.

### Commands

Each profile lists its commands with `available` and, when not available, `reason`: `feature_missing` (the device's
features exclude it, such as On on an off-only switch), `not_accepted` (not in the endpoint's accepted command list),
`faulted` (the device reports a fault, such as a jammed lock, and cannot act until it is cleared at the device)
or `unreachable` (the node is not reachable or sleeping, or a bridge reports the bridged device behind
this endpoint unreachable). A bridge that never reports `Reachable` leaves it unknown: that does not block a command;
the outcome then depends on what the bridge answers and reports.

| Profile          | Command                                      | Kind            | Arguments                                                                                                                                    | `confirm: true` |
| ---------------- | -------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `onOff`          | `on`, `off`, `toggle`                        | Invoke          | –                                                                                                                                            | `on`, `toggle`  |
| `dimmable`       | `moveToLevelWithOnOff`                       | Invoke          | `level` (0 to 254), optional `transitionTime` (tenths of a second)                                                                           | above level 0   |
| `doorLock`       | `lock`                                       | Timed invoke    | –                                                                                                                                            | no              |
| `doorLock`       | `unlock`                                     | Timed invoke    | –                                                                                                                                            | yes             |
| `doorLock`       | `unbolt` (only with the `unbolting` feature) | Timed invoke    | –                                                                                                                                            | yes             |
| `windowCovering` | `upOrOpen`, `downOrClose`, `stopMotion`      | Invoke          | –                                                                                                                                            | no              |
| `windowCovering` | `goToLiftPercentage`, `goToTiltPercentage`   | Invoke          | position (0 to 100 %)                                                                                                                        | no              |
| `colorLight`     | `moveToColorTemperature`                     | Invoke          | colour temperature (K, within the light's range)                                                                                             | no              |
| `colorLight`     | `moveToHueAndSaturation` or `moveToColor`    | Invoke          | a colour (picked; sent as hue and saturation or as x/y)                                                                                      | no              |
| `valve`          | `open`                                       | Invoke          | optional `openDuration` (s), optional `targetLevel` (%, with `level`; without it the valve opens fully, and levels snap to the valve's step) | no              |
| `valve`          | `close`                                      | Invoke          | –                                                                                                                                            | no              |
| `fan`            | `setMode`                                    | Attribute write | `mode`: only the modes the fan's mode sequence offers                                                                                        | no              |
| `fan`            | `setSpeed`                                   | Attribute write | `percent` (0 to 100)                                                                                                                         | no              |

A lock that requires a PIN for remote operation (`requirePinForRemoteOperation`) refuses Unlock and Unbolt with
`pin_required`: Attraccess never stores or sends a PIN. Lock commands wait up to 30 seconds for an answer, because a
battery-powered lock may answer late; they are never repeated either. A command is confirmed only by the reported
value: a lock is unlocked when its `lockState` says so, not when it accepted the command.

A device that clamps the level (many lights never go below 1) ends as `contradicted`. A `transitionTime` longer than
the confirmation window (10 s) also ends as `contradicted`, because the level has not arrived yet. Without a
`transitionTime` the device uses its own On/Off transition time.

## API

| Endpoint                                                | Profiles in the response                                                                                   |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /matter/nodes/:nodeId`                             | Each endpoint's `profile` (primary) and `profiles`: every match with support, tested, missing and commands |
| `GET /matter/nodes/:nodeId/endpoints/:endpointId/state` | `states`, plus `capabilities`: every match with its normalized values                                      |
| `GET /matter/profiles`                                  | The catalogue                                                                                              |
| `GET /matter/overview`                                  | Every battery (lowest first) and every value that is an alarm now, across all devices                      |

All of them need `matter.devices.read` (see [Permissions](plugins/matter/permissions.md)).
