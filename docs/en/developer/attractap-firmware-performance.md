# Attractap Firmware Performance

<!-- llms-description: How the Attractap reader firmware uses CPU, memory, display and network, why it is set up that way, its known limits, and how to measure a change. -->

A reader has to do three things at once: react to a finger on the display, notice a card, and stay connected to the server. This page is for people who change the firmware. It shows how the work is spread over the chip, which settings matter and why, and how to measure a change.

```mermaid
flowchart TD
  accTitle: How the reader spreads its work
  L[Main loop<br>cards, serial console,<br>server messages] -->|screen updates| U[LvglTask<br>draws the screen,<br>reads touch]
  L -->|messages to send| T[ws_tx<br>sends to the server]
  L -->|connect again| C[ws_conn<br>connects, reconnects]
  L -->|sound| B[Beeper worker]
  T --> S[Attraccess server]
  C --> S
```

Paths on this page are relative to `apps/attractap/firmware`. Timings are derived from the code and its settings, so measure on a reader before you rely on them.

## Rules to follow

- Never wait inside the main loop. A blocked loop delays cards, the console and the connection.
- Hold `lv_lock` (LVGL's global lock) only for short screen updates, never for card or network work.
- Put large buffers in PSRAM. Internal RAM is scarce, and TLS and DMA need it.
- Use the I2C bus from one place at a time. The card chip, the touch controller and the IO expander share it.

## Settings in effect

These values belong to the readers with a display (ESP32-S3).

### Chip and memory

| Area         | Value                                                                                                                                                                                                                                          | Where                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| ESP-IDF      | v6.0.2                                                                                                                                                                                                                                         | `esp-idf-version.txt`                                             |
| SoC / CPU    | ESP32-S3, 240 MHz                                                                                                                                                                                                                              | `sdkconfig.defaults`                                              |
| Flash        | 16 MB, QIO, 80 MHz; two OTA app partitions of 6.25 MB each                                                                                                                                                                                     | `sdkconfig.defaults`, `partitions.csv`                            |
| PSRAM        | Octal, 80 MHz. `malloc()` tries internal RAM first only for requests up to 1 KB (`CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL`). Code and read-only data run from PSRAM (`CONFIG_SPIRAM_XIP_FROM_PSRAM`), so the cache stays on while flash is written | `sdkconfig.defaults`                                              |
| FreeRTOS     | 1 kHz tick. Main task: 18 KB stack, core 1. `LvglTask`: priority 4, core 1, 12 KB. WebSocket client task: priority 3. `ws_tx`: priority 3. `ws_conn` (connect and reconnect): priority 2. Beeper worker: priority 1                            | `sdkconfig.defaults`, `src/display/display.cpp`, `src/websocket/` |
| Optimization | `-O2` (`CONFIG_COMPILER_OPTIMIZATION_PERF`) for all production builds. No LTO option is set. No `IRAM_ATTR` in `src/`                                                                                                                          | `sdkconfig.defaults`                                              |

### Display

| Area             | Value                                                                                                                                                                                                                                     | Where                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Panel            | 480×480 RGB565, 12 MHz pixel clock (about 42 Hz, computed from the panel timings), one PSRAM framebuffer plus two 16-row bounce buffers in internal DMA RAM (about 30 KB)                                                                 | `src/display/driver/gt911/rgb_gt911_driver.cpp`                                                           |
| LVGL             | 9.3.0, software rendering with two draw units (`LV_DRAW_SW_DRAW_UNIT_CNT`, LVGL's own draw threads), partial mode, two 480×240 draw buffers in PSRAM (fallback: one 480×20 buffer). Flush is a synchronous CPU copy into the framebuffer  | `main/idf_component.yml`, `include/lv_conf.h`, `src/display/display.cpp`, `src/display/display_input.cpp` |
| LVGL memory pool | 128 KB, LVGL's built-in allocator (`LV_STDLIB_BUILTIN`)                                                                                                                                                                                   | `include/lv_conf.h`                                                                                       |
| Refresh / touch  | Refresh every 24 ms (`LV_DEF_REFR_PERIOD`); touch is sampled every 10 ms; a GT911 poll without a fresh sample keeps the last touch state for up to 300 ms (`TOUCH_STALE_HOLD_MS`)                                                         | `include/lv_conf.h`, `src/display/display.cpp`, `src/display/driver/gt911/rgb_gt911_driver.hpp`           |
| Screens          | `lockscreen` and `initscreen` stay loaded. Every other screen is unloaded when left, except a screen parked under a transient screen (status, confirm, forms), which stays loaded until the user returns. Screen changes use no animation | `src/display/screens/IScreen.hpp`, `src/display/display_router.cpp`, `src/display/display.hpp`            |
| Images           | Raw `.rgb565` / `.rgb565a8` files linked once into read-only data through `logos.S.in`. The C++ headers are about 0.5 KB each. The lockscreen is a 450 KB opaque RGB565 image; the two logos keep an alpha plane                          | `src/display/images/`, `main/CMakeLists.txt`                                                              |

### Cards and I2C

| Area            | Value                                                                                                                                                                                                                                                                                                                             | Where                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| I2C             | One shared bus for PN532, GT911 and the IO expander, 400 kHz, 50 ms transfer timeout                                                                                                                                                                                                                                              | `src/utils.hpp`                                                       |
| NFC polling     | On the main loop. Detection poll timeout 30 ms (`NFC::detectionPollTimeoutMs`, applied to each of the two readiness waits of one poll, so a poll can hold the bus for up to about 60 ms), PN532 `waitready` in 2 ms steps, held card probed every 250 ms (`NFC::presenceCheckIntervalMs`) with one plain, unauthenticated command | `src/rfid/rfid.hpp`, `src/rfid/rfid.cpp`, `src/rfid/pn532/driver.cpp` |
| Card operations | Done on the server through the card relay. The reader holds no card keys and does no NTAG424 authentication itself                                                                                                                                                                                                                | `src/application/card_relay.hpp`                                      |

### Network

| Area      | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Where                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Wi-Fi     | Modem sleep off (`WIFI_PS_NONE`)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `src/network/wifi/wifi.cpp`                                                                                   |
| WebSocket | Client buffer 4096 bytes, `network_timeout_ms` 10 s, TCP keepalive 5 s / 5 s / 3. Pauses 1.5 s between attempts while it works through the certificate list; after a failed sweep or plain connect the back-off doubles (20 s, 40 s), capped at 60 s. `ConnectWatchdog` renews the Wi-Fi association after 30 s without a server connection and reboots after 90 s, both only while nothing answers; a second reboot in the same outage waits for an hour of uptime                     | `src/websocket/connection.cpp`, `src/websocket/websocket.hpp`, `src/websocket/connect_watchdog.hpp`           |
| mbedTLS   | Record buffers 16384 in / 4096 out (8192 / 2048 on the ESP32 bridge). Standard builds allocate all mbedTLS memory in PSRAM (`CONFIG_MBEDTLS_EXTERNAL_MEM_ALLOC`). The secure profile's allocator keeps only the record buffers in PSRAM and puts keys, contexts and handshake state in internal RAM. TLS 1.3 is enabled in mbedTLS; the paired-reader session is pinned to it and runs on its own PSRAM-stack task, while the outer `wss://` link negotiates 1.2 or 1.3 with the server | `sdkconfig.defaults`, `sdkconfig.secure`, `src/api/security/tls_memory.c`, `src/api/security/session_tls.cpp` |

Two things cost memory only while they are in use or only on some readers:

- Paired readers run a second, inner TLS 1.3 session inside the WebSocket. Its worker and buffers are in PSRAM.
- The BLE proxy starts NimBLE on demand and releases it after 30 s without Bluetooth work. While it runs it takes about 24 KB of internal RAM.

### BLE Bridge

The [BLE Bridge](attractap/ble-bridge.md) runs on a plain ESP32 and uses `sdkconfig.defaults.esp32` instead:

| Area                  | Value                                                   |
| --------------------- | ------------------------------------------------------- |
| Memory                | No PSRAM                                                |
| Flash                 | 4 MB, DIO, 40 MHz, partitions from `partitions-4mb.csv` |
| Main task stack       | 13 KB                                                   |
| mbedTLS output buffer | 2048 bytes                                              |

## Design decisions

Comments in the firmware refer to these IDs.

| ID   | Decision                                                                    | Reason                                                                                                                                     | Where                                            |
| ---- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Q1   | Wi-Fi modem sleep is off                                                    | The radio answers at once instead of after its next wake-up                                                                                | `src/network/wifi/wifi.cpp`                      |
| Q2   | `network_timeout_ms` is 10 s, stated explicitly                             | Same as the default of esp_websocket_client. What limits a long offline phase is `ConnectWatchdog`                                         | `src/websocket/connection.cpp`                   |
| Q3   | `ws_tx` runs below the render task                                          | Sending must not make the display stutter                                                                                                  | `src/websocket/websocket.hpp`                    |
| Q4   | Short card poll: 30 ms, in 2 ms steps                                       | The main loop gets back to other work sooner                                                                                               | `src/rfid/rfid.hpp`, `src/rfid/pn532/driver.cpp` |
| Q5   | The screen refreshes every 24 ms, touch is read every 10 ms                 | Less drawing work, while a tap is still noticed quickly                                                                                    | `include/lv_conf.h`, `src/display/display.cpp`   |
| Q6   | `ALWAYSINTERNAL` is 1024 bytes; Wi-Fi and lwIP buffers stay in internal RAM | Larger requests go to PSRAM. Moving Wi-Fi and lwIP as well frees no internal RAM and costs about 60 KB of PSRAM                            | `sdkconfig.defaults`                             |
| Q8   | I2C runs at 400 kHz                                                         | All chips on the bus work at this speed                                                                                                    | `src/utils.hpp`                                  |
| Q10  | Run-time statistics only in debug and lab builds                            | They cost time and are of no use in the field                                                                                              | `sdkconfig.debug`                                |
| M1   | Card work runs outside `lv_lock`                                            | The display keeps moving while the server checks a card                                                                                    | `src/application/application.cpp`                |
| M2   | A held card is probed every 250 ms with one command                         | Keeps the bus free for touch                                                                                                               | `src/rfid/rfid.hpp`                              |
| M4   | `lockscreen` and `initscreen` stay loaded                                   | They are shown most often                                                                                                                  | `src/display/screens/`                           |
| M5   | The LVGL performance monitor is a build option                              | The release check refuses images that contain it                                                                                           | `CMakeLists.txt`                                 |
| M6   | Beeps are played by a worker with a queue                                   | The loop does not wait for the sound to end                                                                                                | `src/beeper/beeper.cpp`                          |
| M8   | Settings are kept in RAM                                                    | Reading flash on every access is slow                                                                                                      | `src/settings/settings.cpp`                      |
| A-1  | Each image is stored once, as a raw file                                    | A header that contains an image would put a copy into every file that uses it                                                              | `src/display/images/logos.S.in`                  |
| A-2  | The lock screen image has no alpha plane                                    | An opaque picture is copied, not blended                                                                                                   | `src/display/images/`                            |
| A-3  | Screens change without animation                                            | A fade draws the whole screen several times                                                                                                | `src/display/display.hpp`                        |
| A-4  | Two 480×240 draw buffers in PSRAM, partial mode, synchronous flush          | Large areas are drawn in few steps, and the picture on the RGB panel stays steady                                                          | `src/display/display.cpp`                        |
| A-7  | Lists are rebuilt when their data changes                                   | Simple, and rare enough                                                                                                                    | `src/display/screens/`                           |
| A-8  | The LVGL pool is 128 KB                                                     | Enough for the largest screen plus the screens that stay loaded                                                                            | `include/lv_conf.h`                              |
| A-9  | Flash stays at 80 MHz                                                       | 120 MHz is experimental in ESP-IDF and sensitive to chip and temperature                                                                   | `sdkconfig.defaults`                             |
| A-10 | No `IRAM_ATTR` in `src/`                                                    | Code runs from PSRAM, so the cache stays on while flash is written                                                                         | `sdkconfig.defaults`                             |
| A-11 | The three resource lists (API, application, list screen) are in PSRAM       | They hold 10 resources each, about 40 KB in all. As plain members they took internal RAM from Wi-Fi and TLS for good                       | `src/psram_array.hpp`, `src/api/api_types.hpp`   |
| A-12 | Every `esp_restart()` runs on core 0                                        | Called on core 1, ESP-IDF's restart often hangs until a watchdog resets the chip, and the reader then reported a crash that never happened | `src/restart_core.cpp`, `main/CMakeLists.txt`    |

## Known limits

- **Card polling** runs on the main loop. One pass can hold the I2C bus for up to about 60 ms (two waits of 30 ms).
- **A phone can count as a card.** The probe for a held card is not authenticated, because the reader has no card keys. Any device that answers ISO-DEP keeps the card counted as present.
- **`Websocket::loop()`** copies strings and wakes the connect task on every pass, about once per millisecond.
- **The Wi-Fi scan command** on the serial console blocks the main loop for up to 10 s.
- **WebSocket text frames** larger than the 4096-byte client buffer arrive in fragments.
- **`LOG_MEMORY_DEBUG`** is only defined for lab builds with the UI self-test (`main/CMakeLists.txt`). Use `debug.stats` for stack figures.

## Measuring on hardware

Use a reader on your desk, not one that people work with. CI does none of this for you.

1. **Debug build.** Use the debug overlay: `idf.py -B build/dbg -DATTRACTAP_VARIANT=<variant> -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.debug" build`. It switches the compiler to `-Og` with assertions on, so absolute timings are not comparable with release builds.
2. **LVGL performance monitor.** Build with `-DATTRACTAP_LV_PERF_MONITOR=ON` (display variants only). It logs FPS and render and flush times to the serial console (`include/lv_conf.h`, `src/display/display.cpp`).
3. **Run-time stats and `debug.stats`.** Debug builds and builds with `-DATTRACTAP_TEST_HOOKS=ON` have FreeRTOS run-time statistics. Send `CMND debug.stats` on the serial console for a per-task table of run time, CPU share, stack high-water mark and core. The counters run since boot, so take two samples and compare. The firmware README ("Task stats") describes the output.
4. **Heap log.** `Websocket::loop()`, which runs on the main loop, logs internal free, largest block and minimum free heap, and PSRAM free and largest block, every 30 seconds (`Websocket::logHeapStats`). The largest free block shows fragmentation; the minimum free heap is the low-water mark since boot, so it only ever falls. Compare both over 24 hours.
5. **What to compare before and after a change:** frame time with the performance monitor, touch latency while a card is polled and while one is held, tap-to-result latency, reconnect cycle time, and the internal heap minimum.
