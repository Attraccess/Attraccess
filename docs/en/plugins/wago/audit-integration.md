# WAGO administration audit integration

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The WAGO HTTP controller and locked configuration services emit allowlisted audit lifecycles through
`PluginContext.audit`. The host binds plugin identity from its loaded manifest.
The controller obtains user identity from the guard-authenticated `request.user`
using `wagoAuditPrincipal`; request bodies, JWT values and credentials are never
used as principal metadata.

## Durable storage

The core `AuditModule` registers the plugin audit host under
`PLUGIN_AUDIT_HOST_PROVIDER` (`Symbol.for('attraccess.plugin.auditHostProvider')`).
The host checks the event against the domain the plugin registered, maps it onto the
core audit event and writes it through the same `AUDIT_RECORDER` port as core services,
into the shared `audit_log` table. There is no WAGO-owned table or commissioning progress log. Existing authentication logging
and password-policy audit storage remain separate; this does not implement every
domain or the full admin UI from ATT-906 / ATT-917 / ATT-235.

The exported `PluginAuditHostProvider.record` contract is:

```ts
record(event: PluginAuditEvent & { pluginId: string }): Promise<PluginAuditReceipt>;
// PluginAuditReceipt = { status: 'recorded' } | { status: 'unavailable' }
```

`recorded` means a completed autocommitted insert on a separate connection pool to the
host PostgreSQL database with `synchronous_commit` on. Rows have server timestamps, actor and
API-token IDs, plugin identity, operation UUID, outcome, subject and safe details.
Historical identifiers have no cascading foreign keys: deleting a controller,
principal, token or plugin does not delete its history. A database trigger rejects
row updates; retention is the intentional deletion path. The host bridge
overrides any caller-supplied plugin ID.

