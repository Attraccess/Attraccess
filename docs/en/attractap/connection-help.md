# Connection Help

<!-- llms-description: Why an Attractap reader does not connect: every error title and red blink count explained, with the cause and the steps that fix it. -->

Your Attractap does not connect? It tells you why. Find its message here and follow the steps from top to bottom. You don't need to restart it afterwards: it keeps trying by itself and connects within about a minute.

## Find the cause

| Your Attractap                     | Where to look                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Touch**                          | The title on its error screen. The QR code there opens the right section of this page.            |
| **Lite**                           | Count how often the ring blinks **red** before it pauses. See [below](#blink-counts-of-the-lite). |
| **BLE Bridge**                     | It has no message of its own. Use the connection help in Attraccess.                              |
| **Older firmware** (before 2.35.0) | It stays on "Searching for certificate". See [Older firmware](#older-firmware).                   |

**Connection help in Attraccess:** open **Devices** > **Attractap (RFID terminal)** and click **Connection help**. It tests your server first, without an Attractap. Then it reads the cause from your Attractap over USB or Bluetooth, and can often fix it at once. In Firefox and Safari, choose what the Attractap shows instead. A [secured](attractap/reader-security.md) Attractap has no USB connection: use Bluetooth, or choose what it shows.

### Blink counts of the Lite

| The ring blinks red | Cause                                                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Once**            | [The server does not answer](#unreachable) or [Attraccess is not running](#server-down)                                                                                                            |
| **Twice**           | A setting is wrong: [proxy](#proxy-websocket), [server address](#address) or [SSL](#ssl-mismatch). Less often: [secure connection fails](#session-failed) or [different server](#server-untrusted) |
| **Three times**     | [The certificate is not trusted](#certificate)                                                                                                                                                     |
| **Four times**      | [No network](#network)                                                                                                                                                                             |
| **Five times**      | [The card reader module is missing](#reader-module)                                                                                                                                                |

## No network :id=network

The Attractap is not connected to a Wi-Fi or a network cable.

1. Check the name and password of the Wi-Fi. Upper and lower case matter. On a Touch they are under **Settings**. A Lite or a BLE Bridge has no display: connect it in the connection help and choose the Wi-Fi there.
2. Attractaps use Wi-Fi with **2.4 GHz**. Make sure your Wi-Fi offers it.
3. Check the signal where the Attractap hangs. Try it close to the router once.
4. With a network cable: try another cable and another port.

## Wrong server address? :id=address

Attraccess does not answer at the address that is set in the Attractap. Either the name does not exist in its network, or another web server answers.

1. Compare the address on the Attractap with the one you use in the browser: name, port and SSL.
2. `localhost` never works: for the Attractap, that is the Attractap itself. Use the name or address of the server.
3. Correct it on a Touch under **Settings**. Or connect any Attractap in the connection help and click **Apply current server**.

## Server does not answer :id=unreachable

The Attractap has a network, but nothing answers at the server address.

1. Check that the server is running.
2. Connect a phone to **the same Wi-Fi as the Attractap** and open the address of Attraccess there.
3. If that does not work either: guest networks and separate networks for machines often block the way. Allow the port of your server in the firewall.
4. Check that the port is right.

## Proxy setting missing :id=proxy-websocket

Attraccess answers, but the [reverse proxy](installation/ssl-setup.md) in front of it does not forward **WebSockets**. An Attractap needs this permanent connection. The website works without it, so this is easy to miss.

- **Nginx Proxy Manager:** open the proxy host and switch on **Websockets Support**.
- **Plain nginx:** add the lines for `Upgrade` and `Connection` from our [nginx example](installation/ssl-setup.md#nginx), then run `sudo nginx -t` and `sudo systemctl reload nginx`.
- **Apache:** switch on the module `proxy_wstunnel` and forward the WebSockets to Attraccess.
- **Traefik and Caddy** forward WebSockets without a setting.

Then test the site again in the connection help.

## Attraccess is not running :id=server-down

The proxy answers, but Attraccess behind it does not.

1. Wait a few minutes if you have just updated or restarted Attraccess.
2. Check that Attraccess is running, for example with `docker compose ps` and `docker compose logs attraccess`.
3. If it is running, check the address and port the proxy forwards to. Usually this is port `3000`.

## Wrong SSL setting :id=ssl-mismatch

The Attractap and the server disagree on whether the connection is encrypted.

| The address of Attraccess starts with | Use SSL | Port                                                   |
| ------------------------------------- | ------- | ------------------------------------------------------ |
| `https://`                            | On      | `443`, or the number after the name in the address     |
| `http://`                             | Off     | `80`, or the number after the name, for example `3000` |

Change it on a Touch under **Settings** > **API**. Or connect any Attractap in the connection help and click **Apply current server**. If your proxy redirects `http` to `https`, always use `https`.

## Certificate not trusted :id=certificate

The server has a certificate that the Attractap does not trust. Browsers are often more generous, so the website may work all the same. The Attractap cannot tell which of these it is. **Start test** in the connection help can:

| Problem               | Solution                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Self-signed**       | Use a certificate from a public authority, for example the free ones from Let's Encrypt. See [SSL setup](installation/ssl-setup.md).                        |
| **Incomplete**        | The intermediate certificate is missing. Give your proxy the full chain, often called `fullchain.pem`, instead of `cert.pem`.                               |
| **Different name**    | Use exactly the name the certificate is made out to, not the IP address of the server.                                                                      |
| **Expired**           | Renew it. With a proxy that does this by itself, check why it failed.                                                                                       |
| **Unknown authority** | The Attractap knows the large public authorities, for example Let's Encrypt, DigiCert, Sectigo and GlobalSign. It does not know the authority of a company. |

After you changed the certificate, tap **Try again**, or unplug a Lite or a BLE Bridge for a moment. If needed, the Attractap then goes through all the authorities it knows, which takes up to two minutes.

## Different server :id=server-untrusted

The Attractap is paired with another Attraccess than the one that answers. It refuses to talk to it, so that nobody can slip in a server of their own.

1. Check that the address leads to the right Attraccess.
2. Have you moved to a new installation? If the old one still runs, connect the Attractap to it again and [remove its pairing there](attractap/pairing.md#remove-pairing-pair-again). Then set the new address and pair it. On a BLE Bridge you can hold the button for 10 seconds instead; this deletes all its settings.
3. Is the old installation gone? Then a Touch or Lite must be erased over USB before it can be paired again. Ask our support for help.

## Secure connection fails :id=session-failed

The server answers, but the secure connection of the Attractap fails on top of it. Most often a proxy or a firewall changes something on the way.

1. The proxy must pass on the header `Sec-WebSocket-Protocol` unchanged, in both directions.
2. Switch off content filters and virus scanners for this address in the proxy or firewall.
3. Update Attraccess, and the [firmware of the Attractap](attractap/firmware-updates.md).

## Card reader module not found :id=reader-module

The Attractap works and is connected, but the module that reads the cards does not answer. Nobody can sign in with a card.

1. Unplug the Attractap for a moment.
2. If that does not help, unplug it, open it, and check the cable between the board and the card reader module.
3. If the module stays silent, it has to be replaced.

As soon as the module answers again, the Attractap goes on by itself.

## Older firmware :id=older-firmware

Before version 2.35.0, a Touch shows "Searching for certificate" for almost every fault, even if the certificate is fine. Most often the real cause is [the proxy](#proxy-websocket). Two other messages are precise:

- **"Secure connection failed":** see [Secure connection fails](#session-failed).
- **"Server could not be verified":** see [Different server](#server-untrusted).

1. Open the connection help in Attraccess and click **Start test**. Fix what it finds.
2. Update the firmware [over USB](attractap/setup.md#step-1-give-the-reader-its-pin-network-and-server). If the Attractap connects again, it updates by itself.

## It stays dark :id=dark

The Attractap has no power or no firmware.

1. Try another USB cable and another power supply with at least 1 A.
2. Connect it to a computer and [install the firmware again](attractap/setup.md#step-1-give-the-reader-its-pin-network-and-server).
3. If that fails, the board is probably defective.

## It restarts again and again :id=restarting

1. Use a short USB cable and a power supply with at least 1 A. A weak supply is the most common reason.
2. Update the firmware over USB. Before version 2.35.0, an Attractap restarts when its card reader module is missing or the server is out of reach.
3. Look at **⋮** > **Diagnostics** in the list of readers. It shows why the Attractap restarted.

## Help over Bluetooth

You can read the cause without a cable and correct the Wi-Fi and the server address, even if the Attractap is already paired:

| Attractap      | How to open it for 10 minutes                                                           |
| -------------- | --------------------------------------------------------------------------------------- |
| **Touch**      | Tap **Help over Bluetooth** on the error screen                                         |
| **BLE Bridge** | Hold its button for 3 seconds. This works only while it is not connected to Attraccess. |
| **Lite**       | Only before it is paired. After that: count the blinks or use USB.                      |

Then open the connection help in Attraccess with Chrome or Edge, and choose **Connect the Attractap**. You need the device PIN. Without a PIN set, a paired Attractap does not offer this help: correct the settings on the screen of a Touch, or use USB. The pairing stays as it is. [How this is protected](attractap/reader-security.md#setup-over-bluetooth).

## Ask for support

At the end of the connection help, click **Copy result for support** and paste it into your message. It contains the server name, versions and error codes, but no passwords, no PIN, no Wi-Fi name and no IP addresses.
