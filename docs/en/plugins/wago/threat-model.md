# WAGO integration threat model

<!-- llms-description: Threat model for the WAGO CC100 integration, covering actors, trust boundaries and attack surfaces. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

This page is the threat model for the WAGO CC100 integration (ATT-988). It lists what the integration protects, where
trust changes, what can go wrong, which code stops it today, and which gaps remain. It is not a security or safety
certification.

Every gap carries one tag:

- **fixed here**: closed by the ATT-988 change set that introduced this page.
- **reported for ATT-1057**: reported to [ATT-1057](https://linear.app/attraccess/issue/ATT-1057) (baseline controller hardening, TLS/trust, safe commissioning, recovery). Not fixed here.
- **accepted risk**: understood, not planned to change, with the reason.

Code references name a file and symbol so they survive line drift. Paths are relative to `apps/plugins/wago/` unless
they start with `apps/`.

## Actors and trust boundaries

| Boundary                      | Trusted side                                               | Less trusted side                                |
| ----------------------------- | ---------------------------------------------------------- | ------------------------------------------------ |
| B1 Browser to API             | Attraccess session with plugin permissions                 | Any network client                               |
| B2 API to broker              | Attraccess host and the MQTT server entry configured in it | The broker and everything that can publish on it |
| B3 Broker to controller       | Per-controller broker account with a topic policy          | The controller runtime and anything on its LAN   |
| B4 Host to plugin             | Plugin code inside its declared permissions                | Other plugins                                    |
| B5 API to controller over SSH | Setup login, then one root SSH key per controller          | The controller's host OS                         |

Messages from the controller (B3) are **untrusted input** even after authentication: a credential leak or a
runtime fault must not be able to exhaust the server.

## 1. Enrollment

**Assets:** the controller's identity (`hardwareId`), the pairing code and fingerprint, the one-time enrollment
secret, the per-controller broker credential handed over on claim.

**Trust boundaries:** B2, B3. The discovery credential is shared with an unclaimed controller and can only
publish its own announcement and claim acknowledgement and subscribe to its own claim topic.

**Threats:** a rogue device announces a victim's `hardwareId`; an attacker replays or guesses a pairing code;
a claim is intercepted and reused; an old claim overwrites newer credentials; an oversized announcement
exhausts the server.

**Current protections**

- Only the setup claims a controller; no API route accepts a pairing code. The setup creates a random 256-bit code for each attempt and hands it to the runtime over the pinned SSH connection (`backend/setup/attempt.ts`). It must match the stored pairing-code hash, compared in constant time (`backend/controllers/claims.ts` `matchesVerifier`, `backend/controllers/model.ts` `safeEqual`).
- Enrollment secrets are stored as hashes, bound to server and `hardwareId`, expire, and are single use (`backend/controllers/enrollment.ts` `validEnrollment`, `backend/controllers/enrollment.entity.ts` `isActiveEnrollment`).
- The discovery account is limited to the controller's own discovery topics (`backend/controllers/enrollment.ts` `topicPolicy`).
- The claim carries an acknowledgement token that the server compares in constant time (`backend/controllers/model.ts` `isClaimAcknowledgement`).
- A claimed registration has a `credentialEpoch`; a claim without or with a different epoch cannot overwrite newer credentials (`cc100-runtime/src/runtime/identity/discovery.ts` `receiveDiscoveryClaim`).
- Announcements and claim acknowledgements are size and depth checked before parsing (`backend/protocol/index.ts` `parseControllerJson`).

**Gaps**

| Gap                                                                                                                                                           | Tag                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Announcements were parsed at any size.                                                                                                                        | fixed here                        |
| The claim topic on the controller accepted unbounded payloads before decoding.                                                                                | fixed here (64 KiB drop, counted) |
| Discovery and claim run over whatever transport the MQTT server entry configured in Attraccess uses; without TLS the claim password crosses the LAN in clear. | reported for ATT-1057             |

## 2. MQTT authorization

**Assets:** command authority over physical outputs, telemetry integrity, broker availability.

**Trust boundaries:** B2, B3.

**Threats:** a controller account publishes or subscribes outside its namespace; one controller impersonates
another; a leaked controller credential is used to command that controller or replace its configuration; a leaked
credential keeps working after it was replaced; a client floods the broker, the server's wildcard subscription or a
controller's own subscriptions.

**Current protections**

- Each controller gets its own account. It may subscribe only to its own desired configuration and command topics, and publish only under its own `<namespace>/v1/controllers/<hardwareId>/#` (`backend/controllers/enrollment.ts` `topicPolicy`). One controller's account cannot publish or subscribe on another controller's topics.
- The publish grant is a multi-level wildcard. The RabbitMQ provider turns `#` into a pattern that matches every deeper level (`apps/plugins/rabbitmq/backend/credentials/provider.ts` `mqttFilterToRegex`). It therefore also covers the controller's **own** `commands` and `configuration/desired` topics, not only its reports. See the first gap below.
- The server checks the originating server and exact topic of every message before use (`backend/controllers/subscriptions.ts`).
- A new MQTT password or a move to another MQTT server is done over SSH, and the old login is deleted; if that fails, the user is told which login to delete ([controller credentials](plugins/wago/credential-rotation.md)).
- The broker ACL is enforced by the broker, not by this plugin.

**Gaps**

| Gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Tag                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A controller's own account may publish on its own command and desired-configuration topics, because its publish grant is `<namespace>/v1/controllers/<hardwareId>/#`. Whoever holds that one credential can send commands to that controller, publish a retained desired configuration with a hash they computed themselves (the hash proves integrity, not origin), and flood the controller's command subscription so real server commands, including output-off, are dropped as overload. The effect is limited to that controller. Narrowing the grant to the report topics is baseline ACL work. | reported for ATT-1057                                                                                                 |
| An old MQTT login that Attraccess could not delete stays usable on the MQTT server until someone deletes it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | accepted risk (the notice names the login)                                                                            |
| The host's MQTT layer has no message-size cap; one oversized publish is delivered to every subscriber. Mitigated only by the recommended broker limit (2 MiB, see [production support](plugins/wago/production-support.md)).                                                                                                                                                                                                                                                                                                                                                                          | accepted risk (host-wide cap is a recorded non-goal)                                                                  |
| The plugin cannot verify that the broker actually enforces the topic policy it requested.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | accepted risk (the operator verifies the policy on the broker)                                                        |
| Transport security and broker identity verification.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | reported for ATT-1057                                                                                                 |
| Controller messages are not signed; anyone with the controller's own credential can speak as it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | accepted risk (bounded by the per-controller ACL; what that credential can do to its own controller is the first gap) |

## 3. Protocol parsing

**Assets:** server memory and event-loop time, the live value store, the integrity of stored controller state.

**Trust boundaries:** B3 into the server (heartbeats, state, measurements, faults, acknowledgements, configuration
reports, claim acknowledgements) and B2 into the controller (commands, desired configuration, claims).

**Threats:** oversized or deeply nested JSON; a flood of small messages; malformed envelopes; sequence games to
hide or replay state; fault text carrying secrets or log injection.

**Current protections**

- Every controller payload the server reads is decoded through one function (`backend/protocol/index.ts` `parseControllerJson`). It refuses a payload over 64 KiB before `toString`, so an oversized message is never decoded. It then refuses nesting deeper than 8 levels by scanning the decoded text before `JSON.parse`. The entry points are announcement, heartbeat, operational messages, command acknowledgements, claim acknowledgements, configuration reports and last will.
- Timestamps, sequences and stream identifiers are validated, and streams are tracked so replays and out-of-order samples are not shown as current (`backend/protocol/index.ts` `parseOperationalMessage`, `backend/devices/live/store.ts`).
- The live value store is bounded in channels per controller and in retired streams (`backend/devices/live/store.ts`).
- On the controller, every subscription has a byte cap checked before decoding and at most 100 messages waiting. Messages are handled up to 100 at once per subscription. Desired configurations are decoded only inside the configuration update lock, so at most one decoded configuration is held; the others wait as raw payloads (up to about 200 MiB in the worst case, which needs publish rights on the desired topic). Drops are counted by reason (`oversized`, `overload`) and never answered (`cc100-runtime/src/transport/admission.ts` `SubscriptionAdmission`, `cc100-runtime/src/transport/mqtt.ts`).
- Controller reports are capped: rejection reports at 50 errors and 64 KiB, readiness errors at 8 KiB, fault text at 1 KiB (`cc100-runtime/src/runtime/bounded.ts`).

**Gaps**

| Gap                                                                                                                                                                                                                                                              | Tag                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Server entry points read payloads of any size.                                                                                                                                                                                                                   | fixed here                                                                                                               |
| The controller handled unbounded concurrent messages and reports.                                                                                                                                                                                                | fixed here                                                                                                               |
| Message-rate limiting per controller on the server is limited to what the live value store bounds.                                                                                                                                                               | accepted risk (a flood costs bounded memory; broker-level rate limits are the operator's control)                        |
| The admission limits are per subscription, not per client.                                                                                                                                                                                                       | accepted risk                                                                                                            |
| Runtimes older than `0.3.0` publish rejection reports of any size. The server ignores any controller message over 64 KiB or nested deeper than 8 levels, so a very large rejection from an old runtime leaves the revision shown as published with no rejection. | accepted risk (update the runtime first, [runbook 5](plugins/wago/recovery-runbooks.md#_5-runtime-upgrade-and-rollback)) |

## 4. Configuration

**Assets:** the channel map that decides which physical output a command moves and what safe state means.

**Trust boundaries:** B1 (editor), B2 (publishing), B3 (controller acceptance).

**Threats:** a crafted or accidental configuration remaps outputs; a hash or revision is spoofed; a
configuration is so large or deep that the controller cannot report on it; restoring an earlier version
reintroduces a dangerous mapping.

**Current protections**

- Configurations are versioned, canonicalised and hashed; the controller rejects a hash mismatch, an unknown field, a stale revision, or an invalid guard, feedback, pulse, disconnect policy or measurement (`cc100-runtime/src/runtime/configuration/validation.ts`, `cc100-runtime/src/runtime/configuration/configuration.ts`).
- Output routing cannot change while an output is on (`cc100-runtime/src/outputs/controller.ts` `assertConfigurationSafe`).
- The editor validates the same rules before applying (`backend/configuration/editor.ts` `validateEditorSnapshot`).
- New limits refuse configurations over 1 MiB, nested deeper than 16 levels, with IDs over 256 characters or control characters, more than 2048 channels or points, more than 256 enabled channels, or a worst-case status report over 64 KiB (`shared/configuration-limits.ts`). They apply to new revisions in the editor, the API and the runtime. The runtime skips them only when the incoming revision and hash equal its saved accepted configuration, so a running or redelivered configuration is never rejected for them (`cc100-runtime/src/runtime/configuration/configuration.ts`).

**Gaps**

| Gap                                                                                                                                                                                                                                                                                                                            | Tag                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| No size, depth, ID or count limits on configurations.                                                                                                                                                                                                                                                                          | fixed here                                                                                                                          |
| The runtime accepts any desired configuration whose hash matches its content; there is no signature over a revision. Because the controller's own account may publish on its desired topic (section 2), its credential alone is enough to install a retained configuration on it.                                              | reported for ATT-1057                                                                                                               |
| A replacement or reset controller has no saved accepted configuration. A retained revision published before these limits that exceeds them (for example two built-in 879-3020 meters with 131 points and 131 channels each) is therefore rejected with `configuration_limit_exceeded`. Controllers already running it keep it. | accepted risk (reduce the configuration and apply it again, [runbook 4](plugins/wago/recovery-runbooks.md#_4-replace-a-controller)) |
| Applying a restored version publishes it unchanged; checking it is the operator's responsibility.                                                                                                                                                                                                                              | accepted risk                                                                                                                       |

## 5. Commands

**Assets:** the physical outputs.

**Trust boundaries:** B1, B2, B3.

**Threats:** replayed or expired commands; commands against a stale configuration; flooding to starve the
output queue; a slow output blocking others; commands bypassing guards or manual front-panel control.

**Current protections**

- Commands carry an `id`, an `expiresAt` and the `expectedConfigurationRevision`; expired, duplicate and stale-revision commands are rejected and de-duplicated across restarts (`cc100-runtime/src/runtime/commands/commands.ts`).
- Guards, feedback, pulse limits and disconnect policies are enforced on the controller, not only in the UI.
- Writes are serialised per channel with a bounded queue (`queue_full`).
- Commands above 64 KiB are dropped unparsed; a command releases its handling slot when it joins its channel queue, so one slow output cannot hold the other 99 slots (`cc100-runtime/src/runtime/commands/commands.ts`, `cc100-runtime/src/transport/admission.ts`).
- A dropped command gets no reply. The server's command timeout fires exactly as for an offline controller.

**Gaps**

| Gap                                                                                                                                                                                                                                                                       | Tag                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Unbounded command payloads and concurrency on the controller.                                                                                                                                                                                                             | fixed here                                                                       |
| Anyone who may publish on the controller's command topic can command it: the server's broker account and, because of its `#` publish grant, the controller's own account (section 2). There is no per-command signature.                                                  | reported for ATT-1057                                                            |
| Runtime admission is strictly first come, first served. Under a flood, output-off commands are dropped like any other message.                                                                                                                                            | accepted risk (fallback: the disconnect policies and command timeouts)           |
| Dropped commands are indistinguishable from an offline controller to the caller.                                                                                                                                                                                          | accepted risk (counts are visible in diagnostics)                                |
| Software commands are not a safety function; there is no certified safe-torque or emergency-stop path.                                                                                                                                                                    | accepted risk (documented in [safety boundary](plugins/wago/safety-boundary.md)) |
| On the 751-9402 the host cannot tell which processes hold the onboard I/O block: WAGO's `pp_onboardio` keeps it open at all times. Exclusive output control rests on the coprocessor's write-permission owner word, which only clients following WAGO's protocol respect. | accepted risk (vendor protocol; see `cc100-runtime/HARDWARE.md`)                 |

## 6. Plugin boundaries

**Assets:** the host database and secrets, other plugins' data, the shared MQTT connections.

**Trust boundaries:** B4.

**Threats:** the plugin reads another plugin's secrets; the plugin reaches host internals; another plugin
reads WAGO secrets; a plugin sends more than it declared.

**Current protections**

- Declared permissions (`plugin.json`: `PLUGIN_STORAGE`, `ACCESS_MQTT_SERVERS`, `TRIGGER_FLOWS`, `MANAGE_SECRETS`, `PUBLISH_SCADA_DATA`, `SEND_NOTIFICATIONS`, `READ_USERS`) are enforced by the host's guarded context.
- Plugin secrets are encrypted with a key derived per plugin ID from the server secret (`apps/api/src/encryption/encryption.service.ts` `encryptForPlugin`).
- A lint rule and a module-boundary script keep the plugin from importing host internals or other plugins (`@nx/enforce-module-boundaries`, `scripts/lint-module-boundaries.mjs`).

**Gaps**

| Gap                                                                                                         | Tag                                                         |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| The MQTT context is shared by all plugins with `ACCESS_MQTT_SERVERS`; there is no per-plugin topic scoping. | reported for ATT-1057                                       |
| A host-wide message-size cap does not exist.                                                                | accepted risk (recorded non-goal; broker limit recommended) |

## 7. SSH access

**Assets:** the controller's SSH host identity, the login the setup uses, the temporary key, the root SSH key the
setup leaves on the controller and its root password.

**Trust boundaries:** B1, B5.

**Threats:** a device on the LAN impersonates the controller during the setup or a later update; the SSH key or
root password leaks from the server; a weak or
publicly known host key lets an attacker on the path read or alter the session; a downgrade to a weak host-key
algorithm; raw SSH output leaks credentials or internal details into the browser or logs.

**Accepted risk: the setup has no identity check.** Someone on the network could pose as the controller during the setup
and receive the login data Attraccess sends it: the factory login or the entered password, and the MQTT login created
for the controller. Attraccess recognises a WAGO controller by its web page and sends a login only to a device it
recognised and the user selected, which stops accidents, not a deliberate impostor. Set controllers up in a network you
trust.

**Current protections**

- The server contacts only private IPv4 addresses. The search sends plain web requests and no login.
- The scan accepts one host key in this order of preference: Ed25519, then ECDSA (nistp256, nistp384, nistp521), then
  RSA of at least 2048 bits. RSA is used only with `rsa-sha2-512` or `rsa-sha2-256` signatures, never SHA-1 `ssh-rsa`.
  DSS is never used (`backend/ssh/host-identity.ts`). CC100 FW28 (dropbear 2022.83) offers only RSA 4096 and ECDSA
  nistp521; FW30, FW31 and FW32 also offer Ed25519.
- The first key seen is pinned by its SHA-256 fingerprint. Every later connection writes only that key to
  `known_hosts`, restricts `HostKeyAlgorithms` to that key's algorithm and uses `StrictHostKeyChecking=yes`
  (`backend/ssh/`). A changed key stops the operation, also when a controller is given a new IP address.
- WAGO's firmware image ships public placeholder host keys, the same in FW31 and FW32. Attraccess recognises them by
  fingerprint (`backend/ssh/host-identity.ts` `WAGO_PLACEHOLDER_HOST_KEYS`) and never keeps one pinned: the setup
  creates new keys on the controller and pins one of them (`backend/ssh/host-key-replacement.ts`) before it transfers
  the runtime, the enrollment credentials or its SSH key.
- The setup ends by installing one root key per controller, setting a random root password, and turning SSH login with
  a password off for all accounts. It replaces root's authorized keys (`backend/scripts/harden.sh`), so afterwards
  only Attraccess's key opens root over SSH. SSH keys of other accounts on the controller are not touched. The private
  key and the password are stored encrypted with the plugin secrets. Revealing the password needs `resources.update`,
  asks for confirmation and is recorded in the audit log.
- SSH is run with a minimal environment; a key is written to a private (`0600`) temporary file for the connection.
- Update and connection scripts on the controller keep their working files, including the runtime environment with
  the MQTT login, in the root-only directory `/var/lib/attraccess-wago-switch`.
- An entered password is used for one setup only and is never stored, logged or audited. A temporary key of
  Attraccess, encrypted through the plugin secrets, stands in for it and is removed at the end.
- Raw output of `ssh-keyscan`, of the setup and of a connection change is never shown, logged or returned; a failed
  setup is reported as a fixed reason code, the step and the exit code (see
  [error messages](plugins/wago/cc100-commissioning.md#error-messages)).
- When the preparation of a software update fails, Attraccess stores the last lines of the controller's output (at most
  1000 characters) and shows them under **Details for support** to people with `resources.update`. The scripts of this
  step get no secrets. The output is not written to the server log or the audit log.
- The controller's model and firmware are checked after login and before anything changes; an unknown model or
  unsupported firmware is refused.

**Gaps**

| Gap                                                                                                                                                                                                                                                                                       | Tag                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The stored SSH key gives full root access to its controller. The private key alone is enough: whoever has it gets root on the controller, without a password or another secret. The server stores it encrypted with the plugin secrets, so reading it there also takes the server secret. | accepted risk (one key per controller, encrypted; the server is trusted) |
| The setup has no identity check (above).                                                                                                                                                                                                                                                  | accepted risk                                                            |
