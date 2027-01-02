# Attractap-Firmware-Performance

<!-- llms-description: Wie die Attractap-Reader-Firmware CPU, Speicher, Display und Netzwerk nutzt, warum sie so eingestellt ist, welche Grenzen sie hat und wie Sie eine Änderung messen. -->

Ein Reader muss drei Dinge gleichzeitig tun: auf einen Finger am Display reagieren, eine Karte bemerken und mit dem Server verbunden bleiben. Diese Seite ist für alle, die die Firmware ändern. Sie zeigt, wie sich die Arbeit auf dem Chip verteilt, welche Einstellungen wichtig sind und warum, und wie Sie eine Änderung messen.

```mermaid
flowchart TD
  accTitle: Wie der Reader seine Arbeit verteilt
  L[Hauptschleife<br>Karten, serielle Konsole,<br>Servernachrichten] -->|Anzeige ändern| U[LvglTask<br>zeichnet die Anzeige,<br>liest Berührungen]
  L -->|Nachrichten senden| T[ws_tx<br>sendet an den Server]
  L -->|neu verbinden| C[ws_conn<br>verbindet neu]
  L -->|Ton| B[Beeper-Worker]
  T --> S[Attraccess-Server]
  C --> S
```

Pfade auf dieser Seite sind relativ zu `apps/attractap/firmware`. Zeiten sind aus dem Code und seinen Einstellungen abgeleitet. Messen Sie auf einem Reader, bevor Sie sich darauf verlassen.

## Regeln

- Warten Sie nie in der Hauptschleife (Main-Loop). Eine blockierte Schleife verzögert Karten, Konsole und Verbindung.
- Halten Sie `lv_lock` (die globale Sperre von LVGL) nur für kurze Änderungen der Anzeige, nie für Karten- oder Netzwerkarbeit.
- Legen Sie große Puffer in den PSRAM. Interner RAM ist knapp, und TLS und DMA brauchen ihn.
- Nutzen Sie den I2C-Bus immer nur von einer Stelle aus. Kartenchip, Touch-Controller und IO-Expander teilen ihn sich.

## Geltende Einstellungen

Diese Werte gelten für die Reader mit Display (ESP32-S3).

### Chip und Speicher

| Bereich     | Wert                                                                                                                                                                                                                                                                | Wo                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| ESP-IDF     | v6.0.2                                                                                                                                                                                                                                                              | `esp-idf-version.txt`                                             |
| SoC / CPU   | ESP32-S3, 240 MHz                                                                                                                                                                                                                                                   | `sdkconfig.defaults`                                              |
| Flash       | 16 MB, QIO, 80 MHz; zwei OTA-App-Partitionen mit je 6,25 MB                                                                                                                                                                                                         | `sdkconfig.defaults`, `partitions.csv`                            |
| PSRAM       | Octal, 80 MHz. `malloc()` versucht nur bei Anforderungen bis 1 KB zuerst den internen RAM (`CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL`). Code und Nur-Lese-Daten laufen aus dem PSRAM (`CONFIG_SPIRAM_XIP_FROM_PSRAM`), der Cache bleibt also beim Schreiben des Flash an | `sdkconfig.defaults`                                              |
| FreeRTOS    | 1-kHz-Tick. Main-Task: 18 KB Stack, Core 1. `LvglTask`: Priorität 4, Core 1, 12 KB. WebSocket-Client-Task: Priorität 3. `ws_tx`: Priorität 3. `ws_conn` (Verbinden und Wiederverbinden): Priorität 2. Beeper-Worker: Priorität 1                                    | `sdkconfig.defaults`, `src/display/display.cpp`, `src/websocket/` |
| Optimierung | `-O2` (`CONFIG_COMPILER_OPTIMIZATION_PERF`) in allen Produktions-Builds. Keine LTO-Option gesetzt. Kein `IRAM_ATTR` in `src/`                                                                                                                                       | `sdkconfig.defaults`                                              |

### Display

