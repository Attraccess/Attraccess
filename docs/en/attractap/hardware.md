# Attractap Hardware

<!-- llms-description: Compares the Attractap reader models, shows what each one has and where to mount it, and lists the supported card types and connections. -->

There are two kinds of readers, with and without a screen, and a bridge for Bluetooth devices. This page helps you choose one and find the right place for it.

```mermaid
flowchart TD
  accTitle: Which Attractap do I need
  start{Do people hold up cards here?} -- No, only Bluetooth devices --> bridge[BLE Bridge]
  start -- Yes --> several{More than one machine, or prices, forms and reservations at the reader?}
  several -- Yes --> touch[Attractap Touch or Touch V2]
  several -- No, one machine or door --> lite[Attractap Lite]
```

## Hardware variants

|                           | Attractap Touch / Touch V2     | Attractap Lite    | [BLE Bridge](attractap/ble-bridge.md) |
| ------------------------- | ------------------------------ | ----------------- | ------------------------------------- |
| **Shows**                 | Touch screen, 480 × 480 pixels | Ring of 24 lights | Three small lights                    |
| **Sounds**                | Beeper                         | Beeper            | None                                  |
| **Reads cards**           | Yes                            | Yes               | No                                    |
| **Network**               | Wi-Fi                          | Ethernet cable    | Ethernet cable or Wi-Fi               |
| **Machines and doors**    | Up to 10                       | One               | None                                  |
| **Bluetooth for plugins** | Yes                            | Yes               | Yes, this is all it does              |

The **Touch V2** can also be switched off: pull down the handle at the top edge of the screen, tap **Settings**, enter the device PIN and use the button on the **Device** tab.

Readers work with common 13.56 MHz cards; see [Card types](attractap/rfid-cards.md#card-types).

## Connectivity

### Wi-Fi

The Touch readers connect to your Wi-Fi. You enter the network [during the setup](attractap/setup.md). The place where the reader hangs needs a good signal.

### Ethernet

Plug the cable into the Attractap Lite. It gets its address from your network by itself (DHCP).

> [!NOTE]
> Depending on its hardware revision, the Lite gets its power through the network cable (PoE) or needs its own USB power supply.

## Mounting

- Everybody must be able to reach the reader with their card and see its screen or lights.
- Mount it next to the machine or door it belongs to, so that people see what they are switching.
- Check the Wi-Fi signal, or that the network cable reaches, before you drill.

## Firmware updates

Readers [update themselves](attractap/firmware-updates.md) from your Attraccess server.

## See also

- [Waveshare ESP32-S3-Touch-LCD-4](hardware/waveshare-esp32-s3-touch-lcd-4.md): schematics of the board inside the Touch readers
- [Attractap Touch P4](hardware/touch-p4/overview.md): the reader board in development, with its design, drawings, case and manual