Plugin calls carry no host transaction, so the row is not committed or rolled
back together with the plugin's own change. Each call is written on the
separate audit connection: up to 1,000 can be queued, and a write that waits for a
database lock is retried a few times instead of giving up at once.
A write that is not stored returns `unavailable`, logs one
`Audit record dropped` line in the API log and increments
`attraccess_audit_records_dropped_total` (see the
[audit alert](monitoring/prometheus-grafana.md#audit-alert)). Reasons are a
storage error, a full queue, audit storage that is not available (startup failed), shutdown, unreadable audit settings or an invalid
event. Writes already queued when shutdown starts are still stored, for up to 4 seconds. The bridge
also returns `unavailable` when no provider is registered or the provider
throws; it never serializes errors as fallback records. Disabled audit or a
disabled plugin domain also returns `unavailable`, but is not counted as a drop.
WAGO emits only the fixed warning `WAGO audit storage unavailable` for any `unavailable` receipt.
Rejected writes are not retried and the receipt cannot change the domain result:
domain operations continue. Persistence tests use isolated PostgreSQL test databases.
Upgrade the host SDK before deploying a
plugin expecting this bridge. Older contexts without `audit` remain supported.

### Migration and query contract

Core migration `DurableAudit1783700000000` creates `audit_log`, its query indexes,
the immutable-row trigger and `system.audit.read`. The permission is granted only
to the built-in administrator role on upgrade. Existing roles, controller data and
specialized audit tables are left intact. The normal host migration runner applies
it before module startup; no runtime schema synchronization is used. Its `down`
migration removes the audit table/history and its permission, so export or retain
the database before an intentional downgrade that needs this history.

`GET /api/admin/audit-log` requires `system.audit.read`. Session permissions and
API-token permission ceilings use the existing authentication/RBAC guards; having
`system.settings.manage` alone does not grant access to audit history.

The response is `{ items: AuditLog[], nextCursor: number | null }`. Rows are ordered
by descending row ID. Send `beforeId=nextCursor` for the next page. `limit` defaults
to 50 and is bounded to 1..100; invalid or unknown query fields are rejected.
Supported filters are `domain=wago`, exact `action`, `eventPrefix` (for example
`wago.commissioning.`), `outcome`, `operationId`, `actorId`, `subjectType`,
`subjectId`, and inclusive ISO timestamp bounds `from`/`to`. Subject types are
`wago.controller` and `wago.commissioning`. `GET /api/admin/audit-log/meta`
enumerates the domains, actions and subject types currently known to the host —
core values plus the contributions of loaded plugins — so clients never hardcode
the WAGO vocabulary. Dates are returned as ISO timestamps.
Rows retain identifiers and explicitly safe metadata, not actor names, command
values, credential values, arbitrary error strings or raw configuration snapshots.

`GET /api/settings/audit` and `PATCH /api/settings/audit` require the existing
`system.settings.manage` permission. Settings use `SettingsStoreService` with
parent `audit` and the following JSON-encoded keys:

| Key                       | Default      | Bounds                                                                                                                                                    |
| ------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                 | `true`       | Boolean master switch.                                                                                                                                    |
| `domains`                 | Core domains | Allowlist of core (host-owned) domains only.                                                                                                              |
| `plugin_domains_disabled` | `[]`         | Blocklist of plugin-contributed domains. The `wago` domain records while the plugin is loaded and absent from this list; administrators turn it off here. |
| `retention_days`          | `90`         | Integer 1..3650.                                                                                                                                          |

PATCH accepts these fields, for example `{ "retention_days": 30 }`. Invalid
persisted settings fail closed rather than silently enabling capture or purging
with an invented retention period. Writes read settings before storage submission;
the existing settings cache is updated by local PATCH calls and can take up to one
minute to refresh on another process. No environment-only second settings store
is introduced.

The sink admits at most eight outstanding writes and retains no retry queue.
Details are bounded to 4 KiB and validated against per-action allowlists that the
plugin itself declares. The WAGO backend module exports its policy as
`WAGO_AUDIT_DOMAIN` (`apps/plugins/wago/backend/audit/policy.ts`) through
`PluginBackendModule.auditDomains`; the host registers the declaration at plugin
load and enforces it on every recorded event. The core application contains no
WAGO-specific audit code: an event is admitted only when its action prefix
resolves to a domain registered by the recording plugin, the action and subject
type are declared, and every detail field passes its declared field policy.
Caller objects are snapshotted once from data properties; accessors, custom
prototypes, unknown fields, foreign plugin identities and unsupported events are
rejected before persistence. Extending audit coverage requires an explicit
reviewed declaration in the plugin, not permission to submit arbitrary JSON. In
particular, telemetry events are not accepted.

Retention runs at startup and hourly, deleting expired rows in batches of 1,000
and yielding between batches until the backlog is drained. Only deletion counts
are logged. Expired rows are excluded from queries immediately, including when a
cleanup attempt fails. Disabling capture does not disable retention or erase
currently retained history.

## Wired HTTP lifecycles

| Route                                                   | Action                             | Success boundary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST controllers/:id/claim`                            | `wago.claim`                       | Existing `claim` service resolves after credential dispatch; does not assert controller acknowledgement.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `DELETE controllers/:id`                                | `wago.unclaim`                     | Existing `remove` resolves after revocation/removal. With `?force=true` the action is `wago.forced_unclaim`; a normal removal succeeds only after the device cleanup. Later commissioning-history cleanup failure does not erase successful unclaim.                                                                                                                                                                                                                                                                                                        |
| `POST controllers/:id/removal/manual-revocation`        | `wago.manual_revocation_confirmed` | Body `{ credentialsRevoked: true, credentials: [{ mqttServerId, username }], force?: boolean }`; any other body is `400`. The same removal as `DELETE`, with the operator's confirmation that the listed broker credentials were revoked by hand. It covers exactly those credentials: if removal needs another one revoked by hand, it answers `409` and changes nothing. Records this action instead of `unclaim`/`forced_unclaim`, with the detail `removal`: `cleanup` or `force`. Automatic providers still revoke their credentials. Not an MCP tool. |
| `POST controllers/:id/configuration/publish`            | `wago.publication`                 | Existing publication resolves; completion includes returned `revision`. Does not assert controller application.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST controllers/:id/configuration/rollback/:revision` | `wago.rollback`                    | Publication resolves; includes requested `sourceRevision` and newly returned `revision`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Each operation records `attempted` followed by `succeeded` or `failed`, sharing
one generated UUID operation ID. A service rejection is rethrown unchanged to the
caller; its message, stack, response body and payload never enter audit details.
An attempt has no invented revision when the service has not allocated one yet.
Failures after partial service mutations cannot report an allocated revision if
the current service throws without returning it; service owners must supply that
link at the actual mutation boundary.

## Reusable integration contract for remaining owners

`apps/plugins/wago/backend/audit/index.ts` exports `WagoAudit`, lifecycle/result
interfaces and safe summary/projection functions. No other-owner service needs
to import core audit implementation details.

```ts
const audit = new WagoAudit(context);
const principal = wagoAuditPrincipal(request); // authenticated request only
const result = await audit.run(
  principal,
  controllerId,
  'forced_publication',
  {},
  () => serviceOperation(), // Promise<WagoRevisionAuditResult>
  (value) => ({ revision: value.revision }),
);
```

`run<T>` returns the **exact original service value** as `Promise<T>` and rethrows
the original service error. Its completion projector returns only
`WagoAuditDetails`. It does not add audit receipts to existing HTTP responses.

For dispatch/acknowledgement workflows use `begin`, which returns
`WagoAuditLifecycle`: `operationId: string`,
`attempt(): Promise<PluginAuditReceipt>`, and
`finish('succeeded' | 'failed', details?): Promise<PluginAuditReceipt>`.
Repeated attempt/finish calls on the same handle emit at most one attempt and
one terminal event; the first terminal call wins. Finishing implicitly awaits
the attempt. The handle is process-local, not persisted correlation state.

| Operation owner                       | Action and required integration data                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commissioning automatic claim         | Call `claim` lifecycle around the actual automatic claim, carrying the authenticated initiating principal through the session/job. The existing service-internal call bypasses the HTTP claim hook. Never synthesize an actor from controller data.                                                                                                                                                               |
| Credential rotation/manual enrollment | `credential_rotation` / `manual_credential_fallback`; begin with persisted controller ID and authenticated principal, finish only after actual rotation/fallback completion. A `Promise<void>` operation needs no completion projector. Never pass provisioned credentials or manual instructions.                                                                                                                |
| Forced publication                    | `forced_publication`, recorded only when the publication had flow impacts that the user confirmed; otherwise the action is `publication`. The operation returns `WagoRevisionAuditResult` (`{ revision: number }`).                                                                                                                                                                                               |
| Rejection acknowledgement             | `rejection_acknowledgement`; begin with `{ revision }`, finish when the operator acknowledgement is persisted. This is an authenticated operator action, not a raw MQTT rejection/telemetry callback.                                                                                                                                                                                                             |
| Preset apply/reapply                  | Select `preset_application` or `preset_reapplication` from actual persisted provenance under the configuration lock. Return `WagoPresetAuditResult` (`presetId`, `channelId`, `before`, `after`) and project those fields.                                                                                                                                                                                        |
| Hardware Profile create/change        | `profile_creation` / `profile_change`; return `WagoProfileAuditResult` (`profileId: string`, `profileVersion: number`, `before`, `after`). Capture identity from the validated profile embedded in `snapshot.modbus.profiles` at the owning configuration draft/publication persistence boundary, not a separate profile record or a local preview.                                                               |
| Manual command                        | `manual_command`; allocate the real command UUID before `begin`, pass `{ channelId, operation, commandId }`, and finish with a result from `WagoManualCommandAuditResult`. For dispatch-only semantics use `dispatched`; for acknowledgement semantics wait for `acknowledged`, `rejected`, `timeout`, or `transport_failure`. The last three finish as `failed`. Never record command values or broker payloads. |

`before` and `after` use `WagoAuditSummary`: only `physicalPointCount` and
`logicalChannelCount`. Compute both within the owner’s mutation lock from the
actual persisted snapshots using `wagoAuditSummary`; no separate preflight reads
that could race another write. These intentionally minimal summaries exclude
configuration values. Preset identity is restricted to the catalog, channel IDs
to 1–64 ASCII letters/digits/underscore/hyphen, command IDs to UUID syntax, and
operations/results to explicit enums. Revisions must be positive safe integers.
The profile contract matches ATT-1059 / Modbus commit `20ef1db4`: `profileId` is a
string with a nonempty `trim()` result and original JavaScript `.length` at most
160 (UTF-16 code units); `profileVersion` is a safe integer in `1..1000000`.
Accepted IDs are preserved verbatim, never trimmed, truncated, coerced or
restricted to UUID/ASCII syntax. The sole built-in reference is
`wago-879-3020`, version 1; custom IDs
are user-editable strings. Invalid fields and extra keys at every level are
dropped, not copied into error metadata. The length check is not secret detection:
IDs must come from validated domain identities, never arbitrary request text or
error strings. Full profiles, transport settings, credentials, measurement/action
maps and raw errors must not be supplied as identity fields.

### Locked preset and revision integration

`WagoPresetAuditResult` is exactly `{ presetId, channelId, before, after }`;
`presetId` is a catalog ID and both summaries are `WagoAuditSummary`.
Inside the existing `withConfigurationLock` callback, read persisted provenance,
select `preset_application` versus `preset_reapplication`, and compute `before`
from the locked persisted snapshot. Call `audit.run` inside that same lock with
the authenticated principal, controller ID, selected action and
`{ presetId, channelId, before }`. Its operation callback must persist the
mutation and return `WagoPresetAuditResult`, computing `after` from the actual
saved snapshot before releasing the lock. Project only those four result fields
in the completion callback. Do not nest another configuration lock or select the
action via controller preflight reads. Local preview/apply does not persist and
must not emit successful persisted preset application events.

For `publication` / `forced_publication`, the operation returns
`WagoRevisionAuditResult` (`{ revision: number }`) after publication persistence;
project `{ revision: value.revision }`. Choose the action at the owner's actual
validated publication boundary, and avoid double emission from an existing HTTP
wrapper. For `rollback`, initial details are `{ sourceRevision }` and completion
adds the newly allocated `{ revision }`. For `rejection_acknowledgement`, initial
details are `{ revision }`; success follows persisted operator acknowledgement,
not reception of a device rejection. A `Promise<void>` operation can omit the
completion projector. None of these success events asserts hardware application
or a successful audit receipt; the unavailable-sink behavior above still applies.

The composed preset routes implement catalog, preview and persisted application.
Application/reapplication audit selection, summaries and persistence run inside
the configuration lock, with the authenticated HTTP principal. Preview emits no
successful persisted application event. An explicit editor reapplication can emit
an event even when configuration values are unchanged; a retried save without new
application provenance does not. Publication and forced publication select their audit action after review and impact
validation under the configuration lock. Rollback emits one lifecycle with source
and resulting revision. Validated custom Modbus profile creates/changes are audited
at explicit draft persistence. Rejection acknowledgement emits its lifecycle after
validation under the configuration lock; an already acknowledged revision is a
no-op. Rotation, manual-credential-fallback completion and manual-command HTTP
operations remain absent on integration `491054ab`. Flow-node commands are not
automatically classified as manual commands. Helper tests for these action names
are not evidence of runtime hookup.

### Commissioning stack composition

Commissioning PR #1817 at `f136365b` emits through the same host bridge. Its
`auditCommissioning` helper uses `wago.commissioning` subjects (the persisted
session ID) for `wago.commissioning.install`, `recover`, `security_inspect`,
`security_review`, `security_apply`, `security_recover`, `platform_inspect`,
`platform_activate` and `platform_recover`. Details are empty.
Automatic claim instead emits `wago.claim` against the real `wago.controller` ID.
The authenticated initiating principal is persisted in commissioning sessions;
legacy sessions without a valid initiator must not invent one.

That commissioning stack predates the composed configuration hooks. The integrator
must preserve the integration branch's HTTP claim and locked configuration hooks,
not replace them with the commissioning branch's older controller/service snapshot.
For unclaim, the controller route puts the audit wrapper around the whole removal,
including the cleanup of the CC100, so a removal that stops during that cleanup is
recorded as failed. A normal removal records `unclaim`; `?force=true` records
`forced_unclaim` and does not touch the device. The manual-revocation confirmation
records `manual_revocation_confirmed` with `{ removal }` as details and passes the
confirmed credentials as `manuallyRevoked`; `DELETE` passes none. Both routes share
this wrapper:

```ts
let removed = false;
let cleanupFailure: { error: unknown } | undefined;
await this.audit.run(wagoAuditPrincipal(request), id, action, details, async () => {
  try {
    await this.commissioning.removeControllerSafely(
      id,
      async (assertOwned, removalOptions) => {
        const hardwareId = await this.wago.remove(id, assertOwned, removalOptions);
        removed = true;
        return hardwareId;
      },
      force,
      options, // { manuallyRevoked } on the confirmation route, {} on DELETE
    );
  } catch (error) {
    if (!removed) throw error;
    cleanupFailure = { error };
  }
});
if (cleanupFailure) throw cleanupFailure.error;
```

`removeControllerSafely` keeps the commissioning ownership checks and the controller
lock and does not audit itself, so every removal is audited once. Once the
registration is deleted the removal counts as successful: a later failure while
tidying up commissioning records is returned to the caller but does not turn the
audit event into a failure. Compose
the commissioning principal migration with its owner stack; do not transplant or
duplicate it in the core audit migration. Automatic claim needs exactly one
lifecycle, not both the commissioning helper and another `WagoAudit` wrapper.

### Remaining owner hooks

- Credential owner: expose an authenticated manual-fallback completion or rotation
  operation, resolve the real persisted controller ID, and wrap actual completion
  with `manual_credential_fallback` or `credential_rotation`. Enrollment IDs are not
  controller IDs. Returning credentials or instructions is not completed fallback.
- Command owner: add an explicitly authenticated manual command entry point. Pass
  the initiating principal to execution, allocate the real command UUID before
  `begin`, then use `attempt` and exactly one `finish` at dispatch/acknowledgement or
  failure. Map timeout, rejection and transport/shutdown failure to the existing
  result enums. Never label automatic flow execution as manual or persist values.
- Configuration owner: retain an allocated/reused revision number on the failure
  path. Current publication/rollback can persist a pending revision and then fail
  dispatch; `run` only receives the revision on success. Use one owner-managed
  lifecycle inside the existing lock, add `{ revision }` to failed completion after
  allocation, and preserve rollback's `sourceRevision` without an inner duplicate
  publication lifecycle. Validation failures before lifecycle admission currently
  emit no attempted event.

These instructions describe owner work not performed by the durable-sink change.
They remain acceptance gaps, separately from whether existing emitted events are
durably stored. Software fixtures do not establish controller qualification or
close the live release gate.