| Bereich           | Wert                                                                                                                                                                                                                                                                                       | Wo                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Panel             | 480×480 RGB565, 12 MHz Pixeltakt (etwa 42 Hz, aus den Panel-Timings berechnet), ein PSRAM-Framebuffer plus zwei Bounce-Buffer mit je 16 Zeilen im internen DMA-RAM (etwa 30 KB)                                                                                                            | `src/display/driver/gt911/rgb_gt911_driver.cpp`                                                           |
| LVGL              | 9.3.0, Software-Rendering mit zwei Draw-Units (`LV_DRAW_SW_DRAW_UNIT_CNT`, eigene Zeichen-Threads von LVGL), Partial-Modus, zwei Zeichenpuffer mit 480×240 im PSRAM (Fallback: ein Puffer mit 480×20). Der Flush ist ein synchrones CPU-Kopieren in den Framebuffer                        | `main/idf_component.yml`, `include/lv_conf.h`, `src/display/display.cpp`, `src/display/display_input.cpp` |
| LVGL-Speicherpool | 128 KB, LVGLs eingebauter Allokator (`LV_STDLIB_BUILTIN`)                                                                                                                                                                                                                                  | `include/lv_conf.h`                                                                                       |
| Refresh / Touch   | Refresh alle 24 ms (`LV_DEF_REFR_PERIOD`); Touch wird alle 10 ms abgetastet; ein GT911-Poll ohne frischen Messwert behält den letzten Touch-Zustand bis zu 300 ms (`TOUCH_STALE_HOLD_MS`)                                                                                                  | `include/lv_conf.h`, `src/display/display.cpp`, `src/display/driver/gt911/rgb_gt911_driver.hpp`           |
| Bildschirme       | `lockscreen` und `initscreen` bleiben geladen. Alle anderen Screens werden beim Verlassen entladen, außer ein Screen, der unter einem kurzlebigen Screen (Status, Bestätigung, Formulare) geparkt ist; er bleibt geladen, bis die Person zurückkehrt. Screen-Wechsel laufen ohne Animation | `src/display/screens/IScreen.hpp`, `src/display/display_router.cpp`, `src/display/display.hpp`            |
| Bilder            | Rohe `.rgb565`- und `.rgb565a8`-Dateien, einmalig über `logos.S.in` in den Nur-Lese-Speicher gelinkt. Die C++-Header sind je etwa 0,5 KB groß. Der Lockscreen ist ein 450 KB großes, deckendes RGB565-Bild; die beiden Logos behalten eine Alpha-Ebene                                     | `src/display/images/`, `main/CMakeLists.txt`                                                              |

### Karten und I2C

| Bereich           | Wert                                                                                                                                                                                                                                                                                                                                                           | Wo                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| I2C               | Ein gemeinsamer Bus für PN532, GT911 und IO-Expander, 400 kHz, 50 ms Transfer-Timeout                                                                                                                                                                                                                                                                          | `src/utils.hpp`                                                       |
| NFC-Polling       | Auf der Main-Loop. Erkennungs-Poll-Timeout 30 ms (`NFC::detectionPollTimeoutMs`, gilt für jedes der beiden Wartezeiten eines Polls, ein Poll kann den Bus also bis zu etwa 60 ms halten), PN532-`waitready` in 2-ms-Schritten, aufliegende Karte wird alle 250 ms (`NFC::presenceCheckIntervalMs`) mit einem einfachen, nicht authentifizierten Befehl geprüft | `src/rfid/rfid.hpp`, `src/rfid/rfid.cpp`, `src/rfid/pn532/driver.cpp` |
| Kartenoperationen | Laufen über das Karten-Relay auf dem Server. Der Reader hält keine Kartenschlüssel und führt keine NTAG424-Authentifizierung aus                                                                                                                                                                                                                               | `src/application/card_relay.hpp`                                      |

### Netzwerk

