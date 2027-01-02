# CC100 FW31 software support boundaries

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

## Firmware policy for all variants

Every CC100 variant Attraccess commissions (`751-9301`, `751-9401`, `751-9402`, `751-9403`; see
[supported controller variants](plugins/wago/cc100-commissioning.md#supported-controller-variants))
must run firmware **04.09.01(31)** or **04.10.06(32)**. The same rule applies to all
variants, not one per variant. Both firmwares ship the same `/etc/os-release`; only
`/etc/REVISIONS` tells them apart. The setup refuses any other firmware before it changes
anything; update the controller, restart it and try again. The server setting `WAGO_CC100_FIRMWARE_BASELINE`
stays `31`: it names the oldest accepted firmware generation, and firmware 32 is
accepted under it.

The `751-9402` runs its onboard I/O on a coprocessor; the runtime drives it through the
shared-memory device `/dev/ONBOARD_IO` (see
[supported controller variants](plugins/wago/cc100-commissioning.md#supported-controller-variants)).

## What the setup takes over

The setup takes over the CC100: existing applications and workloads may stop working or be erased. Attraccess does not preserve, back up or restore existing CODESYS programs, retained PLC data, other workloads or their host settings. The setup always stops and permanently disables CODESYS and verifies this **before granting digital I/O**. Unsupported components, missing registers and other output writers stop the setup. **Try again** and **Stop setup** remove a failed installation, but they do not undo the takeover or re-enable CODESYS.

See the [platform contract](plugins/wago/commissioning-platform.md) and the [setup guide](plugins/wago/cc100-commissioning.md). Compatibility checks apply as listed above; arbitrary firmware or component versions are not supported.
