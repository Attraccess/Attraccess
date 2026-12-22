# WAGO Acceptance Evidence

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

**The complete journey has not been accepted.** This guide describes the evidence for a physical run with a nontechnical participant; no such run has been performed. It is not a supported-beta announcement. Passing automated tests, a connected controller or a complete evidence form does not demonstrate the operator journey.

## Before Any Hardware Session

Use a CC100 `751-9301`, `751-9401`, `751-9402` or `751-9403`, firmware `31` or `32`, safety extra-low voltage (SELV/PELV) fixtures and qualified wiring where required. Only the `751-9301` and the `751-9402` have been tested on hardware (the `751-9402` with one input read and one output write); evidence from a `751-9401` or `751-9403` is the first hardware test of that variant, so record the model with it. Keep emergency-stop and personnel-protection circuits independent. Operational guards, disconnect policies and acknowledgements are not safety-rated functions.

Record the starting controller state and the explicit destructive-install approval. As of 2026-09-06, commissioning may stop or erase existing applications and data; Attraccess does not preserve, back up, or restore preexisting CODESYS or other workloads. A prior-workload backup is not a commissioning gate. Verify that CODESYS is stopped and permanently disabled before I/O, and repeat that verification after reboot. For changes to existing Attraccess credentials, retain the supported management-access recovery path: a server backup alone does **not** include device-side MQTT credentials, SSH access or runtime state. Unavailable hardware or unresolved credential recovery remains an acceptance blocker. Never attach credential files, raw broker payloads, full configuration dumps or unreviewed logs to tickets.

## Observe the Actual Journey

A nontechnical or lightly technical participant other than the implementer must perform the journey. Record obstacles, failed attempts and any developer intervention rather than correcting them silently. A terminal, JSON editor, API client or manual secret-copy step is a failure of the required no-code journey, even if an engineer can make the hardware work afterwards.

Use only controls present in the exact tested build. The existing [commissioning walkthrough](plugins/wago/cc100-commissioning.md) documents its source baseline; its limitations must be reconciled after integrating commissioning, visual configuration, diagnostics and hardware changes. Do not use screenshots or instructions for unmerged or absent screens as acceptance evidence.

For each required check, record the observed behavior and link a timestamped recording, screenshot, test report or reviewer-approved artifact. Include both desktop and mobile. Explain how the selected input, output and physical Modbus measurement were independently observed. An output acknowledgement alone is not physical feedback.

## Required Evidence

The offline completeness checker exports the authoritative list as `requiredChecks` in `apps/plugins/wago/scripts/check-acceptance.mjs`. It includes commissioning/hardening, permanent enrollment/revocation, visual digital I/O and Modbus, configuration readiness, first flow with acknowledgement, packed-bit independence and concurrent outputs, restart/reboot, rejection/rollback, expired/duplicate commands, operational policies/guards, interrupted commissioning and credential recovery, re-enrollment, Modbus failure and stale waits, desktop/mobile, shared conformance, and audit redaction.

For the current guided deployment, restart/reboot and interrupted-installation
evidence must exercise the host gate with Docker restart policy `no`: CODESYS
disablement, narrow permissions, identity/output-writer conflicts, bounded crash
retries and failed-observation containment. Failed container-stop verification
must retain the error and recovery ownership. Record the exact tested build;
earlier browser/software results do not verify later security changes or physical
behavior. These details supplement the existing checks, not a new evidence schema.

Retain one JSON evidence record outside the source tree with these fields:

| Field                   | Required content                                                                                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`         | `1`                                                                                                                                                                                                                   |
| `environment`           | `physical`; simulator-only evidence is rejected                                                                                                                                                                       |
| `controller`            | `model` (`"751-9301"`, `"751-9401"` or `"751-9403"`), `firmware: "31"`, `hardwareId`, `startingState`, `wiringEvidence`                                                                                               |
| `build`                 | Full 40-character `pluginCommit` and `runtimeCommit`; `frontendDigest`, `backendDigest`, `runtimeDigest` in `sha256:<64 hex>` form; `protocolVersion`, `bundleChecksumEvidence`, `visualArtifactProvisioningEvidence` |
| `modbus`                | Actual `model`, `transport`, `profileVersion`, `qualificationEvidence`; do not substitute an unqualified reference assembly                                                                                           |
| `participant`           | Non-secret participant `id` and `experience` (`nontechnical` or `lightly-technical`)                                                                                                                                  |
| `implementerId`         | Distinct from participant                                                                                                                                                                                             |
| `noCodeJourney`         | `true` only if the entire required journey needed no terminal/code/JSON/API/manual secrets                                                                                                                            |
| `developerIntervention` | `false` for acceptance                                                                                                                                                                                                |
| `safeFixtureConfirmed`  | `true` after the fixture and safety boundary are verified                                                                                                                                                             |
| `obstacles`             | Array of observed participant obstacles, including an explicit empty array if none                                                                                                                                    |
| `blockers`              | Array; must be explicitly empty before completeness passes                                                                                                                                                            |
| `checks`                | One entry per exported check ID with `id`, `result`, `observed`, `evidenceRef`, `recordedAt`                                                                                                                          |

`result` must be `pass` for every required check. Use `fail` or `not-run` honestly for unfinished work; the checker exits unsuccessfully. `evidenceRef` is a reference to reviewable evidence, not a credential or raw payload. References are not fetched or authenticated by the checker. The file should remain small and contain summaries, not recordings or telemetry.

Release engineers, not the operator participant, can run the offline check:

```sh
node --test apps/plugins/wago/scripts/check-acceptance.test.mjs
node apps/plugins/wago/scripts/check-acceptance.mjs /path/to/reviewed-evidence.json
```

The checker never connects to hardware, changes Linear, signs artifacts or publishes anything. Its tests use synthetic fixtures and are not hardware evidence. A successful result means required fields are present, **not** that the observations are true or the release is authorized. A human reviewer must inspect every linked artifact, verify matching builds and resolve participant obstacles before accepting the evidence.

## Publication Boundary

A supported release still needs physical acceptance and acceptance by a nontechnical user. Keep the reviewed evidence with the internal release record; do not publish it, because it names participants, hardware IDs and recordings. Publish only the device/profile/transport combinations actually qualified, compatible frontend/backend and checksum-checked ARMv7 runtime artifacts, and documentation checked against the tested screens. Normal operator installation must provide the runtime bundle through packaging or visual import, not server environment variables or shell/file-path instructions.

Broader four-assembly qualification, billing, telemetry history and arbitration are deferred. They must not be advertised as proven capabilities of this first slice.