| Bereich   | Wert                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Wo                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| WLAN      | Modem-Sleep aus (`WIFI_PS_NONE`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `src/network/wifi/wifi.cpp`                                                                                   |
| WebSocket | Client-Puffer 4096 Bytes, `network_timeout_ms` 10 s, TCP-Keepalive 5 s / 5 s / 3. 1,5 s Pause zwischen den Versuchen, solange die Zertifikatsliste durchlaufen wird; nach einem gescheiterten Durchlauf oder einfachen Verbindungsversuch verdoppelt sich der Backoff (20 s, 40 s), höchstens 60 s. `ConnectWatchdog` erneuert die WLAN-Verbindung nach 30 s ohne Serververbindung und startet nach 90 s neu, beides nur, solange gar nichts antwortet; ein zweiter Neustart im selben Ausfall wartet, bis der Reader eine Stunde läuft | `src/websocket/connection.cpp`, `src/websocket/websocket.hpp`, `src/websocket/connect_watchdog.hpp`           |
| mbedTLS   | Record-Puffer 16384 ein / 4096 aus (ESP32-Bridge: 8192 / 2048). Standard-Builds legen den gesamten mbedTLS-Speicher im PSRAM an (`CONFIG_MBEDTLS_EXTERNAL_MEM_ALLOC`). Der Allokator des Secure-Profils legt nur die Record-Puffer in den PSRAM, Schlüssel, Kontexte und Handshake-Zustand in den internen RAM. TLS 1.3 ist in mbedTLS aktiviert; die Sitzung gekoppelter Reader ist darauf festgelegt und läuft in einem eigenen Task mit PSRAM-Stack, die äußere `wss://`-Verbindung handelt 1.2 oder 1.3 mit dem Server aus          | `sdkconfig.defaults`, `sdkconfig.secure`, `src/api/security/tls_memory.c`, `src/api/security/session_tls.cpp` |

Zwei Dinge kosten nur während der Nutzung oder nur auf manchen Readern Speicher:

- Gekoppelte Reader führen im WebSocket eine zweite, innere TLS-1.3-Sitzung. Worker und Puffer liegen im PSRAM.
- Der BLE-Proxy startet NimBLE bei Bedarf und gibt es nach 30 s ohne Bluetooth-Arbeit wieder frei. Solange er läuft, belegt er etwa 24 KB internen RAM.

### BLE Bridge

Die [BLE Bridge](attractap/ble-bridge.md) läuft auf einem einfachen ESP32 und nutzt stattdessen `sdkconfig.defaults.esp32`:

| Bereich               | Wert                                                    |
| --------------------- | ------------------------------------------------------- |
| Speicher              | Kein PSRAM                                              |
| Flash                 | 4 MB, DIO, 40 MHz, Partitionen aus `partitions-4mb.csv` |
| Stack des Main-Tasks  | 13 KB                                                   |
| mbedTLS-Ausgabepuffer | 2048 Bytes                                              |

## Entwurfsentscheidungen

Kommentare in der Firmware verweisen auf diese IDs.

| ID   | Entscheidung                                                                      | Grund                                                                                                                                                   | Wo                                               |
| ---- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Q1   | WLAN-Modem-Sleep ist aus                                                          | Das Funkmodul antwortet sofort statt erst nach dem nächsten Aufwachen                                                                                   | `src/network/wifi/wifi.cpp`                      |
| Q2   | `network_timeout_ms` steht ausdrücklich auf 10 s                                  | Entspricht dem Standard von esp_websocket_client. Lange Offline-Phasen begrenzt `ConnectWatchdog`                                                       | `src/websocket/connection.cpp`                   |
| Q3   | `ws_tx` läuft unter dem Render-Task                                               | Senden darf das Display nicht ruckeln lassen                                                                                                            | `src/websocket/websocket.hpp`                    |
| Q4   | Kurze Kartenabfrage: 30 ms, in Schritten von 2 ms                                 | Die Hauptschleife kommt früher zu anderer Arbeit                                                                                                        | `src/rfid/rfid.hpp`, `src/rfid/pn532/driver.cpp` |
| Q5   | Die Anzeige wird alle 24 ms erneuert, Berührungen werden alle 10 ms gelesen       | Weniger Zeichenarbeit, und ein Tippen wird trotzdem schnell bemerkt                                                                                     | `include/lv_conf.h`, `src/display/display.cpp`   |
| Q6   | `ALWAYSINTERNAL` ist 1024 Bytes; Puffer von WLAN und lwIP bleiben im internen RAM | Größere Anforderungen gehen in den PSRAM. WLAN und lwIP zu verschieben, spart keinen internen RAM und kostet etwa 60 KB PSRAM                           | `sdkconfig.defaults`                             |
| Q8   | I2C läuft mit 400 kHz                                                             | Alle Chips am Bus arbeiten mit diesem Takt                                                                                                              | `src/utils.hpp`                                  |
| Q10  | Laufzeitstatistik nur in Debug- und Lab-Builds                                    | Sie kostet Zeit und nützt im Betrieb nichts                                                                                                             | `sdkconfig.debug`                                |
| M1   | Kartenarbeit läuft außerhalb von `lv_lock`                                        | Das Display bleibt flüssig, während der Server eine Karte prüft                                                                                         | `src/application/application.cpp`                |
| M2   | Eine aufliegende Karte wird alle 250 ms mit einem Befehl geprüft                  | Hält den Bus für Berührungen frei                                                                                                                       | `src/rfid/rfid.hpp`                              |
| M4   | `lockscreen` und `initscreen` bleiben geladen                                     | Sie werden am häufigsten gezeigt                                                                                                                        | `src/display/screens/`                           |
| M5   | Der LVGL-Performance-Monitor ist eine Build-Option                                | Die Release-Prüfung lehnt Images ab, die ihn enthalten                                                                                                  | `CMakeLists.txt`                                 |
| M6   | Töne spielt ein Worker mit Warteschlange                                          | Die Schleife wartet nicht auf das Ende des Tons                                                                                                         | `src/beeper/beeper.cpp`                          |
| M8   | Einstellungen bleiben im RAM                                                      | Bei jedem Zugriff den Flash zu lesen, ist langsam                                                                                                       | `src/settings/settings.cpp`                      |
| A-1  | Jedes Bild liegt einmal als Rohdatei vor                                          | Ein Header mit Bilddaten legt in jeder Datei, die ihn nutzt, eine Kopie an                                                                              | `src/display/images/logos.S.in`                  |
| A-2  | Das Bild des Sperrbildschirms hat keine Alpha-Ebene                               | Ein deckendes Bild wird kopiert statt gemischt                                                                                                          | `src/display/images/`                            |
| A-3  | Bildschirme wechseln ohne Animation                                               | Ein Überblenden zeichnet die ganze Anzeige mehrmals                                                                                                     | `src/display/display.hpp`                        |
| A-4  | Zwei Zeichenpuffer mit 480×240 im PSRAM, Partial-Modus, synchroner Flush          | Große Flächen brauchen wenige Schritte, und das Bild auf dem RGB-Panel bleibt ruhig                                                                     | `src/display/display.cpp`                        |
| A-7  | Listen werden neu aufgebaut, wenn sich ihre Daten ändern                          | Einfach und selten genug                                                                                                                                | `src/display/screens/`                           |
| A-8  | Der LVGL-Pool ist 128 KB groß                                                     | Reicht für den größten Bildschirm und die geladen bleibenden                                                                                            | `include/lv_conf.h`                              |
| A-9  | Der Flash bleibt bei 80 MHz                                                       | 120 MHz sind in ESP-IDF experimentell und hängen von Chip und Temperatur ab                                                                             | `sdkconfig.defaults`                             |
| A-10 | Kein `IRAM_ATTR` in `src/`                                                        | Der Code läuft aus dem PSRAM, der Cache bleibt beim Schreiben des Flash also an                                                                         | `sdkconfig.defaults`                             |
| A-11 | Die drei Ressourcenlisten (API, Anwendung, Listenbildschirm) liegen im PSRAM      | Sie fassen je 10 Ressourcen, zusammen etwa 40 KB. Als normale Member nahmen sie WLAN und TLS dauerhaft internen RAM weg                                 | `src/psram_array.hpp`, `src/api/api_types.hpp`   |
| A-12 | Jedes `esp_restart()` läuft auf Kern 0                                            | Auf Kern 1 aufgerufen, hängt der Neustart von ESP-IDF oft, bis ein Watchdog den Chip zurücksetzt. Der Reader meldete dann einen Absturz, den es nie gab | `src/restart_core.cpp`, `main/CMakeLists.txt`    |

## Bekannte Grenzen

- **Die Kartenabfrage** läuft in der Hauptschleife. Ein Durchlauf kann den I2C-Bus bis zu etwa 60 ms halten (zweimal 30 ms Wartezeit).
- **Ein Handy kann als Karte gelten.** Die Prüfung einer aufliegenden Karte ist nicht authentifiziert, denn der Reader hat keine Kartenschlüssel. Jedes Gerät, das auf ISO-DEP antwortet, hält die Karte als aufliegend.
- **`Websocket::loop()`** kopiert bei jedem Durchlauf Strings und weckt den Verbindungs-Task, etwa einmal pro Millisekunde.
- **Der WLAN-Scan-Befehl** auf der seriellen Konsole blockiert die Hauptschleife bis zu 10 s.
- **WebSocket-Textframes**, die größer als der Client-Puffer von 4096 Bytes sind, kommen in Fragmenten an.
- **`LOG_MEMORY_DEBUG`** ist nur für Lab-Builds mit UI-Selbsttest definiert (`main/CMakeLists.txt`). Stack-Werte liefert `debug.stats`.

## Auf Hardware messen

Nehmen Sie einen Reader auf Ihrem Tisch, nicht einen, mit dem Menschen arbeiten. Die CI übernimmt nichts davon.

1. **Debug-Build.** Bauen Sie mit dem Debug-Overlay: `idf.py -B build/dbg -DATTRACTAP_VARIANT=<variant> -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.debug" build`. Es stellt den Compiler auf `-Og` mit aktiven Assertions um, die absoluten Zeiten sind also nicht mit Release-Builds vergleichbar.
2. **LVGL-Performance-Monitor.** Bauen Sie mit `-DATTRACTAP_LV_PERF_MONITOR=ON` (nur Display-Varianten). Er protokolliert FPS sowie Render- und Flush-Zeiten auf der seriellen Konsole (`include/lv_conf.h`, `src/display/display.cpp`).
3. **Laufzeitstatistik und `debug.stats`.** Debug-Builds und Builds mit `-DATTRACTAP_TEST_HOOKS=ON` haben die FreeRTOS-Laufzeitstatistik. `CMND debug.stats` auf der seriellen Konsole liefert je Task eine Zeile mit Laufzeit, CPU-Anteil, Stack-Reserve und Kern. Die Zähler laufen seit dem Boot, nehmen Sie also zwei Messungen und vergleichen Sie sie. Die Firmware-README („Task stats“) beschreibt die Ausgabe.
4. **Heap-Log.** `Websocket::loop()`, das auf der Main-Loop läuft, protokolliert alle 30 Sekunden freien internen Heap, größten Block und Minimum sowie freien PSRAM und dessen größten Block (`Websocket::logHeapStats`). Der größte freie Block zeigt die Fragmentierung; das Minimum des freien Heaps ist der Tiefstand seit dem Boot und fällt daher nur. Vergleichen Sie beides über 24 Stunden.
5. **Was vor und nach einer Änderung zu vergleichen ist:** Frame-Zeit mit dem Performance-Monitor, Touch-Latenz während eine Karte gepollt wird und während eine aufliegt, Latenz vom Antippen bis zum Ergebnis, Dauer eines Reconnect-Zyklus und das Minimum des internen Heaps.
