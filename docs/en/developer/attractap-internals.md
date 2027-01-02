# Attractap Internals

<!-- llms-description: How Attractap readers work inside: firmware variants, pairing and session protocol, limits, certificates, Secure Boot conversion, key files and the BLE Bridge. -->

For developers and for people who want to check how a reader is protected. The manual for everybody else starts at [Attractap](attractap/overview.md). The complete protocol, with all messages, is in the [firmware README](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/firmware/README.md).

## The parts

```mermaid
flowchart LR
  accTitle: Parts between card and server
  card[Card] -- NFC --> reader[Reader firmware, ESP32]
  reader -- WebSocket with TLS 1.3 inside --> api[API]
  api --> flows[Flows, plugins, billing]
```

The reader is a thin client. Card keys, permissions and texts of plugin screens stay on the server. For a card, the reader only relays the messages between chip and server ("card relay").

## Firmware variants

| Name                 | Variant    | Device              | Card reader | Output                          |
| -------------------- | ---------- | ------------------- | ----------- | ------------------------------- |
| `attractap_touch`    | `wifi`     | Attractap Touch     | PN532       | 480 × 480 touch display, beeper |
| `attractap_touch_v2` | `wifi`     | Attractap Touch V2  | PN532       | As above, plus power off        |
| `attractap_lite`     | `ethernet` | Attractap Lite      | PN532       | Ring of 24 WS2812 LEDs, beeper  |
| `attractap_bridge`   | `gl_s10`   | BLE Bridge (GL-S10) | None        | Three LEDs                      |

- The variants live in `apps/attractap/firmware/variants/`. The API image contains one build of each and offers a reader only the one that matches its name and variant.
- If the version differs from the bundled one, the server sends the image over the reader's own connection.
- When it connects, a reader reports its **capabilities** (for example `nfc`, `resourceSelection`, `sessionDuration`, `projectSwitch`). The server only offers what the reader reports.
- The demo variants run a local mock without a server.

## Pairing protocol

```mermaid
sequenceDiagram
  accTitle: Pairing protocol
  participant R as Reader
  participant S as API
  R->>S: hello (public key, variant, version)
  loop every 30 seconds
    S->>R: round (CA key, commitment)
    R->>S: nonce
    S->>R: reveal (server nonce)
    Note over R,S: Both compute the same code
  end
  Note over S: Admin approves the code
  S->>R: accepted (certificate)
  R->>S: attractap-session.v1
```

