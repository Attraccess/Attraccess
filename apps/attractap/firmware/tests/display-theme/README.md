# Firmware Display Theme Host Harness

Headless **real LVGL 9.3.0** software rendering at 480 x 480. This compiles the
production `DisplayTheme` and screen `.cpp` files directly. The introducer parser test also uses real ArduinoJson 7.0.4. There is no SDL,
browser rendering, copied screen implementation, ESP-IDF build, or device access.

## Run

Requirements: CMake 3.24+, a C/C++20 compiler and an assembler supporting `.incbin`
(Apple Clang or Linux GCC/Clang). The first configure needs network access unless
an existing LVGL source tree is supplied.

From the repository root:

```sh
cmake -S apps/attractap/firmware/tests/display-theme \
  -B apps/attractap/firmware/tests/display-theme/build \
  -DCMAKE_BUILD_TYPE=Debug
cmake --build apps/attractap/firmware/tests/display-theme/build --parallel 2
ctest --test-dir apps/attractap/firmware/tests/display-theme/build --output-on-failure
apps/attractap/firmware/tests/display-theme/build/display-theme-host \
  --output apps/attractap/firmware/tests/display-theme/output
```

The harness runs all checks and renders all fixtures even without `--output`.
Exit codes: `0` passes, `1` test/LVGL failure, `2` usage or harness setup failure.
Assertions are independent of `NDEBUG`. Each test group and rendered fixture is
named in stdout; failures include the failed expectation on stderr. CTest also
runs the executable in two fresh processes and compares the SHA-256 hashes of
every RGBA artifact, checking the exact file size.
Repeatability is independent of correctness: a reproducible rendering regression
can pass the repeatability test while `display-theme-host` still fails CTest.

LVGL source selection is explicit `LVGL_SOURCE_DIR`, then
`firmware/managed_components/lvgl__lvgl` if available at configure time, otherwise
FetchContent pinned to the v9.3.0 commit
`108e5aff3c90cc4d969331ed61aff2bbd365d430`. The source tree is never modified;
dependency sources and all object files stay in the host build directory.
Other LVGL versions fail a compile-time assertion.

To use the production-managed source explicitly, add this configure argument:

```sh
-DLVGL_SOURCE_DIR="$PWD/apps/attractap/firmware/managed_components/lvgl__lvgl"
```

Any other existing 9.3.0 source directory can be supplied by absolute path. Use
a separate `build-*` directory to compare builds against different sources.
No production build configuration, CMake, version, image header, asset or
dependency interface is changed by this harness. Existing firmware compiler
warnings may also appear in a host build.

## Coverage

| Area                                 | Verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Theme                                | Already-created and new screens, distinct dark surfaces, frontend dark palette, inherited 18px font/text, radius, no gradients/shadows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Buttons                              | Automatic theme and primary/secondary/danger helpers; default, pressed, disabled, disabled + pressed, keyboard focus; inherited label text, border, color-filter removal, visible focus outline; framebuffer fill samples                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Fields                               | Textarea and dropdown focus/disabled styles; helper field, placeholder, cursor, selection background/text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Keyboard                             | Real LVGL keyboard and button matrix, automatic and helper styles, pressed/checked/disabled item styles; real per-key controls and framebuffer fill samples                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Logos                                | Both production descriptors and embedded RGB565+A8 files, word alignment, byte counts, no recolor, every fully opaque/transparent pixel against the rendered framebuffer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Restored backgrounds                 | RAL5020 RGB565 artwork on production lockscreen (available/in-use/maintenance), resource list and no-resources screens; alignment, byte count, unrecolored framebuffer samples and resource selection callback                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Wall clock                           | Lockscreen clock/date and card prompt versus unknown time, minute and month updates, signed-out resource list header replacing the logo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Boot                                 | Production title and deterministic firmware info                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Init                                 | Pending network, connected WLAN/certificate search warning, authenticated API state, settings event callback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| NFC Enrollment / Reset               | Waiting, writing, success, error; cached username; phase colors; cancel visibility/callback; deterministic countdown and expiry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Supervision                          | Waiting, verifying, success, error; public `View` fixture; hint; cancel visibility and time-based cancel guard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| PIN                                  | Production field/numeric keyboard, real keyboard value-change callbacks entering `1234`, valid/rejected/short PIN and cancel behavior, per-key state rendering                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Localization catalog                 | Every catalog entry translated and rendered through LVGL in German and English, across paginated 480 x 480 framebuffer captures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Forms and projects                   | Production project pagination and form validation/editor callbacks; retained names, server hints, entered values and selections when switching languages in both directions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Demo settings                        | Production registered-card rows and role picker in both languages; supplied names and card identifiers stay literal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Power-off dialog                     | Production v2 confirmation dialog in both languages, separate power icon, cancel and confirm callbacks; no physical power control                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Production screen localization audit | `audit_localization.py` inventories every production display `.cpp` and `.hpp` unit under `src/display`, including shared components and overlays, and rejects raw visible-text writes. Firmware-authored UI text uses stable `Message` identifiers through `FirmwareI18n`; explicit literal writes carry adjacent `i18n-data` ownership comments as supplied values (project names, form descriptions/options, resource names, form previews/editor placeholders) or the PIN's numeric placeholder. The harness additionally renders production boot, init, enrollment, reset, supervision, PIN, lockscreen, resource-list, no-resources, demo resource-list, and firmware-update screens. |

