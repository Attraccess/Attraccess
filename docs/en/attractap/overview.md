# Attractap RFID Reader

<!-- llms-description: Introduces Attractap, the card reader next to a machine or door: what it does, which models exist and how to get from a new reader to a working one. -->

An Attractap is a small card reader next to a machine or door. People hold up their card, and Attraccess decides whether the machine starts or the door opens.

> [!NOTE]
> Readers need the **attractap** module in your license. While it is missing or [switched off](settings/overview.md#modules), readers are disconnected. Their pairing and the cards are kept.

```mermaid
flowchart LR
  accTitle: From the card to the machine
  card[Card held up] --> reader[Attractap reader]
  reader --> server[Attraccess checks who may do what]
  server --> machine[Machine starts or door opens]
```

The reader itself decides nothing and switches nothing. It asks your Attraccess server, and the server switches the machine, for example with a [flow](flows/overview.md). Without a connection to the server, nobody can start anything at the reader; sessions that are already running go on.

![A reader with a machine to start, a machine that needs an introduction and a door](../../_media/attractap/en/resource-list.webp)

## Which reader for what?

| Reader                                              | You see                            | Network        | Good for                                                               |
| --------------------------------------------------- | ---------------------------------- | -------------- | ---------------------------------------------------------------------- |
| **Attractap Touch** and **Touch V2**                | Touch screen                       | Wi-Fi          | Up to 10 machines and doors, with prices, reservations, forms and more |
| **Attractap Lite**                                  | Ring of lights, no screen          | Ethernet cable | One machine or door: hold up the card, done                            |
| **[Attractap BLE Bridge](attractap/ble-bridge.md)** | Three small lights, no card reader | Cable or Wi-Fi | Reaches Bluetooth devices such as door locks for plugins               |

More about the models: [Hardware](attractap/hardware.md).

## From a new reader to a working one

1. [Set up the reader](attractap/setup.md): connect it to your network and server.
2. [Pair it](attractap/pairing.md): approve it once in Attraccess.
3. [Choose its machines and doors](attractap/setup.md#step-3-assign-resources-to-the-reader).
4. Show your members how to [register their card](attractap/rfid-cards.md) and [use the reader](attractap/using-the-reader.md).

You find your readers in Attraccess under **Devices** > **Attractap (RFID terminal)**:

![The list of readers with name, model, firmware version and last connection](../../_media/app/en/attractap-readers.webp)

Readers are part of the Attractap license module. Without it, the pages for readers and cards say so instead. If the module is switched off, only people who may change the settings see that; for everyone else these pages do not exist (**Page not found**).

## More about readers

- [Reader display](attractap/reader-ui.md): what plugins show on the reader
- [Firmware updates](attractap/firmware-updates.md): readers update themselves
- [Reader security](attractap/reader-security.md): protect a reader against changed software
- [LED guide](attractap/led-guide.md): what the lights of the Lite mean
