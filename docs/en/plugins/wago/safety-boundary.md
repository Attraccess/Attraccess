# WAGO safety boundary and wording checklist

<!-- llms-description: States that the WAGO integration is for operational control, not a safety function, with a wording checklist for reviewers. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The WAGO integration controls outputs for **operational** purposes. It is not a safety function. This page is the
single reference for that boundary. Reviewers use the checklist below to confirm that every place that states the
boundary says the same thing, in English and German.

## The boundary

1. **Not safety rated.** The CC100 runtime, the plugin, the guards, the feedback checks and the disconnect policies
   are not emergency stops, personnel protection, or a replacement for certified safety circuits.
2. **Safety circuits stay independent.** Official emergency-stop and safety circuits must remain wired and working
   without Attraccess.
3. **Operational controls only.** Guards, enable requests, feedback timeouts and disconnect policies (`hold`,
   `immediate`, `watchdog`) reduce operational mistakes. They do not make an output safe.
4. **Installation is destructive.** Commissioning replaces the controller software and permanently disables CODESYS.
   Attraccess does not back up, preserve or restore anything that was on the controller before.
5. **Deferred capabilities are not advertised.** Billing, telemetry history and arbitration are deferred and must not
   be described as available.

## Reviewer checklist

For each statement, confirm the wording at every location still matches the boundary above, and that the German text
carries the same meaning (not a softer one). `EN` and `DE` entries live in `apps/plugins/wago/frontend/src/`.

| #   | Statement                                                         | Where it appears                                                                                                                                                                                                                                                                                                              |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Not safety rated, not an emergency stop or personnel protection   | [overview](plugins/wago/overview.md), [commissioning](plugins/wago/cc100-commissioning.md#safety-boundary), [runtime](plugins/wago/cc100-runtime.md#safety-boundary), `HARDWARE.md`, `cc100-runtime/manifest.json` (`safetyRated: false`), `package.json` description, `channels.en.json` / `channels.de.json` (`safetyHint`) |
| 2   | Safety circuits stay independent                                  | [commissioning](plugins/wago/cc100-commissioning.md#safety-boundary), [runtime](plugins/wago/cc100-runtime.md#safety-boundary), [production support](plugins/wago/production-support.md)                                                                                                                                      |
| 3   | Guards, enable requests, disconnect policies are operational only | [runtime](plugins/wago/cc100-runtime.md#broker-loss), `channels.*.json` (`guardHint`, `safetyHint`), `presets.*.json` (`guarded-enable-request`)                                                                                                                                                                              |
| 4   | Installation is destructive; no backup or restore                 | [commissioning](plugins/wago/cc100-commissioning.md), `commissioning.*.json` (`destructiveDescription`, `approveInstall`), `security.*.json` (`codesysActive`)                                                                                                                                                                |
| 5   | Deferred capabilities are not advertised                          | [production support](plugins/wago/production-support.md)                                                                                                                                                                                                                                                                      |

### Audit record

The ATT-988 audit covered the WAGO pages now under `docs/en/plugins/wago/` (then `docs/en/devices/wago-*.md`;
`overview.md` was added later), `HARDWARE.md`, `README.simulator.md`, the frontend EN and DE
strings, `package.json`, `plugin.json` and `manifest.json`. It changed:

- **Backup wording (EN and DE).** `destructiveDescription` and step 4 of the
  [commissioning guide](plugins/wago/cc100-commissioning.md#commission-a-controller) told operators to "back up existing
  applications", which reads as if Attraccess supports that. Both now say that Attraccess does not back up or restore
  them and that the operator must save anything they need. The German text no longer uses the verb "sichern", which
  means both "back up" and "secure", so "sichert … nicht" could read as "does not secure". It now says "erstellt keine
  Sicherungskopie … und stellt sie nicht wieder her" ("makes no backup copy … and does not restore them") and asks the
  operator to save "alles, was du noch brauchst" (anything they still need), matching the English.
- **Privileged mode.** The runtime page described `privileged: true`. The manifest declares `privileged: false`; the
  page now says the manual `--privileged` commands are the historical baseline, not the supported path.
- **Hardware profile name.** `HARDWARE.md` and the commissioning platform page named `...-digital-v1`; the manifest
  names `...-digital-rtu-v1`. Both now match.
- **Package description.** `package.json` called the plugin "Official ... integration" with no boundary; it now
  states operational control only.

`plugin.json` carries no descriptive claims and needed no change. At the time of this audit, `manifest.json`
already stated `safetyRated: false`.