Production `IScreen::init()` idempotence and normal screen teardown are exercised.
The test groups include localization and live usage statistics. The reported check count
includes individual logo pixels, not just behavioral assertions. Widget gallery
frames are labeled `widgets-*`; they exercise the production theme but are not
claimed to be firmware screens. The `demo-*-fixtures` frames similarly check demo
data in a label fixture. Other screen fixtures use production layouts.

The inherited 18px font retains LVGL's ASCII metrics and icons, with Latin-1
fallback for German text. Error fixtures ending in `authored-error` exercise
catalog error messages. Other error and hint fixtures deliberately contain
supplied German text, which must remain unchanged in an English interface.

The catalog render verifies both translations for every catalog entry and
captures them through production LVGL at the supported harness resolution. The
source audit complements those captures. Run it from the repository root with
`python3 apps/attractap/firmware/tests/display-theme/audit_localization.py`.
It derives its inventory from the production source tree, including shared display
components. It checks catalog identifiers, English fallbacks and formatting
arguments, rejects raw visible-text setters, and requires every explicit literal
path to have an adjacent `/* i18n-data: explanation */` comment. The
explanation follows its call when variables or expressions are refactored; there
is no duplicated source-expression snapshot. The audit tests check that
refactors remain valid and unexplained writes still fail.

Use `Message` for firmware-authored captions, `Text::format` for a message with
retained arguments, and `Text::literal` for supplied data. Register textarea
placeholders, dropdown options and tab captions explicitly. Replacing a binding
with literal data removes its old localization source; deletion releases it.
The rendering suite exercises representative production layouts and dynamic
content paths. It does not claim complete screen-by-screen rendering coverage:
physical touch or NFC, RTOS scheduling, memory pressure on the ESP32, display panel/DMA/byte
swapping, networking or TLS, the display router, drawers/overlays/popups, and
several production screens are not rendered by this harness. Nonblank frame
checks and repeatability are smoke tests, not proof that every label is
unclipped. This does not replace the full firmware build or on-device validation.

Framebuffer fill checks intentionally compare the rendered RGB565 pixels to the
theme's explicit state colors. In LVGL 9.3 the default theme's `recolor` and
`recolor_opa` can still tint pressed/disabled states even when the background
style getter is correct and the legacy `color_filter_dsc` is null. Such a
rendering mismatch must fail rather than be hidden by a style-only assertion.

## Determinism And Shims

`fixtures.hpp` holds reusable fake names, PIN and real `State` value types.
Each test group starts the firmware clock at 1,000 ms, with empty network/API
state. Only explicit test steps move that clock. Enrollment/reset/supervision
start with a 30-second deadline. Init uses reserved example host/IP values.
Boot uses `Attractap Host vtest`, independent of the real version file.

