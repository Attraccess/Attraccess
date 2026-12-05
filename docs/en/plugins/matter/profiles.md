# Matter: Standard Capability Profiles

<!-- llms-description: Matter standard capability profiles (switches, sensors, battery, energy, reachability, health): matching, normalized values and units, support and tested status. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

A **capability profile** describes something an endpoint can do in Attraccess terms: switch a load, measure a
temperature, report a battery level. The Matter plugin derives the profiles of every endpoint from its standard Matter
clusters, features and attributes. No vendor or product list is involved: any device that implements the clusters
gets the same profiles, whoever made it.

The profiles **describe** devices: they show normalized values on the device page and in the API and list the typed
commands a profile knows. Those commands, and nothing else, can be sent as [direct commands](plugins/matter/data-model.md#direct-commands);
raw cluster and command IDs can never be executed.

## The catalogue

| Profile            | Group        | Matched from                                                            | Values (unit)                                                                     |
| ------------------ | ------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `dimmable`         | Actuator     | On/Off and Level Control (0x0008). Variants: light, plug, load control  | `level` (0 to 254)                                                                |
| `onOff`            | Actuator     | On/Off (0x0006). Variants by device type: plug, light, relay            | `on` (on/off)                                                                     |
| `contact`          | Sensor       | Boolean State (0x0045), not on a freeze, leak or rain detector          | `closed` (`true` means the contact is closed)                                     |
| `humidity`         | Sensor       | Relative Humidity Measurement (0x0405)                                  | `humidity` (%)                                                                    |
| `occupancy`        | Sensor       | Occupancy Sensing (0x0406)                                              | `occupied`                                                                        |
| `temperature`      | Sensor       | Temperature Measurement (0x0402)                                        | `temperature` (°C)                                                                |
| `battery`          | Battery      | Power Source (0x002F) with the battery feature                          | `percent` (%), `chargeLevel` (`ok`, `warning`, `critical`), `replacementNeeded`   |
| `electricalEnergy` | Energy       | Electrical Energy Measurement (0x0091)                                  | Imported and exported energy, cumulative and periodic (kWh), each with its period |
| `electricalPower`  | Energy       | Electrical Power Measurement (0x0090)                                   | `activePower` (W), `voltage` (V), `current` (A)                                   |
| `reachability`     | Reachability | Bridged Device Basic Information (0x0039) or Basic Information (0x0028) | `reachable`, from the Reachable attribute and the node's health                   |
| `health`           | Health       | Every endpoint                                                          | `state` (the node's health), `valueQuality` (the worst quality of the endpoint)   |

`GET /matter/profiles` returns the catalogue in this order: for each profile its clusters, device types, features,
values with units and constraints, commands with their arguments and availability rules (`availabilityRules`), safety class, label keys and `testedByAttraccess`
(the products Attraccess tested it with).

### Actuators are never safety functions

`onOff` and `dimmable` are convenience switching. Their safety class is `non_safety`: switching a plug on is never a
machine-safety authorization. The device page says so on every actuator.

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

Endpoints stored before the catalogue keep working: the plugin update rewrites their old primary profile keys (such as
`on_off_actuator` or `contact_sensor`) to the new keys, and a key restored from an older backup is read as its new key
until the next reconciliation stores it. The update also removes state entries stored under unnamed attribute keys
(such as `electricalPowerMeasurement.attr4`) that now have a name; new reports go to the named key.

## Support and tested

| Field     | Values                                                           | Meaning                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `support` | `supported`, `partial`, `unsupported`                            | Whether the plugin can serve the profile on this endpoint. `partial`: an expected attribute (such as a sensor's measuring range) is missing; the values that are there still work. |
| `missing` | `attribute:<cluster>.<attribute>`, `feature:<cluster>.<feature>` | What the endpoint lacks for the profile. An optional attribute (such as Basic Information `Reachable` on endpoint 0) is listed here but keeps `supported`                          |
| `tested`  | `tested_by_attraccess`, `not_tested`                             | Information only: whether Attraccess tested this product with this profile. It never limits what you can do with a device.                                                         |

## Values

Each value of a profile comes with:

- `value`: the normalized value, or `null` with `unknownReason`: `not_reported` (nothing reported yet),
  `null_from_device` (the device sent no value), `malformed` (unreadable), `out_of_range` or `unsupported_feature` (the
  device does not list the attribute),
- `unit`: `Cel`, `%`, `W`, `V`, `A` or `kWh`,
- `quality`, `freshness` (`fresh`, `stale`, `unknown`) and `observedAt`, with the same rules as the
  [state entries](plugins/matter/data-model.md#state); a sleeping device stays fresh while it is within its sleep
  window,
- `constraints`: minimum, maximum and step. Sensors narrow them to the range the device reports,
- `raw`: the cluster, attribute, state key, raw value and its source. The device page shows it only in **Diagnostics**.

Conversions: temperature and humidity arrive in hundredths, battery percentage in half percent, power, voltage and
current in milliwatts, millivolts and milliamperes, energy in milliwatt hours. Large counters arrive as strings and
keep their precision. A malformed value of one attribute makes only that value unknown; everything else on the
endpoint keeps working.

### Reachability

Reachability belongs to the endpoint that carries a Reachable attribute: the root endpoint 0 (Basic Information) and
each bridged endpoint (Bridged Device Basic Information). A node that is unreachable or detached is not reachable,
whatever the attribute last said. When the root endpoint does not have the optional attribute, its node's health
decides. Other endpoints of the node show only the `health` profile.

### Energy counters

Cumulative energy only grows. When a device reports a smaller cumulative value, Attraccess records a **counter event**
with the value before it and the time: `wrap` when the counter was in the upper half of its range (Matter allows 0 to
2^62 mWh), otherwise `reset` (also when the device reports a new start time). The new value is shown as it is;
Attraccess never computes a negative amount. Periodic energy is the energy of one period, shown with its start and end.

### Commands

Each profile lists its commands with `available` and, when not available, `reason`: `feature_missing` (the device's
features exclude it, such as On on an off-only switch), `not_accepted` (not in the endpoint's accepted command list),
`not_claimed` or `unreachable` (the node is not reachable or sleeping, or a bridge reports the bridged device behind
this endpoint unreachable). A bridge that never reports `Reachable` leaves it unknown: that does not block a command,
which then ends as rejected or uncertain if the device behind the bridge is gone.

| Profile    | Command                | Arguments                                                         | Requested value         | `confirm: true` |
| ---------- | ---------------------- | ----------------------------------------------------------------- | ----------------------- | --------------- |
| `onOff`    | `on`                   | none                                                              | on                      | yes             |
| `onOff`    | `off`                  | none                                                              | off                     | no              |
| `onOff`    | `toggle`               | none                                                              | the opposite of now     | yes             |
| `dimmable` | `moveToLevelWithOnOff` | `level` (0 to 254), optional `transitionTime` (0 to 65534, 0.1 s) | the level (above 0: on) | above level 0   |

A device that clamps the level (many lights never go below 1) ends as `contradicted`. A `transitionTime` longer than
the confirmation window (10 s) also ends as `contradicted`, because the level has not arrived yet. Without a
`transitionTime` the device uses its own On/Off transition time.

## API

| Endpoint                          | Profiles in the response                                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /matter/nodes/:id`           | Each endpoint's `profile` (primary) and `profiles`: every match with support, tested, missing and commands |
| `GET /matter/endpoints/:id/state` | `states` unchanged, plus `capabilities`: every match with its normalized values                            |
| `GET /matter/profiles`            | The catalogue                                                                                              |

All of them need `matter.devices.read` (see [Permissions](plugins/matter/permissions.md)).
