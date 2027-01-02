# WAGO diagnostics

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The **Controller** card on the **Settings** tab of a controller's device page shows its status, software and connection; the **Configuration · WAGO** tab is the front panel with live values.

An applied configuration does not prove that the physical inputs and outputs work. The controller reports whether its hardware is available; `false` invalidates its values, while `true` does not prove that the wiring works. Values without a timestamp are never shown as current, and retained output states can be old. Recent faults stay visible for a while; their disappearance does not show that the cause is fixed.

## On the resource page

People with **Manage Resources** see the controllers that a resource's flows use in the tile [Devices](devices/overview.md#devices-on-the-resource-page) of its [detail page](resources/resource-details.md). **Needs attention** shows a controller that is not reachable and its setup problems, such as a rejected configuration, a fault, or a flow whose channel is missing, with a link to the controller or the flow. A controller that has not reported since Attraccess started, or has no confirmed configuration yet, is shown as unknown. While an update restarts its software, a controller is shown as not reachable, like any controller that is not heard.

## Dropped messages

The controller counts the messages it drops without handling them, by reason: `oversized` (over its byte limit) and `overload` (arriving while its subscription already had 100 messages waiting). The counts are those of the latest heartbeat; with a stale or missing heartbeat there is no current report. Only runtimes that report `bounded-messages-v1` send them. A dropped message gets no reply: a dropped command times out like a command to an offline controller. Limits: [production support](plugins/wago/production-support.md#limits-the-integration-enforces).