LVGL's separate virtual tick advances in exactly 20 x 16 ms steps to settle
transitions before style reads and captures. No sleeps or wall clock are used.
Spinner/cursor animation phases therefore repeat for the same fixture sequence.
The production `PIN_ETH_SPI_CS=1` branch is used for init-screen visibility.

`lv_conf.h` includes `../../include/lv_conf.h`, preserving firmware draw features,
fonts and RGB565 color depth, then overrides OS to `LV_OS_NONE`, software draw
units to one, malloc to the C library, monitors off, and default font to
Montserrat 18. LVGL error logs fail the run.

The shims provide only SDK header declarations, a deterministic
`esp_timer_get_time()`, the logger constructor, and the three `State` getters
consumed by init. The actual production `platform.hpp`, `state.hpp`, `utils.hpp`
and `logger.hpp` are used. The resource screens include the production API header
using its `DEMO_MODE` branch, with declaration-only JSON/NVS/OTA shims; no API or
demo transport is instantiated. Non-error logging levels are compiled out. Other
logger/SDK operations fail to link instead of silently pretending that hardware
works.

Production `src/display/images/logos.S.in` is a handwritten assembly template
which embeds the existing raw assets with `.incbin`, explicitly aligns their
RGB565 data, and exports their exact `_binary_*_start`/`_end` symbols.
It supports Apple's and Linux's sections without requiring an ESP-IDF install.
The generated `.S`, fetched LVGL, binaries and local render output are gitignored.
Do not commit generated source; selected renders published for visual review
belong in documentation assets, not in this test output directory.

## Artifacts

Each `.rgba` file is **921,600 bytes**: 480 pixels wide x 480 pixels high x 4
bytes. Pixels are row-major, top to bottom, left to right, with **R, G, B, A**
byte order, no header and no row padding. Alpha is always 255. The pixels come
from the real RGB565 framebuffer, expanded to RGB8 by bit replication, so they
retain the firmware's 16-bit color quantization. The stdout FNV-1a hashes are
diagnostics, not stored golden baselines.

Files: `widgets-surfaces`, `widgets-buttons`, `widgets-button-helpers`,
`widgets-inputs`, `production-logos`, `boot`, `init-pending`, `init-cert-search`,
`init-connected`, `enrollment-{waiting,writing,success,error}`,
`reset-{waiting,writing,success,error}`,
`supervision-{waiting,verifying,success,error}`,
`pin-{empty,valid,key-states,rejected}`, `lockscreen-{available,in-use,maintenance}`,
`resource-list`, `no-resources` (all with `.rgba` suffix).

Sharp can convert one using these input options (run where Sharp is installed):

```js
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

const file = 'apps/attractap/firmware/tests/display-theme/output/boot.rgba';
await sharp(await readFile(file), {
  raw: { width: 480, height: 480, channels: 4 },
})
  .png()
  .toFile(file.replace(/\.rgba$/, '.png'));
```

Or use an existing FFmpeg installation:

```sh
ffmpeg -f rawvideo -pixel_format rgba -video_size 480x480 \
  -i apps/attractap/firmware/tests/display-theme/output/boot.rgba \
  -frames:v 1 -update 1 apps/attractap/firmware/tests/display-theme/output/boot.png
```

## Introducer list regression (ATT-1113)

The production resource details screen renders 30 long tutor names for an ordinary
unintroduced user, both available and occupied. The test scrolls to the last name,
checks wrapping, and replaces the list with a refreshed assignment. The four
`introducers-{available,occupied}-{top,bottom}.rgba` fixtures show those states.
Pending actions cover the full viewport when opened at the bottom of the list
and while scrolling back to the top, in both occupancy states. The two
`introducers-{available,occupied}-pending.rgba` fixtures show the fixed overlay.
Clock formatting is deterministic in this host harness; device input and transport
still require a physical reader check.

`resource-introducers-parser` compiles the production parsing helper with real
ArduinoJson and round-trips 40 long UTF-8 names through serialized JSON, excludes
invalid entries, and verifies empty/replacement lists. Its pinned dependency is
fetched into the host build directory, separately from the screen header shims.
