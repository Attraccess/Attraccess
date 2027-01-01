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
domain operations continue.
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

## Recorded actions

| Action                                                      | Recorded when                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wago.commissioning.setup`, `wago.commissioning.setup_stop` | A setup starts, succeeds or fails, and when it is stopped. Subject type `wago.commissioning`, no details.                                                                                                                                                          |
| `wago.claim`                                                | The setup registers the controller, for the person who started the setup. It means that the permanent MQTT login was sent to the controller, not that the controller confirmed it.                                                                                 |
| `wago.runtime_update`                                       | An automatic software update of a controller, for the person who started its setup.                                                                                                                                                                                |
| `wago.network_change`                                       | **Change connection** on a controller.                                                                                                                                                                                                                             |
| `wago.commissioning.root_recovery`                          | **Show root password**.                                                                                                                                                                                                                                            |
| `wago.publication`, `wago.forced_publication`               | **Apply to controller**. `forced_publication` when the user confirmed that flows would break. Detail `revision`. It does not prove that the controller applied the configuration. An answer that only reports validation errors or affected flows records nothing. |
| `wago.profile_creation`, `wago.profile_change`              | A custom Modbus profile is created or changed in a saved draft.                                                                                                                                                                                                    |
| `wago.manual_command`                                       | A test action on the front panel. Details: channel, operation, command ID and result. Flow commands are not manual commands.                                                                                                                                       |
| `wago.unclaim`, `wago.forced_unclaim`                       | A controller is removed, or force deleted (`?force=true`).                                                                                                                                                                                                         |

Operations record `attempted` followed by `succeeded` or `failed` under one operation ID. Errors, messages and values never enter the details. Restoring an earlier configuration version only loads it into the editor and records nothing; applying it does.

Older records can also have the actions `wago.credential_rotation`, `wago.network_credential_retirement`, `wago.manual_revocation_confirmed`, `wago.manual_credential_fallback`, `wago.rollback`, `wago.rejection_acknowledgement`, `wago.preset_application`, `wago.preset_reapplication` and `wago.commissioning.install`, `recover`, `security_*` and `platform_*`. They are no longer recorded and stay declared so that older records remain readable.
