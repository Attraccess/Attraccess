# Recording audit events

When somebody changes something in Attraccess, the audit log should say who, what and when. This page shows how core code writes such an entry.

```mermaid
flowchart LR
  accTitle: How a change gets into the audit log
  C[Controller, flow,<br>reader, plugin] -->|who| S[Service<br>makes the change]
  S -->|record| R[Audit recorder]
  R --> P{Allowed by the<br>domain policy?}
  P -->|yes| D[(Audit log)]
  P -->|no| X[Dropped, logged<br>and counted]
```

The rule to remember: **the service that makes the change records it.**

```ts
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../audit/recorder/audit-event';
import { UNIT_OF_WORK, type UnitOfWork } from '../database/unit-of-work';

@Injectable()
export class ProjectsService {
  constructor(
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(PROJECT_STORE) private readonly projects: ProjectStore,
  ) {}

  async delete(id: number, actor: AuditActor): Promise<void> {
    await this.uow.run(async (scope) => {
      await this.projects.deleteProject(id, scope);
      await this.audit.record(
        { domain: 'project', action: 'project.deleted', actor, subject: { type: 'project', id }, details: {} },
        scope,
      );
    });
  }
}
```

## Rules

- **Services record, controllers don't.** A controller builds the actor with `auditActorOf(req.user)`
  (identity events: `auditOriginOf(req)`, which adds the client address and user agent) and passes it to the
  service. Flows, MQTT, readers and plugins call the same service with their own actor, so every path is
  audited the same way. `audit/audit-boundaries.spec.ts` fails when a controller, route helper, guard,
  interceptor or strategy reaches the recorder directly.
- **Authentication events at the HTTP edge** (logins, lockouts, rate limits) go through `AuthAuditLogger`, the
  only audit dependency guards, interceptors and Passport strategies may have.
- **Pass the `scope`** when the change runs in a transaction (`uow.run`). The entry then commits or rolls back with
  the change. Without a scope it is written durably on its own before the promise resolves.
- **The actor is the real origin.** Use `SYSTEM_AUDIT_ACTOR` (`id: null`, no authentication method) for changes
  no user started, or `{ id: userId, authenticationMethod: null }` for a reader acting for a linked user. Never
  reuse a request user outside its request. Administration, project and billing events need a user actor; the
  recorder drops them as `invalid_event` without one.
- **`record()` does not throw.** An event the domain policy rejects, a full queue or a storage error is logged
  and counted in `attraccess_audit_records_dropped_total`; the change itself goes on. The one exception is
  `AuditTransactionAbortedError`, when PostgreSQL aborted the caller's whole transaction.

## The event

`AuditEvent` (in `apps/api/src/audit/recorder/audit-event.ts`) is the one event shape:

| Field         | Meaning                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`      | A core domain (`administration`, `attractap`, `billing`, `identity`, `project`, `resource`, `sso`) or a plugin's registered domain. The stored `pluginId` follows from it. |
| `action`      | The stored action, prefix included (`identity.login`, `attractap.reader.revoked`).                                                                                         |
| `operationId` | Optional. Generated when omitted; billing uses `billing-transaction-<id>`.                                                                                                 |
| `actor`       | `{ id, authenticationMethod, apiTokenId? }`.                                                                                                                               |
| `subject`     | `{ type, id }`. Card events use `attractap.card`.                                                                                                                          |
| `outcome`     | `attempted`, `succeeded` (default) or `failed`. Identity, administration and plugin events may use the others.                                                             |
| `request`     | Client address and user agent; stored for identity events only.                                                                                                            |
| `details`     | Scalar values the domain policy allows for the action.                                                                                                                     |

## Add a new action

1. Add the action and its detail fields to the policy of its domain in `apps/api/src/audit/policies/`. Without
   this entry the event is dropped as `invalid_event`.
2. Add its readable name in `apps/frontend/src/app/settings/sections/audit-log/en.json` and `de.json`.
3. Record it in the service that makes the change.

Plugins use `PluginContext.audit`; the host maps those events onto the same envelope and recorder.