- Both protocols run on the WebSocket `/api/attractap/websocket` and are selected by subprotocol: `attractap-pairing.v1` (JSON) and `attractap-session.v1` (TLS 1.3 with mutual authentication, no fallback). A proxy must pass `Sec-WebSocket-Protocol`. Unknown `attractap-*` versions get HTTP 400.
- **The reader's identity** is a P-256 key that it creates itself. Approving it issues a certificate from the CA of the installation. The reader pins this CA.
- **The code** is derived from the reader key, the CA key and both nonces (SHA-256), and shown as six characters of `23456789ABCDEFGHJKMNPQRSTUVWXYZ`. For a Lite, eight colours out of six come from the same digest. Because the server commits to its nonce first, somebody in the middle cannot search for a matching code; the codes on both sides differ and the approval fails.
- The QR code opens `<application URL>/?enroll=<code>`. It is missing if no application URL is set.
- A code is also valid during the next round. The Lite and the bridge print it on the serial console as `Enrollment: code=XXX-XXX`.
- The CA is created once per installation and cannot be rotated. The server certificate renews itself. CA and server key are stored encrypted with a key derived from the [main secret](settings/security.md#main-secret).

### Limits

| Limit                                    | Value                        |
| ---------------------------------------- | ---------------------------- |
| New code                                 | Every 30 seconds             |
| Lifetime of a request                    | 10 minutes                   |
| Attempts per connection                  | 3 per minute                 |
| Requests per address                     | 10 in 10 minutes             |
| Waiting requests                         | 20 per address, 200 in total |
| Wrong codes per administrator            | 5 per minute                 |
| Old readers that update at the same time | 50                           |

The address is the one behind the [trusted proxies](settings/security.md#reverse-proxies-and-the-real-client-ip). Several API instances share pending pairings through `VALKEY_URL`.

### Older firmware

| Firmware        | What happens                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| Before 1.8.0    | Signs in with a token. The server only offers the update; then the reader pairs.                     |
| 1.8.0 to 2.5.x  | If it was paired: pairs again and then updates. If it still used a token: updates first, then pairs. |
| 2.6.0 and later | Pairs as described here                                                                              |

If the log says `has no newer image for it`, there is no build for that variant: flash the reader over USB.

## Cards

- Secure cards (NTAG 424 DNA, DESFire EV2/EV3) authenticate with AES against the server. Every card has its own random 16-byte key, stored encrypted.
- On DESFire cards Attraccess creates the application `0xACCE55`. Other applications are not touched.
- A new card still has the public factory key. The new key is written under it, so the reader that relays this step can work it out. That is why administrators can limit [which readers may write cards](attractap/rfid-cards.md#which-readers-may-enroll-and-reset-cards).

## Pictures

The API prepares four sizes of every resource picture, so the reader never scales: 72 × 72 (list), 136 × 136 (result), 480 × 190 (details) and 480 × 480 (lock screen). The reader keeps them in memory only.

## Secure profile

The user's view is in [Reader security](attractap/reader-security.md).

- The secure firmware uses Secure Boot v2 with RSA-3072 keys, flash encryption in release mode and encrypted settings (NVS). JTAG and the ROM download mode are closed. An anti-rollback version stops older firmware.
- The digests of the signing key and the recovery key are burned into eFuses. The third key slot is revoked.
- On every connection the reader reports its eFuses. The server compares them with the profile **and** with the digests it recorded during the conversion. This is a statement of the reader, not hardware attestation.
- Each update is signed for the reader when it is requested.
- Whether a variant can be converted is set in its variant file. If it cannot, the web app hides the button.

### What the conversion does

| Step                   | What happens                                                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Preflight**          | Chip, flash size, partition table, free key blocks, open eFuses, memory and variant are checked. Read only.                                                                                   |
| **Transferring**       | The reader loads the signed firmware and bootloader, backs up pairing and settings, and checks both signatures.                                                                               |
| **Keys burned**        | The server records the digests **first**, then the reader burns them and reports what it reads back. A difference stops the run. Then it disables the old firmware and writes the bootloader. |
| **Bootloader written** | Restart into the new bootloader                                                                                                                                                               |
| **Encrypting**         | The bootloader switches on Secure Boot and encrypts the flash. The reader is offline.                                                                                                         |
| **Migrating**          | Settings are encrypted and restored, the backup is deleted, the read protection is locked.                                                                                                    |
| **Secured**            | The report of the reader passes the check.                                                                                                                                                    |

An interrupted transfer continues at the same offset. A run without contact for 15 minutes after the bootloader was written counts as interrupted.

### Use a key file by hand

The downloaded key files are encrypted PKCS#8 PEM files. `espsecure` cannot read them encrypted, so make a temporary copy, for example to sign an emergency image with the recovery key (esptool 5; older versions use `espsecure.py sign_data`):

```bash
umask 077                                    # only you can read the unencrypted copy
openssl pkey -in attraccess-recovery-key.pem -out /dev/shm/recovery-key-plain.pem   # asks for the passphrase
espsecure sign-data --version 2 --keyfile /dev/shm/recovery-key-plain.pem --output app-signed.bin app.bin
rm /dev/shm/recovery-key-plain.pem           # /dev/shm is in memory, so nothing reaches the disk
```

## Bluetooth

- **Setup:** Bluetooth LE Secure Connections. An unpaired reader opens it by itself; a paired Touch or bridge only by its button, while it has no server session, with a PIN set, and with an allow-list (`bt_setup::helpCommandAllowed`): PIN check, network status, Wi-Fi scan and credentials, API status and configuration. Everything else answers `NOT_ALLOWED`. The window lasts 10 minutes. A connection that is not encrypted within 30 seconds or sends nothing for 5 minutes is dropped. No pairing is stored. After 5 wrong PINs the reader refuses PIN commands; on a paired device only a power cycle or a new server session clears that count; the reader's own restarts keep it.
- **Plugins** use the radio of a reader or bridge through `context.ble`, one connection at a time. API, permissions and error codes such as `READER_BUSY`: [Bluetooth transport for plugins](plugins/ble-transport.md).
- **The bridge** runs on a classic ESP32 with 4 MB flash, without the secure profile. Version 1 of the GL-S10 has a LAN8720, version 2 an IP101 Ethernet chip; with the IP101, ESP-IDF can lose packets.

## Diagnostics

- **Connection diagnosis** (firmware 2.35.0 and later): `api.status.get` over USB or Bluetooth also returns `firmwareVersion`, `firmwareName` and `diagnosis`. Older firmware leaves them out. `diagnosis.cause` is what the reader shows, `diagnosis.lastCause` its last failed attempt: `none`, `network`, `address`, `unreachable`, `proxy-websocket`, `server-down`, `ssl-mismatch`, `certificate`, `server-untrusted` or `session-failed`. These codes are stable, and each is the anchor of its section in the [connection help](attractap/connection-help.md). Next to them: `searchingCertificate`, `readerModuleMissing`, and the raw `httpStatus`, `transportError` (ESP-TLS), `tlsError` and `certificateFlags` (mbedTLS) and `socketError` (errno).
- **Refused WebSocket:** 502 to 504 and 520 to 526 mean that Attraccess is down, and a redirect to https or a TLS port that the SSL setting is wrong. After any other answer than 101, the reader asks for `/api/info` at the same address. If Attraccess answers, the proxy is the cause, otherwise the address. Only a real certificate error moves it on to the next of its certificate authorities (`tools/trusted-cas.pem`).
- **Watchdog:** a reader restarts itself only while nothing answers at all, after 90 seconds and then at most once per hour until it has connected.
- **Site test:** `POST /api/attractap/connection-help/site-test` tests the configured Application URL from the server, and no other address.
- After a crash a reader uploads the reason, its memory state and a core dump. You find them under **⋮** > **Diagnostics** in the list of readers.
- Metrics of the connections: [Metrics reference](monitoring/metrics-reference.md).
- Measurements and tuning: [Firmware performance](developer/attractap-firmware-performance.md).
