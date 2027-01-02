# Attractap Setup

<!-- llms-description: Set up a new Attractap reader step by step: PIN, network and server, pairing, choosing its machines, plus reader settings and network status. -->

From a new reader to a working one in four steps. You need a running Attraccess server and the permission **Update Resources**.

```mermaid
flowchart LR
  accTitle: The four steps of the setup
  a[1. PIN, network, server] --> b[2. Pair]
  b --> c[3. Choose machines]
  c --> d[4. Try a card]
```

## Step 1: Give the reader its PIN, network and server

| Way                        | Reader              | You need                                                                                 |
| -------------------------- | ------------------- | ---------------------------------------------------------------------------------------- |
| **Over USB**               | All with a USB port | USB cable, Chrome or Edge on a computer. Also installs the firmware.                     |
| **On the reader's screen** | Touch               | Nothing else. A new reader shows its settings by itself.                                 |
| **Over Bluetooth**         | All                 | Chrome or Edge on a computer, or Chrome on Android. See [below](#set-up-over-bluetooth). |

**Over USB:**

1. Open **Devices** > **Attractap (RFID terminal)** and click **Set up Attractap**.
2. Plug the reader into your computer and click **Connect via USB**. Choose the reader in the browser's list.
3. On the **Firmware** tab, choose your model and click **Install Now**. Skip this if the reader already has firmware.
4. Set a PIN with 4 digits. It protects the settings of the reader. Note it down.
5. On the **Network** tab, choose your Wi-Fi and enter its password. A Lite needs only its network cable.
6. On the **Server** tab, click **Apply current server**.

![The setup dialog with the buttons for connecting over USB and Bluetooth](../../_media/app/en/attractap-setup.webp)

### Set up over Bluetooth

A reader that has firmware but is **not paired yet** can be set up without a cable. First open its Bluetooth setup:

| Reader         | How to open it for 10 minutes                                                     | You see                                                                 |
| -------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **Touch**      | Switch it on, or tap **Bluetooth setup** on the screen that says it is connecting | "Bluetooth setup open" and its name, for example "Attractap Touch 71C8" |
| **Lite**       | Plug it in                                                                        | The ring pulses blue twice, again and again                             |
| **BLE Bridge** | Hold its button for 3 seconds                                                     | The Bluetooth light flashes twice, again and again                      |

1. Open **Devices** > **Attractap (RFID terminal)**, click **Set up Attractap** and then **Set up over Bluetooth**.
2. Choose the reader in the browser's list. If your computer or phone asks whether to pair, accept within 30 seconds.
3. Set the PIN, the network and the server as with USB.

The connection is encrypted, so nobody nearby can read your Wi-Fi password. The setup closes by itself once the reader is paired; your browser then shows **Setup complete**.

> [!NOTE]
> Attraccess must be opened over HTTPS for this. Firefox, Safari and iPhones cannot use Bluetooth here. In Brave, first switch on `brave://flags/#brave-web-bluetooth-api`.

## Step 2: Pair the reader with Attraccess

The reader now shows a code. Approve it once in Attraccess:

1. Scan the QR code on the reader with your phone, or open **Devices** > **Attractap (RFID terminal)** and click **Pair** next to the reader under **Not paired**.
2. Enter the code from the reader. A Lite shows colours instead; compare them.
3. Give the reader a name and click **Approve**.

Everything about codes, colours and replacing a reader: [Pairing](attractap/pairing.md).

## Step 3: Assign resources to the reader

After pairing, the settings of the reader open by themselves. Later: **⋮** > **Edit** in the list of readers.

1. Open the **Resources** tab.
2. Choose the machines and doors people should use at this reader. A Touch shows up to 10. A Lite has exactly one.
3. Click **Save Changes**.

![The Resources tab of a reader with its machines](../../_media/app/en/attractap-reader-resources.webp)

> [!NOTE]
> For a Touch with many machines: people scroll through the list. A second reader close to the machines is often easier.

## Step 4: Try it

1. Hold a [registered card](attractap/rfid-cards.md) against the reader.
2. Start and stop a machine. How it works at the reader: [Using the Attractap reader](attractap/using-the-reader.md).

## Change the settings later

### In Attraccess

![The General tab of a reader](../../_media/app/en/attractap-reader-general.webp)

| Tab                   | What you can do there                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **General**           | Change the name, the brightness of the lights (Lite), and Bluetooth for plugins                                    |
| **Resources**         | Choose machines and doors                                                                                          |
| **Attractap display** | Decide [which plugin notes this reader shows](attractap/reader-ui.md#admin-settings). Changes are saved at once.   |
| **Pairing**           | [Remove the pairing or pair again](attractap/pairing.md#remove-pairing-pair-again). Works at once, without saving. |

**Delete** in the **⋮** menu removes a reader for good. To use it again you have to pair it again. This needs the permission **Delete Resources**.

### Optional: Allow plugins to use Bluetooth

Some plugins, for example for door locks, reach their devices through the Bluetooth of a reader. To allow this, switch on **Allow plugins to use Bluetooth** on the **General** tab. It is off by default. Switching it off ends these connections at once. Signing in with cards keeps working.

### On a Touch reader

Pull down the handle at the top edge of the screen:

- **Settings:** server, Wi-Fi, a new PIN and the **Beeper**. Asks for the device PIN.
- **Network:** [how good the connection is](#network-status). Asks for the device PIN.
- **Reboot:** restarts the reader after a question.

![The question before a restart](../../_media/attractap/en/reboot-confirm.webp)

## Troubleshooting

| Problem                                                  | Solution                                                                                                                                                              |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The reader does not connect                              | Check network and server address in its settings. The reader must be able to reach your Attraccess address.                                                           |
| **Secure connection failed. Check the server or proxy.** | Your HTTPS certificate or your [reverse proxy](attractap/pairing.md#reverse-proxies) is not set up correctly. Self-signed certificates do not work.                   |
| **Server could not be verified**                         | The reader was paired with another Attraccess server. If you really moved it, remove the pairing and [pair it again](attractap/pairing.md#remove-pairing-pair-again). |
| The code is rejected                                     | It changes every 30 seconds. Enter the one you see now.                                                                                                               |
| **No resources available**                               | Assign machines or doors to the reader (step 3).                                                                                                                      |
| **Sign-in failed** for a card                            | Check under **RFID Cards** that the card is registered and active.                                                                                                    |
| A reader is listed under **Stale Attractaps**            | It has not connected for more than 24 hours. Check power and network.                                                                                                 |
| The browser does not find the reader over Bluetooth      | Open the Bluetooth setup again, stay close to the reader and allow Bluetooth for the page in the browser.                                                             |

### Network status

On a Touch, a badge at the top right shows a problem: **! NET** is a weak connection, **x NET** is none. For details pull down the handle at the top edge, tap **Network** and enter the device PIN.

| Value                                          | Good to know                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| **Connection quality**                         | **Good**, **Degraded** or **Offline**: the same as the badge                  |
| **Latest ping**, **Average ping**              | How long the server takes to answer. The lower the better.                    |
| **Ping trend**                                 | Above zero: the connection is getting slower                                  |
| **Reconnects**                                 | How often the connection was lost in the last minute. Often means weak Wi-Fi. |
| **Send failures**, **timeouts**, **Ping loss** | Anything above zero for a longer time points to Wi-Fi or network problems     |

**Not available** means that there is no measurement yet.

### Diagnostics and serial console

If a reader restarts by itself again and again, these help our support or your developers:

- **⋮** > **Diagnostics** in the list of readers shows why a reader restarted and offers its crash reports as a download.
- **Serial Console** above the list shows the log of a reader that is connected over USB.
