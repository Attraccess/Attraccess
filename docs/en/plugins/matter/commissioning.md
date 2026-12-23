# Matter: Adding, Sharing and Removing Devices

<!-- llms-description: Step by step: add a Matter device with its setup code over the network or Bluetooth, share it with another app such as Apple Home, or remove it. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

You add a device with the code that is printed on it or on its box. Attraccess finds out by itself how to reach it.

## Adding a device

Before you start:

- Matter is [set up](plugins/matter/admin-ui.md#setting-up-matter), and you have the permission **Commission Matter devices**.
- The device is switched on. A new or reset device is ready right away.
- Another app already controls it? Then you need a [sharing code](#the-device-already-belongs-to-another-app) from that app.

1. Open **Devices → All devices** and select **Add device → Matter device**.
2. Hold the QR code in front of the camera. Or choose **Upload a photo**, or **Type** the number with 11 or 21 digits and select **Add device**.
3. Wait. The page shows each step; it can take a few minutes. New Wi-Fi devices ask for [Bluetooth and your Wi-Fi](#commissioning-over-bluetooth) in between.
4. Give the device a name and select **Save**. **Skip** is fine too.

![The step for the setup code with the number typed in](../../../_media/app/en/matter-add-code.webp)

```mermaid
flowchart TD
  accTitle: How Attraccess finds the way to a device
  code[You scan or type the code] --> net{Is the device in the network?}
  net -- Yes --> check[Check that it is genuine]
  net -- No --> ble[Bluetooth: enter your Wi-Fi]
  ble --> check
  check --> name[Give it a name]
  name --> ready[Ready for flows]
```

If you typed the number, Attraccess first looks in the network for about a minute. **Use Bluetooth now** skips that.

The camera only works if Attraccess is opened with a secure address (`https://`). The photo and the code are never stored.

## Commissioning over Bluetooth

A new Wi-Fi device doesn't know your Wi-Fi yet. Attraccess tells it over Bluetooth, through your browser or an Attractap reader near the device. The page chooses one; if both are possible, you can switch.

**With this browser:**

1. Open Attraccess in Chrome or Edge, on a computer or Android phone near the device.
2. Enter **Wi-Fi name** and **Wi-Fi password**.
3. Select **Choose device and add** and choose the device.
4. Keep the page open until it is done.

**With a reader** or a [BLE Bridge](attractap/ble-bridge.md):

1. Choose the reader, if there are several. It looks for devices for a few seconds.
2. Choose your device. The right one says **Matches the code**.
3. Enter **Wi-Fi name** and **Wi-Fi password** and select **Add device**.

- Most devices need a Wi-Fi with **2.4 GHz**. For an open Wi-Fi, leave the password empty.
- The reader needs **Allow plugins to use Bluetooth** in its settings. On a BLE Bridge it is already on.
- If the device is already in your network, select **It's already on my network**.
- The Wi-Fi password is sent encrypted and never stored.

## If it does not work

Every message says what to do next. The most common ones:

| Message                                                                    | What helps                                                                                                                                               |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The device was not found**                                               | Switch it on, and put it into pairing mode (see its manual). It has to be in the same network as the sidecar. For a new Wi-Fi device: **Try Bluetooth**. |
| **The code was not accepted**                                              | Check for typos. A sharing code may have expired: get a new one.                                                                                         |
| **The device could not join the Wi-Fi**                                    | Check name and password, and use a 2.4 GHz network.                                                                                                      |
| **Could not connect over Bluetooth**, **The Bluetooth connection dropped** | Move the browser or reader closer, keep the page open, and put the device into pairing mode again.                                                       |
| **That was a different device**                                            | Choose the device the code belongs to.                                                                                                                   |
| **This device cannot use Wi-Fi**                                           | It only speaks Thread. Attraccess can't add such devices yet.                                                                                            |
| **The device has no room for another app**                                 | Remove it from one of its other apps, or reset it.                                                                                                       |
| **This device is already added**                                           | Open it from there. If it is not in the list, reset it and add it again.                                                                                 |
| **The device could not be verified**                                       | See [below](#the-device-is-not-genuine).                                                                                                                 |
| **Adding was interrupted**, **This took too long**                         | Look in the list of devices first: it may be there already. If not, start again.                                                                         |

Only one device can be added at a time.

### The device is not genuine

Attraccess only adds devices that prove they are certified Matter products. If the check fails, the device is not added. If you bought it as new, return it.

For devices you develop yourself, the operator can allow exceptions (see [Operator Guide](plugins/matter/operator.md#attestation-trust-store)). Never do this for normal use.

## Sharing a device

A device can belong to several apps at once, for example Attraccess and Apple Home.

### The device already belongs to another app

1. In the other app (Apple Home, Google Home, SmartThings, Home Assistant), choose the function to share the device or add it to another app. It shows a code.
2. Enter this code in Attraccess within a few minutes, like any other code.

### Use an Attraccess device in another app

1. Open the other app at the point where it asks for a code.
2. In Attraccess, open the device, then **Settings**, and select **Share with another controller**.
3. Confirm, and enter the shown code in the other app.

![The settings of a device with name, sharing and removing](../../../_media/app/en/matter-device-share.webp)

The code is valid for 3 minutes and is shown only once. **Close window** ends it early. Whoever adds the device can control it as you can: Attraccess can't restrict that. Which other apps control a device is listed under **Details · Matter** at **Managed outside Attraccess**. One app may appear more than once.

## Removing a device

1. Open the device and then **Settings**.
2. Select **Remove from fabric** and confirm.

Other apps keep the device. Its history stays in the audit log. If you add it again later, choose it again in your flows.

**The device is broken or gone?** Nothing changes if it can't be reached, but **Force remove from fabric** appears. With it Attraccess forgets the device without asking it.

> [!WARNING]
> A device removed by force still trusts Attraccess. Reset it before you give it away or use it elsewhere.

If the device does not answer in time, look in the list first: it may have been removed anyway.
