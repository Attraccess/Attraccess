# Attractap Firmware

Firmware for the Attractap NFC readers (ESP32-S3, and ESP32-P4 on the Touch P4 board) and the Attractap BLE Bridge (classic ESP32), built on **ESP-IDF v6.0.2** (`idf.py` + CMake — no Arduino, no PlatformIO).

## Variants

One firmware per hardware flavor, defined by a file in `variants/`:

| Variant                   | Board                          | Hardware                                                                    |
| ------------------------- | ------------------------------ | --------------------------------------------------------------------------- |
| `attractap-touch`         | ESP32-S3 DevKitC (V3 hardware) | ST7701 480x480 RGB panel, GT911 touch, TCA9554 IO expander, PN532 NFC, WiFi |
| `attractap-touch-v2`      | ESP32-S3 DevKitC (V4 hardware) | as above, 16-bit PCA9555-compatible expander @0x24, PN532 @0x64             |
| `attractap-lite-ethernet` | Adafruit Qualia S3             | headless, WS2812 24-LED ring, W5500 ethernet                                |
| `attractap-touch-demo`    | V3 display hardware            | Offline demo API and demo settings                                          |
| `attractap-touch-v2-demo` | V4 display hardware            | Offline demo API, demo settings and power button                            |
| `attractap-bridge-gl-s10` | GL.iNet GL-S10 (classic ESP32) | headless BLE proxy, no NFC; EMAC Ethernet, Wi-Fi fallback, 3 LEDs, button   |
| `attractap-touch-p4`      | Touch P4 rev A (ESP32-P4 + C5) | as touch, 16-LED ring, RMII Ethernet, Wi-Fi/BLE on the C5; not shipped yet  |

Offline demos preserve an already set device clock, including dates before 2025.
An unset clock is at zero or still counting uptime from the Unix epoch. On a cold
boot with unset time, demos start at 1 January 2026, 12:00 UTC, so the clock and session
timestamps share a plausible timeline. This is a demonstration date, not the
actual current time; demo firmware does not start SNTP.
Demo presets are trusted local time and may display without a server sample.

Network clock samples support UTC dates from 1 January 2025 (inclusive) to
1 January 2100 (exclusive), with timezone offsets from -840 to +840 minutes.
This range covers the reader's intended operating lifetime while rejecting
corrupted future timestamps that still fit a signed 64-bit integer. A rejected
sample leaves both UTC and the timezone offset unchanged, before and after
SNTP synchronization. Trusted offline demo presets use their separate path.

Each variant file sets the compile definitions (pins, feature flags, firmware
name) and the source subtrees excluded for that hardware.

The `*-park` variants (`attractap-touch-park`, `attractap-touch-v2-park`,
`attractap-lite-ethernet-park`) build `park/` instead of the reader app: the
[hardware lab](../../attractap-lab/README.md) janitor flashes them between lab sessions to
turn off the screen, LEDs, beeper and NFC while keeping USB-Serial-JTAG
available. `attractap-touch-v2-secure-lab-park` is the Touch V2 parking image
with the lab secure profile, for device-lab secure readers (ATT-1166). They set
`set(ATTRACTAP_RELEASE OFF)`, so release builds skip
them even if listed; any variant can use that tag to stay out of releases. The firmware version
lives in `version.txt` — bump it whenever firmware source changes (CI enforces
this).

### Touch P4 (`attractap-touch-p4`)

The reader on the project's own board: the ESP32-P4 runs the firmware, an ESP32-C5 over SDIO is its radio
(esp-hosted). Pins, board rules and behaviour are in
[firmware-port.md](../../../docs/en/hardware/touch-p4/firmware-port.md), also how to flash a blank board.

- `radio-c5/` is the C5's firmware, a project of its own. Its image is embedded in the P4 app, which updates
  the C5 when they differ. The P4 and C5 use the same esp-hosted release; change both together.
- Board code is in `src/board/touch_p4/`; what needs no hardware is in `logic/` and tested by `tests/touch-p4`.
  `tools/test_touch_p4_pins.py` compares the variant's pins with `P4_GPIO` of the hardware scripts.
- The build fails when the app leaves less than 10 % of its slot free.

**Not shipped yet.** The variant is in `UNRELEASED_VARIANTS` of `build_firmwares.py`: pull requests build it
(artifact `attractap-firmware-unreleased-<run>`), and it stays out of `firmwares.json`, the server image, the
web flasher and OTA offers. Build it by hand with:

```bash
python3 build_firmwares.py --unreleased   # output in firmware_output_unreleased/
```

After the hardware test, start shipping by moving `attractap-touch-p4` from `UNRELEASED_VARIANTS` to
`RELEASE_VARIANTS`.

For a single build with `idf.py`, build the C5's image first:

```bash
idf.py -C radio-c5 -B "$PWD/build/radio-c5" -DSDKCONFIG="$PWD/build/radio-c5/sdkconfig" build
idf.py -B build/attractap-touch-p4 -DSDKCONFIG="$PWD/build/attractap-touch-p4/sdkconfig" \
       -DATTRACTAP_VARIANT=attractap-touch-p4 build
```

## Acknowledgements (2.29.4)

The server waits for an `ACK_<TYPE>` to most of its messages and sends the message again (three tries in all) when none
arrives. Since 2.29.4 (ATT-1638) every `ACK_<TYPE>` carries the `messageId` of the message it acknowledges, and the
server matches it to exactly that message. Older readers echoed the `messageId` only for `UI_*` messages. For them the
server still accepts an `ACK_READER_AUTHENTICATED` and an `ACK_READER_FIRMWARE_UPDATE_REQUIRED` without one (for the
oldest such message waiting), so they can still update over the air; their other acknowledgements no longer count,
and the server logs that the reader did not send an ACK until it runs the new firmware.

## Language protocol compatibility and rollback

