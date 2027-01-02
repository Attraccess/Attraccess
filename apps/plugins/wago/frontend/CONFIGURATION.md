# WAGO configuration

The WAGO controller pages are part of the device pages of Attraccess: `/devices/wago/:controllerId/configuration` renders the live front panel and `/devices/wago/:controllerId/history` lists the applied versions, why one was rejected and restores one. The old `/wago/controllers/:controllerId/configuration` and `/wago/controllers/:controllerId/configuration/history` URLs redirect there; `/wago` redirects to the device list filtered to WAGO. Adding a controller (commissioning, enrollment) happens on the add page `/devices/new/wago/controller`; the details, software, network and removal of a controller are in the Settings tab; the default MQTT server is in the WAGO section of the system settings.

Channel and physical-point IDs remain stable through renaming and reassignment. Names and preset applications live in `presetProvenance` as `{ editor: { names, presets } }`. This metadata is stored with drafts and revisions but is excluded from controller payloads and content hashes. Unsupported hardware assignments remain intact.

If there is no saved draft, the latest applied revision is read through `configuration/baseline`. Opening the tab never creates a draft.

Saving validates the complete candidate and sends the identity of the draft that was loaded: its timestamp, snapshot and provenance, or null when creating the first draft. The backend compares this identity inside the configuration lock before persisting, including metadata-only changes at the same timestamp. Older clients may omit the identity.

Apply saves the draft and publishes it in one step (`configuration/apply`). Validation errors and failed flow lookups block it. Only when flows would break (a part they use is removed, disabled or can no longer run their command) the server answers with those flows and the page asks before applying anyway. A rejection by the controller stays visible until the next apply.

History lists the versions; the page polls every two seconds. Restore loads a version into the saved draft as unapplied changes; nothing reaches the controller before Apply, and stored versions are never changed. Operational guards are not certified electrical safety functions; an applied configuration is not physical I/O qualification.

Validation:

```sh
pnpm exec vitest run --config apps/plugins/wago/frontend/vitest.config.mts
pnpm exec jest --config apps/plugins/wago/jest.config.ts --runInBand
pnpm exec tsc -p apps/plugins/wago/frontend/tsconfig.json --noEmit
pnpm nx run plugin-wago:build
```

Backend tests check draft concurrency and applied-revision baselines. These tests do not qualify physical hardware.
