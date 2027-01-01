# Reader Pairing

<!-- llms-description: Pair an Attractap reader by code or colours, replace or remove a reader, and what to do for backups, reverse proxies and a rejected code. -->

A new reader must be approved **once** by an administrator. After that it finds its server by itself and talks to it encrypted. Nobody can add a reader without this approval.

```mermaid
sequenceDiagram
  accTitle: Pairing a reader
  actor A as You
  participant R as Reader
  participant S as Attraccess
  R->>S: I am new here
  R->>A: Shows a code
  A->>S: Enter the code and approve
  S->>R: Welcome, here is your certificate
  Note over R,S: From now on only encrypted
```

## Pairing a new reader

You need the permission **Update Resources**. The reader must already know [its network and your server](attractap/setup.md#step-1-give-the-reader-its-pin-network-and-server).

1. **Scan the QR code** on the reader with your phone and sign in. Or open **Devices** > **Attractap (RFID terminal)** and click **Pair** next to the reader under **Not paired**.
2. Enter the code from the reader if it is not filled in yet, and click **Continue**.
3. Choose whether it is **a new reader** or takes over one you already have.
4. Give it a name if you like, and click **Approve**.

The reader briefly shows a green check. Its settings open so that you can [choose its machines](attractap/setup.md#step-3-assign-resources-to-the-reader).

![The readers page with two new readers under "Not paired"](../../_media/app/en/attractap-readers-waiting.webp)

![The dialog with the code, the kind of reader and its name](../../_media/app/en/attractap-pair-code.webp)

The code changes every 30 seconds. The one before still works for a short time. If nobody approves the reader within 10 minutes, it simply starts again with a new code.

> [!WARNING]
> If a code that you read correctly is rejected **again and again**, somebody could be interfering with your network. Don't approve anything until you have checked it.

### Lite readers: LED pattern

A Lite has no screen. It shows **eight colours** on its ring:

1. Click **Pair** next to the Lite reader.
2. Find the **blinking** part of the ring. That is number 1. Read on clockwise.
3. Compare all eight colours with those in Attraccess, and only then click **Approve**.

![The eight colours to compare with the ring of the reader](../../_media/app/en/attractap-pair-lite.webp)

If the whole ring slowly breathes **white**, there are no colours to compare yet. Wait a moment. After you approve, it flashes green; red means that it did not work. All light signals: [LED guide](attractap/led-guide.md).

A [BLE Bridge](attractap/ble-bridge.md) has no display either. It shows its code in the setup dialog on the **Server** tab.

## Remove pairing, pair again

Open the settings of the reader (**⋮** > **Edit**) and there the **Pairing** tab. These buttons work at once, without saving.

![The Pairing tab with the buttons Pair again and Remove pairing](../../_media/app/en/attractap-reader-pairing.webp)

| You want to                                         | Do this                                                                                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Replace a broken reader, or pair one that was reset | **Pair again**, then enter the code of the new reader. Name, machines and settings stay. The old reader stops working.                 |
| Block a reader, for example because it was stolen   | **Remove pairing**. It disconnects within a second and can only come back with a new approval. It is then listed under **Not paired**. |
| See who paired or removed it and when               | **History** on the same tab                                                                                                            |

## Security

### Plain HTTP

Open Attraccess over HTTPS when you pair a reader. Over plain HTTP the dialog warns you: somebody in your network could show you a wrong code and slip in a reader of their own.

### Secure readers

Readers with extra protection against tampering show **Secured** or **Not secured** in the **Pairing** tab, with everything that does not match. Most workshops don't need it. For whom it is worth it: [Reader security](attractap/reader-security.md#do-i-need-this).

## Operations

This part is for the person who runs the server.

### Backup

**Back up the database and the storage folder together.** The keys of your installation are stored encrypted with a key from the [main secret](settings/security.md#main-secret), which is in the storage folder. If it is lost, every reader has to be paired again. [Changing the main secret](settings/security.md#changing-the-main-secret) keeps readers paired.

### Reverse proxies

- The proxy must pass on WebSocket connections **including the `Sec-WebSocket-Protocol` header** in both directions. Otherwise the reader says **Proxy setting missing** or **Secure connection fails**. A ready setting for nginx: [SSL setup](installation/ssl-setup.md#nginx). More causes: [connection help](attractap/connection-help.md).
- Set the [trusted proxies](settings/security.md#reverse-proxies-and-the-real-client-ip) under **Settings → Security**. Attempts to pair are limited per address, and without it all readers count as one.

### Several server instances

If you run more than one instance of the API, set [`VALKEY_URL`](installation/environment-variables.md) for all of them. Only then can a reader wait at one instance while you approve it at another.

### After the upgrade: every reader pairs again

If you update from a very old version whose readers still signed in with a token, the list of readers is empty afterwards. Cards, users and machines are still there.

1. Wait a few minutes. The readers first load their new firmware by themselves.
2. Pair every reader as described above.
3. Assign its [machines and doors](attractap/setup.md#step-3-assign-resources-to-the-reader) again, and check [which readers may write cards](attractap/rfid-cards.md#which-readers-may-enroll-and-reset-cards).

If a reader never shows a code, [install its firmware over USB](attractap/setup.md#step-1-give-the-reader-its-pin-network-and-server).

For the technical details of codes, limits and the connection see [Attractap internals](developer/attractap-internals.md).
