# Plugins

<!-- llms-description: Catalogue of the official Attraccess plugins: what each one does, who it is for and whether it needs a licence. -->

A plugin adds something to Attraccess that not every workshop needs, such as bookings or smart plugs. An administrator installs the ones you want with a few clicks.

![The list of installed plugins with their version, permissions and status](../../_media/app/en/plugins-list.webp)

## Which plugin do I need?

```mermaid
flowchart TD
  accTitle: Which plugin fits which wish
  want{What do you want?}
  want -- Book machines in advance --> reservations[Reservations]
  want -- Show free machines on a TV --> wall[Status Wall]
  want -- Connect 3D printers --> printers[3D Printers]
  want -- Switch or measure something --> device{Which device?}
  device -- Shelly --> shelly[Shelly]
  device -- Matter logo --> matter[Matter]
  device -- Zigbee --> zigbee[Zigbee2MQTT]
  device -- WAGO CC100 controller --> wago[WAGO]
```

| Plugin                                               | What it does                                                                                       | For whom                                                 | Paid licence |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------ |
| [**Reservations**](plugins/reservations/overview.md) | Members book a machine for a time, on the web or at the reader.                                    | Workshops where people wait for the same machine         | Yes          |
| [**Status Wall**](plugins/status-wall/overview.md)   | Shows on a big screen which machines are free, in use or under maintenance. Nobody has to sign in. | Entrance, hallway, website                               | No           |
| [**Matter**](plugins/matter/overview.md)             | Adds plugs, lamps, locks, sensors and other devices with the Matter logo, from any brand.          | Everyone who wants to switch or measure with store goods | No           |
| [**Shelly**](plugins/shelly/overview.md)             | Finds, sets up and switches Shelly devices, and reads their meters.                                | Everyone with Shelly devices                             | No           |
| [**Zigbee2MQTT**](plugins/zigbee2mqtt/overview.md)   | Pairs, switches and updates Zigbee devices through your Zigbee2MQTT installation.                  | Everyone with Zigbee devices                             | No           |
| [**WAGO**](plugins/wago/overview.md)                 | Connects WAGO CC100 controllers with their inputs, outputs and meters.                             | Installations in a control cabinet                       | Yes          |
| [**3D Printers**](plugins/printers/overview.md)      | Connects Bambu Lab, Prusa, OctoPrint and Klipper printers: progress, control, history, material.   | Workshops with 3D printers                               | No           |
| [**RabbitMQ**](plugins/rabbitmq/overview.md)         | Adds status, users and connections of a RabbitMQ broker to its MQTT server page.                   | Administrators who run RabbitMQ                          | No           |

"Paid licence" means the plugin needs a [licence module](plugins/installing-plugins.md#license-missing) of its own. The free community licence does not include it.

## Install one

Only administrators can install and remove plugins: see [Installing Plugins](plugins/installing-plugins.md).

Besides the official plugins there are community plugins from other publishers. A plugin runs with the rights you confirm when you install it, so install only what you trust.

## Build your own

Developers start with [Your first plugin](plugins/first-plugin.md) and [Developing Plugins](plugins/developing-plugins.md). Where plugins are stored and how to switch them all off is part of the [environment variables](installation/environment-variables.md#plugins).