Firmware 1.6.5 adds English/German display localization. The server sends a
default language in `READER_AUTHENTICATED`, a cardholder language in
`CARD_AUTHENTICATION_DATA` (its verdict after a tap, see
[Card relay protocol](#card-relay-protocol-200)), and default changes through `READER_LANGUAGE`.
`CARD_AUTHENTICATION_DATA.languageFallback` marks a missing or unsupported
cardholder preference. The canonical `language` still supplies the current fallback
to older readers; current firmware follows live default changes during that session.
Form validation replies retain `message` and add a stable `code` for translation.
Existing event names, credentials and field values keep their meaning.

A reader without a cached API default starts in English, including offline setup
and connection screens. Valid `en`/`de` defaults received from the API are saved
in the existing settings store and restored on reboot. Disconnects clear the
personal language while retaining this system default. Cardholder languages are
never saved as the device default. Repeated unchanged defaults do not rewrite
flash; missing or malformed fields do not overwrite the persisted choice.
Locale variants are normalized by the server; firmware accepts canonical
`en`/`de` wire values and uses English for a noncanonical default.

| Server                   | Reader firmware                         | Behavior                                                                                                                                                                                                                                                |
| ------------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| With language support    | 1.6.5                                   | The system default applies outside a cardholder session; a supported user's language applies during the session, with the system default as fallback for missing or unsupported user languages. Form error identifiers translate in both languages.     |
| Without language support | 1.6.5                                   | Missing authentication language fields select English. Form errors without a code show the English invalid-input fallback. Resource and card operations retain their existing protocol.                                                                 |
| With language support    | Pre-localization implementation on main | Additional payload fields are ignored. `READER_LANGUAGE` is acknowledged, then logged as an unknown event; it does not change authentication or resource state. Existing German screens remain unchanged. Form errors still use the retained `message`. |

The predecessor behavior was inspected at main commit
`721ba7a6891042bf65d356f4dcf276d893ecaa0a`: `src/api/api.cpp` acknowledges events
before dispatching them and only logs unknown types. `api/handlers/auth.cpp` reads the
device name without consuming additional fields; `api_cards.cpp` likewise
ignores the added language field. This is source evidence for that predecessor,
not verification of every deployed firmware build.

For rollback, restore the previous server release first, then reconnect readers
so they receive its authentication response. Readers still running 1.6.5 use
English until their firmware is restored. Restore each reader's previous
variant-specific firmware image next; the predecessor uses its existing German
interface. Retained server language settings need no deletion. Confirm reader
authentication, a card login, a resource action and logout after rollback.

Desktop tests exercise missing reader/card language fields, legacy form errors,
default changes during sessions, restoring the latest default at logout, and
loading the cached default after an offline reboot.
These checks use the production parser with a simulated server. Deployed-reader
rollback, physical NFC and live networking remain unverified.

## Mass introduction protocol (1.7.0)

Firmware 1.7.0 adds the mass-introduction scan screen (ATT-1151). The server
arms any reader that reports `capabilities.cardEnrollment`. Firmware older than
1.7.0 acknowledges and ignores these events, so readers must be updated before
they can take part in mass introductions.

| Direction       | Event                      | Payload                                                                                                    |
| --------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Server → reader | `MASS_INTRODUCTION_START`  | `sessionId`, `targetName`, `introducerUsername`, `introducerDisplayName`, `remainingMs`                    |
| Reader → server | `CARD_DETECTED`            | `purpose: "mass-introduction"`, `sessionId`, `uid`, `detectionId` (card relay, below)                      |
| Server → reader | `MASS_INTRODUCTION_RESULT` | `sessionId`, `success` plus `username`, `displayName`, `alreadyIntroduced`, `participantCount`, or `error` |
| Reader → server | `MASS_INTRODUCTION_CANCEL` | `sessionId`                                                                                                |
| Server → reader | `MASS_INTRODUCTION_END`    | `sessionId`, `reason` (`expired`, `cancelled`, `revoked`)                                                  |

Since 2.0.0 the server checks each tapped card through the card relay (like a
supervisor card) before it introduces the user; the reader never sees a card key.
Errors stay on the scan screen instead of opening the generic error popup. After each result the screen waits for the next card. A card left on the
reader is not read again. A reader that is busy (someone signed in, another flow
active, a firmware update) replies to `START` with `MASS_INTRODUCTION_CANCEL`.
The cancel button, the local countdown and an `END` for the shown session return
the reader to its normal screens. A disconnect does too. Messages for any other
`sessionId` are ignored. Serial logs mark the transitions:
`MassIntroduction: started session=…`, `MassIntroduction: card uid=…`,
`MassIntroduction: introduced user=… already=… count=…`,
`MassIntroduction: refused session=… reason=…` and
`MassIntroduction: ended reason=… session=…`.

## Image form fields (ATT-879)

A touch reader has no camera, so an `image` form field is a QR code: the phone opens the link, takes or uploads the
photos there and the server stores them. The reader announces `capabilities.formImages: true` in its firmware info
(touch variants with a display only; the Lite and the BLE Bridge never do). The server sends `type: "image"` fields
only to readers that announce it, so older firmware never sees a field type it cannot render.

`RESOURCE_USAGE_FORM_FIELDS` carries three extra properties for an image field (its `value` is `null`):

| Property     | Meaning                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------- |
| `handoffUrl` | The full link for the QR code. The reader only renders it and never builds a link itself |
| `imageCount` | Photos the server holds for this attempt so far                                          |
| `maxImages`  | The most photos the field takes                                                          |

While an image field is the open page, the reader sends `RESOURCE_USAGE_FORM_GET_FIELDS` (same resource, action,
form, offset and limit as the page) every 3 seconds. The answer updates the count, and redraws the QR code only when
`handoffUrl` changed (a fresh link follows an expired one), without rebuilding the page. Polling stops when the page is
left, cancelled or submitted. On Next/Submit the field is sent in `answers` with an empty string; the server fills in
the photo ids it holds for the attempt and answers `REQUIRED_FIELD` in `RESOURCE_USAGE_FORM_PAGE_RESULT` when a
required field has none.

## Number form fields (2.32.0)

The reader sends the answer of a `number` field in `RESOURCE_USAGE_FORM_SUBMIT_PAGE` as text, exactly as typed on the
keypad (`"12.5"`), and never converts it: the server reads and checks it. Every server that has reader forms accepts
numbers as text. Firmware before 2.32.0 sends a JSON number.

A number the server refuses comes back in the `errors` of `RESOURCE_USAGE_FORM_PAGE_RESULT` with the code
`INVALID_NUMBER`. If it is a number outside the limits of its field, the error also carries them:

```json
{ "fieldId": 12, "code": "INVALID_NUMBER", "message": "…", "limits": { "min": "1", "max": "10" } }
```

`min` and `max` are strings that can be typed as they are (a decimal point, no grouping, no exponent); a limit that is
not set is left out. The reader names them in its own language ("Enter a number from 1 to 10", "of at least 1", "of at
most 10"). Without `limits` (the answer is no number, or the server is older) it asks for a valid number. Older
firmware ignores `limits` and does the same.

An optional text, number or choice the person leaves empty is sent as `""`, so that it replaces an answer given before.
Older firmware leaves the field out, and the server keeps the earlier answer.

## Card relay protocol (2.0.0)

Firmware 2.0.0 holds no card keys and no card session state (ATT-1145). The server runs all
DESFire EV2/EV3 and NTAG 424 card crypto and the reader relays complete commands (APDUs) between
the server and the card, one at a time. The reader announces this with
`capabilities.cardRelay: true` in its firmware info; the server gives older readers no card
functions and answers their card events with `FIRMWARE_UPDATE_REQUIRED`. The key-carrying events of
firmware 1.x (`CARD_AUTHENTICATION_DATA` with `keyNo`/`key`, enrollment and reset key events,
`REQUEST_MASS_INTRODUCTION_CARD_AUTHENTICATION_DATA` and friends) are gone.

| Direction       | Event                   | Payload                                                                                                                                                                                                                                                      |
| --------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reader → server | `CARD_DETECTED`         | `purpose` (`tap`, `enroll`, `reset`, `supervisor`, `mass-introduction`), `uid` (lowercase hex), `detectionId`, optional `sak` and `atqa` (numbers: the card's select answers, since 2.14.0), optional `resourceId`, optional `sessionId` (mass introduction) |
| Server → reader | `CARD_APDU`             | `conversationId`, `detectionId`, `seq`, `apdu` (hex, at most 62 bytes)                                                                                                                                                                                       |
| Reader → server | `CARD_APDU_RESPONSE`    | `conversationId`, `seq`, `response` (hex, the card's answer including status bytes, at most 56 bytes)                                                                                                                                                        |
| Reader → server | `CARD_REMOVED`          | `conversationId` (the card did not answer: it left the field)                                                                                                                                                                                                |
| Server → reader | `CARD_CONVERSATION_END` | `detectionId`, optional `conversationId` (absent when the server refused the card before any command)                                                                                                                                                        |
| Reader → server | `READER_SESSION_ENDED`  | none: the reader's login ended (logout or timeout), the server forgets the verified user                                                                                                                                                                     |

**UID-only cards (since 2.14.0).** The reader sends the card's SAK (and ATQA) in `CARD_DETECTED` and announces
`capabilities.uidOnlyCards: true`. A card whose SAK lacks bit `0x20` does not speak ISO 14443-4 (MIFARE Classic,
Ultralight, NTAG21x): the server cannot send it APDUs, so it enrolls or accepts it on its UID alone, but only while
an administrator allowed UID-only cards, and it never writes anything to it. The presence probe follows the card
family: ISO 14443-4 cards get the keyless DESFire command, SAK `0x00` cards a READ of page 0, other cards (MIFARE
Classic) are released and selected again by UID. A reader without the capability sends no SAK and behaves as before.
The server answers `UID_ONLY_CARDS_DISABLED` for a UID-only card while the setting is off and
`RANDOM_UID_NOT_SUPPORTED` for an enrollment of a random UID (4 bytes starting `0x08`).

Every card presentation gets a new `detectionId` (per boot, counting from 1). The server echoes
it in `CARD_APDU` and `CARD_CONVERSATION_END`, so a late message for an earlier card can neither
take over nor close the conversation of the card on the reader now. The reader runs one
conversation at a time; commands for another `conversationId` or `detectionId`, commands over
62 bytes (the PN532 packet buffer is 64 bytes) and commands without a `CARD_DETECTED` are dropped.
`CARD_APDU` is not acknowledged. While a conversation is open the reader does not probe the card
for presence. It closes the conversation on `CARD_CONVERSATION_END`, when the card stops answering
(`CARD_REMOVED`), when the flow that opened it ends, when `CARD_DETECTED` could not be sent, on a
disconnect, and at the latest after 20 s (the server gives up after 15 s).

The result arrives as the flow's usual event: `CARD_AUTHENTICATION_DATA` (`username`, `language`,
`cardSessionId`, … or `error`) for a tap, `SUPERVISOR_CARD_AUTHENTICATION_DATA`,
`MASS_INTRODUCTION_RESULT`, and `ENROLL_NEW_CARD` / `RESET_NFC_CARD` with `success` or `error`.
`ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO` and `RESET_NFC_CARD` with a `username` keep their 1.x
names but only arm the enrollment and reset screens; the server writes the card through the relay
and reports success only after the card proved the new key or its factory state. Readers send
`CARD_APDU_RESPONSE` without an INFO serial line (DEBUG only); every other event is logged as
`Sending reader event: <TYPE>`.

## Access-only doors (2.6.0)

The resource list marks a door `accessOnly: true` when its only action is Open (a door the reader
can open but never lock or unlatch). A Touch reader shows one full-width Open button for it instead
of Lock, Unlock and Release latch, and a Lite reader opens it on any tap, short or long. Open is sent
as the existing unlock request; the server records it as the door being opened. A resource list
without the field (an older server) means a regular door.

## BLE bridge (2.10.0)

`attractap-bridge-gl-s10` turns a GL.iNet GL-S10 BLE gateway into a headless BLE proxy for plugins
(ATT-1315). The API treats it as a reader that announces `capabilities.ble` v1, so `context.ble` and
`ReaderBleDriver` work through it unchanged. It reports `capabilities.nfc: false` (and no `cardRelay`),
so the API never assigns it a resource or sends it card or resource-list traffic. Every other firmware
reports `nfc: true`; firmware before 2.10.0 omits the field, which means true.

**Target and build.** The variant sets `set(ATTRACTAP_IDF_TARGET "esp32")`; `CMakeLists.txt` passes it to
ESP-IDF as `IDF_TARGET` (default `esp32s3`), and `build_firmwares.py` reads it for esptool `--chip` and
the manifest (`chip`, `boardFamily` `ESP32`, `bleBridge: true`, and the image's own flash settings
`dio`/`40m`/`4MB`). ESP-IDF applies `sdkconfig.defaults.esp32` after `sdkconfig.defaults` for that target
only. (Through 2.10.0 the S3 `sdkconfig` stayed byte-identical; 2.11.0 turns the setup's NimBLE options on for the S3
too, see "Bluetooth setup".) The overlay sets 4 MB DIO
flash at 40 MHz, no PSRAM, the BLE-only controller with one connection, Wi-Fi/BT software coexistence,
the UART0 console, the internal EMAC and `partitions-4mb.csv`. The secure profile is refused for this
target.

**Partition layout (`partitions-4mb.csv`).** `nvs` 20 KB at `0x9000`, `otadata` at `0xe000`, two OTA
slots of `0x1f0000` (1.94 MB) at `0x10000` and `0x200000`, and a 64 KB `coredump` at `0x3f0000`. No
SPIFFS. The bootloader sits at `0x1000` on the classic ESP32. `tools/check_release_build.py` fails a
release image that leaves less than 10 % of its smallest app slot free. Release build (log level
ERROR, with the Bluetooth setup, measured before 2.10.0): app image 1,543,312 bytes (24 % of the slot free, 477 KB),
static DRAM 67.4 KB, IRAM 91 %, bootloader 26,096 bytes (9 % of its 28 KB free).

**PSRAM.** Not used. The S10 drives the 50 MHz RMII reference clock out on GPIO17, which the ESP32's
external PSRAM needs as its clock pin, so PSRAM and Ethernet cannot run together. The proxy's bulk
buffers, its task stack, NimBLE (`CONFIG_BT_NIMBLE_MEM_ALLOC_MODE_INTERNAL`) and mbedTLS use internal
RAM, and the variant defines `BLE_PROXY_INTERNAL_RAM`, which lowers the bounds the capability reports:
16 scan results, 32 scan candidates, a 32-entry / 8 KB notification queue and 16 watched devices
(MTU 517 and 512-byte payloads stay). `tests/ble-proxy` runs every proxy test with both sets of bounds.

**RAM budget.** Without PSRAM, Wi-Fi, lwIP, two TLS contexts (the wss connection and the reader
session), the websocket tasks and NimBLE share roughly 160 KB of heap. With the stock sizes the first
plugin BLE scan could not even create the 4 KB NimBLE host task (`ble init failed detail=host-task`),
and the websocket then ran out of memory too. `sdkconfig.defaults.esp32` trims the bridge only (each line
there says why): 5 static Wi-Fi RX buffers and 12 dynamic RX/TX, no TX aggregation, an RX block-ack
window of 4, no soft-AP; mbedTLS dynamic buffers (records allocated per use instead of 8 + 4 KB held per
context) with 2 KB outgoing records, and no IDF certificate bundle (the wss connection uses the
firmware's own CA list); NimBLE mbuf pools of 8x256 + 12x320 B, 10 ACL and 16 HCI event buffers. The
incoming TLS record limit stays 8 KB because reverse proxies in front of the API do not negotiate a
smaller one. A NimBLE init that runs out of memory now hands everything back at once
(`ble_radio_nimble.cpp`), so the websocket keeps its memory and the next request retries. The bridge
skips the beeper task. `CMND heap` (no PIN, release builds too) answers with the internal heap now, its
minimum since boot, its largest block, the DMA-capable heap and the unused stack of the firmware's
tasks; the bridge logs no heap figures at log level ERROR. First release build on a GL-S10 (rev v1.0),
Wi-Fi up, no API session: 73,068 B free, 53,896 B minimum, largest block 69,632 B.

Hardware QA of 2.7.0 then showed two aborts and a tight budget. With a session and a GATT session up,
the minimum free heap fell to about 8 KB, and a failed allocation reboots the reader: the firmware builds
without C++ exceptions, so a failed `new` or container growth calls `abort()`. Since 2.10.0:

- **Heap guard** (`src/heap_guard.hpp`). Work that grows on behalf of the network first checks the largest
  free block and keeps a reserve (8 KB for bulk BLE work, 2 KB for received TLS bytes). The proxy refuses a
  scan, a session open, a queued operation or a read with `READER_BUSY` `memory`, which the API retries
  like any busy reader. It skips advertising reports and builds a scan result only with room for it,
  reserves the scan's candidate list, a session's subscriptions and a long read's value up front, and
  lets notifications wait in, or overflow, their bounded buffer. `tests/ble-proxy/ble_memory_test.cpp`
  drives each path with a short heap.
- **Received TLS bytes** (`session_tls.cpp`). The buffer drops what TLS already read before new bytes are
  appended, frees a large buffer (an OTA chunk) once it has been read, and fails the session instead of
  aborting when the heap has no room. The reader then opens a new session.
- **Session records wait for the websocket** (`src/api/security/session_outbox.hpp`). A TLS record of
  the secure session has used its sequence number, so the reader reconnected whenever the websocket's
  8-slot send queue was full or the copy found no heap: under a long BLE transfer a few seconds of TCP
  back-pressure dropped the connection. Refused records now wait, in order, and leave from the main loop
  once there is room; senders are refused before TLS while they wait or the queue has no slot. Only a
  backlog the websocket takes nothing of for 20 s (its liveness limit) or one past 16 KB ends the session.
  `tests/pairing/session_outbox_test.cpp` replays a 6 s stall and a failed copy mid-transfer.
- **Stacks, bridge only**, sized from the QA high-water marks plus about 2 KB: `main` 13 KB (was 12 KB,
  1.1 KB left after an Ethernet boot), `websocket_task` 8 KB (was 16 KB, about 1.5 KB used), `rl_tls`
  9 KB (was 16 KB, 5.3 KB used), `ws_conn` 4 KB (was 8 KB, 1.9 KB used) and the proxy's `nimble_host`
  4.75 KB (was 4 KB, 1.4 KB left). The S3 readers keep their sizes. QA measured these figures against a
  local `ws://` API. Behind `wss://` the websocket task also runs the outer TLS handshake.
- **Ethernet unplug.** The EMAC release removes the netif glue before uninstalling the driver, then
  deletes the MAC and PHY. Before, the uninstall failed ("2 ethernet reference in use"), the next init
  could not claim the SMI pins, and every reinit leaked the EMAC's DMA buffers.

**Ethernet with Wi-Fi fallback.** Internal EMAC over RMII: MDC GPIO23, MDIO GPIO18, clock out on GPIO17
(`EMAC_CLK_OUT`), PHY power/reset GPIO5. LAN8720 (v1.x units) and IP101 (v2.x units) both run with
the generic IEEE 802.3 PHY driver at whatever MDIO address answers; the log names the PHY from its ID
registers. Ethernet is preferred: Wi-Fi stays in standby until Ethernet has had no link or no IP address
for 30 s and Wi-Fi credentials exist, and it disconnects as soon as Ethernet has a link and an IP again
(`src/bridge/bridge_logic.hpp`, `Network::loop`). Credentials saved while Ethernet is up are used the
next time Ethernet is gone.

**LEDs and button** (`src/bridge/`, all active low). Power GPIO14: on while the firmware runs. Network
GPIO32: on = API websocket connected, 1 s blink = network up without the API, 200 ms blink = no network.
BT GPIO12: on = a session holds (or opens) a connection, 1 s blink = a scan or the advertisement watch
runs, off = idle; during the Bluetooth setup two short flashes every 1.5 s = waiting, on = the web app is
connected. Button GPIO33: a press shorter than 2 s reboots; after 3 s all LEDs blink fast; releasing
between 3 and 10 s asks for the Bluetooth setup; at 10 s the bridge erases NVS (Wi-Fi, API address,
pairing credentials, PIN), lights all LEDs and reboots unconfigured. Releasing between 2 and 3 s does
nothing. GPIO0 stays the download button.

**Bluetooth setup** (shared with the readers, see "Bluetooth setup (2.11.0)"). On a bridge without pairing
credentials, releasing the button after 3 s opens a 10-minute window, advertised as `Attractap Bridge XXXX`. A
bridge that is paired ignores the 3 s hold. If the proxy already holds NimBLE (a bridge unpaired at runtime), the
setup fails to open until a reboot.

**Serial setup.** The Bluetooth setup is the alternative that needs no open case. The classic ESP32 has no USB-Serial-JTAG. The console and the Serial Configurator
protocol run on UART0 (GPIO1/3, 115200 8N1) through a 3.3 V USB-TTL adapter on the serial pads
(`src/serial/console_io.hpp`). The micro-USB port only powers the S10.

**Updates.** The first flash goes over the serial pads (GPIO0 held at power-up); every later update is
the regular websocket OTA of `attractap_bridge_gl_s10_ota.bin`, with rollback/confirm as on the readers.

**Secure boot and flash encryption (plan only, no build).** The bridge runs unfused and without the
secure profile; development units stay unfused. A later secure bridge build needs:

- Secure Boot v2 (RSA-PSS), which the classic ESP32 supports only from chip revision v3.0 (ECO3).
  Record each unit's revision before planning (`esptool --chip esp32 chip_id` prints it):

  | Unit                                       | Chip revision | PHY | PSRAM |
  | ------------------------------------------ | ------------- | --- | ----- |
  | (filled in during the first-deployment QA) |               |     |       |

- Flash encryption (release mode) with a per-device key, NVS encryption with the flash-encryption-based
  scheme (the classic ESP32 has no HMAC peripheral), and a disabled ROM download mode / JTAG.
- Room for the bootloader: it starts at `0x1000` and must end before the partition table at `0x8000`
  (28 KB). The plain bootloader already uses 26 KB, and the S3 secure bootloader only fits its budget
  with logs off, so expect to move the partition table (and so change the flash layout of fielded
  bridges, which needs a serial reflash) or to strip the bootloader hard.
- Rev < v3.0 units can never get Secure Boot v2; they stay development-only.

Installations that rely on the reader secure profile get bridges without it; physical access to a
bridge exposes its flash, including its pairing credentials.

## Session duration protocol (2.12.0)

Machines can limit how long a session runs (ATT-43): a **maximum session time**, and an option that **requires the
user to say how long they will use the machine**. The server ends a session automatically at its deadline. The
Touch and Touch V2 readers (also their demo variants) ask for the estimate and extend running sessions; the
reader announces this with `capabilities.sessionDuration: true` in its firmware info. Lite, the BLE bridge, plugin
readers and Touch readers on older firmware are never refused for a missing estimate: the server starts them with
the machine's maximum as the deadline, or with its default estimate (60 minutes unless set) when there is no maximum.

| Direction       | Event                           | Payload                                                                                                                                                                           |
| --------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reader → server | `READER_FIRMWARE_INFO`          | `capabilities.sessionDuration: true`                                                                                                                                              |
| Server → reader | `RESOURCE_LIST`                 | per machine `requireSessionDurationEstimate` (bool), `maxSessionDurationMinutes` (int or `null`)                                                                                  |
| Server → reader | `RESOURCE_LIST` (session)       | on `ownUsageSession`, `activeUsageSession` and the listed sessions: `autoEndAt` (ISO), `autoEndUtcOffsetMinutes`, `autoEndInSeconds`, `hasMaxSessionTime`, `extendLimitInSeconds` |
| Reader → server | `START_RESOURCE_USAGE_SESSION`  | optional `estimatedDurationMinutes` (1 to 43200); the server refuses a value above the maximum                                                                                    |
| Reader → server | `SUPERVISION_REQUEST`           | optional `estimatedDurationMinutes`: the estimate chosen before asking for supervision, so a supervisor's approval on the web starts the session with it                          |
| Reader → server | `EXTEND_RESOURCE_USAGE_SESSION` | `resourceId`, `usageId` (only for another person's session), `extendByMinutes` (60, 120, 240, 360, 720 or 1440) or `toMax: true`, `cardSessionId`                                 |
| Server → reader | `EXTEND_RESOURCE_USAGE_SESSION` | `success: true` with `usageId`, or `error` (`SESSION_EXTENSION_EXCEEDS_MAXIMUM`, `SESSION_EXTENSION_NOT_POSSIBLE`, `SESSION_EXTENSION_INVALID`)                                   |

The seconds in the list (`autoEndInSeconds`, `extendLimitInSeconds`) are relative to the moment the server built the
list. The reader stores `millis()` when the list arrives and counts down from it, so the remaining time is right on a
reader without a wall clock; the stop time ("Stops at 17:30") comes from `autoEndAt` and the zone offset, never from
the reader's clock. `extendLimitInSeconds` is how far the end can still be pushed: the machine's maximum, or 30 days
when it has none (`hasMaxSessionTime` tells which). The reader only enables a step that fits, and "Extend to
maximum" only for a machine with a maximum and room below it; the server decides anyway and refuses with a code
(nothing is clipped).

Start: when `requireSessionDurationEstimate` is set the reader opens the **duration input** (hours and minutes
steppers, quick picks 30 min / 1 h / 2 h / 4 h / 8 h, the maximum and the hint that the machine stops automatically)
before it sends the start request, for a start, a takeover and a supervised start. Quick picks and values above the
maximum cannot be chosen; Cancel aborts the start. The chosen minutes travel with the start request and with its
retries after a usage form or a plugin confirmation. The input comes before the forms because the server asks for
forms in answer to the first start request, which must already carry the estimate. A supervised start asks before the
supervision: the reader sends the estimate in `SUPERVISION_REQUEST` (a supervisor may approve on the web, where the
session starts without another request from the reader) and again in the start request after a supervisor card.

Running session: the session area of the details screen shows "Stops automatically in 1:23:45 (at 17:30)" and an
**Extend** button. The countdown is neutral and turns amber in the last 15 minutes. Extend opens a screen with +1 h,
+2 h, +4 h, +6 h, +12 h, +24 h and "Extend to maximum". The server resends the list after an extension, and also after
one made on the web, so the screen updates live and closes when the session no longer has a deadline (or another
session took its place). Extending needs the same identity as stopping: the card holder's own session (an extension
sends it without `usageId`), or, on a machine with one session at a time, another person's session where the reader offers the card
holder the force-stop (an introducer or a resource manager). Then the request names that session's `usageId`, like the
force-stop, and the extension screen shows the owner's name. The server checks the rule of ending a session either way.
On a machine with parallel sessions the reader extends only the own session.

Memory: the list adds about 40 bytes to each of the (at most 10) listed resources; the two screens are built on entry and
destroyed on leaving, like the project picker.

Compatibility: an older reader ignores the new list fields and never sends `estimatedDurationMinutes`; an older
server sends none of the fields, so the reader shows nothing new. `EXTEND_RESOURCE_USAGE_SESSION` is only sent to a
server that put `autoEndInSeconds` in the list.

## Project switch protocol (2.17.0)

The card holder can change the project of their own running machine session without stopping the machine
(ATT-1421): **Projekt wechseln** in the session area of the details screen opens the project picker (search, paging,
**Kein Projekt**; the current choice is disabled), then the choice of what the change applies to
(`ProjectChangeModeScreen`: **Ganze Sitzung**, first and highlighted, or **Ab jetzt**; each says where the usage
goes), then any required forms of that choice. Touch and Touch V2 readers (also their demo variants) announce this
with `capabilities.projectSwitch: true` in their firmware info; the server refuses the event from readers without it.

| Direction       | Event                    | Payload                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reader → server | `READER_FIRMWARE_INFO`   | `capabilities.projectSwitch: true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Server → reader | `RESOURCE_LIST`          | per machine with the card holder's running session: `canSwitchProject: true`, `ownProjectId` (int or `null`), `ownProjectName` (string or `null`), `ownSessionContinued` (the running record continues a split); absent when there is nothing to switch to                                                                                                                                                                                                                                                  |
| Reader → server | `SWITCH_SESSION_PROJECT` | `resourceId`, `usageId` (the running session shown), `mode` (`whole-session` or `split`, required), `projectId` (int, or `null` for no project), `expectedProjectId` (int or `null`: the project the card holder saw the session on when they opened **Projekt wechseln**), `cardSessionId`, `requestId`                                                                                                                                                                                                    |
| Server → reader | `SWITCH_SESSION_PROJECT` | `success: true` with `usageId` (the running record: unchanged for `whole-session`, the continuation for `split`) and `projectName` (or `null`), or `error` (`PROJECT_SWITCH_NOT_SUPPORTED`, `INVALID_PROJECT_ID`, `INVALID_PROJECT_CHANGE_MODE`, `INSUFFICIENT_BALANCE`, `METER_SWITCH_FAILED`, `FLOW_EXECUTION_ERROR`, `PROJECT_SWITCH_SESSION_CHANGED`, `BUSY` while the session is just being ended or changed or the machine was busy for too long, `NoOwnActiveSessionError`, or the server's message) |

Required forms of the chosen mode go through the same `RESOURCE_USAGE_FORM_REQUEST` exchange as a start (action
`project-reassign` for `whole-session`, `project-switch` for `split`). A session no longer on `expectedProjectId` is
refused with `PROJECT_SWITCH_SESSION_CHANGED`, both before forms are asked for and when the change is made. When the
change itself is refused, the server resends the resource's row (a request rejected as invalid, or from a reader
without the capability, only gets the error); after a change, made on the reader or elsewhere, the whole list. The
picker, the choice and the forms close when their session ends, is split or is moved to another project elsewhere.
Forms that arrive for a session whose row already shows such a change do not open (ATT-1459). Open forms that close
for it, and a switch refused with `PROJECT_SWITCH_SESSION_CHANGED`, show "Project not changed" with "Your session was
changed meanwhile." (or "Your session is no longer running." when the card holder has no session there any more); the
picker and the choice close silently. The forms of both choices are titled "Fill in before changing the project" /
"Vor der Projektänderung ausfüllen".
Neither choice runs start, stop or takeover flows, so the machine keeps running and the reader shows the original start
time.

Compatibility: an older reader never announces the capability and gets none of the list fields; an older server sends
none of them, so the reader offers no switch. `mode` has no default; the payload without it was never released.

## Balance, prices, running cost and top-up (2.27.0)

A signed-in card holder sees their balance (**Mein Guthaben**), the prices of each machine, the cost of their own
running session, and can top up at the payment terminal (ATT-1570). Touch and Touch V2 readers announce this with
`capabilities.billing: true` in their firmware info. The events and fields are in the
[API reference](../../../docs/en/developer/api-reference.md#attractap-websocket-balance-prices-cost-and-top-up).

The server calculates and formats every amount; the reader only shows the texts. The reader forgets all of it on
sign-out, timeout and disconnect, and drops answers that arrive after another person has signed in.

A top-up result reaches the reader as `BILLING_TOPUP_RESULT`. The reader waits 120 seconds for it, with the sign-out
countdown paused, then shows **Zahlung noch offen**. The server watches the payment for 125 seconds, so a payment in
the last seconds still counts. One that is confirmed later is credited without the event.

Compatibility: an older reader never announces the capability and keeps using `BILLING_REQUEST_TOPUP`. An older server,
or one without billing in its license, sends no `billing.currency` with the list, so the reader shows no € button and no prices.

## Maintenance protocol (2.20.0)

On a Touch or Touch V2 reader (also their demo variants) everybody sees why a machine is in maintenance and until when.
Whoever manages its maintenance opens **Verwalten** (the gear on the resource page) to start and finish a maintenance
and to handle problem reports, and marks a faulty machine as healthy on the page behind its fault card (ATT-1567).

The reader announces `capabilities.maintenance: true` in `READER_FIRMWARE_INFO`, the server the same in
`READER_AUTHENTICATED`. The list fields, the seven events and their error codes are in the
[API reference](../../../docs/en/developer/api-reference.md) ("Attractap WebSocket: maintenance, problem reports and
faults").

- Every request has its own `requestId`. The reader gives up after 20 seconds, keeps the input and offers to try again;
  an answer that comes later belongs to no request any more and is ignored. The server recognizes the repetition.
- The list carries at most 160 characters of the reason. The full texts and the single faults come with
  `MAINTENANCE_DETAILS`, asked for when the details of such a machine open and when its maintenances or faults change.
- A running request holds the 30-second session; signing out or a lost connection ends both.

Compatibility: an older reader gets none of the list fields. An older server announces no capability, so the reader
sends none of the events and shows the texts it showed before, without reason, end and **Verwalten**.

## Plugin screens and buttons (2.23.0)

Server plugins can put buttons on the resource page and show screens of their own on the Touch and Touch V2 readers
(ATT-1572). The server sends what to show, the reader draws it and reports taps; it decides nothing itself. The
contract is `libs/plugins-backend-sdk/src/lib/reader-ui-screen.ts`, mirrored in `src/display/ui/ui_screen_schema.hpp`.
The reader announces it with `capabilities.ui.screens: {"version": 1}` and the slot `resource.details.actions`. Lite
and the BLE bridge announce neither.

Since 2.28.0 (ATT-1581) the buttons are tiles of the resource page, and a plugin can write into its status line and its
card: `capabilities.ui.details: {"version": 1}` and the slots `resource.details.status` and `resource.details.card`.

| Message               | Direction        | Payload                                                                                                                                                              |
| --------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UI_SCREEN_OPEN`      | server to reader | `screenId`, `revision`, `resourceId`, `owner`, `cardSessionId`, `serverNowMs`, `title`, `back` (`action` or `close`), `body`, optional `actions` (at most 2 buttons) |
| `UI_SCREEN_CLOSE`     | server to reader | `screenId` (`null`: the answer to a button on the resource page), `reason`, optional `notice` (`text`, `tone`)                                                       |
| `UI_ACTION`           | reader to server | `cardSessionId`, `seq`, `actionId`, optional `value`, and `screenId` with `revision` or `slot` (`resourceId`, `slot`, `owner`, `key`, `revision`)                    |
| `UI_SCREEN_DISMISSED` | reader to server | `screenId`, `reason`: `back`, `replaced`, `timeout`, `signed-out`, `unrenderable` or `no-answer`                                                                     |

The reader acknowledges these messages, like every message of the server, with `ACK_<TYPE>` and the same `messageId`
(see [Acknowledgements](#acknowledgements-2294)), also when it ignores them.

- **Opening.** A screen is only ever the answer to a tap by the user who is signed in now. One for another card session
  is ignored, one nobody waits for any more is answered with `UI_SCREEN_DISMISSED`. The same `screenId` with a higher
  `revision` replaces the content in place; a lower or equal one changes nothing.
- **Taps.** One at a time: the tapped control looks busy and the page is locked until the next revision or the close
  arrives. `seq` counts from 1 on every connection. Without an answer for 6 seconds the reader closes the screen, says
  so and reports `no-answer`.
- **Back** belongs to the reader. With `back: "action"` it sends the action `_back`, otherwise it closes the screen.
  While an answer is awaited it always closes.
- **Sign-in.** Every touch restarts the 30 s countdown as on other pages. The screen closes when the sign-in ends and
  when the connection is lost. Firmware updates, questions of other plugins (`UI_STEP_REQUEST`) and every other page of
  the reader win over a plugin screen, which is then reported as `replaced`.
- **Memory.** The calendar and the timeline are one LVGL object each that draws itself. A page is only built while the
  LVGL pool keeps its 32 KB reserve (`ui::poolHasRoomForScreen`); otherwise the user gets a message and the server
  `unrenderable`. `tests/lvgl-memory` measures the pages.

Since 2.33.0 (ATT-2008) the reader announces `capabilities.ui.screens: {"version": 2}`. Servers send the following only
to such readers:

- **`canvas`**, alone in `body`: shapes the server has measured, drawn by one LVGL object (`ui_canvas.cpp`, its symbols in
  `ui_symbols.cpp`, the parser in `ui_canvas_parse.cpp`). It covers 456 x 346 pixels and holds at most 72 shapes. Keys of a
  shape: `b` box, `l` line or `a` part of a ring; `f` fill, `e` edge, `g` width, `r` radius, `x` text, `z` style, `h`
  alignment, `m` several lines, `c` colour, `y` symbol, `n` fill level, `i` id, `v` value, `d` disabled. A shape outside of
  the canvas or an unknown symbol makes the whole screen invalid.
- **`tabs`** (1 to 4) at the bottom in place of `actions`, and with them `status` beside the title and `headerButton`. The
  device footer is hidden on these screens. The payload may have 3584 bytes instead of 3072.
- **Refreshing.** The server may send a higher `revision` without a tap. It is no answer, does not restart the sign-in
  countdown, and is kept until the finger on the display is lifted.

`src/display/ui/ui_screen_flow.hpp` holds the rules for taps and answers, `ui_screen_record.cpp` the parser,
`ui_screen_builder.cpp` the drawing and `src/application/application_plugin_screen.cpp` connects them. The payloads in
`tests/ui-fixtures/screens` are drawn by `tests/display-theme/plugin_screens.cpp`; with a directory as argument it writes
every page as a 480 x 480 RGBA file.

## Ending a session (ATT-1450)

A display reader names the session a stop is meant for. For the card holder's own session that is `ownUsageId` at the
moment **End session** (or the row's **Stop**) is tapped; the id travels through "Is the machine OK?", the reason, the
end forms and their resend. So an answer given later never ends a newer session of the same person. Tapping the button
again after a refused stop is a new tap: it names the own session the reader shows then and asks "Is the machine OK?"
again. A force-stop names the other person's session, as before.

| Direction       | Event                         | Payload                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reader → server | `STOP_RESOURCE_USAGE_SESSION` | `resourceId`, `usageId` (the card holder's own session of the tap, or the other person's session of a force-stop; without it the server ends the card holder's newest own session), optional `maintenanceRequest.reason`, `cardSessionId`, `requestId`                                                                                                                                                                                                                                                                                                                                                                                                       |
| Server → reader | `STOP_RESOURCE_USAGE_SESSION` | `success: true` with `endedOwnSession`, `durationSeconds`, `billingSummary`, `maintenanceRequestFiled`; or `error`: `SESSION_ALREADY_ENDED` (the named own session and every continuation of it have ended; nothing was ended), `SESSION_CHANGE_IN_PROGRESS` (a pending project switch, or another start or stop still holds the machine), `MachineBusyError`, `SessionChangeInterruptedError` (all retryable), `SESSION_NOT_ACTIVE` (a named or the only session no longer runs), `NoOwnActiveSessionError`, `NOT_ALLOWED_TO_END_SESSION`, `USER_NOT_FOUND`, the codes of the end forms, or `STOP_FAILED` (anything else; the message is in the server log) |

The server follows the own session through project switches: after a split it ends the record the session runs on now
(and files the maintenance request with it). It waits up to 10 seconds for a switch that is still pending, then refuses
with the retryable error. Within the same 10 seconds it also waits for another start, stop or takeover of the machine
that holds the stop off (for example the web ending this session a moment earlier), so the answer says whether the
named session still ran after it. It resends the resource's row after `SESSION_ALREADY_ENDED`, `SESSION_NOT_ACTIVE` and the retryable errors. The
reader shows `SESSION_ALREADY_ENDED` with an error beep as "Nothing ended" / "The session had already ended." or, when
the stop carried a reason, as "Report not sent" / "The session had already ended. Please report it again."; the reason
stays the draft for the next report.
When the list shows no own session any more when the question is answered, the reader says the same without sending
anything.

Since 2.18.2 (ATT-1459) the server answers a refused stop with a code only, never with a sentence, and the reader
has German and English texts for them: `SESSION_CHANGE_IN_PROGRESS` and `MachineBusyError` "Session is being
changed. Try again shortly.", `SessionChangeInterruptedError` "Server restart. Check the machine, try again.",
`SESSION_NOT_ACTIVE` "This session is no longer running.", `NOT_ALLOWED_TO_END_SESSION`
"You may not end this session." A stop refused with `SESSION_NOT_ACTIVE` shows its text as a full-screen warning,
"Nothing ended" (or "Report not sent" when the stop carried a reason), because the resent row takes the button of that
session away. Being codes, they also apply where another action is refused with them (for example
a start with `MachineBusyError`). `STOP_FAILED` and other unknown codes get the general "Failed – tap to retry" and
"Something went wrong". The full-screen error shows its "Code: …" line only for a token (no whitespace, at most 48
bytes); a server sentence of an older server goes to the log only. Tapping the in-place error retries the stop, so
these texts are short enough for two lines on the half-width End session button.

### A device did not do its part (ATT-1760, ATT-1764)

Since 2.31.0 the server can say that a session did not end, or not start, because a device of the machine did not
carry out its step. Touch readers with NFC announce this with `capabilities.sessionEndFailure: true`. Lite, the bridge
and other readers without a screen do not; the server answers them as before.

| Direction       | Event                                    | Payload                                                                                                                                                                                                                                                                                                          |
| --------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reader → server | `READER_FIRMWARE_INFO`                   | `capabilities.sessionEndFailure: true`                                                                                                                                                                                                                                                                           |
| Reader → server | `STOP_RESOURCE_USAGE_SESSION`            | optional `force: true`: end the session although the device did not confirm it                                                                                                                                                                                                                                   |
| Server → reader | `STOP_RESOURCE_USAGE_SESSION` (refused)  | `error: "SESSION_END_DEVICE_FAILED"` with `failure`: `kind` (`no-answer`, `refused`, `unconfirmed` or `failed`; unknown: `failed`), optional `deviceName`, optional `reason` (`{ en, de }`), `usageId` (the session that still runs), `canForceEnd`, `canContactManager`; or `error: "NOT_ALLOWED_TO_FORCE_END"` |
| Server → reader | `STOP_RESOURCE_USAGE_SESSION` (success)  | optional `endedDespite`: `maintenance-started`, `maintenance-active`, `maintenance-requested`, `maintenance-request-failed` or `forced` (unknown: `forced`)                                                                                                                                                      |
| Server → reader | `START_RESOURCE_USAGE_SESSION` (refused) | `error: "START_DEVICE_FAILED"` with `failure`: `kind`, optional `deviceName`, optional `reason`                                                                                                                                                                                                                  |
| Reader → server | `CONTACT_MACHINE_MANAGER`                | `resourceId`, `usageId`, `requestId`, `cardSessionId`                                                                                                                                                                                                                                                            |
| Server → reader | `CONTACT_MACHINE_MANAGER`                | `resourceId`, `requestId` and `success: true` or `error`: `NO_MANAGER`, `RATE_LIMITED`, `SESSION_NOT_ACTIVE`, `NOT_ALLOWED_TO_END_SESSION`, `CONTACT_FAILED` or a general one                                                                                                                                    |

A refused end opens `SessionEndFailureScreen` (`application_end_failure.cpp`), whichever way the session was ended:
from the list, the details, the sessions on other machines or as somebody else's session. It says what happened and that
the session still runs, with the device and the reason in the language of the reader when they were sent.

- **Try again** sends the same stop again, with the `usageId` of the failure and the maintenance reason of the first
  try. It asks neither "Is the machine OK?" nor the end forms again: the server keeps the answers. If the server does
  ask for a form, the reader shows it as usual.
- **Contact manager** (only with `canContactManager`) sends one message. The button is busy until the answer comes and
  then says that the message was sent; it cannot be pressed again until the screen is left. After an error, or
  20 seconds without an answer, the screen says so and the button works again.
- **End anyway** (only with `canForceEnd`) warns first that the machine may still be on, then sends `force: true`. After
  `NOT_ALLOWED_TO_FORCE_END` the screen stays, says who may do this and no longer has the button.
- **Back** returns to the page the session was ended from. Ending it there again is a new tap: the reader sends
  `RESOURCE_USAGE_FORM_CANCEL`, so the server forgets the answers of the end forms and asks for them again.

The same error again updates the screen and says that it did not work this time either. Any other answer leaves it and is shown as for every other stop. Without
`failure` the screen has only **Try again** and **Back**. Nothing leaves the screen by itself except signing out, by
hand or after the idle time.

A session that ended with `endedDespite` gets the summary with an amber exclamation mark, which says that the machine
may still be on and what became of the maintenance; it stays 9 seconds. Somebody else's session gets the same text as a
warning screen. A start refused with `START_DEVICE_FAILED` shows "Session not started" with the same details.
A supervised start that fails this way sends the same `error` and `failure` in `SUPERVISION_RESOLVED`, and the
supervision screen shows the text for its `kind`.

Compatibility: an older server answers `STOP_FAILED` or its start errors, which keep their general texts. An older
reader does not announce the capability.

Demo: the first try to end a session on the CNC fails like this; the next one, or **End anyway** as an admin, ends it.

Compatibility: a new reader against an older server sends its own id. That server ends exactly that session and
answers `No active session found` when it was split meanwhile: nothing wrong ends, and the reader shows a generic
error (also when the stop carried a reason, which stays the draft). An older reader sends no `usageId` for its own session and the server ends the newest own session, as before.

## Bluetooth setup (2.11.0)

`src/bt_setup/` (ATT-1315 for the bridge, ATT-1371 for the readers): the web app's **Set up over Bluetooth**
sets the PIN, Wi-Fi and server address of a device that is not paired yet. Every variant with NimBLE and an API
has it (the condition of the BLE proxy, `ATTRACTAP_BT_SETUP`): Touch, Touch V2 (also the secure profile), Lite
and the bridge. The demo variants, the park images and the desktop simulator get stubs.

**Window** (`bt_setup_logic.hpp`, `SetupWindow`). It opens only while `CredentialStore::load().paired()` is
false and stays open 10 minutes. It closes 10 s after the reader runs an authenticated session (so the web app
reads the new status first), when it times out, or with a reboot; nothing is persisted. A request while it is open
changes nothing. Who opens it:

- Touch / Touch V2: at every boot while unpaired (`Application::tickBtSetup`, first main-loop pass), and the **Bluetooth setup**
  button under **Settings** on `InitScreen` (shown only while unpaired and no window is open; no PIN, the commands
  check it). Its click only sets a flag; `tickBtSetup` opens the window on the main loop, never on LvglTask. If
  NimBLE cannot start, the button shows "Could not start, restart". While the window is open,
  `InitScreen`, the pairing-code screen and the settings a fresh reader opens on (left of Save) show "Bluetooth setup open · mm:ss" over the name `Attractap Touch XXXX`, or
  "Bluetooth setup: browser connected" (`display/shared/btSetupStatus.hpp`, `messages.catalog.bt-setup.hpp`).
- Lite: at every boot while unpaired. The ring shows `LED_STATE_BT_SETUP` (`led/led_bt_setup.hpp`): two short
  blue pulses every 1.5 s over a dim ring, steady blue with a browser connected. It replaces Configuration Required
  and Initializing; the pairing pattern takes priority.
- Bridge: the 3 s button hold (above); the bridge runs the window on its button task, the readers on the main loop.

A configuration that arrives over USB or Bluetooth while the reader shows "not configured" now leaves that state
by itself (`Application::settingsOpenedByUser` keeps settings the user opened on screen until saved or cancelled).

**Service.** NimBLE comes up as a peripheral under a new random static address and advertises service
`2665a001-44cd-4fe2-a450-916b627619d7`, with `<BT_SETUP_NAME_PREFIX> XXXX` (last two bytes of the BT MAC, at most
29 characters) in the scan response; the variant files set the prefix. RX `...a002` (write, encrypted link
required) takes the bytes of Serial Configurator lines (`CMND <topic> <json>\n`, a line may span several writes, at
most 256 bytes; a longer one is dropped whole); TX `...a003` notifies the replies (`RESP <topic> <json>\n`, split
into ATT MTU - 3 pieces). The lines run through `SerialCommandHandler` on the main loop with the serial PIN rules
(`SerialCommandHandler::Channel`). A reply goes only to the link its command came from. After 5 wrong PINs the
PIN-checked commands answer `TOO_MANY_PIN_ATTEMPTS` until a power cycle or a window opened at the device (the
Touch's or the bridge's button, `Trigger::User`); the count lives in RTC memory, so the reader's own restarts (an
unreachable server reboots it every 90 s, each boot opens a window) keep it (`PinGuard`; the console has no such
limit, it needs the cable). Pairing is LE Secure Connections, Just Works, without stored bonds. The host task
stack (4 KB) stays in internal RAM. macOS asks the user to accept the pairing (a system prompt): the web app keeps
retrying the first write for about 30 s, the OS's pairing timeout.

**NimBLE ownership.** While the window is open the BLE proxy refuses to start (`READER_OFFLINE` `bt-setup`,
retryable). Closing drops the link, stops advertising, frees NimBLE and restores `ble_hs_cfg` as it was before the
setup (pairing settings, bond store, callbacks), so the proxy brings NimBLE up again as a plain central without a
reboot.

**sdkconfig (S3).** `bt_setup.cpp` refuses to build without the roles and SC, or with legacy pairing, SC debug keys
or NVS bonds. `sdkconfig.defaults` turns on the peripheral and broadcaster roles, NimBLE security with SM SC
only (no legacy pairing, no signed writes), no NVS persistence of bonds, the controller's advertising and BLE
security, and leaves NimBLE's example GATT services out. NimBLE memory stays in PSRAM
(`CONFIG_BT_NIMBLE_MEM_ALLOC_MODE_EXTERNAL`). The options also apply to paired readers that never open a window;
image sizes are in the PR of ATT-1371. `sdkconfig.defaults.esp32` keeps the bridge's own values.

**Secure profile.** Secure builds keep the setup: the command handler is compiled in, but only for the Bluetooth
channel. The console stays off (`CONFIG_ESP_CONSOLE_NONE`): `CMakeLists.txt` leaves out
`src/serial/serialConsoleInput.cpp` (the console reads), and `ATTRACTAP_SECURE_PROFILE=1` drops the console driver
in `main.cpp` and the console fallback of the replies. `tools/check_secure_profile.py` fails a secure build that
compiles the console input, lacks the define on an app source, lacks `src/bt_setup/bt_setup.cpp`, or has the crash
trigger or the test hooks.

Host tests: `tests/bt-setup` (window, triggers, name, countdown, line assembly, chunking, the Lite ring);
`tests/bridge` keeps the bridge's button, LEDs, Wi-Fi fallback and PHY.

## BLE proxy protocol (2.5.0)

Firmware 2.5.0 lets server plugins with the `BLE_TRANSPORT` permission talk to Bluetooth Low Energy
devices through the reader (ATT-1033, ATT-1036). The reader is a bounded proxy, not a raw GATT
gateway: the server opens a session for one device and sends the profile with it as an allowlist,
and the reader refuses everything outside it before it touches the radio. The reader announces
`capabilities.ble` (protocol `version: 1`, the supported operations and its limits) in its firmware
info; the server answers readers without it, or with another version, with `READER_UNSUPPORTED`.
Demo variants, park images and the desktop simulator announce no `ble`. BLE works only on paired
readers: the reader accepts BLE requests only on the secure link (see "Pairing and session
protocol" below) after it signed in, and refuses them on the pairing channel and before
sign-in. A reader without a certificate cannot connect except to pair, so the server never
sends BLE requests to a reader that is not on the secure link.

| Direction       | Event               | Payload (besides `v: 1` and `sessionId`)                                                                                   |
| --------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Server → reader | `BLE_SCAN`          | `requestId`, `durationMs` (≤ 15 s), `filter` (`serviceUuids`, `manufacturerIds`, `namePrefix`), `maxResults` (≤ 32)        |
| Server → reader | `BLE_SESSION_OPEN`  | `requestId`, `address`, `addressType`, `connectTimeoutMs`, `leaseMs`, `allowlist` (≤ 16 entries `{s, c, ops, r, w, n}`)    |
| Server → reader | `BLE_READ`          | `requestId`, `s`, `c`, `timeoutMs`                                                                                         |
| Server → reader | `BLE_WRITE`         | `requestId`, `s`, `c`, `value` (base64, ≤ 512 bytes), `withoutResponse`, `timeoutMs`                                       |
| Server → reader | `BLE_SUBSCRIBE`     | `requestId`, `s`, `c`, `indicate`, `timeoutMs` (the reader writes the CCCD)                                                |
| Server → reader | `BLE_UNSUBSCRIBE`   | `requestId`, `s`, `c`, `timeoutMs`                                                                                         |
| Server → reader | `BLE_CANCEL`        | `requestId` of the request to abandon (no answer of its own)                                                               |
| Server → reader | `BLE_SESSION_CLOSE` | `requestId`                                                                                                                |
| Reader → server | `BLE_RESULT`        | `requestId`, `ok`, then `value` (read) or `mtu` (open), or `error` `{code, detail}`                                        |
| Reader → server | `BLE_SCAN_RESULT`   | `requestId`, `ok`, `advertisements` (deduplicated by address) or `error`                                                   |
| Reader → server | `BLE_NOTIFICATION`  | `subscriptionId` (the subscribe's `requestId`), `seq` (1, 2, … without gaps), `value` or a stream-ending `error`           |
| Reader → server | `BLE_SESSION_ENDED` | `reason` (`disconnected`, `lease-expired`, `timeout`, `ota`, …), `detail`                                                  |
| Server → reader | `BLE_WATCH_SET`     | no `sessionId`: `requestId`, `filters` (≤ 8 `{id, serviceUuids, manufacturerIds, namePrefix}`), `keepaliveMs` (1 s to 1 h) |
| Reader → server | `BLE_WATCH_STATE`   | no `sessionId`: `requestId` (none when unsolicited), `ok`, then `active` and `detail`, or `error`                          |
| Reader → server | `BLE_WATCH_EVENT`   | no `sessionId`: `events` (≤ 8), each `filters` (matching ids), the `BLE_SCAN_RESULT` advertisement fields and `changed`    |

None of these is acknowledged. Every request gets exactly one answer (`BLE_WATCH_SET` gets a
`BLE_WATCH_STATE`); error codes are the plugin codes of the SDK (`READER_BUSY`,
`OPERATION_NOT_ALLOWED`, `GATT_ERROR`, …) and `detail` carries the raw radio reason as text (`nimble:rc=<n>`, `hci:0x<xx>`, `att:0x<xx>`, `reason:0x<xx>`),
never payload bytes. Requests with another `v` are refused.

**Architecture.** `src/ble_proxy/`: the websocket task only parses a request and queues it (bounded
queue) for the `ble_proxy` task, which runs the state machine (`ble_core*.cpp`); NimBLE's host task
reports radio events back through a second queue. The state machine, allowlist, codec, deadlines,
notification buffer, advertisement watch (`ble_watch.cpp`) and error mapping are free of NimBLE and FreeRTOS and covered by host tests
(`tests/ble-proxy`); `ble_radio_nimble*.cpp` is the only NimBLE code.

**Rules.** One owner at a time: a scan or one session (`CONFIG_BT_NIMBLE_MAX_CONNECTIONS=1`); a
second open or scan gets `READER_BUSY`. Operations run one at a time in order, at most 16 queued
per session (announced as `maxPendingRequests`; more get `READER_BUSY` `queue-full`). The reader
keeps its own deadlines: the lease plus 10 s (counted from when the connection was established),
each operation's `timeoutMs` plus 2 s, and the connect timeout. An operation past its deadline is
answered `TIMEOUT` and the session stays open. A GATT procedure NimBLE cannot abort is answered
`CANCELLED` or `TIMEOUT` at once; its late result is discarded and the next operation waits until
NimBLE finished. The reader ends the session itself only when the lease expires or NimBLE has not
finished a GATT procedure after about 35 s. Writes without response
retry on full controller buffers until their deadline. The reader requests MTU 517 and reports the
negotiated MTU; writes with response above `mtu - 3` use long writes. Notifications are buffered per
session (128 entries, 32 KiB) and forwarded with `seq`; overflow (`NOTIFICATION_OVERFLOW`,
`reader-buffer`) or an oversized notification (`PAYLOAD_TOO_LARGE`, `max-notification`) ends that
stream with an `error` instead of dropping data. A read result above its bound is answered
`PAYLOAD_TOO_LARGE` (`max-read`). Scans deduplicate by address; a scan filter takes at most 8
service UUIDs, 8 manufacturer ids and a name prefix of 64 bytes (larger filters get
`INVALID_ARGUMENT`); advertised names are at most 31 bytes, so longer prefixes never match. Losing the websocket, switching to pairing or
the secure link, re-authenticating, and starting an OTA end the session and disconnect the device at
once; BLE requests during an OTA get `READER_BUSY` (`ota`).

**Link (2.5.1).** For bulk transfers (ATT-1296) the reader connects with a 15 ms connection
interval (NimBLE's default is 30–50 ms; latency 0, supervision timeout 2.56 s; a 15–30 ms range
ended at 30 ms, because the controller picks its top), then asks for the largest LE data length
(251 bytes) (`src/ble_proxy/ble_link.hpp`). These are requests: a peripheral that refuses them, or
later asks for other connection parameters (accepted as they are), keeps a working session with
whatever it ends up with. Every change logs the negotiated values at info
(`ble link <what> interval=… latency=… timeout=… data=tx…/rx… phy=tx…/rx…`), a refused request at
warn. The reader does not ask for the 2M PHY: on the lab reader the request changed nothing and
throughput stayed the same, because the round trip is the websocket's, not the radio's. Each
session end also logs `retries` (writes without response NimBLE refused for lack of buffers) and
`queued` (answers that waited for room in the websocket send queue). A write waiting for
controller buffers is retried every 2 ms (NimBLE reports no buffers freeing); the proxy task wakes
as soon as the websocket frees a send slot while it waits for one
(`IReaderTransport::setSendSlotFreedCallback`). Otherwise it polls every 20 ms only for deadlines,
and without BLE work it still sleeps until a request arrives.

**Advertisement watch.** Since 2.6.0 the reader also announces `capabilities.ble.watch`
(`version: 1`, `maxFilters: 8`, `maxDevices: 32`, `maxEventsPerSecond: 20`) and can watch
advertisements continuously for the server. `BLE_WATCH_SET` replaces the reader's whole filter set
(the server sends the union of all watches on the reader); `filters: []` stops the watch. A filter
matches like the scan filter, under the `id` the server chose. While at least one filter is set, the
reader scans passively (no scan requests, so names only from the advertising data) and keeps a table
of at most 32 matching devices (the device seen longest ago makes room). Per device it compares the
manufacturer data, name and service UUIDs, never the RSSI: a device that first matches or whose data
changed is reported at once with `changed: true`, and one that is still seen and unchanged is reported
again every `keepaliveMs` with `changed: false`. Events go out at most every 50 ms, at most 8 per
message and at most 20 per second per reader; changes go before keepalives. Like notifications,
events only use room the websocket send queue has to spare: while it is full, keepalives are dropped
and changes wait. The watch is no owner: it runs beside a session (scanning 30 ms of every 200 ms
while a device is connected, 30 ms of every 100 ms otherwise, which leaves air time for the
connection and Wi-Fi), pauses while a connection is being established (NimBLE cannot scan and connect
at once) and while an on-demand `BLE_SCAN` runs (whose reports it still uses), and resumes
afterwards. `BLE_WATCH_STATE` answers whether it scans right now (`active`, with the reason in
`detail` when not, e.g. `connecting`); the reader also sends one without `requestId` when the watch
stops or runs again for its own reasons (`ota`, a radio failure, which it retries every 2 s). An OTA
pauses the watch; losing the websocket ends it, and the server sends its filter set again on the
next connection. A first non-empty filter set brings NimBLE up like any other BLE request; an empty
one never does.

**Memory.** NimBLE (central and observer roles only, no security) starts lazily on the first BLE
request, so readers that never use BLE keep their RAM and radio as before. It is released again
after 30 s without BLE work (`STACK_IDLE_SHUTDOWN_MS` in `ble_types.hpp`): no scan or session, no
request or answer waiting, no undelivered notification, and nothing the controller still runs (a
scan, a connect, or a link it has not let go yet). The release stops the host (`nimble_port_stop`),
ends NimBLE's host task and deinitialises host and controller (`nimble_port_deinit`), which gives the
controller's ~24 KB of internal RAM back; the next request brings a fresh stack up first, so it
takes the init time on top. A lock plugin's exchange when a usage session starts holds the RAM for
the exchange plus 30 s, and the one when it ends brings the stack up again. The reader never calls
`esp_bt_controller_mem_release`: it is one-way and would keep the controller from starting again.
The stack starts only with at least 40 KB of DMA-capable internal RAM free
(`STACK_MIN_FREE_INTERNAL` in `ble_radio_nimble.cpp`); with less the request fails with
`READER_OFFLINE` (`ble init failed detail=low-memory` in the log) and the next one tries again.
Espressif's controller does not check every allocation: started with 20 KB free it asserted and the
reader restarted.
Host memory and the proxy task stack live in PSRAM; the controller runs from flash
(`CONFIG_BT_CTRL_RUN_IN_FLASH_ONLY`). The proxy logs the internal heap and its largest free block at
boot, after every BLE init (`Heap after BLE init`) and after every release (`Heap after BLE
shutdown`). Init failure is reported as `READER_OFFLINE` (`ble-init-failed`), never stops the
reader, and the next request tries again.

**Logs.** Each scan, operation and session end logs the session id, operation, outcome, NimBLE code
and duration, never payload bytes. The watch logs its filter count, starts, stops and radio failures,
never advertisement data. Successful operations log at debug level, cancels and expected session ends at info, failures,
allowlist rejections and notification failures at warn, and an init failure at error.

**Trust boundary.** The allowlist protects devices against bugs in the server, not against a
compromised server, which can send any allowlist. The reader stores no device credentials. The
BLE link itself has no Bluetooth-level security: NimBLE is built without it
(`CONFIG_BT_NIMBLE_SECURITY_ENABLE` off), so the reader never pairs or bonds and the radio traffic
is not encrypted. Plugins must encrypt and authenticate sensitive payloads in their own protocol.
Only the reader-server hop is protected, by the secure link.

## Pairing and session protocol (2.6.0: the only way in)

A reader joins through one approval by an admin of a rotating code, then talks to the server only
inside mutually authenticated TLS 1.3 with its own P-256 key (ATT-1165, ATT-1168, ATT-1170,
ATT-1171). Both run inside the WebSocket at `/api/attractap/websocket`; the server selects them by
WebSocket subprotocol, so a reverse proxy must pass `Sec-WebSocket-Protocol`.

**Firmware 2.6.0 has no token sign-in at all** (ATT-1207). There is no token to enter, store or
send, no serial command or screen field for one, and no plain-text channel. A reader without a
certificate starts pairing; a paired reader only uses the session. The server no longer knows
readers that signed in with a token or that paired with an older server: after the upgrade every
reader pairs again, from the pairing screen, like a new reader.

| Protocol               | Subprotocol            | Behaviour                                                                                                                                                                                                                                                                    |
| ---------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attractap-pairing.v1` | `attractap-pairing.v1` | Plain-text JSON frames of at most 4 KiB: `hello`, `round`, `nonce`, `reveal`, `accepted`, `failed`, `cancel`. Used only while pairing.                                                                                                                                       |
| `attractap-session.v1` | `attractap-session.v1` | TLS 1.3 only, mutual authentication, AEAD (AES-128-GCM preferred), no resumption, 0-RTT or renegotiation. Binary WebSocket frames with inner length-prefixed framing, 64 KiB messages. The server is identified by the installation ID in the certificate, not by host name. |

| Reader firmware                            | Server (2.6.0 generation)                                                                                                                                                           |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.6.0 and newer, no credentials            | Pairing, then the TLS session.                                                                                                                                                      |
| 2.6.0 and newer, paired                    | TLS session. Never falls back to another channel.                                                                                                                                   |
| Older than 2.6.0, token registered         | Cannot connect. It cannot update over the air either (the update runs over the authenticated connection): flash 2.6.0 over USB (web flasher), then pair it.                         |
| 1.8.0 to 2.5.x, paired with the old server | The server no longer knows its certificate and ends the session (`session.rejected`); the reader shows "Pairing removed" and pairs again. It keeps updating over the air as before. |

A reader moved to another server pairs there with its existing key; clear it on the old server
and pair it again (pairing screen), nothing else is needed.

Pairing sequence:

1. The reader opens a WebSocket with `attractap-pairing.v1` and sends `hello` within 30 s: kind
   (`touch` or `lite`), its public key (canonical uncompressed P-256 SubjectPublicKeyInfo,
   91 bytes), firmware name, variant and version.
2. The server sends a `round` immediately and then every 30 s: the installation CA public key,
   a commitment to the server nonce, the app URL (or `null`) and the times until rotation and
   expiry. The reader answers with its own `nonce` (at least 16 random bytes); the server
   `reveal`s its nonce. The reader checks the commitment and, on a mismatch, aborts, closes and
   starts a new request. The reader only follows the server's pace: round numbers must strictly
   increase, a new `round` while the previous one is still unrevealed ends the request, rounds
   closer than 20 s apart (except the first) end it, and one request has at most 22 rounds
   (10 minutes of 30 s rounds plus a margin). Otherwise someone posing as the server could make
   the reader compute codes much faster than the real server rotates them and pick one that
   matches a code of its own. Such an end uses the normal retry back-off (10 s).
3. Both sides derive the code from `SHA-256` of the length-prefixed fields tag, reader key, CA
   key, reader nonce, server nonce (tag `attractap-pairing-code-v1`). The code is the first
   eight bytes as a big-endian integer mod 31^6 in base 31 over `23456789ABCDEFGHJKMNPQRSTUVWXYZ`,
   shown as `XXX-XXX`. For Lite readers, eight colours come from the following digest bytes
   (`uint16` big-endian mod 6 over red, green, blue, yellow, white, magenta). The previous round
   stays valid until the next rotation. `tests/pairing/vectors.json` holds the shared test
   vectors; the API and the firmware host tests run the same file.
4. An admin approves the code once. The server issues the reader certificate, sends `accepted`,
   and the reader pins the CA and opens `attractap-session.v1`. The reader takes `accepted` only
   after a round whose reveal it verified (a code was derived). The first session grant carries
   its reader ID, installation ID and certificate; the reader stores them. A pending request lasts at most 10 minutes; then the server
   sends `failed` (`expired`) and the reader asks again with the same key. Expiry is not shown as
   a failure (no "Request failed", no red flash); the screen waits for the next code and the Lite
   ring breathes white until the next round.

After pairing (once the reader holds its certificate) the reader never erases its pinned CA or
key because of an unauthenticated message. A TLS failure against the pinned CA shows "Server could
not be verified" on the connecting screen (Lite: a red error flash per attempt) and retries every
30 s; the reader does not enroll again by itself. Two failed handshakes in a row (timeouts,
errors, or a text frame from a server that did not speak TLS to the reader, as when a
proxy strips `Sec-WebSocket-Protocol`) show "Secure connection failed. Check the server or proxy."
(Lite: red error flash). Both messages clear when a session opens.

A reader that pinned a CA but never completed the first session (no certificate yet) handles an
unverifiable server differently: after 3 such handshakes in a row it forgets the pinned CA (not
its own key) and asks to be paired again. The
approval may have come from someone posing as the server, and the reader would otherwise stay
stuck. The channel at boot follows the stored state: a pin means the session, otherwise pairing. When an admin removes the pairing, the session ends within 1 s, the reader shows
"Pairing removed", generates a **new** key and returns to pending approval.

Touch variants show the code on the pending-approval screen with a countdown and a QR code of
`<app URL>/?enroll=<code without hyphen>` (dark modules on a white card with a quiet border of at
least 4 modules, light and dark themes). One LVGL QR object (`LV_USE_QRCODE`) is created with the
screen and updated in place with `lv_qrcode_update` on each rotation. Without an app URL, or when
the QR cannot be built (link over 200 bytes), the screen shows the code only. `tests/lvgl-memory`
covers create, update and delete cycles.

Lite variants show the pattern on the LED ring: 8 segments of 3 LEDs, the start segment blinks
and the colours follow clockwise. A slowly breathing white ring means there is no pattern yet
(the pairing request started but no round arrived yet, the connection dropped, or the request
expired). The ring flashes green when the pairing was accepted and red when it failed; a request
that simply expired after 10 minutes does not flash. Rendering lives in `src/led/led_pattern.hpp` (state
`LED_STATE_ENROLLMENT_PENDING`), covered by the host tests in `tests/led-pattern`.

Every variant, including Lite, reports pairing on the serial console: `api.status.get` returns
`status: "pending_approval"` plus the code and the time until rotation, which the web flasher uses
for its **Approve** button. Each new code is also logged on the UART as
`Enrollment: code=K7P-3XQ`. Treat that line as a stable contract: the lab tool
(`apps/attractap-lab/src/attractap_lab/enrollment.py`) parses the `Enrollment: code=` marker
(`ENROLLMENT_LOG_MARKER`) to approve readers without a screen, so do not reword it. Codes, keys,
nonces are never logged otherwise.

## Secure profile (ATT-1166)

An optional build profile (`sdkconfig.secure`, `-DATTRACTAP_SECURE_PROFILE=ON`) for
readers that an admin converts over the air to Secure Boot v2, release-mode flash
encryption, NVS encryption and locked debug paths. Images are built unsigned; the
API signs them per installation. It is never available for demo variants.

- `ATTRACTAP_SECURE_PROFILE_BUILD "true"` in a variant `.cmake` makes
  `build_firmwares.py` build the secure profile into `build/<variant>-secure/` and run
  `tools/check_secure_profile.py` on it in every CI stage (PR, main, release). These
  images are unsigned and never packaged. Only Touch V2 has it on.
- `ATTRACTAP_SECURE_PROFILE_HARDWARE_TESTED` (all `"false"`) is carried into
  `firmwares.json` and will gate the admin "Secure this reader" action. It can only be
  `"true"` while the variant's secure build is on. Customers see no change until a
  variant is flipped after its hardware run.
- Standard builds refuse every fuse-burning option (Secure Boot, flash encryption, NVS
  encryption, anti-rollback), so a web-flashable image never burns eFuses on its own. The
  only eFuse write a standard build can make is the conversion's digest burn (step 4
  below), and only on the server's burn command naming this reader and the verified digests.
- `secure-version-floor.txt` must equal `CONFIG_BOOTLOADER_APP_SECURE_VERSION`; CI
  fails if either decreases. The eFuse field has 16 steps: bump only for security fixes.
- No TLS key material in PSRAM: mbedTLS keys, secrets, bignums, PK and cipher contexts
  and handshake state stay in internal RAM. Only the two fixed record buffers of each TLS
  session (ciphertext and decrypted application data, about 13 KB per session) go to
  PSRAM, which flash encryption also encrypts, and fall back to internal RAM when PSRAM
  is full. Standard builds keep all mbedTLS memory in PSRAM
  (`CONFIG_MBEDTLS_EXTERNAL_MEM_ALLOC`). The secure profile uses
  `CONFIG_MBEDTLS_CUSTOM_MEM_ALLOC` with the allocator in `src/api/security/tls_memory.c`,
  which matches the exact record buffer lengths (`tests/tls-memory` checks this through
  real handshakes). The link fails without the allocator, and
  `tools/check_secure_profile.py` keeps the option set, the dynamic and variable-length
  buffer options off and the allocator compiled in and linked.

Build the secure profile locally (always in its own build directory and sdkconfig;
CMake refuses a reused one):

```bash
idf.py -B build/attractap-touch-v2-secure \
  -DSDKCONFIG=$PWD/build/attractap-touch-v2-secure/sdkconfig \
  -DATTRACTAP_VARIANT=attractap-touch-v2 -DATTRACTAP_SECURE_PROFILE=ON build
python3 tools/check_secure_profile.py build/attractap-touch-v2-secure
```

### eFuse key block layout (fixed)

| Block | Content                                                              |
| ----- | -------------------------------------------------------------------- |
| KEY0  | Secure Boot digest: per-installation signing key                     |
| KEY1  | Secure Boot digest: recovery key                                     |
| KEY2  | Flash encryption key (XTS-AES-128)                                   |
| KEY3  | Spare (no Digital Signature key: the reader identity is a P-256 key) |
| KEY4  | NVS encryption (HMAC key, read-protected)                            |
| KEY5  | Spare                                                                |

### eFuse read protection (RD_DIS)

The bootloader leaves RD_DIS writable so the NVS key (KEY4) can be burned read-protected
after Secure Boot is on; RD_DIS then MUST be write-protected (`WR_DIS_RD_DIS`). The server
marks a reader secured only after its eFuse report shows that lock.

### eFuse report and profile claims (ATT-1207)

The firmware writes exactly two eFuse fields, both during a "Secure this reader" conversion (see
below): the digest burn (KEY0/KEY1) in the plain app and the `WR_DIS_RD_DIS` lock in the release
secure app. Everything else is read only. Secure builds read the eFuses once per session, right after
`READER_FIRMWARE_INFO`, the reader sends one `efuse.report` control frame inside the TLS session
(`src/api/security/efuse_report.cpp`, `efuse_snapshot.cpp`). It lists, per key block, the purpose
and whether it is used or read-protected, the two public Secure Boot digests (never any key
material), the revoke bits, the flash-encryption counters and mode, the JTAG and download
protections, `RD_DIS` and its write protection, and the eFuse `SECURE_VERSION`. Plain builds send
no report. `READER_FIRMWARE_INFO` adds the build's claims `profile` (`plain`, `secure`,
`secure-lab`), `release` and, on secure builds, `secureVersion`. The server treats all of it as a
claim; only a release secure build whose report passes and whose session uses the paired
certificate counts as secured. The lab reader (`secure-lab`, development-mode flash encryption)
is expected to report _not secured_. `tests/efuse-report` checks the message format on the host.

Lab secure readers use public keys and development-mode flash encryption; see
`lab/secure-boot/README.md`.

### "Secure this reader" conversion (ATT-1208, 2.15.0)

A paired plain reader moves to the release secure profile over the network, keeping its P-256
pairing identity. The server drives every step inside the `attractap-session.v1` session
(`conversion.*` CONTROL frames); the reader only acts on them. Code: `src/api/conversion/`.

Plain builds of a variant with `ATTRACTAP_SECURE_PROFILE_BUILD "true"` compile the conversion
client (`ATTRACTAP_CONVERSION_CLIENT`) and send `capabilities.secureConversion: true` in
`READER_FIRMWARE_INFO`. Once per session, before the eFuse report, every reader sends
`conversion.status` (`none`, `transferring` with bytes/total, `verified`, `burned`; a secure app
after its migration `migrated` with `rdDisLocked`).

| Step | Who                | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | plain app          | `conversion.preflight` → `conversion.preflight-report`: chip and revision, flash size, MAC, partition-table SHA-256, KEY0–5 purpose/used/read/write protection, `SECURE_BOOT_EN`, `SPI_BOOT_CRYPT_CNT`, `DIS_DOWNLOAD_MANUAL_ENCRYPT`, JTAG, free internal heap and largest block, variant, version, profile. Read only; the server judges it.                                                                                                                                                                                                   |
| 2    | plain app          | `conversion.offer` (signed app and bootloader: sizes, SHA-256; both digests; variant; profile marker; secure-version floor). The reader requests 4 KiB chunks with `FIRMWARE_REQUEST_CHUNK` `{offset, length, conversion: "app" \| "bootloader", id}`; the app goes into the inactive OTA slot, the bootloader into the staging region. Then the NVS backup is staged. Resumable after any disconnect or power cut.                                                                                                                              |
| 3    | plain app          | Verify, sent as `conversion.verified`: both signature blocks (RSA-PSS, the key digest equals `digest0`), both SHA-256 values, the variant (`FIRMWARE_VARIANT` and the firmware name in the image), the profile marker, `secure_version` ≥ floor, bootloader ≤ 0x8000, the NVS backup.                                                                                                                                                                                                                                                            |
| 4    | plain app          | `conversion.burn {id, mac, digest0, digest1}`: burned only when the MAC is this reader's, the digests are the verified ones and KEY0/KEY1 are free; KEY0/KEY1 get purposes `SECURE_BOOT_DIGEST0/1` in one eFuse batch. The reader reports what it reads back (`conversion.burned`), or `conversion.burn-refused {reason}`. A repeated command burns nothing and reports again.                                                                                                                                                                   |
| 5, 6 | plain app          | `conversion.write-bootloader`: re-verify against the burned digests, re-stage the NVS backup if settings changed, then "Don't unplug": select the new slot, write the bootloader at 0x0 and read it back (on a mismatch the original bootloader is written back), erase the first sector of the old plain app, report `conversion.bootloader-written`, restart. A failure carries `reason` (`refused`, `recheck-failed`, `write-failed`, `restore-failed`); after `restore-failed` the reader stays on with "Don't unplug" and does not restart. |
| 7    | bootloader         | Secure Boot on, release-mode flash encryption in place (brick window 2; nothing on screen).                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 8    | secure app         | Before anything else (`ConversionMigration::initNvs`, main.cpp), only with Secure Boot and flash encryption on (otherwise NVS and staging stay untouched): erase the plain NVS, init encrypted NVS (KEY4 HMAC key burned read-protected by ESP-IDF), write the staged namespaces, read them back, mark them migrated, erase the staging region (header sector last), then lock RD_DIS (`WR_DIS_RD_DIS`). The P-256 key in the staging region is erased with it. A restart after the marker only finishes the erase (`migration_plan.hpp`).       |
| 10   | secure app, server | `conversion.status` `migrated`, then the eFuse report: the server marks the reader secured.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Prepare boot (step 5).** `esp_ota_set_boot_partition` selects the new app, and after the bootloader
write the first 4 KiB of the old plain app are erased. That app has no valid image header any more:
the secure bootloader cannot boot it (it is unsigned anyway), and first-boot flash encryption skips
an app partition without a valid image, so only the new app is encrypted, which keeps brick window 2
short. To be validated on hardware in T4 (ATT-1209). Plain builds of conversion variants allow writes
to the bootloader region (`sdkconfig.conversion`, `CONFIG_SPI_FLASH_DANGEROUS_WRITE_ALLOWED`);
`sdkconfig.secure` and CMake forbid it in secure builds.

**Staging region.** The last 256 KiB of `spiffs`: flash 0xFA0000..0xFE0000 (spiffs spans
0xC90000..0xFE0000, coredump follows). Nothing in the firmware mounts or uses spiffs, and it is not
flagged `encrypted`, so the secure app reads the region as the plain app wrote it.

| Offset (in region) | Size    | Content                                                                                                 |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------- |
| 0x00000            | 4 KiB   | Header: magic `ATSC`, version, conversion id, both digests, image sizes and SHA-256, app slot, CRC-32   |
| 0x01000            | 4 KiB   | Progress: one bit per done 4 KiB chunk (cleared, never erased), NVS record, verified record             |
| 0x02000            | 32 KiB  | Signed bootloader                                                                                       |
| 0x0A000            | 216 KiB | NVS backup of `readerpair`, `settings`, `cert_mgr` (not `demo_store`), format in `nvs_backup_codec.hpp` |

While a valid header is present, nothing erases NVS: start-up skips the usual erase on
`NO_FREE_PAGES`/`NEW_VERSION_FOUND`, and the bridge's factory reset is gated too. The staging data is
deleted only after the secure app read the migrated entries back (a server `conversion.cancel`
before the burn also wipes it). A wipe erases the header sector last, so a wipe cut short still
counts as pending and is finished later (the server cancels the stale staging again, the secure app
finishes it on its next boot). No log line carries keys, NVS values or staging payloads.

**RD_DIS lock.** Compiled only into release secure images (`ATTRACTAP_RD_DIS_LOCK` in
`conversion_build.hpp`): never into secure-lab, demo, debug (`sdkconfig.debug`), test-hook or
stop-before-burn builds. It runs only while a conversion is pending (the staging header, or the
`conversion` NVS marker after the region is gone), only once KEY4 holds the read-protected HMAC key,
and only once (it checks the lock first). `tests/secure-conversion` proves the lock is compiled out
of every other build flavour.

**Screens.** A routed full-screen layout (`src/display/screens/secureConversion`), never a popup:
transfer progress, "checking", and "Don't unplug" from the burn until the restart. NFC is suspended
while it shows; a conversion that stops before the burn restarts the reader to give NFC back.
The flash encryption (step 7, in the bootloader) and step 8 (at the top of `app_main`, before
the settings and the display exist) cannot show anything; the last screen before them is the "Don't
unplug" of the bootloader write, with the hint that restart and encryption take a few minutes.

**Stop-before-burn (lab/HIL only).** `-DATTRACTAP_CONVERSION_STOP_BEFORE_BURN=ON` needs
`ATTRACTAP_TEST_HOOKS=ON`, and every test-hooks build has it on: the reader runs steps 1–3 and
refuses every `conversion.burn` with reason `stop-before-burn` (the server records the conversion as
failed and the reader stays plain), and the burn code itself is compiled out. `apps/attractap-lab/hil/run.sh`
builds plain lab images with it; `build_firmwares.py` forces it off and `tools/check_release_build.py`
fails a release image compiled with it.

## Building

Prerequisites: [ESP-IDF v6.0.2](https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/get-started/index.html) installed for the `esp32s3`, `esp32`, `esp32p4` and `esp32c5` targets (the BLE bridge is a classic ESP32; the last two are the Touch P4's). Install the project-local toolchain at `.tools/esp-idf` with `pnpm nx run attractap-firmware:setup-toolchain`, or use `INSTALL_ESP_IDF=true ./scripts/setup-dev-dependencies.sh --workspace-only` during bootstrap. Local setup and CI share `tools/setup-esp-idf.sh` and the pin in `esp-idf-version.txt`; setup repairs partial installs and verifies `idf.py` can run. No extra Python packages are needed — `esptool` is picked up from your `PATH` or from ESP-IDF's own Python environment, and `cmake`/`ninja` are installed into the IDF tool set automatically if your system lacks them.

NixOS note: Espressif's prebuilt binaries (xtensa toolchain, cmake, ninja) are dynamically linked against FHS paths, so they need `programs.nix-ld.enable = true;` (or an FHS environment like `steam-run`) to execute.

Build the five active variants: `attractap-touch`, `attractap-touch-v2`, `attractap-touch-demo`, `attractap-touch-v2-demo` and `attractap-bridge-gl-s10` (also what CI and `pnpm nx run attractap-firmware:build` run). Other variants remain available for manual builds; uncomment them in `build_firmwares.py` to ship them again:

```bash
python3 build_firmwares.py
```

This generates the CA-certificate headers (`src/certs/`), builds each variant
into `build/<variant>/`, and writes `firmware_output/` containing per variant:

- `<name>_<variant>.bin` — merged image for the web serial flasher (flash at offset `0x0`)
- `<name>_<variant>_ota.bin` — app-only image for OTA updates via the server
- `<name>_<variant>.elf` — unstripped ELF for server-side coredump symbolication
- `firmwares.json` — manifest consumed by the Attraccess API/frontend

Build the lab-only parking images (no manifest, not part of a release) into
`firmware_output_lab/<name>.bin`, one merged image per hardware family.
Variants that set `ATTRACTAP_SECURE_LAB "true"` are signed with the public lab
key instead and written as `firmware_output_lab/<name>.hex` (Intel HEX, for
`esptool write-flash --encrypt` on a lab secure reader):

```bash
python3 build_firmwares.py --lab  # or: pnpm nx run attractap-firmware:build-lab
```

`--variant NAME` restricts either mode to the given variants.

Build a single variant during development:

```bash
idf.py -B build/attractap-touch -DATTRACTAP_VARIANT=attractap-touch build
idf.py -B build/attractap-touch flash monitor
```

Debug build (replaces the old `attractap-touch-debug` PlatformIO env):

```bash
idf.py -B build/dbg -DATTRACTAP_VARIANT=attractap-touch \
       -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.debug" build
```

The debug overlay also turns on the FreeRTOS run-time stats (the same options as
`sdkconfig.lab-stats`), which add the `debug.stats` serial topic (see "Task stats").

LVGL perf monitor (development builds only): `-DATTRACTAP_LV_PERF_MONITOR=ON` on a display variant
such as `attractap-touch-v2` turns on LVGL's sysmon perf monitor in log mode. FPS, render and flush
time go to the serial log, not to the panel. Other variants fail the configure step. The option is
`OFF` by default, `build_firmwares.py` passes `OFF`, such an image does not claim `release: true`,
and `tools/check_release_build.py` fails a release image compiled with it.

Note: `tools/build_individual_ca_certs.py` needs network access on the first
run (it downloads Mozilla's CA bundle, cached for 7 days). Run it once before
`idf.py` when building without `build_firmwares.py`.

### Internal RAM and PSRAM

Internal RAM is the scarce resource; PSRAM has megabytes to spare. `sdkconfig.defaults` sets:

- `CONFIG_SPIRAM_XIP_FROM_PSRAM`: code and read-only data run from PSRAM, so NVS and OTA flash
  writes no longer disable the cache.
- `CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL=1024`: plain `malloc()` tries internal RAM first only for
  blocks up to 1 KB; larger ones (JSON documents, message buffers, lwIP packet buffers, the Wi-Fi
  driver's non-DMA blocks) go to PSRAM first. Memory that must be internal (DMA buffers, task
  stacks, FreeRTOS objects, mbedTLS on the secure profile) is requested with `MALLOC_CAP_INTERNAL`
  or `MALLOC_CAP_DMA`.

Task stacks in PSRAM (`createPsramTask()` in `src/psram_task.hpp`, or
`xTaskCreatePinnedToCoreWithCaps` directly): `ws_conn`, `ws_tx`, `NetworkTask`, `rl_tls`,
`ble_proxy` and `nimble_host`. `ws_conn` and `NetworkTask` read and write NVS, which is
only safe with XIP from PSRAM (the sources refuse to build without it). A task on a PSRAM stack
must never map flash (`esp_partition_mmap`, OTA image verification, reads of an encrypted
partition such as `otadata` on the secure profile): ESP-IDF asserts that the stack is in internal
RAM while the cache is frozen for the mapping. The main task, `LvglTask`, `LedTask`, `Beeper` and
the `esp_websocket_client` task (`websocket_task`, 16 KB, created by the component with plain
`xTaskCreate`; no released component version can put it in PSRAM) keep internal stacks.

`CONFIG_SPIRAM_TRY_ALLOCATE_WIFI_LWIP` stays off: an HIL A/B run on a Touch V2 (ATT-1276) showed
no internal RAM gain with it (1 KB lower minimum free) and about 60 KB less free PSRAM, because
`ALWAYSINTERNAL=1024` already sends the larger blocks to PSRAM.

The heap log (every 30 s, INFO) shows both kinds: `Heap internal: free= largest= min=` and
`Heap PSRAM: free= largest=`.

## Display Theme

All display variants use the web frontend's dark palette: deep blue-green
backgrounds (`#162124`), raised surfaces (`#1E2C2F`), water-blue accents
(`#82C4CE`), light text, small corners and restrained borders. Shared styles live
in `src/display/theme.hpp` and `theme.cpp`, including pressed, disabled, focused
and keyboard states. Green, amber and red retain their status/safety meanings.
This is the firmware's fixed dark theme; the web application's saved dark-mode
preference does not configure a reader. Lite's LED status colors are unchanged.

The logos preserve the approved full-color mascot, with light vector lettering
for dark backgrounds. From the repository root,
run `node scripts/brand/generate-brand-assets.mjs` to regenerate the 133 x 40 and
400 x 120 `*.rgb565a8` assets alongside the web artwork, or add `--check` to
verify them without writing files. They contain a little-endian RGB565 color
plane followed by an A8 alpha plane. ESP-IDF embeds these binary assets only
for display variants; the small image-descriptor headers are handwritten.
The lockscreen, resource list and no-resources screens use a bottom-left square
crop of `apps/frontend/public/login-wallpaper-RAL5020.png`, preserving the raccoon
and the rings. The same brand generator produces a 480 x 480 PNG preview at
`apps/frontend/public/login-wallpaper-RAL5020-480.png` and the firmware asset.
`lockscreen.rgb565` is a 460,800-byte little-endian RGB565
asset shared by those screens, embedded once with four-byte alignment through
`logos.S.in`. No generated C++ pixel arrays are needed.

The default picture of a resource without an uploaded one (list thumbnail 72 x 72 and the
round "usage started" badge 136 x 136) is the Attraccess logo mark on a neutral square. The web app
shows the same composition as `apps/frontend/public/resource-no-picture.png`. Run
`node scripts/generate-default-resource-picture.mjs` to rewrite the PNG and the two opaque RGB565
files `resource_default_72.rgb565` (10,368 bytes) and `resource_default_136.rgb565` (36,992 bytes)
in `src/display/images/` from `apps/frontend/public/logo.png`; with `--check` it only verifies
that the committed files are current. They are embedded through `logos.S.in` like the lockscreen.
`generate-brand-assets.mjs` renders them from the logo it makes as well, so a new logo regenerates them
and `check-brand-assets` fails while they are stale.

## Host Tests

From the repository root, run `pnpm nx run attractap-firmware:test`. It runs
the "Secure this reader" conversion tests (`tests/secure-conversion`: staging format, NVS backup codec,
conversion messages, burn decision incl. stop-before-burn, signature check against espsecure's output,
and the RD_DIS lock build matrix), SupervisionFlow logic tests, the UTF-8-safe text copy used for server-supplied names (`tests/text`:
display names are cut to 79 bytes in whole characters) and the
[real LVGL host-rendering harness](tests/display-theme/README.md).
The latter checks theme states, both logo assets, selected production screens
and deterministic 480 x 480 rendering. The dedicated firmware CI runs both.

Host renders are not photographs or tests of a physical panel. Confirm actual
device colors, touch/keyboard interactions and heap headroom on the target
hardware before deployment.

## Flashing

- **Web flasher (initial install):** the Attraccess frontend flashes the merged
  `.bin` over Web Serial (Chrome/Edge). The device console runs on the ESP32-S3
  USB-Serial-JTAG port.
- **CLI:** `python -m esptool --chip esp32s3 write_flash 0x0 firmware_output/<name>_<variant>.bin`
  (`--chip esp32` for `attractap_bridge_gl_s10.bin`, with GPIO0 held at power-up)
- **OTA:** upload `firmware_output` via the Attraccess server; updates stream to
  the readers over the websocket.

## Latin-1 Font Smoke Test

CMake generates uncompressed Montserrat fonts in each build directory for sizes
10, 14, 16, 18, 20, 24, 26, 28, 32, and 36. The original configured sizes remain
unchanged. The wall clock adds digit-only fonts at 56 and 88 px. Firmware,
desktop, and host rendering tests share
`tools/latin1_fonts.cmake`. Builds require Node.js/npm (`npx`) and curl; the first
build downloads the pinned LVGL 9.3.0 font source (SHA-256 verified) and
`lv_font_conv@1.5.3`. Subsequent builds reuse their generated files. Do not commit
the generated C files. For standalone generation, run
`tools/generate_latin1_fonts.sh` (outputs to the ignored `.cache/latin1-fonts/`).

On a touch device, verify `ÄÖÜ äöü ß | München, Größe, für` in resource names and
descriptions, form labels/descriptions/placeholders, select options, text editors
and value previews, project names, popup messages, introducer lists, health
reasons, and flow-button labels. Also verify a signed-in username at 10px and an
enrollment, reset, or supervision username at 36px. Check card statuses at 32px,
supervision statuses and reset titles at 28px, empty-resource messages at 26px,
and the PIN title at 32px. Compare ASCII text, hierarchy, wrapping, and clipping
with the previous firmware. Confirm no missing-glyph boxes, preserved multiline
layout, and that selecting an option such as `Size™` still submits its original
value while displaying `SizeTM`. Host rendering checks do not replace this
on-device smoke test.

## Serial provisioning console

The firmware speaks a line protocol on the USB console (UART0 on the BLE bridge; 115200 8N1):
`CMND <topic> <json>` in, `RESP <topic> <json>` out — used by the frontend's
hardware setup flow. Log lines have the format `[Module] LEVEL: message`.

### Test hooks (lab builds only)

Hardware-in-the-loop tests can drive the touchscreen and capture what it
shows over the same console. These topics exist only in firmware built with
`-DATTRACTAP_TEST_HOOKS=ON` (display variants; configuring a headless variant
with it fails). Release builds never contain them: the option defaults to
`OFF` and `build_firmwares.py` passes `-DATTRACTAP_TEST_HOOKS=OFF`. Like all
topics except `auth.*` and the lab-only `debug.*` topics, each command needs
the serial PIN in `authCode`.

`-DATTRACTAP_BEEPER_DEFAULT=OFF` turns the beeper off on readers without a
saved beeper setting (new or erased readers). The setting itself still works;
the default is `ON` and release builds pass `ON`. Lab images use both:

```bash
python3 tools/build_individual_ca_certs.py
idf.py -B build/tv2-hooks -DSDKCONFIG=$PWD/build/tv2-hooks/sdkconfig \
       -DATTRACTAP_VARIANT=attractap-touch-v2 -DATTRACTAP_LOG_LEVEL=DEBUG \
       -DATTRACTAP_TEST_HOOKS=ON -DATTRACTAP_BEEPER_DEFAULT=OFF build
(cd build/tv2-hooks && esptool --chip esp32s3 merge-bin -o tv2-hooks-merged.bin @flash_args)
```

Injected touches go through the real LVGL touch input device: while a gesture
runs it replaces the GT911 panel, so clicks, long presses, scrolling, the
maintenance drawer and touch timeouts behave as with a finger. Touch commands
reply after LVGL has processed the whole gesture. Coordinates are display
pixels (480 x 480, origin top left as shown on screen).

| Topic                     | Payload (besides `authCode`)                                                                          | Reply                                                                                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui.widgets.get`          | —                                                                                                     | `{"screen","width","height","widgets":[...],"pluginScreen"}`                                                                                 |
| `ui.widgets.tap`          | `text`, optional `match` (`exact`/`contains`), `index` (default 0), `holdMs` (default 60)             | `{"success":true,"widget":{...}}`                                                                                                            |
| `ui.touch.tap`            | `x`, `y`, optional `holdMs` (1-60000, default 60)                                                     | `{"success":true}`                                                                                                                           |
| `ui.touch.press`          | `x`, `y`, optional `holdMs`; without it the finger stays down until `ui.touch.release` (at most 60 s) | `{"success":true}` once pressed or, with `holdMs`, released                                                                                  |
| `ui.touch.release`        | —                                                                                                     | `{"success":true}`                                                                                                                           |
| `ui.touch.swipe`          | `x1`, `y1`, `x2`, `y2`, optional `durationMs` (1-10000, default 300)                                  | `{"success":true}`                                                                                                                           |
| `ui.screenshot.get`       | —                                                                                                     | header, data lines and end line (below)                                                                                                      |
| `system.heap.get`         | —                                                                                                     | `{"internalFree","internalLargest","internalMinFree","windowMinFree","windowMinLargest","psramFree","lvglFree","lvglLargest","lvglMaxUsed"}` |
| `system.heap.reset`       | —                                                                                                     | same as `system.heap.get`, then restarts the `window*` high-water marks                                                                      |
| `ui.touch.controller.get` | — (GT911 displays only)                                                                               | `{"reads","failures"}`: GT911 register reads since boot                                                                                      |

`system.heap.*` report the internal (8-bit capable) heap in bytes, the free PSRAM
(`psramFree`), and LVGL's own memory pool: free bytes, the largest free block and
the most ever used (`lvglFree`, `lvglLargest`, `lvglMaxUsed`).
`internalMinFree` is ESP-IDF's lowest free size since boot. ESP-IDF keeps no
minimum for the largest free block, so a 50 ms sampler task (started by the
first `system.heap.*` command) tracks `windowMinFree` and `windowMinLargest`
since the last `system.heap.reset`; the HIL RAM tests reset the window, run a
workload and compare the window minima with their floors
(`apps/attractap-lab/hil/heap_floors.py`). `ui.touch.controller.get` counts the
GT911 register reads that succeeded and failed: LVGL polls the controller
continuously, so `reads` grows while it answers.

`-DATTRACTAP_VERSION_OVERRIDE=<string>` replaces `version.txt` in a lab build:
the HIL update test builds its second image with it. Release builds never set it.

`ui.widgets.get` lists the visible touchable widgets front to back, in the
order LVGL hit-tests them: system layer, top layer (popups, dialogs), then the
active screen, later children first. `screen` is the router's current screen
name (`Display::transitionToScreen`). A widget is a clickable object that is a
button, switch, checkbox, slider, dropdown, textarea, roller or arc, or has an
event handler; each key of a keyboard or button matrix is its own entry with
type `key` and its `key` index. Example entry:

```json
{
  "type": "lv_button",
  "text": "End session",
  "texts": ["End", "session"],
  "x": 40,
  "y": 380,
  "w": 400,
  "h": 60,
  "cx": 239,
  "cy": 409,
  "hittable": true,
  "disabled": false,
  "checked": false
}
```

`texts` holds the visible label texts inside the widget (labels of nested
touchable widgets belong to those), whitespace collapsed; `text` joins them
with spaces. `x`/`y`/`w`/`h` is the whole widget, `cx`/`cy` the center of its
part not clipped by scrolling parents or the screen edge. `hittable` is true
when a touch at `cx`/`cy` reaches the widget, false when something such as a
popup covers it. `ui.widgets.tap` taps `cx`/`cy` of the `index`-th hittable
widget whose text matches: `exact` (default) means one label text or the joined
text equals `text`, also after removing LVGL symbol icons (Unicode private-use
glyphs, so `Reboot` matches `"\uf011 Reboot"`; icon-only keys such as backspace
`"\uf55a"` match their glyph); `contains` searches the joined text.

While a plugin screen shows, `pluginScreen` names it: `{"screenId","revision","owner","title","waiting"}`, where
`waiting` is true until the answer to a tap arrives. `calendar` and `timeline` give the area (`x`, `y`, `w`, `h`) of
these two, whose days and minutes are no widgets; tap them with `ui.touch.tap`. Signed-in users' plugin buttons on the
resource page are ordinary widgets.

```text
CMND ui.widgets.tap {"authCode":"4711","text":"Start"}
RESP ui.widgets.tap {"success":true,"widget":{"type":"lv_button","text":"Start",...}}
CMND ui.touch.swipe {"authCode":"4711","x1":240,"y1":400,"x2":240,"y2":100}
RESP ui.touch.swipe {"success":true}
```

`ui.screenshot.get` renders pending changes, then sends the panel's
framebuffer: little-endian RGB565 pixels, row by row, compressed with
PackBits over pixels (control byte `c < 128`: `c + 1` literal pixels follow;
`c >= 128`: one pixel follows, repeated `c - 126` times):

```text
RESP ui.screenshot.get {"width":480,"height":480,"format":"rgb565-rle","size":30117,"crc32":2860241123,"chunks":40}
RESP ui.screenshot.data {"seq":0,"data":"<base64 of up to 768 bytes>"}
...
RESP ui.screenshot.end {"chunks":40,"crc32":2860241123}
```

`crc32` (zlib) covers the concatenated decoded chunks of `size` bytes. Log
lines of other tasks may appear between the lines; drop the capture and retry
if a sequence number is missing or the checksum differs.
`apps/attractap-lab/src/attractap_lab/reader_screen.py` does that and writes
PNG files.

Errors: `INVALID_PAYLOAD` (missing or out-of-range value), `WIDGET_NOT_FOUND`,
`TOUCH_BUSY` (an open-ended press is still held), `NOT_PRESSED`,
`TOUCH_TIMEOUT`, `SCREENSHOT_UNAVAILABLE`, `OUT_OF_MEMORY`, plus the PIN errors.
The lookup reads LVGL objects only: text drawn without a label (images, canvas
content, button-matrix keys without text) cannot be matched, and keys are
reported without separate hit-testing of overlapping keys.

### Task stats (debug and lab builds only)

`CMND debug.stats` (no PIN, like `debug.crash`) logs one row per FreeRTOS task at INFO, between
`=== FreeRTOS run-time stats (...) ===` and `=== End run-time stats ===`:

```
[TaskStats] INFO: Task               Runtime us    CPU  StackHWM  Core
[TaskStats] INFO: IDLE1             12345678901  48.3%      1234  1
```

- Runtime: microseconds the task ran since boot (64-bit counters, so they do not wrap). A short
  sample needs two calls.
- CPU: share of both cores, cut to one decimal. All rows, including `IDLE0` and `IDLE1`, add up to
  about 97-100 %: interrupt time and the slices still running are not counted.
- StackHWM: free stack bytes at the lowest point. Core: `0`, `1` or `any` (unpinned).

The rows go out 20 ms apart, because the console's 1 KB TX buffer drops lines of a burst, so a call
takes about half a second. The reply `RESP debug.stats {"success":true}` comes after the end line;
`{"error":"STATS_UNAVAILABLE"}` means the snapshot could not be taken (the log says why). Taking
the snapshot briefly masks interrupts on the calling core, which can disturb one display frame: do
not call it during timing or display measurements.

The topic exists where `CONFIG_FREERTOS_GENERATE_RUN_TIME_STATS` is on: builds with
`sdkconfig.debug`, and every build with `-DATTRACTAP_TEST_HOOKS=ON` (CMake layers
`sdkconfig.lab-stats` after the defaults, also with `ATTRACTAP_SECURE_LAB`, never for a release
secure profile). sdkconfig defaults only reach a new `sdkconfig`: delete the build directory after
switching the test hooks on or off, and once for a directory created before firmware 2.11.1 (such
as an old `build/hil-*` of `apps/attractap-lab/hil/run.sh`). Other builds answer `UNKNOWN_TOPIC`
after the PIN check, like any unknown topic (`PIN_NOT_SET` on a reader without a PIN).
`tools/check_release_build.py` fails a release build whose sdkconfig enables the stats or whose
image contains the `debug.stats` topic. The stats cost a little CPU and RAM, so lab and debug
images differ slightly from release.

## Crash reports and coredump upload (ATT-474, ATT-1144)

After a panic, watchdog or lockup reset (and after a long-running reader was
power-cycled while hung), the next boot stores a pending crash record in NVS
(`bootdiag/pending`, version 2). It holds the last heap snapshot, the reset
reason, the firmware version that crashed and, when this crash wrote the
coredump in the `coredump` partition (128 KiB), the dump's size and zlib CRC-32.
A dump is attached only to the crash that wrote it: a dump an earlier record
already claimed (`bootdiag/cdclaimed`) or that is finished (`bootdiag/cddone`)
stays out of it. Version 1 and older records follow the same rule when they are
read. A later reset without a dump of its own (a silent hang, or a crash whose
dump write failed) does not replace a record that owns the dump in flash and
has not reported its metadata yet; that reset is only logged. Once the report
exists on the server, the new reset replaces the record and the dump follows as
an orphan, which the server matches to the report awaiting it by size and CRC.

After each sign-in the reader uploads the record, then its dump, from the API
loop with one message in flight. Each 4 KiB chunk is read from flash in 512-byte
pieces (the RGB panel shares the flash bus), so the upload's own buffers take
about 10 KiB whatever the dump size. A chunk goes out only while internal RAM has
room for the chunk, three copies of its ~5.6 KB message (sending on the secure
session copies it about 2.4 times) and 24 KiB headroom, about 44 KiB in all,
with a large enough internal block; otherwise the upload waits, as it does
while an OTA update runs.

| Direction       | Event                      | Payload                                                                                                                                |
| --------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Reader → server | `READER_CRASH_REPORT`      | crash metadata, `firmwareVersion` (null if unknown), `coredumpSize`, `coredumpCrc32`                                                   |
| Server → reader | `READER_CRASH_REPORT`      | `received`, `id`, `coredumpUpload: {reportId, chunkSize}` or `coredumpRejected` (`COREDUMP_TOO_LARGE`, `INVALID_COREDUMP`); or `error` |
| Reader → server | `READER_COREDUMP_BEGIN`    | `reportId`, `size`, `crc32`; also after a reconnect or reboot, for the same report                                                     |
| Server → reader | `READER_COREDUMP_BEGIN`    | `reportId`, `chunkSize`, `nextOffset`, or `coredumpStored: true` when an earlier upload was stored, or `error`                         |
| Reader → server | `READER_COREDUMP_CHUNK`    | `reportId`, `offset`, `data` (base64 of at most `chunkSize` bytes)                                                                     |
| Server → reader | `READER_COREDUMP_CHUNK`    | `reportId`, `nextOffset`, or `error` (`COREDUMP_OUT_OF_ORDER` comes with `expectedOffset` to resync)                                   |
| Reader → server | `READER_COREDUMP_COMPLETE` | `reportId`, `totalSize`, `crc32`                                                                                                       |
| Server → reader | `READER_COREDUMP_COMPLETE` | `reportId`, `coredumpStored: true` once the verified dump is stored and symbolicated, or `error`                                       |

The `READER_COREDUMP_*` replies are not acknowledged; the reader retries a
step after 20 s without a reply (120 s for the completion). The record and the
dump stay until the server confirms `coredumpStored`; only then is the dump
erased and the record cleared. A record without a dump is cleared after the
metadata acknowledgement. A disconnect, low heap or a reboot only delays the
upload: it restarts for the same `reportId` after the next sign-in. A failed
attempt is retried after 10 s; after three failures in a row the reader pauses
for 5 minutes and then starts over. A chunk reply that makes no progress (an
acknowledgement that does not move past the chunk, or `COREDUMP_OUT_OF_ORDER`
asking for the chunk just sent) counts as a failure. A metadata reply that
neither offers an upload nor sets `coredumpRejected` counts as a failure too;
only `coredumpRejected` gives the dump up. When the metadata acknowledgement is
lost, the reader sends the metadata again and the server answers with the
report that still awaits the same dump.

A valid dump in flash that no pending record owns (for example one left by
firmware before ATT-1144 after a metadata-only acknowledgement) is uploaded as
a report of its own, with reset reason `UNKNOWN`, no firmware version and
`rebootReason: COREDUMP_ORPHAN`; symbolication reads the build id from the
dump. A dump the server refuses for good is kept in flash for a USB readout
but never offered again (`bootdiag/cddone`); its report shows the dump as
rejected. A metadata `error` reply and a temporary server error on
`READER_COREDUMP_BEGIN` (`CRASH_REPORT_STORE_FAILED`) count as failed attempts:
the record stays and is retried. Firmware before ATT-1144 sent the
dump inline as `coredumpBase64` (32 KiB at most); the server still accepts it.
The secure profile has no coredumps and uploads the record only.

### Crash trigger (lab builds only)

Firmware built with `-DATTRACTAP_CRASH_TRIGGER=ON` accepts
`CMND debug.crash {"stackBytes":<n>}` on the serial console (no PIN): it fills
`n` bytes (at most 64 KiB) of task stacks (16 KiB per task, less when internal RAM has no
block that large) and panics in one of those tasks, so the
coredump grows by about that much. Without `stackBytes` it panics right away. The option is
`OFF` by default, the secure profile refuses it, `build_firmwares.py` passes
`-DATTRACTAP_CRASH_TRIGGER=OFF`, and `tools/check_release_build.py` fails a
release build whose sources were compiled with a lab-only define or whose app
image contains the `debug.crash` topic.

### Device-lab TLS CA (lab builds only)

`-DATTRACTAP_LAB_CA=<ca.pem>` embeds a device-lab CA certificate and puts it
first in the certificate manager's list, so a lab reader validates the lab
API's wss:// certificate (the HIL suite's `HIL_WSS=1` mode, see
`apps/attractap-lab/README.md`). It needs `-DATTRACTAP_TEST_HOOKS=ON` and is
refused for a release secure profile. `build_firmwares.py` passes
`-DATTRACTAP_LAB_CA=`, and `tools/check_release_build.py` fails a release build
compiled with `ATTRACTAP_LAB_CA=1` or whose app image contains the
"Attractap Device Lab CA" list entry.

## Attractap Lite LED Animations

The Attractap Lite variant uses a WS2812 LED ring for status feedback. For a user-facing guide to LED states and triggers, see the [Attractap Lite LED Guide](../../../docs/user/resources/iots/attractap-lite-led-guide.md) in the docs.

### LED States (for developers)

| State                         | Color        | Circular Animation                              | When used                   |
| ----------------------------- | ------------ | ----------------------------------------------- | --------------------------- |
| `LED_STATE_CONFIG_REQUIRED`   | Red / Orange | 3 dots alternating red ↔ orange every 12 phases | Device needs configuration  |
| `LED_STATE_INIT`              | Blue         | 8-LED fading tail moving around ring            | Booting / connecting        |
| `LED_STATE_WAIT_FOR_CARD`     | Green        | 6 segments breathing in/out of phase            | Ready for card tap          |
| `LED_STATE_AUTHENTICATE_CARD` | Cyan         | 6-LED fading tail at double speed               | Card being read             |
| `LED_STATE_NO_RESOURCES`      | Orange       | Full-ring on/off flash every 10 phases          | No resources assigned       |
| `LED_STATE_FIRMWARE_UPDATE`   | Blue / White | Static alternating blue/white pixels            | Firmware update in progress |

### LED Triggers

| Trigger             | Color        | When used                                                        |
| ------------------- | ------------ | ---------------------------------------------------------------- |
| `triggerSuccess()`  | Green        | Auth succeeded; pairing accepted                                 |
| `triggerError()`    | Red flash    | Auth failed; pairing failed; secure session failed (per attempt) |
| `triggerIndicate()` | Yellow flash | Card held too long                                               |
