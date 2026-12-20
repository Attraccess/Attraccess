## 2.0.3 (2026-12-20)

### 🩹 Fixes

- **api:** re-encode uploaded images, safe /cdn headers, plain-text companion 404 ([812bf8aa8](https://github.com/Attraccess/Attraccess/commit/812bf8aa8))
- **api:** cap stored picture size, drop the old /cdn cache on install ([1785fbbbb](https://github.com/Attraccess/Attraccess/commit/1785fbbbb))
- **plugins:** host app changes mark no plugin as changed ([4ca4e23ae](https://github.com/Attraccess/Attraccess/commit/4ca4e23ae))

### ❤️ Thank You

- Jan Jaap

## 2.0.2 (2026-12-08)

### 🩹 Fixes

- **plugins:** a release commit no longer marks every plugin as changed ([e221c257c](https://github.com/Attraccess/Attraccess/commit/e221c257c))
- **plugins:** changes to the publish plan itself mark no plugin as changed ([0ec21018a](https://github.com/Attraccess/Attraccess/commit/0ec21018a))

### ❤️ Thank You

- Jan Jaap

## 2.0.1 (2026-12-08)

### 🩹 Fixes

- **balena:** build each service from its own context (--multi-dockerignore) ([989bd425a](https://github.com/Attraccess/Attraccess/commit/989bd425a))

### ❤️ Thank You

- Jan Jaap

# 2.0.0 (2026-12-07)

### 🚀 Features

- add independent date and time formatting locale (ATT-1109) ([#1986](https://github.com/Attraccess/Attraccess/pull/1986))
- add mass introduction QR codes and reader scan (ATT-1151) ([#2021](https://github.com/Attraccess/Attraccess/pull/2021))
- parallel sessions on one machine (ATT-1189) ([#2047](https://github.com/Attraccess/Attraccess/pull/2047))
- MQTT message explorer in core + RabbitMQ connections and stats (ATT-523/524/525) ([#2101](https://github.com/Attraccess/Attraccess/pull/2101))
- mount the private cesentry repository as an optional submodule (ATT-1252) ([#2191](https://github.com/Attraccess/Attraccess/pull/2191))
- personal dashboard with pinned pages and resources (ATT-893) ([#2205](https://github.com/Attraccess/Attraccess/pull/2205))
- plugin BLE through Attractap readers: session protocol, notifications, cancellation (ATT-1033, ATT-1036) ([#2222](https://github.com/Attraccess/Attraccess/pull/2222))
- unified table row actions and ConfirmableButton (ATT-560) ([#2253](https://github.com/Attraccess/Attraccess/pull/2253))
- access-only doors, plugin readers and BLE advertisement watch (ATT-1307) ([#2240](https://github.com/Attraccess/Attraccess/pull/2240))
- ⚠️  replace SQLite with PostgreSQL, automatic transfer on first boot (ATT-584) ([#2248](https://github.com/Attraccess/Attraccess/pull/2248))
- warn before leaving the flow editor with unsaved changes (ATT-1356) ([#2268](https://github.com/Attraccess/Attraccess/pull/2268))
- ⚠️  define forms once and apply them to a resource, a group or every resource (ATT-796) ([#2261](https://github.com/Attraccess/Attraccess/pull/2261))
- optional first and last name shown instead of the username (ATT-1385) ([#2281](https://github.com/Attraccess/Attraccess/pull/2281))
- set up Attractap readers over Bluetooth (ATT-1371) ([#2277](https://github.com/Attraccess/Attraccess/pull/2277))
- max session time and required duration estimate per machine (ATT-43) ([#2300](https://github.com/Attraccess/Attraccess/pull/2300))
- restrict selected resource actions to the local network (ATT-46) ([#2299](https://github.com/Attraccess/Attraccess/pull/2299))
- make machine list visibility an explicit instance setting (ATT-843) ([#2298](https://github.com/Attraccess/Attraccess/pull/2298))
- defer plugin restarts behind a restart-required banner, redesign the plugin version dialog ([#2311](https://github.com/Attraccess/Attraccess/pull/2311))
- archive, restore and delete resource meters ([#2319](https://github.com/Attraccess/Attraccess/pull/2319))
- change the project of a running session, as a whole or split (ATT-1421) ([#2330](https://github.com/Attraccess/Attraccess/pull/2330))
- live Sparkplug B feed for SCADA systems (ATT-1445) ([#2355](https://github.com/Attraccess/Attraccess/pull/2355))
- CSV export access rules (resources.reports.export) ([#2362](https://github.com/Attraccess/Attraccess/pull/2362))
- grace period for resource health notifications (ATT-1478) ([#2374](https://github.com/Attraccess/Attraccess/pull/2374))
- sortable and filterable tables through one shared DataTable ([#2371](https://github.com/Attraccess/Attraccess/pull/2371))
- say what the license blocks and how to fix it (ATT-1466) ([#2401](https://github.com/Attraccess/Attraccess/pull/2401))
- plugin uninstall treats plugin data the same for every install type (ATT-1529) ([#2404](https://github.com/Attraccess/Attraccess/pull/2404))
- **ATT-37:** add configurable CSV export templates ([#1353](https://github.com/Attraccess/Attraccess/pull/1353))
- **api:** add configurable log destinations (ATT-1119) ([#1910](https://github.com/Attraccess/Attraccess/pull/1910))
- **api:** require sign-in for activity and access-list reads and add resource activity visibility (ATT-1149) ([#2028](https://github.com/Attraccess/Attraccess/pull/2028))
- ⚠️  **api:** only approved websites may use a browser session (ATT-1167) ([#2029](https://github.com/Attraccess/Attraccess/pull/2029))
- **api:** make auth security and audit collaborators required (ATT-1222) ([#2168](https://github.com/Attraccess/Attraccess/pull/2168))
- **api:** expose the REST API as an MCP server with OAuth (ATT-920) ([#1888](https://github.com/Attraccess/Attraccess/pull/1888))
- ⚠️  **api:** move SQLite data to PostgreSQL inside the normal migrations (ATT-1386) ([#2280](https://github.com/Attraccess/Attraccess/pull/2280))
- **api:** ATTRACCESS_INSTANCE_NAME override for the session-change instance name (ATT-1199) ([#2305](https://github.com/Attraccess/Attraccess/pull/2305))
- **api:** mass introductions, supervision and all reader flows across several API instances (ATT-1163) ([#2309](https://github.com/Attraccess/Attraccess/pull/2309))
- **api:** one NFC card record per UID, ignoring letter case ([#2333](https://github.com/Attraccess/Attraccess/pull/2333))
- **attractap:** show live usage statistics (ATT-1126) ([#1918](https://github.com/Attraccess/Attraccess/pull/1918))
- **attractap:** allow admins to manage user RFID cards (ATT-1128) ([#1939](https://github.com/Attraccess/Attraccess/pull/1939))
- **attractap:** add full-screen session completion summary ([#1987](https://github.com/Attraccess/Attraccess/pull/1987))
- **attractap:** show a wall clock on idle reader screens ([#1994](https://github.com/Attraccess/Attraccess/pull/1994))
- **attractap:** add project search on readers (ATT-1136) ([#2017](https://github.com/Attraccess/Attraccess/pull/2017))
- **attractap:** add configurable NFC card emulator (ATT-894) ([#1705](https://github.com/Attraccess/Attraccess/pull/1705))
- **attractap:** one reader pairing and enrollment flow (ATT-1165, ATT-1168, ATT-1170, ATT-1171) ([#2040](https://github.com/Attraccess/Attraccess/pull/2040))
- **attractap:** plugin-provided UI, start confirmation hooks and Lite feedback on readers (ATT-1187) ([#2050](https://github.com/Attraccess/Attraccess/pull/2050))
- **attractap:** secure firmware profile, build gates and lab secure reader (ATT-1166, slice 1) ([#2030](https://github.com/Attraccess/Attraccess/pull/2030))
- **attractap:** lab-signed parking image for secure lab readers (ATT-1166) ([#2061](https://github.com/Attraccess/Attraccess/pull/2061))
- **attractap:** card checks on the server (ATT-1145 part 1) ([#2039](https://github.com/Attraccess/Attraccess/pull/2039))
- **attractap:** server Secure Boot keys, signed images, secure image packaging and Reader security page (ATT-1206) ([#2100](https://github.com/Attraccess/Attraccess/pull/2100))
- **attractap:** network status screen in the maintenance drawer (ATT-1273) ([#2206](https://github.com/Attraccess/Attraccess/pull/2206))
- **attractap:** upload coredumps larger than 32 KiB in chunks (ATT-1144) ([#2211](https://github.com/Attraccess/Attraccess/pull/2211))
- **attractap:** raise plugin BLE throughput for bulk transfers (ATT-1296) ([#2233](https://github.com/Attraccess/Attraccess/pull/2233))
- ⚠️  **attractap:** P-256-only reader auth, reader tokens removed, eFuse report and secured state (ATT-1207) ([#2249](https://github.com/Attraccess/Attraccess/pull/2249))
- **attractap:** show who uses a parallel-session machine on the resource list and lock screen ([#2279](https://github.com/Attraccess/Attraccess/pull/2279))
- **attractap:** run-time stats, debug.stats, PSRAM heap log and LVGL perf option (ATT-1276) ([#2290](https://github.com/Attraccess/Attraccess/pull/2290))
- **attractap:** allow UID-only RFID cards (dangerous setting, off by default) ([#2308](https://github.com/Attraccess/Attraccess/pull/2308))
- **attractap:** "Secure this reader" conversion (Attractap secure readers 3/4, ATT-1208) ([#2306](https://github.com/Attraccess/Attraccess/pull/2306))
- **attractap:** maintenance requests on readers and an "Is the machine OK?" check when a session ends ([#2332](https://github.com/Attraccess/Attraccess/pull/2332))
- **attractap:** translated stop refusals, project form title, stale switch forms (ATT-1459) ([#2400](https://github.com/Attraccess/Attraccess/pull/2400))
- **attractap-lab:** add reusable headless hardware lab ([#2012](https://github.com/Attraccess/Attraccess/pull/2012))
- **attractap-lab:** show live camera views on dashboard place pages ([#2020](https://github.com/Attraccess/Attraccess/pull/2020))
- **attractap-lab:** erase and park readers as soon as they are released ([#2022](https://github.com/Attraccess/Attraccess/pull/2022))
- **attractap-lab:** make lab dashboard usable on phones ([#2041](https://github.com/Attraccess/Attraccess/pull/2041))
- **attractap-lab:** power the Touch V1 with its NFC emulator and test both readers in CI ([#2043](https://github.com/Attraccess/Attraccess/pull/2043))
- **attractap-lab:** park secure lab readers with a lab-signed image (ATT-1166) ([#2060](https://github.com/Attraccess/Attraccess/pull/2060))
- **attractap-lab:** power-cycle the Touch V2 through a USB power switch the lab host controls ([#2171](https://github.com/Attraccess/Attraccess/pull/2171))
- **audit:** record every flow change in the audit log (ATT-1228) ([#2178](https://github.com/Attraccess/Attraccess/pull/2178))
- **auth:** support central logout for OIDC and SAML ([#1989](https://github.com/Attraccess/Attraccess/pull/1989))
- **auth:** rate-limit SSO account linking and make link tokens single-use (ATT-1223) ([#2158](https://github.com/Attraccess/Attraccess/pull/2158))
- **auth:** check-your-email registration screen, change unverified email, drop optional 2FA prompt (ATT-838) ([#2258](https://github.com/Attraccess/Attraccess/pull/2258))
- **auth:** verify the sign-in 2FA code as soon as all digits are entered ([#2372](https://github.com/Attraccess/Attraccess/pull/2372), [#2365](https://github.com/Attraccess/Attraccess/issues/2365))
- ⚠️  **balena:** require a backup setup before Attraccess starts, add backup alerts ([#2339](https://github.com/Attraccess/Attraccess/pull/2339))
- **billing:** flow-defined energy meters with automatic per-kWh billing (ATT-1101) ([#1895](https://github.com/Attraccess/Attraccess/pull/1895))
- **billing:** show billing summary when a session ends ([#1908](https://github.com/Attraccess/Attraccess/pull/1908))
- **billing:** bill shared machines per person (ATT-1191) ([#2193](https://github.com/Attraccess/Attraccess/pull/2193))
- **crap:** enforce the CRAP score limit ([#1887](https://github.com/Attraccess/Attraccess/pull/1887))
- **dev:** pick what pnpm serve starts, run the Matter sidecar, default services to postgres ([#2405](https://github.com/Attraccess/Attraccess/pull/2405))
- **flows:** show plugin-supplied summaries on flow canvas nodes ([#1898](https://github.com/Attraccess/Attraccess/pull/1898))
- **flows:** add template arithmetic and document core nodes ([#1915](https://github.com/Attraccess/Attraccess/pull/1915))
- **flows:** flows for shared machines (ATT-1190) ([#2054](https://github.com/Attraccess/Attraccess/pull/2054))
- **flows:** global flows (ATT-175) ([#2098](https://github.com/Attraccess/Attraccess/pull/2098))
- **flows:** download flow logs as NDJSON or plain text ([#2320](https://github.com/Attraccess/Attraccess/pull/2320))
- ⚠️  **flows:** record flow logs automatically while the flow editor is in use ([#2323](https://github.com/Attraccess/Attraccess/pull/2323))
- ⚠️  **flows:** several named flows per resource (ATT-1204) ([#2397](https://github.com/Attraccess/Attraccess/pull/2397))
- **forms:** image field type with web upload/capture and Attractap QR handoff (ATT-879) ([#2297](https://github.com/Attraccess/Attraccess/pull/2297))
- **frontend:** simplify password strength indicator to a colored meter ([#2018](https://github.com/Attraccess/Attraccess/pull/2018))
- **frontend:** align all confirm/alert/status dialogs on StatusDialog and share UI between core and plugins (ATT-1162) ([#2023](https://github.com/Attraccess/Attraccess/pull/2023))
- **frontend:** PWA update indicator (ATT-1198) ([#2096](https://github.com/Attraccess/Attraccess/pull/2096))
- **frontend:** mobile tab bar and "More" sheet replace the drawer ([#2382](https://github.com/Attraccess/Attraccess/pull/2382))
- **history:** link billing and usage details (ATT-1108) ([#1917](https://github.com/Attraccess/Attraccess/pull/1917))
- **i18n:** add system language defaults and Attractap translations ([#1886](https://github.com/Attraccess/Attraccess/pull/1886))
- **license:** merge several license keys (ATT-1472) ([#2379](https://github.com/Attraccess/Attraccess/pull/2379))
- **lint:** extend no-service-inheritance to undecorated classes (ATT-1235) ([#2180](https://github.com/Attraccess/Attraccess/pull/2180))
- **lint:** reject import cycles and break the existing ones (ATT-1214) ([#2172](https://github.com/Attraccess/Attraccess/pull/2172))
- **live-updates:** bundle core and plugin UI streams ([#1919](https://github.com/Attraccess/Attraccess/pull/1919))
- **matter:** versioned sidecar contract, sidecar app and Matter plugin (ATT-999) ([#2027](https://github.com/Attraccess/Attraccess/pull/2027))
- **matter:** secure plugin-to-sidecar connectivity and compatibility (ATT-1001) ([#2058](https://github.com/Attraccess/Attraccess/pull/2058))
- **matter:** device endpoint profile and state model (ATT-996) ([#2173](https://github.com/Attraccess/Attraccess/pull/2173))
- **matter:** persist fabric identity and encrypted backup/restore (ATT-998) ([#2176](https://github.com/Attraccess/Attraccess/pull/2176))
- **matter:** tabbed administration page under Devices (ATT-997) ([#2259](https://github.com/Attraccess/Attraccess/pull/2259))
- **matter:** commission, share and remove IP-reachable devices (ATT-1002) ([#2287](https://github.com/Attraccess/Attraccess/pull/2287))
- **matter:** guide fabric setup and gate commissioning on it (ATT-1464) ([#2363](https://github.com/Attraccess/Attraccess/pull/2363))
- **matter:** subscription health, recovery and Actuation History (ATT-1004) ([#2366](https://github.com/Attraccess/Attraccess/pull/2366))
- **matter:** standard capability profiles for actuators, sensors, battery and energy (ATT-1009) ([#2381](https://github.com/Attraccess/Attraccess/pull/2381))
- **matter:** explain fields and Matter terms in plain words (ATT-1465) ([#2384](https://github.com/Attraccess/Attraccess/pull/2384))
- **matter:** execute direct profile commands with safe outcome semantics (ATT-1011) ([#2396](https://github.com/Attraccess/Attraccess/pull/2396))
- **mcp:** rule-based MCP tools, per-caller filtering and permission choice on OAuth consent ([#2314](https://github.com/Attraccess/Attraccess/pull/2314))
- **meters:** replace energy metering with generic consumption billing ([#1928](https://github.com/Attraccess/Attraccess/pull/1928))
- **monitoring:** separate Attractap power-on resets from crash alerts (ATT-1148) ([#2038](https://github.com/Attraccess/Attraccess/pull/2038))
- **plugins:** share core i18n and translate plugin UIs (ATT-1104) ([#1901](https://github.com/Attraccess/Attraccess/pull/1901))
- **plugins:** support marketplace plugin dependencies (ATT-1117) ([#1913](https://github.com/Attraccess/Attraccess/pull/1913))
- **plugins:** support sidebar groups (ATT-1131) ([#1936](https://github.com/Attraccess/Attraccess/pull/1936))
- **plugins:** publish every plugin change from npm state (ATT-1221) ([#2160](https://github.com/Attraccess/Attraccess/pull/2160))
- **plugins:** define the plugin BLE transport contract (ATT-1032) ([#2215](https://github.com/Attraccess/Attraccess/pull/2215))
- **plugins:** license modules and license terms for plugins (ATT-1282) ([#2220](https://github.com/Attraccess/Attraccess/pull/2220))
- **plugins:** let plugins authenticate cards over their own card channel (ATT-1310) ([#2232](https://github.com/Attraccess/Attraccess/pull/2232))
- **plugins:** resource health seam for plugins (ATT-1372) ([#2286](https://github.com/Attraccess/Attraccess/pull/2286))
- ⚠️  **plugins:** opt-in scheduled plugin auto-updates, working nightly plugins and a real-host publish check ([#2312](https://github.com/Attraccess/Attraccess/pull/2312))
- **plugins:** apply machine list visibility to plugin routes (ATT-1407) ([#2338](https://github.com/Attraccess/Attraccess/pull/2338))
- **printables:** configurable smart-plug security cover ([#2336](https://github.com/Attraccess/Attraccess/pull/2336))
- **rbac:** plugin-declared permissions, Matter/Thread and RabbitMQ keys (ATT-1003) ([#2216](https://github.com/Attraccess/Attraccess/pull/2216))
- **reports:** machine hours and person hours (ATT-1196) ([#2192](https://github.com/Attraccess/Attraccess/pull/2192))
- **reservations:** resource reservations plugin and core plugin hooks (ATT-881) ([#2094](https://github.com/Attraccess/Attraccess/pull/2094))
- **reservations:** Attractap reader integration, footer clock and lock-screen status (ATT-1188, ATT-1225) ([#2097](https://github.com/Attraccess/Attraccess/pull/2097))
- **reservations:** book one slot per reservation on shared machines (ATT-1197) ([#2195](https://github.com/Attraccess/Attraccess/pull/2195))
- **scada:** send current values after births for WAGO VC Hub; RabbitMQ Sparkplug mode by default ([#2380](https://github.com/Attraccess/Attraccess/pull/2380))
- **shelly:** set up off-network Shellys over Web Bluetooth (ATT-502) ([#2289](https://github.com/Attraccess/Attraccess/pull/2289))
- **shelly:** store device admin passwords encrypted on the server ([#2369](https://github.com/Attraccess/Attraccess/pull/2369))
- **sso:** re-sync OIDC permissions during long-lived sessions ([#2019](https://github.com/Attraccess/Attraccess/pull/2019))
- **sso:** configurable role claim paths for OIDC and SAML (ATT-233) ([#2053](https://github.com/Attraccess/Attraccess/pull/2053))
- **status-wall:** live big-screen status walls plugin ([#2278](https://github.com/Attraccess/Attraccess/pull/2278))
- **ui:** hidden Windows 98 design unlocked by the Konami code ([#2403](https://github.com/Attraccess/Attraccess/pull/2403))
- **wago:** replace configuration editor with live front panel (ATT-1106) ([#1903](https://github.com/Attraccess/Attraccess/pull/1903))
- **wago:** add build-owned runtime and managed SSH updates ([#1900](https://github.com/Attraccess/Attraccess/pull/1900))
- **wago:** harden commissioning and add managed network changes ([#1912](https://github.com/Attraccess/Attraccess/pull/1912))
- **wago:** add production assurance for the WAGO CC100 integration (ATT-988) ([#2031](https://github.com/Attraccess/Attraccess/pull/2031))

### 🩹 Fixes

- rename NFC cards and source paths to RFID ([#1907](https://github.com/Attraccess/Attraccess/pull/1907))
- preserve localized Intl durations with second precision ([#1972](https://github.com/Attraccess/Attraccess/pull/1972))
- return 502 when OIDC discovery cannot reach the provider (ATT-1231) ([#2183](https://github.com/Attraccess/Attraccess/pull/2183))
- stop SQLITE_BUSY on Matter settings saves and stabilize test infrastructure ([#2202](https://github.com/Attraccess/Attraccess/pull/2202))
- short flow node validation errors that stay inside the card (ATT-1352) ([#2267](https://github.com/Attraccess/Attraccess/pull/2267))
- no console warnings on flow editor pages (React Flow #002, PressResponder) (ATT-1359) ([#2266](https://github.com/Attraccess/Attraccess/pull/2266), [#002](https://github.com/Attraccess/Attraccess/issues/002))
- configure the license in Settings only, HIL stores it through the API (ATT-584) ([#2273](https://github.com/Attraccess/Attraccess/pull/2273))
- set COMMIT_SHA in the Docker image build so the About page shows the commit (ATT-1404) ([#2302](https://github.com/Attraccess/Attraccess/pull/2302))
- explain blocked Web Bluetooth in the Attractap setup instead of failing silently ([#2310](https://github.com/Attraccess/Attraccess/pull/2310))
- local checks pass on macOS and without a signing agent (ATT-1425) ([#2329](https://github.com/Attraccess/Attraccess/pull/2329))
- resource status badges and reader show out of order (one backend status rule) ([#2377](https://github.com/Attraccess/Attraccess/pull/2377))
- **a11y:** give modals and drawers accessible titles (ATT-720) ([#1951](https://github.com/Attraccess/Attraccess/pull/1951))
- **analytics:** leave running sessions out of the resource usage CSV export ([#2360](https://github.com/Attraccess/Attraccess/pull/2360))
- **api:** prevent SQLite contention during resource operations ([#2015](https://github.com/Attraccess/Attraccess/pull/2015))
- **api:** unify SSO account linking and bind SAML users to their provider (ATT-232) ([#2045](https://github.com/Attraccess/Attraccess/pull/2045))
- **api:** handle Valkey invalidation subscriber errors (ATT-1230) ([#2181](https://github.com/Attraccess/Attraccess/pull/2181))
- **api:** return 400 instead of 500 for invalid CSV invite config and taken single-invite identities (ATT-1232) ([#2182](https://github.com/Attraccess/Attraccess/pull/2182))
- **api:** report upstream discovery statuses and certificate errors as 502 (ATT-1243) ([#2185](https://github.com/Attraccess/Attraccess/pull/2185))
- **api:** classify all Node certificate verification codes (ATT-1243) ([#2200](https://github.com/Attraccess/Attraccess/pull/2200))
- **api:** make password reset and verification links single-use (ATT-1237) ([#2184](https://github.com/Attraccess/Attraccess/pull/2184))
- **api:** keep the Valkey password out of the shared client's logs (ATT-1242) ([#2186](https://github.com/Attraccess/Attraccess/pull/2186))
- **api:** stop main-connection SQLite writes failing with SQLITE_BUSY (ATT-1257) ([#2204](https://github.com/Attraccess/Attraccess/pull/2204))
- **api:** return 403 when invites exceed the license user limit (ATT-1247) ([#2189](https://github.com/Attraccess/Attraccess/pull/2189))
- **api:** start and keep serving when Valkey is configured but unreachable (ATT-1244) ([#2190](https://github.com/Attraccess/Attraccess/pull/2190))
- **api:** give resend-verification-email its own audit action and rate-limit scope (ATT-1260) ([#2210](https://github.com/Attraccess/Attraccess/pull/2210))
- **api:** remove the staging folder after a plugin ZIP upload (ATT-1262) ([#2218](https://github.com/Attraccess/Attraccess/pull/2218))
- **api:** isolate concurrent transactions on the main SQLite connection (ATT-1269) ([#2213](https://github.com/Attraccess/Attraccess/pull/2213))
- **api:** show plugin name for deleted/retried plugin archives in audit log (ATT-1263) ([#2209](https://github.com/Attraccess/Attraccess/pull/2209))
- **api:** answer absolute-form cdn directory requests with 404, not 500 ([#2230](https://github.com/Attraccess/Attraccess/pull/2230))
- **api:** avoid SQLITE_BUSY deadlock from main reads in lifecycle transactions ([#2227](https://github.com/Attraccess/Attraccess/pull/2227))
- **api:** return 404 for empty-authority request targets ([#2228](https://github.com/Attraccess/Attraccess/pull/2228))
- **api:** let @peculiar/x509 3 coexist with @simplewebauthn's x509 2 so readers can pair (ATT-1312) ([#2234](https://github.com/Attraccess/Attraccess/pull/2234))
- **api:** sessions without any charge leave no billing transaction ([#2317](https://github.com/Attraccess/Attraccess/pull/2317))
- **api:** run each scheduled job once per tick (ATT-1418) ([#2327](https://github.com/Attraccess/Attraccess/pull/2327))
- **api:** a node that succeeds no longer fires its failure edges (ATT-1415) ([#2321](https://github.com/Attraccess/Attraccess/pull/2321))
- **api:** reject an empty single-use token with 400 instead of 500 ([#2337](https://github.com/Attraccess/Attraccess/pull/2337))
- **api:** release a reader stuck at READER_BUSY after a lost enrollment (ATT-1426) ([#2343](https://github.com/Attraccess/Attraccess/pull/2343))
- **api:** name the resource in access-change notifications (ATT-1413) ([#2345](https://github.com/Attraccess/Attraccess/pull/2345), [#2313](https://github.com/Attraccess/Attraccess/issues/2313))
- **api:** accept a SAML assertion only for a sign-in this browser started (ATT-1174) ([#2352](https://github.com/Attraccess/Attraccess/pull/2352))
- **api:** usage-session responses carry user summaries only (ATT-1449) ([#2385](https://github.com/Attraccess/Attraccess/pull/2385))
- ⚠️  **api:** responses and flows name other users with a user summary only (ATT-1449) ([#2393](https://github.com/Attraccess/Attraccess/pull/2393))
- **attractap:** restore complete introducer lists (ATT-1113) ([#1906](https://github.com/Attraccess/Attraccess/pull/1906))
- **attractap:** silence desktop simulator tests ([#1946](https://github.com/Attraccess/Attraccess/pull/1946))
- **attractap:** suspend NFC throughout firmware updates ([#2000](https://github.com/Attraccess/Attraccess/pull/2000))
- **attractap:** turn off the V2 backlight on parked lab readers ([#2035](https://github.com/Attraccess/Attraccess/pull/2035))
- **attractap:** finish card key changes whose confirmation was lost; steady the CI hardware tests ([#2037](https://github.com/Attraccess/Attraccess/pull/2037))
- **attractap:** replace popups with full-screen layouts ([#2044](https://github.com/Attraccess/Attraccess/pull/2044))
- **attractap:** steady display under load, less internal RAM, safer firmware updates ([#2260](https://github.com/Attraccess/Attraccess/pull/2260))
- **attractap:** renew the Wi-Fi association when the server stays unreachable on a live link (ATT-1366) ([#2264](https://github.com/Attraccess/Attraccess/pull/2264))
- **attractap:** hide Unlatch when the door has no separate unlatch (ATT-1272) ([#2270](https://github.com/Attraccess/Attraccess/pull/2270))
- **attractap:** answer a refused card once per presentation (ATT-882) ([#2271](https://github.com/Attraccess/Attraccess/pull/2271))
- **attractap:** let readers with token sign-in update over the air again ([#2315](https://github.com/Attraccess/Attraccess/pull/2315))
- **attractap:** heap checks before vector growth check the size the growth allocates (ATT-1394) ([#2335](https://github.com/Attraccess/Attraccess/pull/2335))
- **attractap:** free the click data of the resource details buttons ([#2354](https://github.com/Attraccess/Attraccess/pull/2354))
- **attractap:** deliver serial console replies whole on USB-Serial-JTAG (ATT-1473) ([#2370](https://github.com/Attraccess/Attraccess/pull/2370))
- **attractap:** confirming "Is the machine OK?" ends only the session of the tap (ATT-1450) ([#2386](https://github.com/Attraccess/Attraccess/pull/2386))
- **attractap-lab:** capture per-place camera views without a placeholder crop ([#2016](https://github.com/Attraccess/Attraccess/pull/2016))
- **attractap-lab:** let the janitor actually park readers on the lab host ([#2025](https://github.com/Attraccess/Attraccess/pull/2025))
- **attractap-lab:** wait for the exporter before the janitor claims a reader ([#2026](https://github.com/Attraccess/Attraccess/pull/2026))
- **attractap-lab:** power-cycle button-powered readers before quarantine (ATT-1265) ([#2201](https://github.com/Attraccess/Attraccess/pull/2201))
- **attractap-lab:** keep a Touch V1 on through its power-bank cutoff after flashing ([#2224](https://github.com/Attraccess/Attraccess/pull/2224))
- **attractap-lab:** count a reader with no resources as idle in the HIL reset ([#2235](https://github.com/Attraccess/Attraccess/pull/2235))
- **attractap-lab:** publish the flashed reader ELF, not the OTA rebuild's (ATT-1340) ([#2243](https://github.com/Attraccess/Attraccess/pull/2243))
- **attractap-lab:** read bigint columns as numbers in HIL database queries (ATT-584, ATT-1387) ([#2275](https://github.com/Attraccess/Attraccess/pull/2275))
- **attractap-lab:** convert only readers with a secure profile in HIL (ATT-1208) ([#2324](https://github.com/Attraccess/Attraccess/pull/2324))
- **attractap-lab:** recover a dropped reader serial connection once in HIL runs ([#2340](https://github.com/Attraccess/Attraccess/pull/2340))
- **audit:** stop audit records from being dropped silently (ATT-1212) ([#2159](https://github.com/Attraccess/Attraccess/pull/2159))
- **audit:** retry an audit insert that waited out the SQLite busy timeout (ATT-1212) ([#2170](https://github.com/Attraccess/Attraccess/pull/2170))
- **auth:** sequence 2FA and accept email login ([#1988](https://github.com/Attraccess/Attraccess/pull/1988))
- **auth:** clarify authentication labels in English and German ([#1991](https://github.com/Attraccess/Attraccess/pull/1991))
- **auth:** empty the 2FA field after a rejected sign-in code ([#2375](https://github.com/Attraccess/Attraccess/pull/2375))
- **billing:** widen transaction modal and show real kWh/rate for energy items ([#1902](https://github.com/Attraccess/Attraccess/pull/1902))
- **billing:** return no SumUp readers when SumUp is not configured (ATT-1403) ([#2303](https://github.com/Attraccess/Attraccess/pull/2303))
- **billing:** cap cumulative refunds, admin transaction read, amount bounds (ATT-1229, ATT-1329, ATT-1238) ([#2346](https://github.com/Attraccess/Attraccess/pull/2346))
- **build:** get main's nightly typecheck and build jobs passing again ([#2049](https://github.com/Attraccess/Attraccess/pull/2049))
- **build:** copy package.json into the plugin frontend library builds ([#2229](https://github.com/Attraccess/Attraccess/pull/2229))
- **ci:** narrow the WAGO runtime version gate so dependency PRs can merge (ATT-1078, ATT-1147) ([#2057](https://github.com/Attraccess/Attraccess/pull/2057))
- **ci:** reduce Renovate memory use on the Mend-hosted job ([#2091](https://github.com/Attraccess/Attraccess/pull/2091))
- **ci:** cancel a pull request's superseded run when it is pushed again ([#2161](https://github.com/Attraccess/Attraccess/pull/2161))
- **ci:** decide the WAGO runtime-version gate from the built runtime bundle (ATT-1156) ([#2166](https://github.com/Attraccess/Attraccess/pull/2166))
- **ci:** run plugin tests outside the production env ([#2237](https://github.com/Attraccess/Attraccess/pull/2237))
- **deps:** update dependency @internationalized/date to v3.12.4 ([#1954](https://github.com/Attraccess/Attraccess/pull/1954))
- **deps:** update dependency react-router-dom to v7.18.4 ([#1956](https://github.com/Attraccess/Attraccess/pull/1956))
- **deps:** update dependency express to v4.22.3 ([#1955](https://github.com/Attraccess/Attraccess/pull/1955))
- **deps:** update nx monorepo to v22.7.12 ([#1957](https://github.com/Attraccess/Attraccess/pull/1957))
- **deps:** update dependency ipaddr.js to v2.5.0 ([#2093](https://github.com/Attraccess/Attraccess/pull/2093))
- **deps:** combine dependency updates (Node 26, pnpm 12, Nx 24, Nest 12, …) ([#2207](https://github.com/Attraccess/Attraccess/pull/2207))
- ⚠️  **deps:** get pnpm audit to 0 advisories (ATT-1313) ([#2239](https://github.com/Attraccess/Attraccess/pull/2239))
- **deps:** drop stray pruned api lockfile, bump hello-world example vite (ATT-1367) ([#2257](https://github.com/Attraccess/Attraccess/pull/2257))
- **deps:** update to tar 8 and minimatch 11.0.8 (ATT-1475) ([#2368](https://github.com/Attraccess/Attraccess/pull/2368))
- **deps:** remove glob 7 and 8 and update minimatch to 11.0.10 ([#2388](https://github.com/Attraccess/Attraccess/pull/2388))
- **email:** restore full-height visual editors ([#1904](https://github.com/Attraccess/Attraccess/pull/1904))
- **flows:** fall back to schema labels in flow logs (ATT-1125) ([#1916](https://github.com/Attraccess/Attraccess/pull/1916))
- **flows:** document that a takeover skips Usage Stopped; bill in the Takeover flow (ATT-1261) ([#2246](https://github.com/Attraccess/Attraccess/pull/2246))
- **flows:** MQTT Send Message can wait for the device's reply ([#2318](https://github.com/Attraccess/Attraccess/pull/2318))
- **flows:** delete a node's edges with the node (ATT-1420) ([#2328](https://github.com/Attraccess/Attraccess/pull/2328))
- **frontend:** respect output handle order in flow auto-align ([#1889](https://github.com/Attraccess/Attraccess/pull/1889))
- **frontend:** Approve works after an ?enroll= link or the web flasher found the reader ([#2046](https://github.com/Attraccess/Attraccess/pull/2046))
- **frontend:** top-align unauthorized form on mobile so auth CTA is reachable ([#2052](https://github.com/Attraccess/Attraccess/pull/2052))
- **frontend:** confirm-delete-account must not delete on load (ATT-1233) ([#2179](https://github.com/Attraccess/Attraccess/pull/2179))
- **frontend:** translate invite and registration user errors (ATT-1248) ([#2187](https://github.com/Attraccess/Attraccess/pull/2187))
- **frontend:** show a discovery-specific error when OIDC auto-discovery fails (ATT-1245) ([#2194](https://github.com/Attraccess/Attraccess/pull/2194))
- **frontend:** keep long-press paste working and replace the install pop-up (ATT-1150) ([#2217](https://github.com/Attraccess/Attraccess/pull/2217))
- **frontend:** keep auth CTAs reachable on small phones, incl. verify-email (ATT-1281) ([#2055](https://github.com/Attraccess/Attraccess/pull/2055))
- **frontend:** unique keys for flow node preview rows (ATT-1264) ([#2251](https://github.com/Attraccess/Attraccess/pull/2251))
- **frontend:** open usage details from the project usage history (ATT-1259) ([#2250](https://github.com/Attraccess/Attraccess/pull/2250))
- **frontend:** plugins table width, SSO icon-button labels, audit prefix error (ATT-1234) ([#2254](https://github.com/Attraccess/Attraccess/pull/2254))
- **frontend:** a failed current-user load no longer looks like a sign-out (ATT-1280) ([#2307](https://github.com/Attraccess/Attraccess/pull/2307))
- **frontend:** give the range suggestion helper its own file name (ATT-1419) ([#2326](https://github.com/Attraccess/Attraccess/pull/2326))
- **frontend:** loading, error and navigation states (ATT-1337 ATT-1333 ATT-1330 ATT-1331 ATT-1442 ATT-1443 ATT-1424) ([#2347](https://github.com/Attraccess/Attraccess/pull/2347))
- ⚠️  **maintenance:** a maintenance is active until finished; endTime is only the expected end ([#2378](https://github.com/Attraccess/Attraccess/pull/2378))
- **matter:** add plugin publish target and deflake sidecar lifecycle test (ATT-1001) ([#2095](https://github.com/Attraccess/Attraccess/pull/2095))
- **mcp:** QA and code review fixes for the MCP server and OAuth (ATT-920) ([#2214](https://github.com/Attraccess/Attraccess/pull/2214))
- **monitoring:** clean up legacy Pushover receivers (ATT-597) ([#1953](https://github.com/Attraccess/Attraccess/pull/1953))
- **nfc-emulator:** keep the card session while the reader relays to the server ([#2169](https://github.com/Attraccess/Attraccess/pull/2169))
- **plugins:** require host 1.11.0-beta.3 for the paid Wago and Reservations plugins (ATT-1282) ([#2236](https://github.com/Attraccess/Attraccess/pull/2236))
- **plugins:** declare READER_UI in the reservations npm manifest (ATT-1364) ([#2256](https://github.com/Attraccess/Attraccess/pull/2256))
- **plugins:** raise the versions of the five plugins changed since 1.11.0-beta.0 (ATT-1373) ([#2263](https://github.com/Attraccess/Attraccess/pull/2263))
- **plugins:** raise the Shelly plugin version to 0.3.0 for the Bluetooth setup (ATT-502) ([#2294](https://github.com/Attraccess/Attraccess/pull/2294))
- **plugins:** let adopted 1.x tables keep their names under the npm package name (ATT-1402) ([#2304](https://github.com/Attraccess/Attraccess/pull/2304))
- **plugins:** matter event stream loses no events published right after connecting ([#2344](https://github.com/Attraccess/Attraccess/pull/2344))
- **plugins:** match Matter plugin and sidecar releases on major.minor.patch so npm installs connect (ATT-1374) ([#2353](https://github.com/Attraccess/Attraccess/pull/2353))
- **plugins:** disable only the plugin that fails during startup (ATT-1428) ([#2349](https://github.com/Attraccess/Attraccess/pull/2349))
- **plugins:** refuse installs the host cannot load and check the npm plugin packages (ATT-1423) ([#2350](https://github.com/Attraccess/Attraccess/pull/2350))
- **plugins-frontend-ui:** stop HTML-escaping translation values by default (ATT-1105) ([#2351](https://github.com/Attraccess/Attraccess/pull/2351))
- **printables:** triple the wall around the keychain card's keyring hole ([#2177](https://github.com/Attraccess/Attraccess/pull/2177))
- **projects:** project pickers search and page through every project (ATT-1453) ([#2383](https://github.com/Attraccess/Attraccess/pull/2383))
- **projects:** project list pages keep a fixed order for equal names (ATT-1499) ([#2390](https://github.com/Attraccess/Attraccess/pull/2390))
- **projects:** projects page pages, searches and sorts every project (ATT-1497) ([#2391](https://github.com/Attraccess/Attraccess/pull/2391))
- **rabbitmq:** remove standalone page and sidebar entry (ATT-1130) ([#1934](https://github.com/Attraccess/Attraccess/pull/1934))
- **release:** allow prerelease versions to be cut and installed ([#2196](https://github.com/Attraccess/Attraccess/pull/2196))
- **release:** publish libraries with an explicit dist-tag and rebuilt dist ([#2199](https://github.com/Attraccess/Attraccess/pull/2199))
- **release:** retry the release push when main moves during Create Release (ATT-1266) ([#2203](https://github.com/Attraccess/Attraccess/pull/2203))
- **release:** add repository to application-models so npm provenance accepts it (ATT-1384) ([#2276](https://github.com/Attraccess/Attraccess/pull/2276))
- **resources:** show inherited introductions in People tab ([#1905](https://github.com/Attraccess/Attraccess/pull/1905))
- **security:** update Companion to Node 24 and share runtime build version ([#2011](https://github.com/Attraccess/Attraccess/pull/2011))
- **tooling:** reliable pre-commit hook with CRAP scoring as plain Nx targets ([#2090](https://github.com/Attraccess/Attraccess/pull/2090))
- **tooling:** re-anchor cached coverage paths in crap-score ([#2162](https://github.com/Attraccess/Attraccess/pull/2162))
- **ui:** align checkbox controls with their labels ([#1909](https://github.com/Attraccess/Attraccess/pull/1909))
- **ui:** raise field border contrast to WCAG 3:1 (ATT-856) ([#2252](https://github.com/Attraccess/Attraccess/pull/2252))
- **usage:** prevent orphan sessions from blocking resources (ATT-1111) ([#1938](https://github.com/Attraccess/Attraccess/pull/1938))
- **usage:** an ended session's project change updates other open tabs (ATT-1498) ([#2392](https://github.com/Attraccess/Attraccess/pull/2392))
- **usage:** the usage drawer hides billing when the billing module is not licensed (ATT-1503) ([#2395](https://github.com/Attraccess/Attraccess/pull/2395))
- **usage:** the usage drawer calls a session without a project "No project" (ATT-1504) ([#2394](https://github.com/Attraccess/Attraccess/pull/2394))
- **users:** make email uniqueness case-insensitive (ATT-1246) ([#2188](https://github.com/Attraccess/Attraccess/pull/2188))
- **wago:** recover plugin loading and simplify commissioning ([#1881](https://github.com/Attraccess/Attraccess/pull/1881))
- **wago:** hide finished commissioning progress, explain runtime updates ([#1896](https://github.com/Attraccess/Attraccess/pull/1896))
- **wago:** self-heal the RTU bus after a failed read ([#1897](https://github.com/Attraccess/Attraccess/pull/1897))
- **wago:** replace resource diagnostics dump with a focused warning card ([#1899](https://github.com/Attraccess/Attraccess/pull/1899))
- **wago:** keep output card contents visible on hover (ATT-1129) ([#1935](https://github.com/Attraccess/Attraccess/pull/1935))
- **wago:** recover CC100 MQTT and clean up OTA images ([#1973](https://github.com/Attraccess/Attraccess/pull/1973))
- **wago:** consolidate CC100 runtime into plugin project ([#1884](https://github.com/Attraccess/Attraccess/pull/1884))
- **wago:** remove two plugin-wago test flakes at their production root causes ([#2059](https://github.com/Attraccess/Attraccess/pull/2059))
- **wago:** skip native install scripts in the CC100 runtime image build (ATT-1362) ([#2255](https://github.com/Attraccess/Attraccess/pull/2255))
- **wago:** fix front-panel labels and dialog, prune unused locale keys (ATT-1353, ATT-1355) ([#2348](https://github.com/Attraccess/Attraccess/pull/2348))
- **wago:** CC100 hardware-test fixes and WAGO follow-ups ([#2334](https://github.com/Attraccess/Attraccess/pull/2334))
- ⚠️  **wago:** resources.update is the only WAGO permission (ATT-1444) ([#2367](https://github.com/Attraccess/Attraccess/pull/2367))

### 🔥 Performance

- **docker:** shrink the server image, which no longer ships curl, wget, git or compilers ([#2316](https://github.com/Attraccess/Attraccess/pull/2316))

### ⚠️  Breaking Changes

- **flows:** several named flows per resource (ATT-1204)  ([#2397](https://github.com/Attraccess/Attraccess/pull/2397))
  GET/PUT /resources/{id}/flow are removed; use
  /resources/{id}/flows and /resources/{id}/flows/{flowId}/canvas. The log
  endpoints /resources/{id}/flow/logs* are replaced by
  /resources/{id}/flows/logs* (one log per resource, filter with ?flowId=).
  Plugin SDK: flowId of PluginFlowNodeSchemaContext and PluginFlowNodeReference
  now holds the flow of resource flows too (was null), and excludeFlowId also
  excludes resource flows; tell resource and global flows apart by resourceId
  or flowScope.
- **api:** responses and flows name other users with a user summary only (ATT-1449)  ([#2393](https://github.com/Attraccess/Attraccess/pull/2393))
  flow payloads no longer carry user e-mail, credit balance,
  billing factor or account timestamps, nor billingTransaction and the session
  billingFactor. Embedded users in API responses lose every account field but
  the summary; deletedAt becomes isDeleted.
- **maintenance:** a maintenance is active until finished; endTime is only the expected end  ([#2378](https://github.com/Attraccess/Attraccess/pull/2378))
  an endTime sent with POST /api/resources/:id/maintenances no
  longer ends the maintenance. It stays active, blocking the resource, until
  POST .../maintenances/:id/finish is called. Rows created before the upgrade
  with a past endTime are marked completed by the migration.
- **wago:** resources.update is the only WAGO permission (ATT-1444)  ([#2367](https://github.com/Attraccess/Attraccess/pull/2367))
  users and API tokens that reached WAGO only through
  `system.settings.manage` lose access; give them a role with
  `resources.update`. Resource managers and `resources.update` API tokens
  can now commission, rotate credentials, remove controllers, change
  networks, retry runtime updates and use root recovery.
- **balena:** require a backup setup before Attraccess starts, add backup alerts  ([#2339](https://github.com/Attraccess/Attraccess/pull/2339))
  on balena, Attraccess no longer starts until the backup sidecar has its
  settings (BACKUP_REPOSITORY and BACKUP_PASSWORD; the database URL and any optional settings
  must be valid) or BACKUP_DISABLED=true is set. The target credentials are needed for backups
  to work, but the start does not check them. This includes 2.0-beta devices whose sidecar was
  never configured.
- **plugins:** opt-in scheduled plugin auto-updates, working nightly plugins and a real-host publish check  ([#2312](https://github.com/Attraccess/Attraccess/pull/2312))
  POST /api/plugins/update-policy takes automaticUpdates and schedule instead of
  maintenanceWindow, mode no longer accepts off, and stored policies come out switched off.
- **flows:** record flow logs automatically while the flow editor is in use  ([#2323](https://github.com/Attraccess/Attraccess/pull/2323))
  the API operations startFlowLogRecording,
  stopFlowLogRecording, startGlobalFlowLogRecording and
  stopGlobalFlowLogRecording are removed. Use keepFlowLogRecordingAlive and
  keepGlobalFlowLogRecordingAlive (POST .../logs/recording/keep-alive).
- **api:** move SQLite data to PostgreSQL inside the normal migrations (ATT-1386)  ([#2280](https://github.com/Attraccess/Attraccess/pull/2280))
  `node dist/apps/api/main.js transfer-sqlite` no longer exists,
  and plugin data of a SQLite installation is not moved to PostgreSQL.
- define forms once and apply them to a resource, a group or every resource (ATT-796)  ([#2261](https://github.com/Attraccess/Attraccess/pull/2261))
  the per-resource form endpoints POST /api/resources/{resourceId}/forms and
  GET/PUT/DELETE /api/resources/{resourceId}/forms/{formId} are replaced by POST /api/forms and
  GET/PUT/DELETE /api/forms/{formId}; form bodies need a scope. GET
  /api/resources/{resourceId}/forms returns ResourceApplicableFormDto[]. Deleting a form keeps
  its submissions.
- replace SQLite with PostgreSQL, automatic transfer on first boot (ATT-584)  ([#2248](https://github.com/Attraccess/Attraccess/pull/2248))
  PostgreSQL is required; SQLite data is migrated automatically on first boot
- **attractap:** P-256-only reader auth, reader tokens removed, eFuse report and secured state (ATT-1207)  ([#2249](https://github.com/Attraccess/Attraccess/pull/2249))
- **deps:** get pnpm audit to 0 advisories (ATT-1313)  ([#2239](https://github.com/Attraccess/Attraccess/pull/2239))
  `@attraccess/react-query-client` is now generated with @7nohe/openapi-react-query-codegen 3. Hooks lose the service prefix, parameters are `{path, query, body}`, mutation hooks take `(mutationKey, options)`, service classes are replaced by SDK functions, and `OpenAPI.*` configuration is replaced by `client.setConfig`. Plugin frontends must migrate their calls.
- **api:** only approved websites may use a browser session (ATT-1167)  ([#2029](https://github.com/Attraccess/Attraccess/pull/2029))
  `GET /api/auth/session/refresh` was removed, use `POST`.
  Scripts that send the browser session cookie must send an approved `Origin`
  header on writes. Behind a reverse proxy that rewrites the host or terminates
  TLS, set ATTRACCESS_URL (or TRUST_PROXY with forwarded headers) before
  upgrading, or browser writes, including sign-in, are refused.

### ❤️ Thank You

- Bob @bobs-factory
- Giesela-Bot @Giesela-Bot
- Jan Jaap @jappyjan
- Marcel Verdult
- Rocky

## 2.0.0-beta.1 (2026-11-21)

### 🚀 Features

- ⚠️  replace SQLite with PostgreSQL, automatic transfer on first boot (ATT-584) ([#2248](https://github.com/Attraccess/Attraccess/pull/2248))
- warn before leaving the flow editor with unsaved changes (ATT-1356) ([#2268](https://github.com/Attraccess/Attraccess/pull/2268))
- ⚠️  define forms once and apply them to a resource, a group or every resource (ATT-796) ([#2261](https://github.com/Attraccess/Attraccess/pull/2261))
- **matter:** tabbed administration page under Devices (ATT-997) ([#2259](https://github.com/Attraccess/Attraccess/pull/2259))
- **status-wall:** live big-screen status walls plugin ([#2278](https://github.com/Attraccess/Attraccess/pull/2278))

### 🩹 Fixes

- short flow node validation errors that stay inside the card (ATT-1352) ([#2267](https://github.com/Attraccess/Attraccess/pull/2267))
- no console warnings on flow editor pages (React Flow #002, PressResponder) (ATT-1359) ([#2266](https://github.com/Attraccess/Attraccess/pull/2266), [#002](https://github.com/Attraccess/Attraccess/issues/002))
- configure the license in Settings only, HIL stores it through the API (ATT-584) ([#2273](https://github.com/Attraccess/Attraccess/pull/2273))
- **attractap:** renew the Wi-Fi association when the server stays unreachable on a live link (ATT-1366) ([#2264](https://github.com/Attraccess/Attraccess/pull/2264))
- **attractap:** hide Unlatch when the door has no separate unlatch (ATT-1272) ([#2270](https://github.com/Attraccess/Attraccess/pull/2270))
- **attractap:** answer a refused card once per presentation (ATT-882) ([#2271](https://github.com/Attraccess/Attraccess/pull/2271))
- **release:** add repository to application-models so npm provenance accepts it (ATT-1384) ([#2276](https://github.com/Attraccess/Attraccess/pull/2276))

### ⚠️  Breaking Changes

- define forms once and apply them to a resource, a group or every resource (ATT-796)  ([#2261](https://github.com/Attraccess/Attraccess/pull/2261))
  the per-resource form endpoints POST /api/resources/{resourceId}/forms and
  GET/PUT/DELETE /api/resources/{resourceId}/forms/{formId} are replaced by POST /api/forms and
  GET/PUT/DELETE /api/forms/{formId}; form bodies need a scope. GET
  /api/resources/{resourceId}/forms returns ResourceApplicableFormDto[]. Deleting a form keeps
  its submissions.
- replace SQLite with PostgreSQL, automatic transfer on first boot (ATT-584)  ([#2248](https://github.com/Attraccess/Attraccess/pull/2248))
  PostgreSQL is required; SQLite data is migrated automatically on first boot

### ❤️ Thank You

- Jan Jaap @jappyjan

## 2.0.0-beta.0 (2026-11-20)

### 🚀 Features

- unified table row actions and ConfirmableButton (ATT-560) ([#2253](https://github.com/Attraccess/Attraccess/pull/2253))
- access-only doors, plugin readers and BLE advertisement watch (ATT-1307) ([#2240](https://github.com/Attraccess/Attraccess/pull/2240))
- ⚠️  **attractap:** P-256-only reader auth, reader tokens removed, eFuse report and secured state (ATT-1207) ([#2249](https://github.com/Attraccess/Attraccess/pull/2249))
- **auth:** check-your-email registration screen, change unverified email, drop optional 2FA prompt (ATT-838) ([#2258](https://github.com/Attraccess/Attraccess/pull/2258))

### 🩹 Fixes

- **attractap:** steady display under load, less internal RAM, safer firmware updates ([#2260](https://github.com/Attraccess/Attraccess/pull/2260))
- **deps:** drop stray pruned api lockfile, bump hello-world example vite (ATT-1367) ([#2257](https://github.com/Attraccess/Attraccess/pull/2257))
- **flows:** document that a takeover skips Usage Stopped; bill in the Takeover flow (ATT-1261) ([#2246](https://github.com/Attraccess/Attraccess/pull/2246))
- **frontend:** plugins table width, SSO icon-button labels, audit prefix error (ATT-1234) ([#2254](https://github.com/Attraccess/Attraccess/pull/2254))
- **plugins:** raise the versions of the five plugins changed since 1.11.0-beta.0 (ATT-1373) ([#2263](https://github.com/Attraccess/Attraccess/pull/2263))

### ⚠️  Breaking Changes

- **attractap:** P-256-only reader auth, reader tokens removed, eFuse report and secured state (ATT-1207)  ([#2249](https://github.com/Attraccess/Attraccess/pull/2249))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.11.0-beta.4 (2026-11-19)

### 🩹 Fixes

- **attractap-lab:** publish the flashed reader ELF, not the OTA rebuild's (ATT-1340) ([#2243](https://github.com/Attraccess/Attraccess/pull/2243))
- **frontend:** unique keys for flow node preview rows (ATT-1264) ([#2251](https://github.com/Attraccess/Attraccess/pull/2251))
- **frontend:** open usage details from the project usage history (ATT-1259) ([#2250](https://github.com/Attraccess/Attraccess/pull/2250))
- **plugins:** declare READER_UI in the reservations npm manifest (ATT-1364) ([#2256](https://github.com/Attraccess/Attraccess/pull/2256))
- **ui:** raise field border contrast to WCAG 3:1 (ATT-856) ([#2252](https://github.com/Attraccess/Attraccess/pull/2252))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.11.0-beta.3 (2026-11-18)

### 🚀 Features

- **attractap:** raise plugin BLE throughput for bulk transfers (ATT-1296) ([#2233](https://github.com/Attraccess/Attraccess/pull/2233))
- **plugins:** license modules and license terms for plugins (ATT-1282) ([#2220](https://github.com/Attraccess/Attraccess/pull/2220))
- **plugins:** let plugins authenticate cards over their own card channel (ATT-1310) ([#2232](https://github.com/Attraccess/Attraccess/pull/2232))

### 🩹 Fixes

- **api:** let @peculiar/x509 3 coexist with @simplewebauthn's x509 2 so readers can pair (ATT-1312) ([#2234](https://github.com/Attraccess/Attraccess/pull/2234))
- **attractap-lab:** count a reader with no resources as idle in the HIL reset ([#2235](https://github.com/Attraccess/Attraccess/pull/2235))
- **ci:** run plugin tests outside the production env ([#2237](https://github.com/Attraccess/Attraccess/pull/2237))
- ⚠️  **deps:** get pnpm audit to 0 advisories (ATT-1313) ([#2239](https://github.com/Attraccess/Attraccess/pull/2239))
- **plugins:** require host 1.11.0-beta.3 for the paid Wago and Reservations plugins (ATT-1282) ([#2236](https://github.com/Attraccess/Attraccess/pull/2236))

### ⚠️  Breaking Changes

- **deps:** get pnpm audit to 0 advisories (ATT-1313)  ([#2239](https://github.com/Attraccess/Attraccess/pull/2239))
  `@attraccess/react-query-client` is now generated with @7nohe/openapi-react-query-codegen 3. Hooks lose the service prefix, parameters are `{path, query, body}`, mutation hooks take `(mutationKey, options)`, service classes are replaced by SDK functions, and `OpenAPI.*` configuration is replaced by `client.setConfig`. Plugin frontends must migrate their calls.

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.11.0-beta.2 (2026-11-17)

### 🚀 Features

- plugin BLE through Attractap readers: session protocol, notifications, cancellation (ATT-1033, ATT-1036) ([#2222](https://github.com/Attraccess/Attraccess/pull/2222))
- **rbac:** plugin-declared permissions, Matter/Thread and RabbitMQ keys (ATT-1003) ([#2216](https://github.com/Attraccess/Attraccess/pull/2216))

### 🩹 Fixes

- **api:** answer absolute-form cdn directory requests with 404, not 500 ([#2230](https://github.com/Attraccess/Attraccess/pull/2230))
- **api:** avoid SQLITE_BUSY deadlock from main reads in lifecycle transactions ([#2227](https://github.com/Attraccess/Attraccess/pull/2227))
- **api:** return 404 for empty-authority request targets ([#2228](https://github.com/Attraccess/Attraccess/pull/2228))
- **attractap-lab:** keep a Touch V1 on through its power-bank cutoff after flashing ([#2224](https://github.com/Attraccess/Attraccess/pull/2224))
- **build:** copy package.json into the plugin frontend library builds ([#2229](https://github.com/Attraccess/Attraccess/pull/2229))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.11.0-beta.1 (2026-11-17)

### 🚀 Features

- mount the private cesentry repository as an optional submodule (ATT-1252) ([#2191](https://github.com/Attraccess/Attraccess/pull/2191))
- personal dashboard with pinned pages and resources (ATT-893) ([#2205](https://github.com/Attraccess/Attraccess/pull/2205))
- **api:** expose the REST API as an MCP server with OAuth (ATT-920) ([#1888](https://github.com/Attraccess/Attraccess/pull/1888))
- **attractap:** network status screen in the maintenance drawer (ATT-1273) ([#2206](https://github.com/Attraccess/Attraccess/pull/2206))
- **attractap:** upload coredumps larger than 32 KiB in chunks (ATT-1144) ([#2211](https://github.com/Attraccess/Attraccess/pull/2211))
- **billing:** bill shared machines per person (ATT-1191) ([#2193](https://github.com/Attraccess/Attraccess/pull/2193))
- **plugins:** define the plugin BLE transport contract (ATT-1032) ([#2215](https://github.com/Attraccess/Attraccess/pull/2215))
- **reservations:** book one slot per reservation on shared machines (ATT-1197) ([#2195](https://github.com/Attraccess/Attraccess/pull/2195))

### 🩹 Fixes

- stop SQLITE_BUSY on Matter settings saves and stabilize test infrastructure ([#2202](https://github.com/Attraccess/Attraccess/pull/2202))
- **api:** report upstream discovery statuses and certificate errors as 502 (ATT-1243) ([#2185](https://github.com/Attraccess/Attraccess/pull/2185))
- **api:** classify all Node certificate verification codes (ATT-1243) ([#2200](https://github.com/Attraccess/Attraccess/pull/2200))
- **api:** make password reset and verification links single-use (ATT-1237) ([#2184](https://github.com/Attraccess/Attraccess/pull/2184))
- **api:** keep the Valkey password out of the shared client's logs (ATT-1242) ([#2186](https://github.com/Attraccess/Attraccess/pull/2186))
- **api:** stop main-connection SQLite writes failing with SQLITE_BUSY (ATT-1257) ([#2204](https://github.com/Attraccess/Attraccess/pull/2204))
- **api:** return 403 when invites exceed the license user limit (ATT-1247) ([#2189](https://github.com/Attraccess/Attraccess/pull/2189))
- **api:** start and keep serving when Valkey is configured but unreachable (ATT-1244) ([#2190](https://github.com/Attraccess/Attraccess/pull/2190))
- **api:** give resend-verification-email its own audit action and rate-limit scope (ATT-1260) ([#2210](https://github.com/Attraccess/Attraccess/pull/2210))
- **api:** remove the staging folder after a plugin ZIP upload (ATT-1262) ([#2218](https://github.com/Attraccess/Attraccess/pull/2218))
- **api:** isolate concurrent transactions on the main SQLite connection (ATT-1269) ([#2213](https://github.com/Attraccess/Attraccess/pull/2213))
- **api:** show plugin name for deleted/retried plugin archives in audit log (ATT-1263) ([#2209](https://github.com/Attraccess/Attraccess/pull/2209))
- **attractap-lab:** power-cycle button-powered readers before quarantine (ATT-1265) ([#2201](https://github.com/Attraccess/Attraccess/pull/2201))
- **deps:** combine dependency updates (Node 26, pnpm 12, Nx 24, Nest 12, …) ([#2207](https://github.com/Attraccess/Attraccess/pull/2207))
- **frontend:** show a discovery-specific error when OIDC auto-discovery fails (ATT-1245) ([#2194](https://github.com/Attraccess/Attraccess/pull/2194))
- **frontend:** keep long-press paste working and replace the install pop-up (ATT-1150) ([#2217](https://github.com/Attraccess/Attraccess/pull/2217))
- **frontend:** keep auth CTAs reachable on small phones, incl. verify-email (ATT-1281) ([#2055](https://github.com/Attraccess/Attraccess/pull/2055))
- **mcp:** QA and code review fixes for the MCP server and OAuth (ATT-920) ([#2214](https://github.com/Attraccess/Attraccess/pull/2214))
- **release:** publish libraries with an explicit dist-tag and rebuilt dist ([#2199](https://github.com/Attraccess/Attraccess/pull/2199))
- **release:** retry the release push when main moves during Create Release (ATT-1266) ([#2203](https://github.com/Attraccess/Attraccess/pull/2203))

### ❤️ Thank You

- Giesela-Bot @Giesela-Bot
- Jan Jaap @jappyjan

## 1.11.0-beta.0 (2026-11-14)

### 🚀 Features

- add independent date and time formatting locale (ATT-1109) ([#1986](https://github.com/Attraccess/Attraccess/pull/1986))
- add mass introduction QR codes and reader scan (ATT-1151) ([#2021](https://github.com/Attraccess/Attraccess/pull/2021))
- parallel sessions on one machine (ATT-1189) ([#2047](https://github.com/Attraccess/Attraccess/pull/2047))
- MQTT message explorer in core + RabbitMQ connections and stats (ATT-523/524/525) ([#2101](https://github.com/Attraccess/Attraccess/pull/2101))
- **ATT-37:** add configurable CSV export templates ([#1353](https://github.com/Attraccess/Attraccess/pull/1353))
- **api:** add configurable log destinations (ATT-1119) ([#1910](https://github.com/Attraccess/Attraccess/pull/1910))
- **api:** require sign-in for activity and access-list reads and add resource activity visibility (ATT-1149) ([#2028](https://github.com/Attraccess/Attraccess/pull/2028))
- ⚠️  **api:** only approved websites may use a browser session (ATT-1167) ([#2029](https://github.com/Attraccess/Attraccess/pull/2029))
- **api:** make auth security and audit collaborators required (ATT-1222) ([#2168](https://github.com/Attraccess/Attraccess/pull/2168))
- **attractap:** show live usage statistics (ATT-1126) ([#1918](https://github.com/Attraccess/Attraccess/pull/1918))
- **attractap:** allow admins to manage user RFID cards (ATT-1128) ([#1939](https://github.com/Attraccess/Attraccess/pull/1939))
- **attractap:** add full-screen session completion summary ([#1987](https://github.com/Attraccess/Attraccess/pull/1987))
- **attractap:** show a wall clock on idle reader screens ([#1994](https://github.com/Attraccess/Attraccess/pull/1994))
- **attractap:** add project search on readers (ATT-1136) ([#2017](https://github.com/Attraccess/Attraccess/pull/2017))
- **attractap:** add configurable NFC card emulator (ATT-894) ([#1705](https://github.com/Attraccess/Attraccess/pull/1705))
- **attractap:** one reader pairing and enrollment flow (ATT-1165, ATT-1168, ATT-1170, ATT-1171) ([#2040](https://github.com/Attraccess/Attraccess/pull/2040))
- **attractap:** plugin-provided UI, start confirmation hooks and Lite feedback on readers (ATT-1187) ([#2050](https://github.com/Attraccess/Attraccess/pull/2050))
- **attractap:** secure firmware profile, build gates and lab secure reader (ATT-1166, slice 1) ([#2030](https://github.com/Attraccess/Attraccess/pull/2030), [#2060](https://github.com/Attraccess/Attraccess/issues/2060))
- **attractap:** lab-signed parking image for secure lab readers (ATT-1166) ([#2061](https://github.com/Attraccess/Attraccess/pull/2061), [#2060](https://github.com/Attraccess/Attraccess/issues/2060))
- **attractap:** card checks on the server (ATT-1145 part 1) ([#2039](https://github.com/Attraccess/Attraccess/pull/2039), [#2090](https://github.com/Attraccess/Attraccess/issues/2090))
- **attractap:** server Secure Boot keys, signed images, secure image packaging and Reader security page (ATT-1206) ([#2100](https://github.com/Attraccess/Attraccess/pull/2100))
- **attractap-lab:** add reusable headless hardware lab ([#2012](https://github.com/Attraccess/Attraccess/pull/2012))
- **attractap-lab:** show live camera views on dashboard place pages ([#2020](https://github.com/Attraccess/Attraccess/pull/2020))
- **attractap-lab:** erase and park readers as soon as they are released ([#2022](https://github.com/Attraccess/Attraccess/pull/2022))
- **attractap-lab:** make lab dashboard usable on phones ([#2041](https://github.com/Attraccess/Attraccess/pull/2041))
- **attractap-lab:** power the Touch V1 with its NFC emulator and test both readers in CI ([#2043](https://github.com/Attraccess/Attraccess/pull/2043))
- **attractap-lab:** park secure lab readers with a lab-signed image (ATT-1166) ([#2060](https://github.com/Attraccess/Attraccess/pull/2060))
- **attractap-lab:** power-cycle the Touch V2 through a USB power switch the lab host controls ([#2171](https://github.com/Attraccess/Attraccess/pull/2171))
- **audit:** record every flow change in the audit log (ATT-1228) ([#2178](https://github.com/Attraccess/Attraccess/pull/2178), [#1](https://github.com/Attraccess/Attraccess/issues/1))
- **auth:** support central logout for OIDC and SAML ([#1989](https://github.com/Attraccess/Attraccess/pull/1989))
- **auth:** rate-limit SSO account linking and make link tokens single-use (ATT-1223) ([#2158](https://github.com/Attraccess/Attraccess/pull/2158))
- **billing:** flow-defined energy meters with automatic per-kWh billing (ATT-1101) ([#1895](https://github.com/Attraccess/Attraccess/pull/1895))
- **billing:** show billing summary when a session ends ([#1908](https://github.com/Attraccess/Attraccess/pull/1908))
- **crap:** enforce the CRAP score limit ([#1887](https://github.com/Attraccess/Attraccess/pull/1887))
- **flows:** show plugin-supplied summaries on flow canvas nodes ([#1898](https://github.com/Attraccess/Attraccess/pull/1898), [#1890](https://github.com/Attraccess/Attraccess/issues/1890), [#1895](https://github.com/Attraccess/Attraccess/issues/1895))
- **flows:** add template arithmetic and document core nodes ([#1915](https://github.com/Attraccess/Attraccess/pull/1915))
- **flows:** flows for shared machines (ATT-1190) ([#2054](https://github.com/Attraccess/Attraccess/pull/2054))
- **flows:** global flows (ATT-175) ([#2098](https://github.com/Attraccess/Attraccess/pull/2098))
- **frontend:** simplify password strength indicator to a colored meter ([#2018](https://github.com/Attraccess/Attraccess/pull/2018))
- **frontend:** align all confirm/alert/status dialogs on StatusDialog and share UI between core and plugins (ATT-1162) ([#2023](https://github.com/Attraccess/Attraccess/pull/2023))
- **frontend:** PWA update indicator (ATT-1198) ([#2096](https://github.com/Attraccess/Attraccess/pull/2096))
- **history:** link billing and usage details (ATT-1108) ([#1917](https://github.com/Attraccess/Attraccess/pull/1917))
- **i18n:** add system language defaults and Attractap translations ([#1886](https://github.com/Attraccess/Attraccess/pull/1886))
- **lint:** extend no-service-inheritance to undecorated classes (ATT-1235) ([#2180](https://github.com/Attraccess/Attraccess/pull/2180))
- **lint:** reject import cycles and break the existing ones (ATT-1214) ([#2172](https://github.com/Attraccess/Attraccess/pull/2172))
- **live-updates:** bundle core and plugin UI streams ([#1919](https://github.com/Attraccess/Attraccess/pull/1919))
- **matter:** versioned sidecar contract, sidecar app and Matter plugin (ATT-999) ([#2027](https://github.com/Attraccess/Attraccess/pull/2027), [#1997](https://github.com/Attraccess/Attraccess/issues/1997))
- **matter:** secure plugin-to-sidecar connectivity and compatibility (ATT-1001) ([#2058](https://github.com/Attraccess/Attraccess/pull/2058))
- **matter:** device endpoint profile and state model (ATT-996) ([#2173](https://github.com/Attraccess/Attraccess/pull/2173))
- **matter:** persist fabric identity and encrypted backup/restore (ATT-998) ([#2176](https://github.com/Attraccess/Attraccess/pull/2176))
- **meters:** replace energy metering with generic consumption billing ([#1928](https://github.com/Attraccess/Attraccess/pull/1928))
- **monitoring:** separate Attractap power-on resets from crash alerts (ATT-1148) ([#2038](https://github.com/Attraccess/Attraccess/pull/2038))
- **plugins:** share core i18n and translate plugin UIs (ATT-1104) ([#1901](https://github.com/Attraccess/Attraccess/pull/1901))
- **plugins:** support marketplace plugin dependencies (ATT-1117) ([#1913](https://github.com/Attraccess/Attraccess/pull/1913))
- **plugins:** support sidebar groups (ATT-1131) ([#1936](https://github.com/Attraccess/Attraccess/pull/1936))
- **plugins:** publish every plugin change from npm state (ATT-1221) ([#2160](https://github.com/Attraccess/Attraccess/pull/2160))
- **reports:** machine hours and person hours (ATT-1196) ([#2192](https://github.com/Attraccess/Attraccess/pull/2192))
- **reservations:** resource reservations plugin and core plugin hooks (ATT-881) ([#2094](https://github.com/Attraccess/Attraccess/pull/2094))
- **reservations:** Attractap reader integration, footer clock and lock-screen status (ATT-1188, ATT-1225) ([#2097](https://github.com/Attraccess/Attraccess/pull/2097), [#2094](https://github.com/Attraccess/Attraccess/issues/2094))
- **sso:** re-sync OIDC permissions during long-lived sessions ([#2019](https://github.com/Attraccess/Attraccess/pull/2019))
- **sso:** configurable role claim paths for OIDC and SAML (ATT-233) ([#2053](https://github.com/Attraccess/Attraccess/pull/2053))
- **wago:** replace configuration editor with live front panel (ATT-1106) ([#1903](https://github.com/Attraccess/Attraccess/pull/1903))
- **wago:** add build-owned runtime and managed SSH updates ([#1900](https://github.com/Attraccess/Attraccess/pull/1900))
- **wago:** harden commissioning and add managed network changes ([#1912](https://github.com/Attraccess/Attraccess/pull/1912))
- **wago:** add production assurance for the WAGO CC100 integration (ATT-988) ([#2031](https://github.com/Attraccess/Attraccess/pull/2031))

### 🩹 Fixes

- rename NFC cards and source paths to RFID ([#1907](https://github.com/Attraccess/Attraccess/pull/1907))
- preserve localized Intl durations with second precision ([#1972](https://github.com/Attraccess/Attraccess/pull/1972))
- return 502 when OIDC discovery cannot reach the provider (ATT-1231) ([#2183](https://github.com/Attraccess/Attraccess/pull/2183))
- **a11y:** give modals and drawers accessible titles (ATT-720) ([#1951](https://github.com/Attraccess/Attraccess/pull/1951))
- **api:** prevent SQLite contention during resource operations ([#2015](https://github.com/Attraccess/Attraccess/pull/2015))
- **api:** unify SSO account linking and bind SAML users to their provider (ATT-232) ([#2045](https://github.com/Attraccess/Attraccess/pull/2045))
- **api:** handle Valkey invalidation subscriber errors (ATT-1230) ([#2181](https://github.com/Attraccess/Attraccess/pull/2181))
- **api:** return 400 instead of 500 for invalid CSV invite config and taken single-invite identities (ATT-1232) ([#2182](https://github.com/Attraccess/Attraccess/pull/2182))
- **attractap:** restore complete introducer lists (ATT-1113) ([#1906](https://github.com/Attraccess/Attraccess/pull/1906))
- **attractap:** silence desktop simulator tests ([#1946](https://github.com/Attraccess/Attraccess/pull/1946))
- **attractap:** suspend NFC throughout firmware updates ([#2000](https://github.com/Attraccess/Attraccess/pull/2000))
- **attractap:** turn off the V2 backlight on parked lab readers ([#2035](https://github.com/Attraccess/Attraccess/pull/2035))
- **attractap:** finish card key changes whose confirmation was lost; steady the CI hardware tests ([#2037](https://github.com/Attraccess/Attraccess/pull/2037))
- **attractap:** replace popups with full-screen layouts ([#2044](https://github.com/Attraccess/Attraccess/pull/2044), [#2047](https://github.com/Attraccess/Attraccess/issues/2047), [#2050](https://github.com/Attraccess/Attraccess/issues/2050))
- **attractap-lab:** capture per-place camera views without a placeholder crop ([#2016](https://github.com/Attraccess/Attraccess/pull/2016))
- **attractap-lab:** let the janitor actually park readers on the lab host ([#2025](https://github.com/Attraccess/Attraccess/pull/2025))
- **attractap-lab:** wait for the exporter before the janitor claims a reader ([#2026](https://github.com/Attraccess/Attraccess/pull/2026))
- **audit:** stop audit records from being dropped silently (ATT-1212) ([#2159](https://github.com/Attraccess/Attraccess/pull/2159))
- **audit:** retry an audit insert that waited out the SQLite busy timeout (ATT-1212) ([#2170](https://github.com/Attraccess/Attraccess/pull/2170))
- **auth:** sequence 2FA and accept email login ([#1988](https://github.com/Attraccess/Attraccess/pull/1988))
- **auth:** clarify authentication labels in English and German ([#1991](https://github.com/Attraccess/Attraccess/pull/1991))
- **billing:** widen transaction modal and show real kWh/rate for energy items ([#1902](https://github.com/Attraccess/Attraccess/pull/1902))
- **build:** get main's nightly typecheck and build jobs passing again ([#2049](https://github.com/Attraccess/Attraccess/pull/2049), [#2023](https://github.com/Attraccess/Attraccess/issues/2023))
- **ci:** narrow the WAGO runtime version gate so dependency PRs can merge (ATT-1078, ATT-1147) ([#2057](https://github.com/Attraccess/Attraccess/pull/2057))
- **ci:** reduce Renovate memory use on the Mend-hosted job ([#2091](https://github.com/Attraccess/Attraccess/pull/2091))
- **ci:** cancel a pull request's superseded run when it is pushed again ([#2161](https://github.com/Attraccess/Attraccess/pull/2161))
- **ci:** decide the WAGO runtime-version gate from the built runtime bundle (ATT-1156) ([#2166](https://github.com/Attraccess/Attraccess/pull/2166))
- **deps:** update dependency @internationalized/date to v3.12.4 ([#1954](https://github.com/Attraccess/Attraccess/pull/1954))
- **deps:** update dependency react-router-dom to v7.18.4 ([#1956](https://github.com/Attraccess/Attraccess/pull/1956))
- **deps:** update dependency express to v4.22.3 ([#1955](https://github.com/Attraccess/Attraccess/pull/1955))
- **deps:** update nx monorepo to v22.7.12 ([#1957](https://github.com/Attraccess/Attraccess/pull/1957))
- **deps:** update dependency ipaddr.js to v2.5.0 ([#2093](https://github.com/Attraccess/Attraccess/pull/2093), [#2092](https://github.com/Attraccess/Attraccess/issues/2092), [#1971](https://github.com/Attraccess/Attraccess/issues/1971))
- **email:** restore full-height visual editors ([#1904](https://github.com/Attraccess/Attraccess/pull/1904))
- **flows:** fall back to schema labels in flow logs (ATT-1125) ([#1916](https://github.com/Attraccess/Attraccess/pull/1916))
- **frontend:** respect output handle order in flow auto-align ([#1889](https://github.com/Attraccess/Attraccess/pull/1889))
- **frontend:** Approve works after an ?enroll= link or the web flasher found the reader ([#2046](https://github.com/Attraccess/Attraccess/pull/2046))
- **frontend:** top-align unauthorized form on mobile so auth CTA is reachable ([#2052](https://github.com/Attraccess/Attraccess/pull/2052))
- **frontend:** confirm-delete-account must not delete on load (ATT-1233) ([#2179](https://github.com/Attraccess/Attraccess/pull/2179))
- **frontend:** translate invite and registration user errors (ATT-1248) ([#2187](https://github.com/Attraccess/Attraccess/pull/2187))
- **matter:** add plugin publish target and deflake sidecar lifecycle test (ATT-1001) ([#2095](https://github.com/Attraccess/Attraccess/pull/2095))
- **monitoring:** clean up legacy Pushover receivers (ATT-597) ([#1953](https://github.com/Attraccess/Attraccess/pull/1953))
- **nfc-emulator:** keep the card session while the reader relays to the server ([#2169](https://github.com/Attraccess/Attraccess/pull/2169))
- **printables:** triple the wall around the keychain card's keyring hole ([#2177](https://github.com/Attraccess/Attraccess/pull/2177))
- **rabbitmq:** remove standalone page and sidebar entry (ATT-1130) ([#1934](https://github.com/Attraccess/Attraccess/pull/1934))
- **release:** allow prerelease versions to be cut and installed ([#2196](https://github.com/Attraccess/Attraccess/pull/2196))
- **resources:** show inherited introductions in People tab ([#1905](https://github.com/Attraccess/Attraccess/pull/1905))
- **security:** update Companion to Node 24 and share runtime build version ([#2011](https://github.com/Attraccess/Attraccess/pull/2011))
- **tooling:** reliable pre-commit hook with CRAP scoring as plain Nx targets ([#2090](https://github.com/Attraccess/Attraccess/pull/2090))
- **tooling:** re-anchor cached coverage paths in crap-score ([#2162](https://github.com/Attraccess/Attraccess/pull/2162))
- **ui:** align checkbox controls with their labels ([#1909](https://github.com/Attraccess/Attraccess/pull/1909))
- **usage:** prevent orphan sessions from blocking resources (ATT-1111) ([#1938](https://github.com/Attraccess/Attraccess/pull/1938))
- **users:** make email uniqueness case-insensitive (ATT-1246) ([#2188](https://github.com/Attraccess/Attraccess/pull/2188))
- **wago:** recover plugin loading and simplify commissioning ([#1881](https://github.com/Attraccess/Attraccess/pull/1881), [#1894](https://github.com/Attraccess/Attraccess/issues/1894))
- **wago:** hide finished commissioning progress, explain runtime updates ([#1896](https://github.com/Attraccess/Attraccess/pull/1896))
- **wago:** self-heal the RTU bus after a failed read ([#1897](https://github.com/Attraccess/Attraccess/pull/1897))
- **wago:** replace resource diagnostics dump with a focused warning card ([#1899](https://github.com/Attraccess/Attraccess/pull/1899))
- **wago:** keep output card contents visible on hover (ATT-1129) ([#1935](https://github.com/Attraccess/Attraccess/pull/1935))
- **wago:** recover CC100 MQTT and clean up OTA images ([#1973](https://github.com/Attraccess/Attraccess/pull/1973))
- **wago:** consolidate CC100 runtime into plugin project ([#1884](https://github.com/Attraccess/Attraccess/pull/1884))
- **wago:** remove two plugin-wago test flakes at their production root causes ([#2059](https://github.com/Attraccess/Attraccess/pull/2059))

### ⚠️  Breaking Changes

- **api:** only approved websites may use a browser session (ATT-1167)  ([#2029](https://github.com/Attraccess/Attraccess/pull/2029))
  `GET /api/auth/session/refresh` was removed, use `POST`.
  Scripts that send the browser session cookie must send an approved `Origin`
  header on writes. Behind a reverse proxy that rewrites the host or terminates
  TLS, set ATTRACCESS_URL (or TRUST_PROXY with forwarded headers) before
  upgrading, or browser writes, including sign-in, are refused.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  * fix(api): close review findings in the cross-site write check (ATT-1167)
  - Only a usable `Bearer` token skips the check. Basic/Negotiate headers that a
    browser or proxy adds on its own no longer let a cookie write through, and
    the unused x-api-key skip is gone.
  - Use Express 5 `req.host` for the served address instead of re-implementing
    its X-Forwarded-Host handling, and drop the second Settings cache (the
    settings store already caches and updates on save). A failed Settings read
    backs off for 5 s instead of hitting the database on every request.
  - Refusal logs show the address Attraccess thinks it was opened at and how to
    approve a website; caller-controlled headers are truncated.
  - logout-everywhere uses the shared check only (the return-URL allowance could
    never add anything).
  - Dev: the Vite proxy keeps the browser's Host, so the dev frontend is
    approved at any port or address and `pnpm serve` no longer needs to pass it.
  - CI: the browser test gates merges and caches Chromium.
  - Tests: fresh session per browser test, an authenticated live-updates stream,
    an approved third website, exempt routes and device websocket through the
    full app, a check over the real exempt handlers, and tighter unit cases.
  - Docs: TLS-terminating proxies as an upgrade check, a sample refusal log line,
    and the ATTRACCESS_URL default fixed.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  * fix(api): bound browser test teardown, sync proxy spec, note x-api-key in docs (ATT-1167)
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  * chore(wago): bump CC100 runtime to 0.2.11 for the Playwright lockfile change (ATT-1167)
  The root package.json and pnpm-lock.yaml changed (Playwright for the
  cross-site browser test), which the runtime release gate counts as
  runtime input.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### ❤️ Thank You

- Bob @bobs-factory
- Claude Opus 5.5
- Claude Opus 5.5 (1M context)
- Claude Sonnet 5.5
- Giesela-Bot @Giesela-Bot
- Jan Jaap @jappyjan
- Rocky

## 1.10.0 (2026-09-24)

### 🚀 Features

- adopt white RAL 5021 branding across the apps ([#1816](https://github.com/Attraccess/Attraccess/pull/1816))
- organize personal account settings with reusable directory ([#1871](https://github.com/Attraccess/Attraccess/pull/1871))
- **ATT-1024:** add operating-timeline verification and operational observability ([#1860](https://github.com/Attraccess/Attraccess/pull/1860))
- **ATT-1025:** derive operating session attribution ([#1773](https://github.com/Attraccess/Attraccess/pull/1773))
- **ATT-1026:** apply operating duration to billing and maintenance ([#1777](https://github.com/Attraccess/Attraccess/pull/1777))
- **ATT-1027:** expose operating duration reporting ([#1799](https://github.com/Attraccess/Attraccess/pull/1799))
- **ATT-1028:** add operating timeline flows ([#1757](https://github.com/Attraccess/Attraccess/pull/1757))
- **ATT-1041:** add CC100 Docker runtime ([#1779](https://github.com/Attraccess/Attraccess/pull/1779))
- **ATT-1047:** improve plugin marketplace UI ([#1794](https://github.com/Attraccess/Attraccess/pull/1794))
- **ATT-1048:** add runnable CC100 simulator ([#1797](https://github.com/Attraccess/Attraccess/pull/1797))
- **ATT-1051:** complete CC100 MQTT enrollment ([#1791](https://github.com/Attraccess/Attraccess/pull/1791))
- **ATT-1052:** secure CC100 commissioning ([#1793](https://github.com/Attraccess/Attraccess/pull/1793))
- **ATT-1053:** reorganize flow node catalog ([#1795](https://github.com/Attraccess/Attraccess/pull/1795))
- **ATT-1056:** implement CC100 packed digital I/O ([#1803](https://github.com/Attraccess/Attraccess/pull/1803))
- **ATT-1057:** use private CA trust for broker management ([#1804](https://github.com/Attraccess/Attraccess/pull/1804))
- **ATT-1057:** add recoverable CC100 runtime installation ([#1807](https://github.com/Attraccess/Attraccess/pull/1807))
- **ATT-1057:** import signed CC100 runtime releases ([f5ffa7b6](https://github.com/Attraccess/Attraccess/commit/f5ffa7b6))
- **ATT-1057:** add recoverable management security transitions ([#1815](https://github.com/Attraccess/Attraccess/pull/1815))
- **ATT-1057:** connect the no-code commissioning workflow ([#1817](https://github.com/Attraccess/Attraccess/pull/1817))
- **ATT-1057:** complete live CC100 commissioning prerequisites ([#1823](https://github.com/Attraccess/Attraccess/pull/1823))
- **ATT-1058:** visual WAGO digital configuration and lifecycle ([#1812](https://github.com/Attraccess/Attraccess/pull/1812))
- **ATT-1059:** add configurable Modbus transports and visual profiles ([#1811](https://github.com/Attraccess/Attraccess/pull/1811))
- **ATT-497:** Shelly auto-discovery via mDNS + subnet scan ([#1585](https://github.com/Attraccess/Attraccess/pull/1585))
- **ATT-498:** add Shelly device info UI ([#1352](https://github.com/Attraccess/Attraccess/pull/1352), [#1312](https://github.com/Attraccess/Attraccess/issues/1312))
- **ATT-501:** Shelly firmware updates for Gen1 and Gen2+ ([#1586](https://github.com/Attraccess/Attraccess/pull/1586))
- **ATT-580:** cache canControllResource() authorization results with 30s TTL ([#1415](https://github.com/Attraccess/Attraccess/pull/1415))
- **ATT-778:** allow plugins to register custom flow nodes ([#1592](https://github.com/Attraccess/Attraccess/pull/1592))
- **ATT-795:** give plugins a preconfigured API client ([#1591](https://github.com/Attraccess/Attraccess/pull/1591))
- **ATT-800:** add MQTT plugin subscriptions ([#1759](https://github.com/Attraccess/Attraccess/pull/1759))
- **ATT-801:** let plugins trigger flows ([#1755](https://github.com/Attraccess/Attraccess/pull/1755))
- **ATT-808:** support dynamic plugin flow schemas ([#1754](https://github.com/Attraccess/Attraccess/pull/1754))
- **ATT-812:** manage npm plugin lifecycle state ([#1761](https://github.com/Attraccess/Attraccess/pull/1761))
- **ATT-813:** add plugin version policy controls ([#1766](https://github.com/Attraccess/Attraccess/pull/1766))
- **ATT-818:** add resource plugin slots ([#1756](https://github.com/Attraccess/Attraccess/pull/1756))
- **ATT-972:** add flow failure policies ([#1748](https://github.com/Attraccess/Attraccess/pull/1748))
- **ATT-973:** compose WAGO commissioning, durable audit and fleet acceptance ([#1813](https://github.com/Attraccess/Attraccess/pull/1813))
- **ATT-974:** add broker credential provisioning providers ([#1753](https://github.com/Attraccess/Attraccess/pull/1753))
- **ATT-975:** add WAGO controller discovery ([#1765](https://github.com/Attraccess/Attraccess/pull/1765))
- **ATT-976:** publish WAGO configuration revisions ([#1772](https://github.com/Attraccess/Attraccess/pull/1772))
- **ATT-977:** add declarative WAGO presets ([#1781](https://github.com/Attraccess/Attraccess/pull/1781))
- **ATT-978:** react to WAGO state and events in flows ([34761165](https://github.com/Attraccess/Attraccess/commit/34761165))
- **ATT-979:** define WAGO meter measurements ([#1796](https://github.com/Attraccess/Attraccess/pull/1796))
- **ATT-980:** control WAGO logical channels from flows ([#1789](https://github.com/Attraccess/Attraccess/pull/1789))
- **ATT-981:** add bounded WAGO controller diagnostics ([#1809](https://github.com/Attraccess/Attraccess/pull/1809))
- **ATT-983:** add redacted WAGO audit integration ([#1802](https://github.com/Attraccess/Attraccess/pull/1802))
- **ATT-991:** publish official plugins to npm ([#1752](https://github.com/Attraccess/Attraccess/pull/1752))
- **ATT-992:** add plugin marketplace UI ([#1762](https://github.com/Attraccess/Attraccess/pull/1762))
- **ATT-993:** classify official plugins ([#1760](https://github.com/Attraccess/Attraccess/pull/1760))
- **ATT-994:** manage installed npm plugin versions ([#1758](https://github.com/Attraccess/Attraccess/pull/1758))
- **ATT-995:** add npm plugin installer backend ([#1749](https://github.com/Attraccess/Attraccess/pull/1749))
- **api:** audit maintenance and supervision decisions ([#1829](https://github.com/Attraccess/Attraccess/pull/1829))
- **attractap:** power off button on all touch v2 targets ([#1668](https://github.com/Attraccess/Attraccess/pull/1668))
- **attractap:** migrate firmware to ESP-IDF v6.0.2 ([#1691](https://github.com/Attraccess/Attraccess/pull/1691), [#1696](https://github.com/Attraccess/Attraccess/issues/1696))
- **attractap:** surface reader network quality ([#1349](https://github.com/Attraccess/Attraccess/pull/1349))
- **attractap:** run production workflows on desktop ([#1835](https://github.com/Attraccess/Attraccess/pull/1835), [#1824](https://github.com/Attraccess/Attraccess/issues/1824), [#1826](https://github.com/Attraccess/Attraccess/issues/1826), [#1832](https://github.com/Attraccess/Attraccess/issues/1832))
- **attractap:** keep authenticated resource actions in list (ATT-880) ([#1865](https://github.com/Attraccess/Attraccess/pull/1865))
- **attractap:** ship macOS simulator downloads ([#1876](https://github.com/Attraccess/Attraccess/pull/1876))
- **audit:** record billing transaction activity (ATT-916) ([#1830](https://github.com/Attraccess/Attraccess/pull/1830))
- **audit:** record administration and plugin lifecycle activity (ATT-917) ([#1849](https://github.com/Attraccess/Attraccess/pull/1849))
- **audit:** record identity, SSO, resource, and Attractap activity (ATT-913) ([#1846](https://github.com/Attraccess/Attraccess/pull/1846), [#1850](https://github.com/Attraccess/Attraccess/issues/1850), [#1854](https://github.com/Attraccess/Attraccess/issues/1854), [#1853](https://github.com/Attraccess/Attraccess/issues/1853), [#1852](https://github.com/Attraccess/Attraccess/issues/1852))
- **audit:** record project administration (ATT-912) ([#1851](https://github.com/Attraccess/Attraccess/pull/1851), [#1850](https://github.com/Attraccess/Attraccess/issues/1850), [#1854](https://github.com/Attraccess/Attraccess/issues/1854), [#1853](https://github.com/Attraccess/Attraccess/issues/1853), [#1852](https://github.com/Attraccess/Attraccess/issues/1852))
- **auth:** passkey (WebAuthn) sign-in and management ([#1587](https://github.com/Attraccess/Attraccess/pull/1587))
- **dev:** add local database seeding skills ([#1733](https://github.com/Attraccess/Attraccess/pull/1733))
- **forms:** add drag-and-drop field reordering ([#1676](https://github.com/Attraccess/Attraccess/pull/1676))
- **frontend:** add audit log settings interface (ATT-907) ([#1828](https://github.com/Attraccess/Attraccess/pull/1828))
- **frontend:** add resource settings page and streamlined creation ([#1875](https://github.com/Attraccess/Attraccess/pull/1875))
- **mqtt:** add TLS trust options for brokers with self-signed certs ([#1588](https://github.com/Attraccess/Attraccess/pull/1588))
- **plugins:** surface marketplace updates ([#1864](https://github.com/Attraccess/Attraccess/pull/1864))
- **printables:** add 3D models page with configurable NFC keychain card ([#1669](https://github.com/Attraccess/Attraccess/pull/1669), [#1658](https://github.com/Attraccess/Attraccess/issues/1658), [#0](https://github.com/Attraccess/Attraccess/issues/0))
- **settings:** shell, layout primitives, General + Monitoring (ATT-864) ([#1681](https://github.com/Attraccess/Attraccess/pull/1681))
- **settings:** remaining sections — Security, Roles, SSO, Email, Messaging, Plugins, About (ATT-865) ([#1683](https://github.com/Attraccess/Attraccess/pull/1683))
- **settings:** sidebar restructure, old route removal, link updates (ATT-866) ([#1684](https://github.com/Attraccess/Attraccess/pull/1684))
- **settings:** use account-style directory for global settings ([#1874](https://github.com/Attraccess/Attraccess/pull/1874))
- **supervision:** let the requester send the approval to an NFC reader ([#1660](https://github.com/Attraccess/Attraccess/pull/1660))
- **tooling:** add JS/TS CRAP score reports ([#1866](https://github.com/Attraccess/Attraccess/pull/1866))
- **wago:** improve configuration workspace and resource flow integration ([#1844](https://github.com/Attraccess/Attraccess/pull/1844))

### 🩹 Fixes

- align .nvmrc and root Dockerfile with node:24.18.0 used elsewhere ([#1595](https://github.com/Attraccess/Attraccess/pull/1595), [#1581](https://github.com/Attraccess/Attraccess/issues/1581))
- correct license field to match LICENSE.md ([#1630](https://github.com/Attraccess/Attraccess/pull/1630))
- stop wrapping forms in Cards (HeroUI v3 idiom), add a cross-file regression guard (ATT-834) ([#1673](https://github.com/Attraccess/Attraccess/pull/1673))
- quarantine plugins after startup failures ([#1782](https://github.com/Attraccess/Attraccess/pull/1782))
- encode scoped plugin asset URLs ([#1792](https://github.com/Attraccess/Attraccess/pull/1792))
- repair marketplace plugin installs and compact confirmation ([#1870](https://github.com/Attraccess/Attraccess/pull/1870))
- **ATT-1029:** reset cancelled resource form drafts ([#1776](https://github.com/Attraccess/Attraccess/pull/1776))
- **ATT-1030:** avoid fullscreen form loaders ([#1774](https://github.com/Attraccess/Attraccess/pull/1774))
- **ATT-1046:** mark official plugins as alpha ([#1783](https://github.com/Attraccess/Attraccess/pull/1783))
- **ATT-1057:** require explicit commissioning authorization ([#1801](https://github.com/Attraccess/Attraccess/pull/1801))
- **ATT-1058:** make dynamic WAGO command forms safe to save ([#1808](https://github.com/Attraccess/Attraccess/pull/1808))
- **ATT-1067:** render German umlauts on Attractap ([#1827](https://github.com/Attraccess/Attraccess/pull/1827))
- **ATT-1070:** add marketplace close button ([#1840](https://github.com/Attraccess/Attraccess/pull/1840))
- **ATT-1071:** retry failed plugin loads ([#1841](https://github.com/Attraccess/Attraccess/pull/1841))
- **ATT-1072:** restore Attractap dark theme and background artwork ([#1842](https://github.com/Attraccess/Attraccess/pull/1842))
- **ATT-644:** show descriptions for non-configurable flow nodes ([#1770](https://github.com/Attraccess/Attraccess/pull/1770))
- **ATT-741:** confirm email changes before verification reset ([#1740](https://github.com/Attraccess/Attraccess/pull/1740))
- **ATT-746:** translate RBAC permission catalog and system role names ([#1672](https://github.com/Attraccess/Attraccess/pull/1672))
- **ATT-754:** finalize usage before stop flows ([#1743](https://github.com/Attraccess/Attraccess/pull/1743))
- **ATT-756:** attribute introductions to actor ([#1741](https://github.com/Attraccess/Attraccess/pull/1741))
- **ATT-760:** align delete role radio options ([#1742](https://github.com/Attraccess/Attraccess/pull/1742))
- **ATT-783:** report missing SMTP configuration ([#1732](https://github.com/Attraccess/Attraccess/pull/1732))
- **ATT-784:** set production Node environment ([#1769](https://github.com/Attraccess/Attraccess/pull/1769))
- **ATT-786:** suppress idle WiFi log chatter ([#1745](https://github.com/Attraccess/Attraccess/pull/1745))
- **ATT-790:** evaluate flow if-node relational operators in the order they read ([#1589](https://github.com/Attraccess/Attraccess/pull/1589))
- **ATT-792:** show large flows in the editor instead of an empty canvas ([#1590](https://github.com/Attraccess/Attraccess/pull/1590))
- **ATT-832:** make role counts actionable ([#1736](https://github.com/Attraccess/Attraccess/pull/1736))
- **ATT-832:** use drawer for mobile filters ([#1746](https://github.com/Attraccess/Attraccess/pull/1746))
- **ATT-835:** expose email to current user ([#1771](https://github.com/Attraccess/Attraccess/pull/1771))
- **ATT-845:** audit verification email outages ([#1739](https://github.com/Attraccess/Attraccess/pull/1739))
- **ATT-859:** resolve card guard resolution gaps ([#1763](https://github.com/Attraccess/Attraccess/pull/1763))
- **ATT-873:** show 404 to logged-out visitors ([#1744](https://github.com/Attraccess/Attraccess/pull/1744))
- **ATT-958:** embed email logo inline ([#1747](https://github.com/Attraccess/Attraccess/pull/1747))
- **ATT-978:** consume input state with canonical freshness and boot streams ([#1805](https://github.com/Attraccess/Attraccess/pull/1805))
- **ATT-984:** unblock WAGO plugin startup and validation ([#1822](https://github.com/Attraccess/Attraccess/pull/1822))
- **api:** limit user list details by permission (ATT-837) ([#1713](https://github.com/Attraccess/Attraccess/pull/1713))
- **api:** contain usage-start flow failures ([#1712](https://github.com/Attraccess/Attraccess/pull/1712))
- **api:** make account deletion confirmation idempotent ([#1715](https://github.com/Attraccess/Attraccess/pull/1715))
- **api:** detach maintenances before schedule deletion (ATT-769) ([#1750](https://github.com/Attraccess/Attraccess/pull/1750))
- **api:** defer plugin repository resolution during bootstrap ([#1873](https://github.com/Attraccess/Attraccess/pull/1873))
- **attractap:** stop the supervision screen cancelling itself, say Aufsicht not Tutor (ATT-867) ([#1682](https://github.com/Attraccess/Attraccess/pull/1682))
- **attractap:** ignore intentional software resets ([#1728](https://github.com/Attraccess/Attraccess/pull/1728))
- **attractap:** include all resource introducers ([#1711](https://github.com/Attraccess/Attraccess/pull/1711))
- **attractap:** improve reader descriptions and network badge ([#1877](https://github.com/Attraccess/Attraccess/pull/1877))
- **audit:** restore usable activity inspection and controls (ATT-907) ([#1848](https://github.com/Attraccess/Attraccess/pull/1848))
- **billing:** read SumUp merchant code from merchant_profile ([#1635](https://github.com/Attraccess/Attraccess/pull/1635))
- **ci:** make docker cache export non-fatal and fix latest-tag condition ([#1541](https://github.com/Attraccess/Attraccess/pull/1541))
- **ci:** publish official plugins to npm ([#1775](https://github.com/Attraccess/Attraccess/pull/1775))
- **ci:** recreate plugin archive directory ([#1778](https://github.com/Attraccess/Attraccess/pull/1778))
- **ci:** publish plugins only when affected ([#1784](https://github.com/Attraccess/Attraccess/pull/1784))
- **ci:** restore nightly WAGO build contracts ([#1834](https://github.com/Attraccess/Attraccess/pull/1834))
- **companion:** replace keytar with electron safeStorage ([#1686](https://github.com/Attraccess/Attraccess/pull/1686))
- **config-ui:** restart dnsmasq after unexpected exit ([#1661](https://github.com/Attraccess/Attraccess/pull/1661))
- **deps:** update nx monorepo to v22.7.7 ([#1556](https://github.com/Attraccess/Attraccess/pull/1556))
- **deps:** update dependency express to v4.22.2 ([#1554](https://github.com/Attraccess/Attraccess/pull/1554))
- **deps:** update react monorepo to v19.2.8 ([#1557](https://github.com/Attraccess/Attraccess/pull/1557))
- **deps:** update dependency react-router-dom to v7.18.2 ([#1579](https://github.com/Attraccess/Attraccess/pull/1579))
- **deps:** update dependency playwright to v1.62.0 ([#1582](https://github.com/Attraccess/Attraccess/pull/1582))
- **deps:** update nx monorepo to v22.7.8 ([#1614](https://github.com/Attraccess/Attraccess/pull/1614))
- **deps:** update dependency playwright to v1.62.1 ([#1613](https://github.com/Attraccess/Attraccess/pull/1613))
- **deps:** update dependency @internationalized/date to v3.12.3 ([#1612](https://github.com/Attraccess/Attraccess/pull/1612))
- **deps:** repair pnpm-lock.yaml entry for acorn ([#1655](https://github.com/Attraccess/Attraccess/pull/1655))
- **dev:** bootstrap new worktree dependencies ([#1751](https://github.com/Attraccess/Attraccess/pull/1751))
- **docker:** strip swc-node patch by name, not pinned version ([#1632](https://github.com/Attraccess/Attraccess/pull/1632), [#1563](https://github.com/Attraccess/Attraccess/issues/1563))
- **docker:** pin config-ui and hetzner-dns-updater to nvmrc node version ([#1664](https://github.com/Attraccess/Attraccess/pull/1664), [#1658](https://github.com/Attraccess/Attraccess/issues/1658))
- **flows:** log descriptive node failures ([#1726](https://github.com/Attraccess/Attraccess/pull/1726))
- **flows:** document JSON payload templates ([#1738](https://github.com/Attraccess/Attraccess/pull/1738))
- **frontend:** keep chat composer above the mobile keyboard (ATT-788) ([#1549](https://github.com/Attraccess/Attraccess/pull/1549))
- **frontend:** reset hide-empty-groups on clear filter and search ([#1576](https://github.com/Attraccess/Attraccess/pull/1576))
- **frontend:** remove duplicated invite-skipping-failed-rows button ([#1577](https://github.com/Attraccess/Attraccess/pull/1577))
- **frontend:** add visible label to project description field ([#1575](https://github.com/Attraccess/Attraccess/pull/1575))
- **frontend:** add accessible names to pagination prev/next buttons ([#1578](https://github.com/Attraccess/Attraccess/pull/1578))
- **frontend:** open supervisor picker on supervision_required resources ([#1654](https://github.com/Attraccess/Attraccess/pull/1654))
- **frontend:** make documentation type radios selectable (ATT-734) ([#1671](https://github.com/Attraccess/Attraccess/pull/1671))
- **frontend:** address UI feedback round (tabs, overflow, alignment, emails) ([#1679](https://github.com/Attraccess/Attraccess/pull/1679), [#1676](https://github.com/Attraccess/Attraccess/issues/1676))
- **frontend:** render a not-found page instead of a blank document (ATT-869) ([#1685](https://github.com/Attraccess/Attraccess/pull/1685))
- **frontend:** anchor CSV import error badge ([#1704](https://github.com/Attraccess/Attraccess/pull/1704))
- **frontend:** make login page scrollable on mobile ([#1707](https://github.com/Attraccess/Attraccess/pull/1707))
- **frontend:** prevent transient introduction warning ([#1709](https://github.com/Attraccess/Attraccess/pull/1709))
- **frontend:** hide empty password hints (ATT-898) ([#1710](https://github.com/Attraccess/Attraccess/pull/1710))
- **frontend:** localize invalid CSV upload errors (ATT-749) ([#1729](https://github.com/Attraccess/Attraccess/pull/1729))
- **frontend:** close permission picker on Escape ([#1730](https://github.com/Attraccess/Attraccess/pull/1730))
- **frontend:** refresh role rows on language change ([#1725](https://github.com/Attraccess/Attraccess/pull/1725))
- **frontend:** polish RAL 5021 UI spacing ([#1839](https://github.com/Attraccess/Attraccess/pull/1839))
- **frontend:** complete operating-duration setup and first-use UX ([#1863](https://github.com/Attraccess/Attraccess/pull/1863))
- **plugins:** load marketplace plugins across bootstrap phases ([#1872](https://github.com/Attraccess/Attraccess/pull/1872))
- **resources:** preserve introducer and maintainer roles ([#1714](https://github.com/Attraccess/Attraccess/pull/1714))
- **resources:** restrict supervision to introducers ([#1720](https://github.com/Attraccess/Attraccess/pull/1720))
- **resources:** correct operating-duration accounting and lifecycle persistence ([#1861](https://github.com/Attraccess/Attraccess/pull/1861))
- **settings:** complete unauthenticated SMTP setup ([#1731](https://github.com/Attraccess/Attraccess/pull/1731))
- **tooling:** correct CRAP report locations and threshold (ATT-1088) ([#1867](https://github.com/Attraccess/Attraccess/pull/1867))

### 🔥 Performance

- make firmware toolchain opt-in ([#1767](https://github.com/Attraccess/Attraccess/pull/1767))
- **ATT-579:** batch DB queries and debounce resource list broadcasts ([#1416](https://github.com/Attraccess/Attraccess/pull/1416))
- **ATT-582:** batch maintenance schedule evaluation to avoid O(n) transactions ([#1417](https://github.com/Attraccess/Attraccess/pull/1417))
- **ATT-794:** record flow logs in memory on demand instead of writing every line to SQLite ([#1605](https://github.com/Attraccess/Attraccess/pull/1605))
- **attractap:** network quick wins — disable wifi modem sleep, ws network_timeout 5s, tx task prio below render ([#1692](https://github.com/Attraccess/Attraccess/pull/1692))
- **attractap:** NFC polling — detection poll 30ms, waitready 2ms granularity, presence-auth throttle 250ms ([#1693](https://github.com/Attraccess/Attraccess/pull/1693))
- **attractap:** hardware-verified fluid rendering at 42Hz with 10ms touch ([#1694](https://github.com/Attraccess/Attraccess/pull/1694))
- **attractap:** non-blocking beeper via esp_timer (no 100-700ms UI freeze under lv_lock) ([#1695](https://github.com/Attraccess/Attraccess/pull/1695))
- **attractap:** single-instance image arrays via C++17 inline (~2.2MB flash) + lockscreen re-encoded RGB565 ([#1696](https://github.com/Attraccess/Attraccess/pull/1696), [#1691](https://github.com/Attraccess/Attraccess/issues/1691))

### ❤️ Thank You

- Claude
- Claude Fable 5
- Claude Opus 5
- Claude Opus 5 (1M context)
- Giesela-Bot @Giesela-Bot
- Jan Jaap @jappyjan
- Marcel Verdult @marcelverdult

## 1.9.0 (2026-07-25)

### 🚀 Features

- **ATT-130:** full-page GrapesJS WYSIWYG editor for email templates with integrated translations ([#1482](https://github.com/Attraccess/Attraccess/pull/1482))
- **ATT-22:** version info and system metrics on admin settings page ([#1463](https://github.com/Attraccess/Attraccess/pull/1463))
- **ATT-563:** RBAC data model, default roles, and migration ([#1420](https://github.com/Attraccess/Attraccess/pull/1420))
- **ATT-564:** SSO role mappings and login sync ([#1516](https://github.com/Attraccess/Attraccess/pull/1516))
- **ATT-565:** user management roles API and UI ([#1510](https://github.com/Attraccess/Attraccess/pull/1510))
- **ATT-566:** RBAC effective-permission resolver, backend guard integration, and frontend migration ([#1470](https://github.com/Attraccess/Attraccess/pull/1470))
- **ATT-574:** refactor email templates into global layout and content sections ([#1387](https://github.com/Attraccess/Attraccess/pull/1387))
- **ATT-583:** add pagination to analytics resource usage endpoints ([#1468](https://github.com/Attraccess/Attraccess/pull/1468))
- **ATT-605:** Electron companion app scaffold ([#1444](https://github.com/Attraccess/Attraccess/pull/1444))
- **ATT-606:** companion device self-registration and WebSocket gateway ([#1441](https://github.com/Attraccess/Attraccess/pull/1441))
- **ATT-609:** companion app lockscreen & input blocking — Windows ([#1456](https://github.com/Attraccess/Attraccess/pull/1456))
- **ATT-610:** kiosk-mode frontend routes for companion app lockscreen webview ([#1451](https://github.com/Attraccess/Attraccess/pull/1451))
- **ATT-611:** companion app lockscreen & input blocking — Linux (X11 + Wayland) ([#1458](https://github.com/Attraccess/Attraccess/pull/1458))
- **ATT-612:** companion idle/active flow trigger nodes ([#1457](https://github.com/Attraccess/Attraccess/pull/1457))
- **ATT-614:** companion app binary download endpoint ([#1452](https://github.com/Attraccess/Attraccess/pull/1452))
- **ATT-615:** companion app settings page — device management, downloads, setup guide ([#1454](https://github.com/Attraccess/Attraccess/pull/1454))
- **ATT-620:** Lock PC and Unlock PC flow output nodes ([#1443](https://github.com/Attraccess/Attraccess/pull/1443))
- **ATT-621:** companion app — API WebSocket gateway and Electron client with first-run wizard ([#1442](https://github.com/Attraccess/Attraccess/pull/1442))
- **ATT-623:** companion WebSocket AsyncAPI spec + auto-generated TypeScript client ([#1449](https://github.com/Attraccess/Attraccess/pull/1449))
- **ATT-625:** shared UI library — HeroUI v3 + Tailwind CSS v4 + React companion wizard ([#1448](https://github.com/Attraccess/Attraccess/pull/1448))
- **ATT-626:** macOS lockscreen & input blocking for companion app ([#1450](https://github.com/Attraccess/Attraccess/pull/1450), [#1453](https://github.com/Attraccess/Attraccess/issues/1453))
- **ATT-628:** track companion app version per device ([#1461](https://github.com/Attraccess/Attraccess/pull/1461))
- **ATT-629:** replace polling with SSE-triggered refetch for resource usage session ([#1455](https://github.com/Attraccess/Attraccess/pull/1455))
- **ATT-630:** manage registered companion devices — rename in drawer ([#1462](https://github.com/Attraccess/Attraccess/pull/1462))
- **ATT-631:** companion app OS adapter layer for system metrics ([#1465](https://github.com/Attraccess/Attraccess/pull/1465))
- **ATT-632:** companion app foreground app flow trigger ([#1479](https://github.com/Attraccess/Attraccess/pull/1479))
- **ATT-633:** companion app USB device connect/disconnect flow triggers ([#1507](https://github.com/Attraccess/Attraccess/pull/1507))
- **ATT-634:** companion app auto-update devices from the server ([#1467](https://github.com/Attraccess/Attraccess/pull/1467), [#1501](https://github.com/Attraccess/Attraccess/issues/1501))
- **ATT-635:** split and restructure settings into contextual pages ([#1469](https://github.com/Attraccess/Attraccess/pull/1469))
- **ATT-636:** persist user locale preference ([#1464](https://github.com/Attraccess/Attraccess/pull/1464))
- **ATT-637:** {{t}} Handlebars helper for email templates with DB-backed translations ([#1478](https://github.com/Attraccess/Attraccess/pull/1478))
- **ATT-643:** extract email templates/layout defaults to bundled files and add reset functionality ([#1475](https://github.com/Attraccess/Attraccess/pull/1475))
- **ATT-647:** add toggle-all controls to notification settings ([#1484](https://github.com/Attraccess/Attraccess/pull/1484))
- **ATT-716:** per-reader Prometheus metrics and Grafana deep-dive dashboard ([#1504](https://github.com/Attraccess/Attraccess/pull/1504))
- **ATT-721:** loading states for flow editor ([#1500](https://github.com/Attraccess/Attraccess/pull/1500))
- **ATT-724:** translate push/toast notification titles and bodies to user locale ([#1506](https://github.com/Attraccess/Attraccess/pull/1506))
- **ATT-726:** Attractap demo firmware target ([#1508](https://github.com/Attraccess/Attraccess/pull/1508))
- **ATT-728:** role management API and UI ([#1514](https://github.com/Attraccess/Attraccess/pull/1514))
- **attractap:** power-off button in touch-v2 demo settings ([#1535](https://github.com/Attraccess/Attraccess/pull/1535))
- **users:** replace user picker with address-book modal ([#1499](https://github.com/Attraccess/Attraccess/pull/1499))

### 🩹 Fixes

- balena compose depends_on (short-form) so balena push succeeds ([#1440](https://github.com/Attraccess/Attraccess/pull/1440))
- update node-version-consistency spec for docker-build-push composite action ([#1517](https://github.com/Attraccess/Attraccess/pull/1517))
- **ATT-436:** generate fresh IDs when importing a flow ([#1481](https://github.com/Attraccess/Attraccess/pull/1481))
- **ATT-534:** route-shadow guard mishandles multiple controllers per file ([#1459](https://github.com/Attraccess/Attraccess/pull/1459))
- **ATT-581:** prune SSE resource subjects when no subscribers remain ([#1466](https://github.com/Attraccess/Attraccess/pull/1466))
- **ATT-598:** add DB index and skip SSE from HTTP duration metrics ([#1436](https://github.com/Attraccess/Attraccess/pull/1436))
- **ATT-603:** remove chat bubble and make AttraccessUser component obviously clickable ([#1438](https://github.com/Attraccess/Attraccess/pull/1438))
- **ATT-604:** build companion binaries in nightly Docker workflow ([#1509](https://github.com/Attraccess/Attraccess/pull/1509))
- **ATT-613:** bundle companion binaries into existing Attraccess Docker image ([#1447](https://github.com/Attraccess/Attraccess/pull/1447))
- **ATT-641:** use Handlebars {{count}} syntax in push notification i18n strings ([#1472](https://github.com/Attraccess/Attraccess/pull/1472))
- **ATT-642:** remove MetricsSettingsCard wrapper, render MetricsSettingsForm directly on MonitoringPage ([#1474](https://github.com/Attraccess/Attraccess/pull/1474))
- **ATT-648:** sort resources by name for web UI and Attractap NFC readers ([#1483](https://github.com/Attraccess/Attraccess/pull/1483))
- **ATT-709:** make usage billing idempotent ([#1491](https://github.com/Attraccess/Attraccess/pull/1491))
- **ATT-714:** lock Attractap certificate after first success, add reset button and 90s connect watchdog ([#1492](https://github.com/Attraccess/Attraccess/pull/1492))
- **ATT-715:** bundle attractap firmware into docker/balena images again ([#1494](https://github.com/Attraccess/Attraccess/pull/1494), [#1485](https://github.com/Attraccess/Attraccess/issues/1485))
- **ATT-717:** resync RGB panel every VBlank to stop permanent screen shift ([#1495](https://github.com/Attraccess/Attraccess/pull/1495), [#1485](https://github.com/Attraccess/Attraccess/issues/1485))
- **ATT-718:** drop stale card-auth trigger while unlocked to prevent stuck UI ([#1498](https://github.com/Attraccess/Attraccess/pull/1498))
- **ATT-719:** correctly bundle and list companion download files ([#1502](https://github.com/Attraccess/Attraccess/pull/1502))
- **ATT-729:** nest switch control inside interactive Switch.Content ([#1515](https://github.com/Attraccess/Attraccess/pull/1515))
- **ATT-730:** retry lost OTA chunks and resume after reconnect instead of aborting ([#1519](https://github.com/Attraccess/Attraccess/pull/1519))
- **ATT-733:** show all roles (custom + system) in user permission form ([#1521](https://github.com/Attraccess/Attraccess/pull/1521))
- **ATT-747:** remove nested <button> in PageHeaderActions overflow trigger ([#1522](https://github.com/Attraccess/Attraccess/pull/1522))
- **ATT-748:** abort SSE connections on unmount to stop post-logout console errors ([#1523](https://github.com/Attraccess/Attraccess/pull/1523))
- **ATT-761:** hide × remove button on locked permission tags ([#1526](https://github.com/Attraccess/Attraccess/pull/1526))
- **ATT-771:** key brute-force counter on IP+username and add coarse per-IP spray guard ([#1524](https://github.com/Attraccess/Attraccess/pull/1524))
- **ATT-775:** re-seed shipped translations on email template reset ([#1525](https://github.com/Attraccess/Attraccess/pull/1525))
- **attractap:** raise TLS rx buffer to fit Let's Encrypt cert chain ([#1520](https://github.com/Attraccess/Attraccess/pull/1520))
- **ci:** stop using secrets context in step-level if conditions ([#1496](https://github.com/Attraccess/Attraccess/pull/1496), [#1447](https://github.com/Attraccess/Attraccess/issues/1447))
- **ci:** override node-gyp to 13.0.1 so native builds work on VS 2026 runners ([#1536](https://github.com/Attraccess/Attraccess/pull/1536))
- **companion:** stop macOS companion relaunching itself on quit ([#1460](https://github.com/Attraccess/Attraccess/pull/1460))
- **docker:** install python3-setuptools so sqlite3 source builds work on Python 3.13 ([#1532](https://github.com/Attraccess/Attraccess/pull/1532))

### ❤️ Thank You

- Claude
- Claude Fable 5
- Claude Opus 4.8
- Claude Opus 4.8 (1M context)
- Giesela-Bot @Giesela-Bot
- Jan Jaap @jappyjan

## 1.8.1 (2026-06-21)

### 🚀 Features

- **ATT-595:** add node-exporter and cadvisor to balena compose for host metrics ([#1419](https://github.com/Attraccess/Attraccess/pull/1419))
- **ATT-596:** implement Valkey as optional session store ([#1423](https://github.com/Attraccess/Attraccess/pull/1423))
- **ATT-599:** enforce license for all modules (attractap, sso, billing, maintenance) ([#1430](https://github.com/Attraccess/Attraccess/pull/1430))

### 🩹 Fixes

- **ATT-534:** fix route shadowing + add automated guard ([#1421](https://github.com/Attraccess/Attraccess/pull/1421))
- **ATT-601:** fix Attractap resource details showing wrong action buttons when in use by another user ([#1434](https://github.com/Attraccess/Attraccess/pull/1434))
- **ATT-601:** hide flow node buttons for non-session-owners + color-code action buttons ([#1439](https://github.com/Attraccess/Attraccess/pull/1439))
- **ATT-602:** suppress HighRequestLatency alert under low traffic ([#1437](https://github.com/Attraccess/Attraccess/pull/1437))

### 🔥 Performance

- **ATT-577:** add DB indexes on hot-path query columns ([#1414](https://github.com/Attraccess/Attraccess/pull/1414))
- **ATT-578:** throttle session lastAccessedAt write to avoid per-request DB write ([#1413](https://github.com/Attraccess/Attraccess/pull/1413))

### ❤️ Thank You

- Giesela-Bot @Giesela-Bot
- Jan Jaap @jappyjan

## [Unreleased]

### 🚀 Features

- **ATT-596:** Valkey as optional session store — enables horizontal scaling; falls back to SQLite when `VALKEY_URL` is unset ([ATT-596](https://linear.app/attraccess/issue/ATT-596/implement-valkey-as-optional-session-store), [#1423](https://github.com/Attraccess/Attraccess/pull/1423))

## 1.8.0 (2026-06-17)

### 🚀 Features

- **ATT-160:** support MIFARE DESFire EV2/EV3 cards on Attractap readers ([#1340](https://github.com/Attraccess/Attraccess/pull/1340))
- **ATT-490:** display Supervised by in active session, history & CSV export ([#1278](https://github.com/Attraccess/Attraccess/pull/1278))
- **ATT-493:** Attractap NFC two-card supervision flow with web approval fallback ([#1330](https://github.com/Attraccess/Attraccess/pull/1330))
- **ATT-496:** Shelly plugin scaffold + device registry ([#1292](https://github.com/Attraccess/Attraccess/pull/1292), [#1312](https://github.com/Attraccess/Attraccess/issues/1312))
- **ATT-519:** add generic plugin slots to MQTT frontend ([#1317](https://github.com/Attraccess/Attraccess/pull/1317))
- **ATT-520:** secure backend hook for plugins to read MQTT server config ([#1291](https://github.com/Attraccess/Attraccess/pull/1291))
- **ATT-521:** RabbitMQ detection + MQTT slot status UI in plugin ([#1327](https://github.com/Attraccess/Attraccess/pull/1327))
- **ATT-522:** RabbitMQ plugin — MQTT user management (CRUD + permissions) ([#1337](https://github.com/Attraccess/Attraccess/pull/1337))
- **ATT-526:** bootstrap RabbitMQ plugin nx app + build/zip/publish pipeline ([#1268](https://github.com/Attraccess/Attraccess/pull/1268))
- **ATT-529:** Add SSO login failure metric + alerting and instrument SSO failure paths (OIDC/SAML) ([#1348](https://github.com/Attraccess/Attraccess/pull/1348))
- **ATT-537:** surface maintenance state in resource lists and lock screen ([#1315](https://github.com/Attraccess/Attraccess/pull/1315))
- **ATT-559:** push notifications and in-app toasts for system notifications ([#1355](https://github.com/Attraccess/Attraccess/pull/1355), [#1380](https://github.com/Attraccess/Attraccess/issues/1380), [#1382](https://github.com/Attraccess/Attraccess/issues/1382), [#1381](https://github.com/Attraccess/Attraccess/issues/1381), [#1379](https://github.com/Attraccess/Attraccess/issues/1379), [#1377](https://github.com/Attraccess/Attraccess/issues/1377), [#1390](https://github.com/Attraccess/Attraccess/issues/1390))
- **api:** auto-promote to introduction after X supervised usages (ATT-488) ([#1320](https://github.com/Attraccess/Attraccess/pull/1320))
- **attractap:** loading spinner + input blocking on form navigation (ATT-543) ([#1303](https://github.com/Attraccess/Attraccess/pull/1303))
- **attractap:** redesign resource-usage form UI + prefetch field cache (ATT-541) ([#1301](https://github.com/Attraccess/Attraccess/pull/1301))
- **database-entities:** supervisionMode + supervisorUserId + auto-promotion settings (ATT-486) ([#1273](https://github.com/Attraccess/Attraccess/pull/1273))
- **frontend:** redesign maintenance UI + mark-done shortcut in banner (ATT-531) ([#1276](https://github.com/Attraccess/Attraccess/pull/1276))
- **frontend:** redesign current usage session as highlighted HeroUI card (ATT-538) ([#1309](https://github.com/Attraccess/Attraccess/pull/1309))
- **frontend:** replace OTP inputs with HeroUI InputOTP (ATT-550) ([#1326](https://github.com/Attraccess/Attraccess/pull/1326))
- **messaging:** web push notifications for in-app messages (ATT-532) ([#1332](https://github.com/Attraccess/Attraccess/pull/1332))
- **monitoring:** provision Grafana alerting (Pushover) from files [skip ci] ([bde406d5](https://github.com/Attraccess/Attraccess/commit/bde406d5))
- **monitoring:** redesign Grafana dashboards + device & system health alerts (ATT-517) ([#1252](https://github.com/Attraccess/Attraccess/pull/1252))
- **monitoring:** human-readable Grafana alert notifications (ATT-552) ([#1329](https://github.com/Attraccess/Attraccess/pull/1329))
- **plugins:** hook plugin DB migrations into host migration management (ATT-547) ([#1312](https://github.com/Attraccess/Attraccess/pull/1312))
- **resources:** hide groups from non-members (ATT-515) ([#1269](https://github.com/Attraccess/Attraccess/pull/1269))
- **resources:** supervision mode + auto-promotion settings (ATT-491) ([#1281](https://github.com/Attraccess/Attraccess/pull/1281))
- **resources:** supervised start flow + supervisor approval lifecycle (ATT-487) ([#1277](https://github.com/Attraccess/Attraccess/pull/1277))
- **resources:** supervised start UI — supervisor popup + approval popup (ATT-489) ([#1293](https://github.com/Attraccess/Attraccess/pull/1293))

### 🩹 Fixes

- improve monitoring memory alerts ([#1343](https://github.com/Attraccess/Attraccess/pull/1343))
- prevent attractap alert nodata noise ([#1345](https://github.com/Attraccess/Attraccess/pull/1345))
- suppress no-data for metric alerts ([#1351](https://github.com/Attraccess/Attraccess/pull/1351))
- retain attractap crashdump symbols ([#1356](https://github.com/Attraccess/Attraccess/pull/1356))
- **ATT-539:** make Grafana Pushover alerting opt-in so it starts without secrets ([#1306](https://github.com/Attraccess/Attraccess/pull/1306))
- **ATT-555:** extract coredump build id so symbolication matches the right ELF ([#1335](https://github.com/Attraccess/Attraccess/pull/1335))
- **attractap:** render session start time in server's timezone (ATT-516) ([#1247](https://github.com/Attraccess/Attraccess/pull/1247))
- **attractap:** translate NFC reader error keys (ATT-144) ([#1261](https://github.com/Attraccess/Attraccess/pull/1261))
- **attractap:** refresh reader resource list on health change (ATT-540) ([#1302](https://github.com/Attraccess/Attraccess/pull/1302))
- **attractap:** drop confusing boolean true/false label under form toggle (ATT-544) ([#1304](https://github.com/Attraccess/Attraccess/pull/1304))
- **attractap:** freeze logout timeout while forms/actions in progress (ATT-542) ([#1307](https://github.com/Attraccess/Attraccess/pull/1307))
- **attractap:** prevent loopTask watchdog crash from destroying active screen ([#1308](https://github.com/Attraccess/Attraccess/pull/1308))
- **attractap:** guard against retried form request reopening submitted form (ATT-545) ([#1311](https://github.com/Attraccess/Attraccess/pull/1311))
- **balena:** restore config-ui host networking to resolve port 53 conflict [skip ci] ([#580](https://github.com/Attraccess/Attraccess/issues/580), [#558](https://github.com/Attraccess/Attraccess/issues/558))
- **ci:** run PR workflow on merge_group for merge queue ([#1338](https://github.com/Attraccess/Attraccess/pull/1338))
- **config-ui:** restrict dnsmasq conf-dir to *.conf so custom-hosts loads [skip ci] ([#558](https://github.com/Attraccess/Attraccess/issues/558), [#580](https://github.com/Attraccess/Attraccess/issues/580))
- **frontend:** make all tables horizontally scrollable on mobile (ATT-518) ([#1251](https://github.com/Attraccess/Attraccess/pull/1251))
- **frontend:** widen documentation iframe modal (ATT-536) ([#1283](https://github.com/Attraccess/Attraccess/pull/1283))
- **monitoring:** count unknown-user failed logins and fix alert (ATT-527) ([#1264](https://github.com/Attraccess/Attraccess/pull/1264))
- **monitoring:** guard prepare-provisioning.sh call so init survives image skew (ATT-549) ([#1318](https://github.com/Attraccess/Attraccess/pull/1318))
- **tools:** harden chaos-ap presets for GL.iNet ([#1350](https://github.com/Attraccess/Attraccess/pull/1350))

### 🔥 Performance

- **attractap:** fix Attractap Touch UI lag — restore render/I2C throughput, isolate scheduling (ATT-554) ([#1333](https://github.com/Attraccess/Attraccess/pull/1333))

### ❤️ Thank You

- Claude Opus 4.8
- Cursor @cursoragent
- Giesela-Bot @Giesela-Bot
- Jan Jaap @jappyjan

## [Unreleased]

### 🚀 Features

- **ATT-559:** push notifications + in-app toasts for all system events (resource takeover, session ended, health changes, usage notes, access changes, project invitations, maintenance requests, messages, NFC cards) with per-user channel preferences (email/push/toast) ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** iOS PWA permission modal — prompts for notification permission on gesture instead of auto-requesting on mount ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** web-presence tracking — PATCH /notifications/web-presence syncs tab visibility so in-app toasts only fire when the user has the tab focused ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))

### 🩹 Fixes

- **ATT-559:** all notification categories now default to email=true; backfill migration for existing users ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** email rendering — compile Handlebars templates before MJML validation so dynamic color/value variables don't fail attribute type checks ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** fix resource session-ended email template migration having a duplicate timestamp with the takeover template — renumbered to ensure both run on fresh installs ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** fix usage-note email template using illegal `border-radius` on `mj-text` (MJML v5 rejects it); replaced with `container-background-color` ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** fix resource flow node editor Enter key reloading the page — wrapped inputs in a `<Form>` with `onSubmit` calling `e.preventDefault()` ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** fix project invitation button staying disabled after selecting a user — wired missing `onSelectionChange` handler ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** remove stale supervision-request translation keys from notification settings ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))
- **ATT-559:** remove dead `GET/PATCH /messaging/notification-preferences` endpoints and associated `shouldEmailMessageOnOffline`/`shouldPushMessageOnOffline` methods — message delivery now routes through `NotificationDispatchService` which correctly reads the unified `categoryChannels` preferences ([ATT-559](https://linear.app/attraccess/issue/ATT-559), [#1355](https://github.com/Attraccess/Attraccess/pull/1355))

## 1.7.0 (2026-06-05)

### 🚀 Features

- add resend verification email flow (ATT-266) ([#596](https://github.com/Attraccess/Attraccess/pull/596))
- **ATT-106:** user retraining requirement ([#1125](https://github.com/Attraccess/Attraccess/pull/1125))
- **ATT-174:** notify introducers/maintainers about usage notes ([#1201](https://github.com/Attraccess/Attraccess/pull/1201))
- **ATT-249:** differentiate introducers from maintainers ([#1123](https://github.com/Attraccess/Attraccess/pull/1123))
- **ATT-252:** show allowed users on maintenance and not-introduced views ([376d09a5](https://github.com/Attraccess/Attraccess/commit/376d09a5))
- **ATT-252:** surface maintenance state on Attractap readers ([#1121](https://github.com/Attraccess/Attraccess/pull/1121))
- **ATT-440:** add Conversation, ConversationParticipant, and Message entities with migration ([#1122](https://github.com/Attraccess/Attraccess/pull/1122))
- **ATT-441:** add messaging module with people-to-people conversations ([#1128](https://github.com/Attraccess/Attraccess/pull/1128))
- **ATT-442:** per-user SSE realtime delivery for new messages ([#1152](https://github.com/Attraccess/Attraccess/pull/1152))
- **ATT-443:** messaging inbox page, thread UI, and live SSE updates ([#1153](https://github.com/Attraccess/Attraccess/pull/1153))
- **ATT-444:** "Contact current user" entry point on the resource page ([#1161](https://github.com/Attraccess/Attraccess/pull/1161))
- **ATT-445:** messaging presence detection via SSE connection tracking ([#1177](https://github.com/Attraccess/Attraccess/pull/1177))
- **ATT-446:** per-user notification preferences entity + settings ([#1167](https://github.com/Attraccess/Attraccess/pull/1167))
- **ATT-447:** email fallback for offline recipients with unread messages ([#1182](https://github.com/Attraccess/Attraccess/pull/1182))
- **ATT-448:** per-user message send rate limiting ([#1188](https://github.com/Attraccess/Attraccess/pull/1188))
- **ATT-452:** AttraccessUser popover with Start direct message action ([#1158](https://github.com/Attraccess/Attraccess/pull/1158))
- **ATT-455:** backend PluginContext runtime host-access API ([#1165](https://github.com/Attraccess/Attraccess/pull/1165))
- **ATT-456:** typed plugin event system — emit/subscribe + wire RESOURCE_USAGE events ([#1170](https://github.com/Attraccess/Attraccess/pull/1170))
- **ATT-457:** mount frontend plugin routes via getRoutes() with crash isolation ([#1155](https://github.com/Attraccess/Attraccess/pull/1155))
- **ATT-458:** plugin permissions + sandbox enforcement ([#1156](https://github.com/Attraccess/Attraccess/pull/1156))
- **ATT-461:** plugin docs + working example plugin; drop WIP flag ([#1189](https://github.com/Attraccess/Attraccess/pull/1189))
- **ATT-473:** persist boot/crash record to NVS with periodic heap snapshot ([#1151](https://github.com/Attraccess/Attraccess/pull/1151))
- **ATT-475:** receive + display per-reader crash reports ([#1154](https://github.com/Attraccess/Attraccess/pull/1154))
- **ATT-480:** manual maintenance mode — instant trigger + user requests ([#1169](https://github.com/Attraccess/Attraccess/pull/1169))
- **ATT-482:** messaging unread counts and badges ([#1174](https://github.com/Attraccess/Attraccess/pull/1174))
- **ATT-484:** server-side coredump symbolication ([#1181](https://github.com/Attraccess/Attraccess/pull/1181))
- **ATT-494:** show connection/cert-detection progress on connecting screen ([#1212](https://github.com/Attraccess/Attraccess/pull/1212))
- **attractap:** enable ESP-IDF core dump to flash (ATT-472) ([#1150](https://github.com/Attraccess/Attraccess/pull/1150))
- **attractap:** upload persisted crash record + coredump on next connect (ATT-474) ([#1159](https://github.com/Attraccess/Attraccess/pull/1159))
- **attractap:** display resource health state on readers ([#1227](https://github.com/Attraccess/Attraccess/pull/1227))
- **attractap:** hidden pull-down drawer for settings and reboot (ATT-507) ([#1232](https://github.com/Attraccess/Attraccess/pull/1232))
- **dev:** add --tui flag to pnpm serve for nx interactive terminal UI ([559415f2](https://github.com/Attraccess/Attraccess/commit/559415f2))

### 🩹 Fixes

- **ATT-218:** use table for MQTT server list, remove custom styling ([#1094](https://github.com/Attraccess/Attraccess/pull/1094))
- **ATT-272:** include group-inherited introducers in resource introducer list ([#1200](https://github.com/Attraccess/Attraccess/pull/1200))
- **ATT-273:** add trainers/trainees in one click via search-to-add ([1bf5cd1f](https://github.com/Attraccess/Attraccess/commit/1bf5cd1f))
- **ATT-462:** land Attractap freeze fixes on main ([#1213](https://github.com/Attraccess/Attraccess/pull/1213))
- **ATT-479:** use danger variant for terminate other-user session button ([#1163](https://github.com/Attraccess/Attraccess/pull/1163))
- **ATT-485:** don't count sender's own message as unread ([#1184](https://github.com/Attraccess/Attraccess/pull/1184))
- **attractap:** enable Task Watchdog on loopTask + networkTask (ATT-463) ([#1144](https://github.com/Attraccess/Attraccess/pull/1144))
- **attractap:** harden websocket reconnect + watchdog core-0 tasks (ATT-483) ([#1179](https://github.com/Attraccess/Attraccess/pull/1179))
- **attractap:** overhaul web serial config UI and fix apply-server bug (ATT-495) ([#1223](https://github.com/Attraccess/Attraccess/pull/1223))
- **attractap:** recover from fragmented-heap websocket reconnect lockup (ATT-508) ([#1233](https://github.com/Attraccess/Attraccess/pull/1233))
- **attractap:** reliable NFC card enrollment + redesigned screen (ATT-503) ([#1228](https://github.com/Attraccess/Attraccess/pull/1228))
- **attractap:** authenticate on first tap instead of requiring double tap (ATT-509) ([#1235](https://github.com/Attraccess/Attraccess/pull/1235))
- **attractap:** implement NFC card reset/deletion + align screen with enrollment (ATT-506) ([#1236](https://github.com/Attraccess/Attraccess/pull/1236))
- **ci:** regenerate client libs before typecheck ([#1214](https://github.com/Attraccess/Attraccess/pull/1214))
- **ci:** short-form depends_on so balena push accepts compose ([#1237](https://github.com/Attraccess/Attraccess/pull/1237))
- **ci:** strip fail2ban from compose before balena push ([#1238](https://github.com/Attraccess/Attraccess/pull/1238))
- **dev:** spawn nx directly so --tui terminal UI works ([cebab02a](https://github.com/Attraccess/Attraccess/commit/cebab02a))
- **dev:** force NX_TUI=true so --tui renders the nx terminal UI ([081e7d5f](https://github.com/Attraccess/Attraccess/commit/081e7d5f))

### ❤️ Thank You

- Claude Opus 4.6
- Claude Opus 4.7 (1M context)
- Claude Opus 4.8
- Claude Opus 4.8 (1M context)
- Jan Jaap @jappyjan

## 1.6.0 (2026-05-30)

### 🚀 Features

- **ATT-191:** paginate attractap forms with server-held draft state ([#1079](https://github.com/Attraccess/Attraccess/pull/1079))
- **ATT-280:** migrate to HeroUI v3 ([#759](https://github.com/Attraccess/Attraccess/pull/759), [#804](https://github.com/Attraccess/Attraccess/issues/804), [#803](https://github.com/Attraccess/Attraccess/issues/803), [#806](https://github.com/Attraccess/Attraccess/issues/806), [#805](https://github.com/Attraccess/Attraccess/issues/805), [#818](https://github.com/Attraccess/Attraccess/issues/818), [#817](https://github.com/Attraccess/Attraccess/issues/817), [#809](https://github.com/Attraccess/Attraccess/issues/809), [#821](https://github.com/Attraccess/Attraccess/issues/821), [#822](https://github.com/Attraccess/Attraccess/issues/822), [#820](https://github.com/Attraccess/Attraccess/issues/820), [#819](https://github.com/Attraccess/Attraccess/issues/819), [#823](https://github.com/Attraccess/Attraccess/issues/823), [#808](https://github.com/Attraccess/Attraccess/issues/808), [#807](https://github.com/Attraccess/Attraccess/issues/807), [#825](https://github.com/Attraccess/Attraccess/issues/825), [#837](https://github.com/Attraccess/Attraccess/issues/837), [#835](https://github.com/Attraccess/Attraccess/issues/835), [#918](https://github.com/Attraccess/Attraccess/issues/918), [#934](https://github.com/Attraccess/Attraccess/issues/934), [#834](https://github.com/Attraccess/Attraccess/issues/834), [#846](https://github.com/Attraccess/Attraccess/issues/846), [#849](https://github.com/Attraccess/Attraccess/issues/849), [#847](https://github.com/Attraccess/Attraccess/issues/847), [#854](https://github.com/Attraccess/Attraccess/issues/854), [#852](https://github.com/Attraccess/Attraccess/issues/852), [#853](https://github.com/Attraccess/Attraccess/issues/853), [#872](https://github.com/Attraccess/Attraccess/issues/872), [#900](https://github.com/Attraccess/Attraccess/issues/900), [#896](https://github.com/Attraccess/Attraccess/issues/896), [#899](https://github.com/Attraccess/Attraccess/issues/899), [#914](https://github.com/Attraccess/Attraccess/issues/914), [#913](https://github.com/Attraccess/Attraccess/issues/913), [#903](https://github.com/Attraccess/Attraccess/issues/903), [#915](https://github.com/Attraccess/Attraccess/issues/915), [#910](https://github.com/Attraccess/Attraccess/issues/910), [#909](https://github.com/Attraccess/Attraccess/issues/909), [#897](https://github.com/Attraccess/Attraccess/issues/897), [#905](https://github.com/Attraccess/Attraccess/issues/905), [#901](https://github.com/Attraccess/Attraccess/issues/901), [#904](https://github.com/Attraccess/Attraccess/issues/904), [#893](https://github.com/Attraccess/Attraccess/issues/893), [#902](https://github.com/Attraccess/Attraccess/issues/902), [#894](https://github.com/Attraccess/Attraccess/issues/894), [#912](https://github.com/Attraccess/Attraccess/issues/912), [#908](https://github.com/Attraccess/Attraccess/issues/908), [#898](https://github.com/Attraccess/Attraccess/issues/898), [#917](https://github.com/Attraccess/Attraccess/issues/917), [#892](https://github.com/Attraccess/Attraccess/issues/892), [#907](https://github.com/Attraccess/Attraccess/issues/907), [#906](https://github.com/Attraccess/Attraccess/issues/906), [#911](https://github.com/Attraccess/Attraccess/issues/911), [#959](https://github.com/Attraccess/Attraccess/issues/959), [#961](https://github.com/Attraccess/Attraccess/issues/961), [#958](https://github.com/Attraccess/Attraccess/issues/958), [#960](https://github.com/Attraccess/Attraccess/issues/960), [#962](https://github.com/Attraccess/Attraccess/issues/962), [#963](https://github.com/Attraccess/Attraccess/issues/963), [#967](https://github.com/Attraccess/Attraccess/issues/967), [#964](https://github.com/Attraccess/Attraccess/issues/964), [#968](https://github.com/Attraccess/Attraccess/issues/968), [#969](https://github.com/Attraccess/Attraccess/issues/969), [#970](https://github.com/Attraccess/Attraccess/issues/970), [#971](https://github.com/Attraccess/Attraccess/issues/971), [#975](https://github.com/Attraccess/Attraccess/issues/975), [#976](https://github.com/Attraccess/Attraccess/issues/976), [#977](https://github.com/Attraccess/Attraccess/issues/977), [#979](https://github.com/Attraccess/Attraccess/issues/979), [#980](https://github.com/Attraccess/Attraccess/issues/980), [#981](https://github.com/Attraccess/Attraccess/issues/981), [#985](https://github.com/Attraccess/Attraccess/issues/985), [#986](https://github.com/Attraccess/Attraccess/issues/986))
- **ATT-281:** Coolify-ready production docker-compose ([#761](https://github.com/Attraccess/Attraccess/pull/761))
- **ATT-303:** password policy slice A — core policy + register flow ([#836](https://github.com/Attraccess/Attraccess/pull/836))
- **ATT-304:** password policy slice B — apply to remaining password endpoints ([#850](https://github.com/Attraccess/Attraccess/pull/850))
- **ATT-305:** password policy slice C — admin UI + per-role overrides ([#860](https://github.com/Attraccess/Attraccess/pull/860))
- **ATT-307:** fail2ban service for brute-force IP banning ([#848](https://github.com/Attraccess/Attraccess/pull/848))
- **ATT-346:** bootstrap nx hardware workspace + tscircuit toolchain + CI ([#935](https://github.com/Attraccess/Attraccess/pull/935))
- **ATT-347:** shared lib — connector spec freeze + JLC parts + mech envelope ([#938](https://github.com/Attraccess/Attraccess/pull/938))
- **ATT-348:** Beeper board — pipeline proof PWM buzzer end-to-end ([#939](https://github.com/Attraccess/Attraccess/pull/939))
- **ATT-350:** NFC board v0 — PN532 IC + 24× WS2812 ring ([#966](https://github.com/Attraccess/Attraccess/pull/966))
- **ATT-386:** redesign resource details page with tabbed layout ([#998](https://github.com/Attraccess/Attraccess/pull/998))
- **ATT-389:** redesign resource groups tab (Option E) ([#1007](https://github.com/Attraccess/Attraccess/pull/1007))
- **ATT-69:** enforce conventional commits ([#828](https://github.com/Attraccess/Attraccess/pull/828))
- **att-44:** show available template variables in email editor ([#827](https://github.com/Attraccess/Attraccess/pull/827))
- **auth:** rate limiting + brute-force lockout + fail2ban-friendly audit log (ATT-306) ([#838](https://github.com/Attraccess/Attraccess/pull/838))
- **dev:** parallel-safe dev servers via port-resolving launcher ([#845](https://github.com/Attraccess/Attraccess/pull/845))
- **flows:** persistent flow variables with SET/GET nodes + change trigger (ATT-278) ([#753](https://github.com/Attraccess/Attraccess/pull/753))
- **metrics:** timing metrics + Grafana dashboards (ATT-276) ([#737](https://github.com/Attraccess/Attraccess/pull/737))
- **resources:** email maintainers on health state transitions (ATT-277) ([#826](https://github.com/Attraccess/Attraccess/pull/826))

### 🩹 Fixes

- remove balena.yml from dockerignore and update cli ([#554](https://github.com/Attraccess/Attraccess/pull/554))
- dnsmasq wildcard DNS records not resolving subdomains ([#559](https://github.com/Attraccess/Attraccess/pull/559))
- expose RabbitMQ MQTT ports for IoT device debugging ([#560](https://github.com/Attraccess/Attraccess/pull/560))
- align .nvmrc with Dockerfile node 24.15.0 ([3f75431](https://github.com/Attraccess/Attraccess/commit/3f75431))
- align root Dockerfile NODE_VERSION with .nvmrc ([5442110](https://github.com/Attraccess/Attraccess/commit/5442110))
- allow correcting admin email during first-time setup (ATT-265) ([#581](https://github.com/Attraccess/Attraccess/pull/581))
- TypeScript 6.x compatibility ([784e2d5](https://github.com/Attraccess/Attraccess/commit/784e2d5))
- **ATT-261:** consistent thumbnail size in resource group cards ([#758](https://github.com/Attraccess/Attraccess/pull/758))
- **ATT-383:** add CogIcon to resource group settings button ([#994](https://github.com/Attraccess/Attraccess/pull/994))
- **ATT-384:** align sidebar collapsible triggers with flat items ([#995](https://github.com/Attraccess/Attraccess/pull/995))
- **ATT-385:** align sidebar footer trailing icons ([#997](https://github.com/Attraccess/Attraccess/pull/997))
- **ATT-387:** stack resource filter options vertically ([0618a06](https://github.com/Attraccess/Attraccess/commit/0618a06))
- **ATT-388:** pin cdxgen output to CycloneDX 1.6 for DT compatibility ([#1000](https://github.com/Attraccess/Attraccess/pull/1000))
- **ATT-389:** wrap resource groups table in HeroUI ScrollContainer ([#1008](https://github.com/Attraccess/Attraccess/pull/1008))
- **ATT-389:** replace groups switch with action button + optimistic update ([#1009](https://github.com/Attraccess/Attraccess/pull/1009))
- **ATT-390:** restore flow canvas height after tabbed-layout redesign ([#1006](https://github.com/Attraccess/Attraccess/pull/1006))
- **ATT-391:** disable pull-to-refresh on non-touch devices ([#1005](https://github.com/Attraccess/Attraccess/pull/1005))
- **ATT-392:** derive real client IP behind reverse proxy via TRUST_PROXY ([ea381f1](https://github.com/Attraccess/Attraccess/commit/ea381f1))
- **ATT-394:** wrap diff table in TableContent to stop save crash ([543b6e7](https://github.com/Attraccess/Attraccess/commit/543b6e7))
- **ATT-395:** add pan/select mode toggle for resource flow canvas ([#1020](https://github.com/Attraccess/Attraccess/pull/1020))
- **ATT-395:** move pan/select toggle into top-right toolbar ([#1057](https://github.com/Attraccess/Attraccess/pull/1057))
- **ATT-395:** disable pan in select mode on touch devices ([#1058](https://github.com/Attraccess/Attraccess/pull/1058))
- **ATT-396:** show clear state in usage history scope toggle ([#1018](https://github.com/Attraccess/Attraccess/pull/1018))
- **ATT-397:** always use mobile picker for resource tabs on <sm screens ([095b493](https://github.com/Attraccess/Attraccess/commit/095b493))
- **ATT-397:** tighten spacing between resource header and tab picker ([23f0499](https://github.com/Attraccess/Attraccess/commit/23f0499))
- **ATT-398:** anchor flow node handles to card edges ([#1022](https://github.com/Attraccess/Attraccess/pull/1022))
- **ATT-404:** use danger color for resource usage stop button ([#1039](https://github.com/Attraccess/Attraccess/pull/1039))
- **ATT-405:** show spinner inside usage start/stop button while pending ([bc3eb9e](https://github.com/Attraccess/Attraccess/commit/bc3eb9e))
- **ATT-405:** wrap HeroUI Button to auto-render spinner when pending ([f3f6fee](https://github.com/Attraccess/Attraccess/commit/f3f6fee))
- **ATT-405:** preserve Button size and content when isPending ([a6c3663](https://github.com/Attraccess/Attraccess/commit/a6c3663))
- **ATT-406:** show URL documentation in resource overview preview ([#1051](https://github.com/Attraccess/Attraccess/pull/1051))
- **ATT-407:** render markdown in resource docs preview card ([0ff783e](https://github.com/Attraccess/Attraccess/commit/0ff783e))
- **ATT-408:** use nested plural object for fieldCount EN translation ([18b3d72](https://github.com/Attraccess/Attraccess/commit/18b3d72))
- **ATT-409:** make form validation errors visible with bold red + warning glyph ([c4ca940](https://github.com/Attraccess/Attraccess/commit/c4ca940))
- **ATT-410:** two-column layout for docs + recent sessions on overview ([#1047](https://github.com/Attraccess/Attraccess/pull/1047))
- **ATT-411:** include full end day in CSV export date range ([4bcca55](https://github.com/Attraccess/Attraccess/commit/4bcca55))
- **ATT-412:** distinct SumUp Credentials/Configuration card titles ([#1048](https://github.com/Attraccess/Attraccess/pull/1048))
- **ATT-413:** persist hideEmptyResourceGroups filter to localStorage ([#1055](https://github.com/Attraccess/Attraccess/pull/1055))
- **ATT-416:** render visible Label inside flow-node NumberField ([a9ce5ed](https://github.com/Attraccess/Attraccess/commit/a9ce5ed))
- **ATT-417:** stack active usage sessions banner on small screens ([d8b5d2f](https://github.com/Attraccess/Attraccess/commit/d8b5d2f))
- **ATT-418:** enlarge flow log payload viewer ([#1068](https://github.com/Attraccess/Attraccess/pull/1068))
- **ATT-419:** label multiline property fields in flow node editor ([#1066](https://github.com/Attraccess/Attraccess/pull/1066))
- **ATT-420:** nest ModalContainer inside ModalBackdrop for end-all-sessions ([#1071](https://github.com/Attraccess/Attraccess/pull/1071))
- **ATT-421:** stack unhealthy resource banner contents on mobile ([#1073](https://github.com/Attraccess/Attraccess/pull/1073))
- **ATT-422:** wrap Attractap Table in TableScrollContainer ([#1076](https://github.com/Attraccess/Attraccess/pull/1076))
- **ATT-423:** tabbed editor drawer, scrollable resource list, selector fixes ([#1077](https://github.com/Attraccess/Attraccess/pull/1077))
- **api:** update api/package.json to use mjml@^5.0.1, remove nanoid and mjml-react ([f19ccb5](https://github.com/Attraccess/Attraccess/commit/f19ccb5))
- **api:** correct OIDC scope and force userinfo fetch ([#757](https://github.com/Attraccess/Attraccess/pull/757))
- **auth:** normalize IPv4-mapped IPv6 in resolveIp so rate-limit buckets converge ([#1052](https://github.com/Attraccess/Attraccess/pull/1052))
- **billing:** detect SumUp REFUNDED via simple_status ([adc3527](https://github.com/Attraccess/Attraccess/commit/adc3527))
- **billing:** detect SumUp REFUNDED via simple_status" ([0c51c35](https://github.com/Attraccess/Attraccess/commit/0c51c35))
- **ci:** exclude hardware projects from nightly + release run-many ([#1001](https://github.com/Attraccess/Attraccess/pull/1001))
- **deps:** update react monorepo ([#598](https://github.com/Attraccess/Attraccess/pull/598))
- **deps:** update nx monorepo to v22.6.5 ([#597](https://github.com/Attraccess/Attraccess/pull/597))
- **deps:** update nest monorepo ([#594](https://github.com/Attraccess/Attraccess/pull/594))
- **deps:** update dependency @golevelup/ts-jest to ^0.7.0 ([#661](https://github.com/Attraccess/Attraccess/pull/661))
- **deps:** update dependency @khmyznikov/pwa-install to ^0.6.0 ([#664](https://github.com/Attraccess/Attraccess/pull/664))
- **deps:** update dependency lucide-react to ^0.577.0 ([#669](https://github.com/Attraccess/Attraccess/pull/669))
- **deps:** update dependency express to v4.22.1 ([#668](https://github.com/Attraccess/Attraccess/pull/668))
- **deps:** update nx monorepo to v22.7.0 ([#670](https://github.com/Attraccess/Attraccess/pull/670))
- **deps:** update dependency class-validator to ^0.15.0 ([#666](https://github.com/Attraccess/Attraccess/pull/666))
- **deps:** update esptool-js to v0.6.0 and @sumup/sdk to v0.1.0 with breaking change fixes ([6edb963](https://github.com/Attraccess/Attraccess/commit/6edb963))
- **deps:** replace nanoid with crypto built-ins, upgrade mjml to v5, remove mjml-react ([c27b8bb](https://github.com/Attraccess/Attraccess/commit/c27b8bb))
- **deps:** update nx monorepo to v22.7.1 ([583863e](https://github.com/Attraccess/Attraccess/commit/583863e))
- **deps:** merge PR #685 - esptool-js v0.6.0 and @sumup/sdk v0.1.0 breaking changes ([#685](https://github.com/Attraccess/Attraccess/issues/685))
- **deps:** update dependency @types/uuid to v11 ([ad8a8d0](https://github.com/Attraccess/Attraccess/commit/ad8a8d0))
- **deps:** update dependency @golevelup/ts-jest to v3 ([77c82be](https://github.com/Attraccess/Attraccess/commit/77c82be))
- **deps:** update dependency @dagrejs/dagre to v3 ([71c4866](https://github.com/Attraccess/Attraccess/commit/71c4866))
- **deps:** update dependency balena-sdk to v23 ([bba9176](https://github.com/Attraccess/Attraccess/commit/bba9176))
- **deps:** update dependency @heroui/react to v3 ([08e6149](https://github.com/Attraccess/Attraccess/commit/08e6149))
- **deps:** update dependency @heroui/react to v3" ([#755](https://github.com/Attraccess/Attraccess/pull/755))
- **deps:** update typeorm to v0.3.29 with patch rename ([#765](https://github.com/Attraccess/Attraccess/issues/765))
- **forms:** fix zod v4.4 compat for optional numeric fields ([4a6880f](https://github.com/Attraccess/Attraccess/commit/4a6880f))
- **frontend:** add i18n key for delete-account-confirmation template ([#891](https://github.com/Attraccess/Attraccess/pull/891))
- **metrics:** avoid double-wrapping cached QueryRunner (ATT-282) ([#782](https://github.com/Attraccess/Attraccess/pull/782))
- **metrics:** apply WsMetricsInterceptor on Attractap gateway ([#788](https://github.com/Attraccess/Attraccess/pull/788))
- **react-query-client:** patch codegen to use numeric page params ([b8f5084](https://github.com/Attraccess/Attraccess/commit/b8f5084))
- **release:** move git config to top-level release.git for nx release ([657f460](https://github.com/Attraccess/Attraccess/commit/657f460))
- **security:** update path-to-regexp to 0.1.13 (CVE-2026-4867) + batch patch updates ([0896029](https://github.com/Attraccess/Attraccess/commit/0896029))
- **tests:** update dns-server spec to match network_mode: host docker-compose changes ([#558](https://github.com/Attraccess/Attraccess/issues/558), [#559](https://github.com/Attraccess/Attraccess/issues/559))
- **types:** upgrade @types/node to v24 and update tsconfig lib to es2022 ([62c5141](https://github.com/Attraccess/Attraccess/commit/62c5141))

### ❤️ Thank You

- Claude
- Claude Opus 4.6
- Claude Opus 4.6 (1M context)
- Claude Opus 4.7
- Claude Opus 4.7 (1M context)
- Claude Opus 4.8 (1M context)
- Jan Jaap @jappyjan

## 1.5.2 (2026-04-02)

### 🚀 Features

- upgrade notes in docs ([#439](https://github.com/Attraccess/Attraccess/pull/439))
- fixed id/guid for docker user in non-system range ([#458](https://github.com/Attraccess/Attraccess/pull/458))
- enhance SSO provider setup ([#457](https://github.com/Attraccess/Attraccess/pull/457))
- contextplus ([#474](https://github.com/Attraccess/Attraccess/pull/474))
- test SMTP email settings before saving (ATT-246) ([#483](https://github.com/Attraccess/Attraccess/pull/483))
- adapt attractap firmware to waveshare v4 hardware ([#478](https://github.com/Attraccess/Attraccess/pull/478), [#15](https://github.com/Attraccess/Attraccess/issues/15), [#16](https://github.com/Attraccess/Attraccess/issues/16), [#18](https://github.com/Attraccess/Attraccess/issues/18), [#19](https://github.com/Attraccess/Attraccess/issues/19), [#22](https://github.com/Attraccess/Attraccess/issues/22), [#24](https://github.com/Attraccess/Attraccess/issues/24), [#5](https://github.com/Attraccess/Attraccess/issues/5), [#13](https://github.com/Attraccess/Attraccess/issues/13), [#6](https://github.com/Attraccess/Attraccess/issues/6), [#17](https://github.com/Attraccess/Attraccess/issues/17), [#20](https://github.com/Attraccess/Attraccess/issues/20))
- add local DNS server with web admin UI to Balena compose (ATT-264) ([#547](https://github.com/Attraccess/Attraccess/pull/547))

### 🩹 Fixes

- resolve i18n routing bug causing 404 by doubled language prefix ([085bdaa](https://github.com/Attraccess/Attraccess/commit/085bdaa))
- use direct CSS rule for cover background image ([3848a9a](https://github.com/Attraccess/Attraccess/commit/3848a9a))
- match docs theme to app styling with proper dark/light mode contrast ([5f548bd](https://github.com/Attraccess/Attraccess/commit/5f548bd))
- make cover page fullscreen with background image and parallax ([546489f](https://github.com/Attraccess/Attraccess/commit/546489f))
- remove background-attachment fixed to prevent scroll stutter ([c5a0e35](https://github.com/Attraccess/Attraccess/commit/c5a0e35))
- move GitHub corner to top-left to avoid overlap with toggles ([91febd2](https://github.com/Attraccess/Attraccess/commit/91febd2))
- add pointer cursor to collapsible sidebar nav items ([03ecab2](https://github.com/Attraccess/Attraccess/commit/03ecab2))
- stop logging raw email verification token ([#480](https://github.com/Attraccess/Attraccess/pull/480))
- close mobile sidebar on route navigation ([#479](https://github.com/Attraccess/Attraccess/pull/479))
- use cdxgen for SBOM generation in DependencyTrack workflow ([#532](https://github.com/Attraccess/Attraccess/pull/532))
- DependencyTrack SBOM upload and pin cdxgen dependency ([#533](https://github.com/Attraccess/Attraccess/pull/533))
- use PUT with base64-encoded JSON for DependencyTrack upload ([#534](https://github.com/Attraccess/Attraccess/pull/534))
- write SBOM payload to file to avoid argument list too long ([#535](https://github.com/Attraccess/Attraccess/pull/535))
- avoid shell arg expansion for large base64 SBOM payload ([#536](https://github.com/Attraccess/Attraccess/pull/536))
- replace broken SBOM generation with CycloneDX + official DependencyTrack upload action ([#539](https://github.com/Attraccess/Attraccess/pull/539))
- use native pnpm sbom for SBOM generation ([#540](https://github.com/Attraccess/Attraccess/pull/540))
- use cdxgen for SBOM generation ([#544](https://github.com/Attraccess/Attraccess/pull/544))
- **deps:** update dependency nodemailer to v8 [security] ([#517](https://github.com/Attraccess/Attraccess/pull/517))
- **release:** remove manifestRootsToUpdate override and sync lib versions ([#551](https://github.com/Attraccess/Attraccess/pull/551))
- **release:** use setup-node registry-url + NODE_AUTH_TOKEN for npm auth ([#552](https://github.com/Attraccess/Attraccess/pull/552))

### ❤️ Thank You

- Claude
- Claude Opus 4.6
- Claude Opus 4.6 (1M context)
- Claude Sonnet 4.6
- Cursor @cursoragent
- Jan Jaap @jappyjan

## 1.5.1 (2026-03-25)

### 🩹 Fixes

- allow SSO re-linking when provider issuer URL changes (ATT-259) ([f0250c2](https://github.com/Attraccess/Attraccess/commit/f0250c2))

### ❤️ Thank You

- Jan Jaap

## 1.5.0 (2026-03-09)

### 🚀 Features

- **ATT-254:** propagate flow errors to Attractap on door actions ([#484](https://github.com/Attraccess/Attraccess/pull/484))
- **ATT-246:** test SMTP email settings before saving ([#483](https://github.com/Attraccess/Attraccess/pull/483))
- **ATT-250:** OIDC/SSO use state parameter instead of redirect ([#469](https://github.com/Attraccess/Attraccess/pull/469))
- ContextPlus integration ([#474](https://github.com/Attraccess/Attraccess/pull/474))
- enhance SSO provider setup ([#457](https://github.com/Attraccess/Attraccess/pull/457))
- **ATT-48:** resource maintenance schedules ([#464](https://github.com/Attraccess/Attraccess/pull/464))
- sensitive data encryption ([#448](https://github.com/Attraccess/Attraccess/pull/448))
- flows import/export ([#442](https://github.com/Attraccess/Attraccess/pull/442))
- fixed id/guid for docker user in non-system range ([#458](https://github.com/Attraccess/Attraccess/pull/458))
- mapped SSO permissions disable ([#444](https://github.com/Attraccess/Attraccess/pull/444))
- settings database migration ([#445](https://github.com/Attraccess/Attraccess/pull/445))
- React compiler migration ([#446](https://github.com/Attraccess/Attraccess/pull/446))
- upgrade notes in docs ([#439](https://github.com/Attraccess/Attraccess/pull/439))

### 🩹 Fixes

- close mobile sidebar on route navigation ([#479](https://github.com/Attraccess/Attraccess/pull/479))
- stop logging raw email verification token ([#480](https://github.com/Attraccess/Attraccess/pull/480))
- add pointer cursor to collapsible sidebar nav items ([03ecab2](https://github.com/Attraccess/Attraccess/commit/03ecab2))
- move GitHub corner to top-left to avoid overlap with toggles ([91febd2](https://github.com/Attraccess/Attraccess/commit/91febd2))
- remove background-attachment fixed to prevent scroll stutter ([c5a0e35](https://github.com/Attraccess/Attraccess/commit/c5a0e35))
- match docs theme to app styling with proper dark/light mode contrast ([5f548bd](https://github.com/Attraccess/Attraccess/commit/5f548bd))
- resolve i18n routing bug causing 404 by doubled language prefix ([085bdaa](https://github.com/Attraccess/Attraccess/commit/085bdaa))
- user invite popup state ([#440](https://github.com/Attraccess/Attraccess/pull/440))

### 📖 Documentation

- add v2 documentation with docsify ([#476](https://github.com/Attraccess/Attraccess/pull/476))
- add mobile responsive design for documentation site ([#477](https://github.com/Attraccess/Attraccess/pull/477))

### 🔧 Maintenance

- split and parallelize GitHub Actions pipelines ([#482](https://github.com/Attraccess/Attraccess/pull/482))
- run pnpm precommit and enforce clean tree ([#450](https://github.com/Attraccess/Attraccess/pull/450))
- update API client, OpenAPI config, README, and add dev setup scripts ([#468](https://github.com/Attraccess/Attraccess/pull/468))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.4.0 (2026-01-31)

### 🚀 Features

- **ATT-184:** SSO SAML support v2 ([#354](https://github.com/Attraccess/Attraccess/pull/354))
- SSO integration enrichment ([#422](https://github.com/Attraccess/Attraccess/pull/422))
- SSO username conversion ([#425](https://github.com/Attraccess/Attraccess/pull/425))
- **ATT-241:** upgrade SSO users from v1.2 requires linking via password ([#438](https://github.com/Attraccess/Attraccess/pull/438))
- 2FA requirement and setup ([#420](https://github.com/Attraccess/Attraccess/pull/420))
- account 2FA security ([#408](https://github.com/Attraccess/Attraccess/pull/408))
- **ATT-169:** project tracking — change project of a usage session after it finished ([#411](https://github.com/Attraccess/Attraccess/pull/411))
- **ATT-202:** Attractap Lite ([#394](https://github.com/Attraccess/Attraccess/pull/394))
- **ATT-138:** NFC reader ethernet support ([#392](https://github.com/Attraccess/Attraccess/pull/392))
- NFC reader wifi dropdown ([#413](https://github.com/Attraccess/Attraccess/pull/413))
- user email change ([#414](https://github.com/Attraccess/Attraccess/pull/414))
- metadata per resource ([#409](https://github.com/Attraccess/Attraccess/pull/409))
- **ATT-32:** delete user ([#404](https://github.com/Attraccess/Attraccess/pull/404))

### 🩹 Fixes

- Dockerfile user security ([#416](https://github.com/Attraccess/Attraccess/pull/416))

### 🔧 Maintenance

- **ATT-205:** restructured and flattened the main navigation system ([#391](https://github.com/Attraccess/Attraccess/pull/391))
- optimised the beeping patterns of Attractap to be more intuitive ([#398](https://github.com/Attraccess/Attraccess/pull/398))
- higher contrast UI improvements ([#397](https://github.com/Attraccess/Attraccess/pull/397))
- pin GitHub Actions to commit SHAs ([#417](https://github.com/Attraccess/Attraccess/pull/417))
- migration rollback test ([#410](https://github.com/Attraccess/Attraccess/pull/410))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.3.0 (2025-12-21)

### 🚀 Features

- balena device controls ([465500c](https://github.com/Attraccess/Attraccess/commit/465500c))
- **ATT-127:** include form submissions and project in flow payloads ([#346](https://github.com/Attraccess/Attraccess/pull/346))
- **ATT-163:** admins can invite users ([#299](https://github.com/Attraccess/Attraccess/pull/299))
- **ATT-164:** prevent sso users from changing/setting their password ([#357](https://github.com/Attraccess/Attraccess/pull/357))
- **ATT-170:** project monitoring and details page/dashboard ([#320](https://github.com/Attraccess/Attraccess/pull/320))
- **ATT-171:** share/invite other users into your projects ([#322](https://github.com/Attraccess/Attraccess/pull/322))
- **ATT-192:** QoS as select and allow mqtt server creation from mqtt send node ([#365](https://github.com/Attraccess/Attraccess/pull/365))
- **ATT-198:** set email verified to true for sso users ([#347](https://github.com/Attraccess/Attraccess/pull/347))
- **ATT-203:** resource inactivity tracking and automation ([#366](https://github.com/Attraccess/Attraccess/pull/366))
- **ATT-215:** add success and error messages for permissions update in user management ([#383](https://github.com/Attraccess/Attraccess/pull/383))
- **ATT-216:** enhance registration and invite user forms with username validation and guidance ([#382](https://github.com/Attraccess/Attraccess/pull/382))
- **ATT-25:** show user permissions in user list ([#364](https://github.com/Attraccess/Attraccess/pull/364))
- **ATT-40:** invite users via csv upload ([#355](https://github.com/Attraccess/Attraccess/pull/355))
- **ATT-40:** disable password login and username change for sso user… ([#356](https://github.com/Attraccess/Attraccess/pull/356))

### 🩹 Fixes

- rename BALENA_API_TOKEN to MY_BALENA_API_TOKEN because balena forbids setting envs with BALENA prefix ([1368131](https://github.com/Attraccess/Attraccess/commit/1368131))
- attractap failing to start resource ([#345](https://github.com/Attraccess/Attraccess/pull/345))
- usage session and flows no longer create a race condition ([#359](https://github.com/Attraccess/Attraccess/pull/359))
- end all resource sessions component was broken ([#375](https://github.com/Attraccess/Attraccess/pull/375))
- **ATT-173:** case insensitive usernames ([#352](https://github.com/Attraccess/Attraccess/pull/352))
- **ATT-187:** remove unused column references expiresAt ([#330](https://github.com/Attraccess/Attraccess/pull/330))
- **ATT-188:** allow introducers of a resource to stop other users ses… ([#351](https://github.com/Attraccess/Attraccess/pull/351))
- **ATT-189:** forms boolean fields render as one switch in frontend ([#332](https://github.com/Attraccess/Attraccess/pull/332))
- **ATT-190:** attractap not updating and ssl with forms/projects OOM ([#334](https://github.com/Attraccess/Attraccess/pull/334))
- **ATT-197:** ensure user permissions are updated from admin ui ([#350](https://github.com/Attraccess/Attraccess/pull/350))
- **ATT-207:** ensure topup dialog popsup when user reaches INSUFFICIENT_BALANCE error ([#374](https://github.com/Attraccess/Attraccess/pull/374))
- **ATT-214:** add translations for UserEmailNotVerifiedException and implement corresponding unit test ([#381](https://github.com/Attraccess/Attraccess/pull/381))
- **Attractap:** increase version number ([#343](https://github.com/Attraccess/Attraccess/pull/343))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.2.0 (2025-11-12)

### 🚀 Features

- nfc readers, finally a working version ([#231](https://github.com/Attraccess/Attraccess/pull/231), [#232](https://github.com/Attraccess/Attraccess/issues/232))
- **ATT-131:** flow node to wait for mqtt message ([#273](https://github.com/Attraccess/Attraccess/pull/273))
- **ATT-134:** auto downscale resource images before upload ([#269](https://github.com/Attraccess/Attraccess/pull/269))
- **ATT-148:** show resource usage status in resource list and locksc… ([#250](https://github.com/Attraccess/Attraccess/pull/250))
- **ATT-149:** add Balena manual release workflow and update .env.docker-compose for Hetzner DNS Updater ([#254](https://github.com/Attraccess/Attraccess/pull/254))
- **ATT-151:** resource flow node to end usage session ([#275](https://github.com/Attraccess/Attraccess/pull/275))
- **ATT-152:** open node editor on double click ([#267](https://github.com/Attraccess/Attraccess/pull/267))
- **ATT-154:** trigger sumup topup from nfc reader ([#266](https://github.com/Attraccess/Attraccess/pull/266))
- **ATT-158:** custom error flow node ([#286](https://github.com/Attraccess/Attraccess/pull/286))
- **ATT-161:** mqtt qos and retain settings per resource flow node ([#282](https://github.com/Attraccess/Attraccess/pull/282))
- **ATT-96:** make scopes and claim paths configurable for OIDC ([#279](https://github.com/Attraccess/Attraccess/pull/279))

### 🩹 Fixes

- use correct permissions on nfc reader for resource introductions ([#245](https://github.com/Attraccess/Attraccess/pull/245))
- allow ssl connection without synced time ([#264](https://github.com/Attraccess/Attraccess/pull/264))
- **AT-147:** trim username on create, update and login ([#262](https://github.com/Attraccess/Attraccess/pull/262))
- **ATT-146:** do not send resource usage receipt email when usage costs nothing ([#251](https://github.com/Attraccess/Attraccess/pull/251))
- **ATT-157:** ensure topic scubscriptions on mqtt server re-connect ([#274](https://github.com/Attraccess/Attraccess/pull/274))
- **ATT-165:** better api error handling and user api error toasts ([#297](https://github.com/Attraccess/Attraccess/pull/297))
- **ATT-166:** correctly pass flow button id to api from nfc readers ([#298](https://github.com/Attraccess/Attraccess/pull/298))
- **ATT-97:** takeover billing and flow handling correctified ([#270](https://github.com/Attraccess/Attraccess/pull/270))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.1.0 (2025-10-09)

### 🚀 Features

- restructure sidebar to include feedback group with report bug a… ([#173](https://github.com/Attraccess/Attraccess/pull/173))
- enhance billing information updates and user context in layout and resource billing components ([#174](https://github.com/Attraccess/Attraccess/pull/174))
- **ATT-108:** payment transactions csv export ([#185](https://github.com/Attraccess/Attraccess/pull/185))
- **ATT-110:** refactor billing items logic so we can use it before e… ([#189](https://github.com/Attraccess/Attraccess/pull/189))
- **ATT-113:** added billing factor, restructured billing navigation ([#221](https://github.com/Attraccess/Attraccess/pull/221))
- **ATT-119:** added duplicati to balena compose ([#213](https://github.com/Attraccess/Attraccess/pull/213))
- **ATT-120:** add zigbee2mqtt to compose ([#206](https://github.com/Attraccess/Attraccess/pull/206))
- **ATT-122:** implement reliable server availability hook and update server not available component ([#215](https://github.com/Attraccess/Attraccess/pull/215))
- **ATT-129:** refund billing transactions ([#225](https://github.com/Attraccess/Attraccess/pull/225))
- **ATT-68:** flow nodes are 100% defined in backend, frontend builds… ([#147](https://github.com/Attraccess/Attraccess/pull/147))
- **ATT-76:** allow introducers and managers to stop usage sessions of other users ([#144](https://github.com/Attraccess/Attraccess/pull/144))
- **ATT-87:** resource usage billing transaction summary email ([#224](https://github.com/Attraccess/Attraccess/pull/224))
- **ATT-93:** support sumup payment terminals for credit topups ([#165](https://github.com/Attraccess/Attraccess/pull/165))

### 🩹 Fixes

- ci release wrong links ([#114](https://github.com/Attraccess/Attraccess/pull/114))
- replaced i18next with custom translation hooks and components ([#156](https://github.com/Attraccess/Attraccess/pull/156))
- mqtt flow node editor broke because of undefined default server key ([#172](https://github.com/Attraccess/Attraccess/pull/172))
- balena versioning using semver compliant versions ([#212](https://github.com/Attraccess/Attraccess/pull/212))
- **ATT-101:** ensure translations do not cause unnecessary rerender ([#183](https://github.com/Attraccess/Attraccess/pull/183))
- **ATT-71:** mqtt edit page works again, removed no longer existing r… ([#133](https://github.com/Attraccess/Attraccess/pull/133))
- **ATT-72:** use select component correctly and use correct translation keys ([#143](https://github.com/Attraccess/Attraccess/pull/143))
- **ATT-74:** introducers of a group can introduce to single resources of that group ([#127](https://github.com/Attraccess/Attraccess/pull/127))
- **ATT-98:** use soft-delete for resources ([#217](https://github.com/Attraccess/Attraccess/pull/217))

### ❤️ Thank You

- Jan Jaap @jappyjan

# 1.0.0 (2025-08-17)

### 🚀 Features

- optmized group creation and resource group table ux ([#101](https://github.com/Attraccess/Attraccess/pull/101))
- **ATT-21:** if flow node, refactored node structure ([#99](https://github.com/Attraccess/Attraccess/pull/99))
- **ATT-24:** when creating a group open it immedaitely, also give visual clu… ([#83](https://github.com/Attraccess/Attraccess/pull/83))
- **ATT-49:** limit active nfc cards to 1 and allow user to deactivate/activate cards ([#97](https://github.com/Attraccess/Attraccess/pull/97))
- **ATT-56:** send email notification on password changed ([#90](https://github.com/Attraccess/Attraccess/pull/90))
- **ATT-57:** banner showing all active usage sessions ([#91](https://github.com/Attraccess/Attraccess/pull/91))
- **ATT-66:** show a button to clear search and filter if current set… ([#95](https://github.com/Attraccess/Attraccess/pull/95))
- **ATT-8:** allow deletion of attractap readers ([#98](https://github.com/Attraccess/Attraccess/pull/98))

### 🩹 Fixes

- service worker now auto install, auto activates and auto reloads correctly ([#96](https://github.com/Attraccess/Attraccess/pull/96))
- ci build failed for attractap firmware ([#102](https://github.com/Attraccess/Attraccess/pull/102))
- ci release failing ([#105](https://github.com/Attraccess/Attraccess/pull/105))
- ci release failing ([#106](https://github.com/Attraccess/Attraccess/pull/106))
- ci release failing ([#108](https://github.com/Attraccess/Attraccess/pull/108))
- ci release failing ([#109](https://github.com/Attraccess/Attraccess/pull/109))
- ci release failing ([#110](https://github.com/Attraccess/Attraccess/pull/110))
- ci release failing ([#111](https://github.com/Attraccess/Attraccess/pull/111))
- ci release failing ([#113](https://github.com/Attraccess/Attraccess/pull/113))
- **ATT-11:** prevent resource image deletion on resource data update ([#88](https://github.com/Attraccess/Attraccess/pull/88))
- **ATT-17:** missing translations in mail templates ([#86](https://github.com/Attraccess/Attraccess/pull/86))
- **ATT-20:** add missing translating for signingIn (login button in progress label) ([#84](https://github.com/Attraccess/Attraccess/pull/84))

### ❤️ Thank You

- Jan Jaap @jappyjan

## 1.0.0-beta-1 (2025-08-16)

### 🚀 Features

- add admin ability to directly set user passwords ([#63](https://github.com/Attraccess/Attraccess/pull/63))
- changelog automations and page ([f96dc14](https://github.com/Attraccess/Attraccess/commit/f96dc14))
- **ATT-31:** change username ([#77](https://github.com/Attraccess/Attraccess/pull/77))
- **ATT-61:** licensing ([#76](https://github.com/Attraccess/Attraccess/pull/76))
- **att-45:** api and frontend implementation of basic manual mainten… ([#68](https://github.com/Attraccess/Attraccess/pull/68))
- **att-55:** fixed base attractap firmware ([#71](https://github.com/Attraccess/Attraccess/pull/71))
- **attractap:** touch reader, web flasher, serial terminal and serial configurator ([#7](https://github.com/Attraccess/Attraccess/pull/7))
- **cookie-auth:** use config service and env configurations ([#5](https://github.com/Attraccess/Attraccess/pull/5))
- **nx-cloud:** setup nx cloud workspace ([#60](https://github.com/Attraccess/Attraccess/pull/60))

### 🩹 Fixes

- fallback for legacy env vars did not work ([#6](https://github.com/Attraccess/Attraccess/pull/6))
- maintenance is now editable ([#79](https://github.com/Attraccess/Attraccess/pull/79))
- **GH-10:** re-added nojekyll file to prevent GH from ignoring files starting with \_ ([#11](https://github.com/Attraccess/Attraccess/pull/11))

### ❤️ Thank You

- Jan Jaap @jappyjan
