# Attractap BLE Bridge

<!-- llms-description: Sets up the Attractap BLE Bridge on a GL.iNet GL-S10, a small box that connects plugins to Bluetooth devices such as door locks. -->

The bridge is a small box that lets Attraccess reach Bluetooth devices, for example a door lock that no reader is close to. It has no card reader and no screen.

```mermaid
flowchart LR
  accTitle: What the bridge does
  server[Attraccess with a plugin] -- Network cable or Wi-Fi --> bridge[BLE Bridge]
  bridge -- Bluetooth, a few metres --> lock[Door lock or other device]
```

Which devices it can reach depends on the plugin. The [Matter plugin](plugins/matter/commissioning.md#commissioning-over-bluetooth), for example, uses it to add new devices.

## What you need

- A **GL.iNet GL-S10** gateway
- For the first installation: a **USB-TTL adapter with 3.3 V**, a small screwdriver, and a computer with Chrome or Edge
- The permission **Update Resources**

You only open the box once. All later [updates](attractap/firmware-updates.md) arrive by themselves.

> [!NOTE]
> The GL-S10 comes in version 1 and version 2. With version 2 the network cable can lose data. If the connection is unreliable, use Wi-Fi or a version 1.

## Step 1: Install the firmware

> [!WARNING]
>
> - **Unplug the network cable** as long as the adapter is connected. Never power the box over USB and network cable (PoE) at the same time.
> - **Never use an adapter set to 5 V.** It destroys the chip.
> - **Don't connect the 3.3 V pin of the adapter.** Power comes from the micro-USB port of the box.

1. Open the box.
2. Connect the adapter to the serial pads of the box, with three wires:

   | Adapter | Box |
   | ------- | --- |
   | TX      | RX  |
   | RX      | TX  |
   | GND     | GND |

3. Hold down the download button (**GPIO0**, not the button on the case) and plug in the micro-USB power. Then release the button. The box is now waiting for its firmware.
4. In Attraccess open **Devices** > **Attractap (RFID terminal)**, click **Set up Attractap** and then **Connect via USB**. Choose the adapter.
5. On the **Firmware** tab, choose **Attractap BLE Bridge** and click **Install Now**. Read the warning and confirm.
6. Unplug the power and plug it in again, **without** holding the button.
7. Disconnect the adapter and close the box.

### Back up the stock firmware

Do this between steps 3 and 4 if you may want the original firmware back one day. It needs `esptool` on the command line:

```bash
esptool.py --chip esp32 --port <port> read_flash 0 0x400000 gl-s10-stock.bin
```

This brings it back: `esptool.py --chip esp32 --port <port> write_flash 0 gl-s10-stock.bin`. Keep the file private.

## Step 2: Connect it over Bluetooth

1. Hold the **button on the case** for 3 seconds, until all lights blink fast. Then release it.
2. In Attraccess open **Devices** > **Attractap (RFID terminal)**, click **Set up Attractap** and then **Set up over Bluetooth**.
3. Choose **Attractap Bridge** in the list, and accept if your computer asks whether to pair.
4. Set a PIN and click **Apply current server** on the **Server** tab. Set the Wi-Fi only if you don't use a cable.

The setup stays open for 10 minutes. Which browsers can do this, and what to do about problems: [Set up over Bluetooth](attractap/setup.md#set-up-over-bluetooth).

## Step 3: Approve it

The code of the bridge is shown on the **Server** tab of the same dialog. Click **Approve** there. More about this: [Pairing](attractap/pairing.md).

The bridge is then in the list of readers as **Bluetooth bridge**. **Allow plugins to use Bluetooth** is already switched on. You cannot assign machines or doors to it.

## Mounting

- Within a few metres of the lock, if possible without a wall in between.
- Not inside or behind metal.
- **Use a network cable if you can.** With Wi-Fi, Bluetooth gets slower and doesn't reach as far. If the cable fails for 30 seconds, the bridge switches to Wi-Fi if you have set one up, and back again later.
- One bridge talks to **one device at a time**. If a second plugin wants to use it, it has to wait.
- Not where somebody can simply take it away. See [Security](#security).

## LEDs

| Light       | On                                                     | Blinks                                                                |
| ----------- | ------------------------------------------------------ | --------------------------------------------------------------------- |
| **Power**   | The bridge is running                                  |                                                                       |
| **Network** | Connected to Attraccess                                | Slowly: network works, but no Attraccess. Fast: no network.           |
| **BT**      | Connected to a device, or to your browser during setup | Steadily: looking for devices. Twice in a row: waiting for the setup. |

## Button

| Press the button on the case | What happens                                                                                                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Briefly                      | The bridge restarts                                                                                                                                                     |
| 3 seconds                    | Opens Bluetooth for 10 minutes: for the setup, or for the [connection help](attractap/connection-help.md#help-over-bluetooth) if the bridge is paired but not connected |
| 10 seconds                   | **Deletes everything:** network, server, pairing and PIN. Then set it up and pair it again.                                                                             |

## Security

Somebody who has the box in their hands can read what is stored on it, including the key it signs in with. The bridge cannot be [secured](attractap/reader-security.md) like a reader. If one is lost, [remove its pairing](attractap/pairing.md#remove-pairing-pair-again) at once.

For developers: [Bluetooth for plugins](plugins/ble-transport.md).
