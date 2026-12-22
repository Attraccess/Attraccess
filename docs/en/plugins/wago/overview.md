# WAGO

<!-- llms-description: The WAGO plugin connects WAGO CC100 controllers over MQTT to switch outputs, read inputs and Modbus meters and trigger flows; overview and prerequisites. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The **WAGO** plugin connects WAGO CC100 PLC controllers to Attraccess through an MQTT server. It lets you commission a
controller from the browser, name its inputs and outputs, read Modbus meters, and use the controller in flows (switch
an output, react to an input or an event).

> [!WARNING]
> **Not a safety function.** The WAGO integration controls outputs for operational purposes only. It is not safety
> rated, not an emergency stop and not personnel protection. Read the [safety boundary](plugins/wago/safety-boundary.md)
> before connecting any equipment. Physical use is unqualified until
> [ATT-984](https://linear.app/attraccess/issue/ATT-984/validate-the-four-wago-package-assemblies).

## Prerequisites

- A paid Attraccess license that includes the **`wago`** license module. The WAGO plugin is a commercial add-on: the
  community key for non-profit use alone does **not** unlock it. A WAGO license key can be added next to the community
  key under **Settings → General → License keys** (see [License keys](settings/overview.md#license-keys)). Without the
  module the plugin is not loaded and appears in **Settings → Plugins** as **License missing**. After you add a valid
  license key with the module, Attraccess restarts and loads the plugin. See
  [Installing Plugins](plugins/installing-plugins.md#license-missing). Licenses:
  [contact@attraccess.com](mailto:contact@attraccess.com).
- Attraccess 2.1.0-beta.0 or newer and the `wago` plugin, installed as described in
  [Installing Plugins](plugins/installing-plugins.md). It needs the `PLUGIN_STORAGE`, `ACCESS_MQTT_SERVERS`,
  `TRIGGER_FLOWS`, `MANAGE_SECRETS` and `PUBLISH_SCADA_DATA` permissions.
- Upgrading a 1.x (SQLite) installation does not move the plugin's data: the plugin starts empty on PostgreSQL and
  has to be set up again (see [Moving from SQLite to PostgreSQL](installation/updating.md#moving-from-sqlite-to-postgresql)).
- An [MQTT server](devices/mqtt/server-setup.md) configured in Attraccess, reachable by the controller.
- WAGO CC100 hardware (`751-9301`, `751-9401`, `751-9402` or `751-9403`, firmware 31 or 32) on the same private
  network as Attraccess. Only the `751-9301` and the `751-9402` are tested on hardware. See
  [supported controller variants](plugins/wago/cc100-commissioning.md#supported-controller-variants) and
  [production support](plugins/wago/production-support.md) for the tested compatibility.
- Optional: Modbus devices on the controller's RS-485 interface, for example a WAGO 879-3020 meter.

## Where it appears

- WAGO has no sidebar item. A controller is a device like any other, with the usual
  [device page](devices/overview.md#the-device-page) at `/devices/wago/<id>`. **Devices** → **All devices** with the filter
  **Comes from** = **WAGO** lists the controllers (the old address `/wago` opens it). **Add device** → **WAGO CC100
  controller** commissions or enrolls a controller.
- The device page has the tabs **Overview** (live values, test actions), **Settings** (**General**, the card
  **Controller** with details, software, network and removal), **Flows**, **Configuration · WAGO** (the front panel: inputs, outputs
  and Modbus devices) and **History · WAGO** (revisions, rejections, rollback). The default MQTT server for new controllers is a
  section **WAGO** under **Settings**.
- Every claimed controller on the page **All devices** and in the [device nodes](flows/device-nodes.md) of flows, with
  one part for each channel. See [Controllers in flows](plugins/wago/cc100-runtime.md#controllers-in-flows).

Controllers show a picture of the CC100 as their [picture](devices/overview.md#pictures-of-devices), the same one for all variants. It is part of the plugin and needs no download. The picture belongs to its owner; you can upload your own for each controller.

## Start here

| Page                                                              | Covers                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------ |
| [Guided CC100 Commissioning](plugins/wago/cc100-commissioning.md) | Commission a controller step by step                         |
| [CC100 Docker Runtime](plugins/wago/cc100-runtime.md)             | Front panel configuration, live controls, runtime deployment |
| [Production Support](plugins/wago/production-support.md)          | Tested compatibility, broker settings, limits                |
| [Recovery Runbooks](plugins/wago/recovery-runbooks.md)            | Credential compromise, broker outage, controller replacement |
| [Threat Model and Pen-Test Brief](plugins/wago/threat-model.md)   | Actors, trust boundaries, attack surfaces                    |
| [Safety Boundary](plugins/wago/safety-boundary.md)                | What the integration is not, with a wording checklist        |

## Reference pages

- [Modbus RTU with the 879-3020 meter](plugins/wago/879-3020-modbus-rtu.md)
- [Measurement contract](plugins/wago/measurement-contract.md)
- [Diagnostics](plugins/wago/diagnostics.md)
- [Credential rotation](plugins/wago/credential-rotation.md)
- [Audit integration](plugins/wago/audit-integration.md)
- [FW31 support boundaries](plugins/wago/fw31-support.md)
- [Commissioning platform software](plugins/wago/commissioning-platform.md)
- [Acceptance evidence](plugins/wago/acceptance-evidence.md)
