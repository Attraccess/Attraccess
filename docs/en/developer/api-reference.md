# API Reference

<!-- llms-description: Describes the REST API and its OpenAPI docs, the generated API client and React Query hooks, authentication and key modules. -->

Attraccess provides a REST API for all operations. The API is fully documented using the OpenAPI (Swagger) specification.

## Interactive API Documentation

The Swagger UI is available on every running Attraccess instance at:

```
https://your-attraccess-instance/api
```

In development mode, this is typically:

```
http://localhost:3000/api
```

<!-- TODO: Screenshot of Swagger UI -->

The Swagger UI allows you to browse all endpoints, view request/response schemas, and try out API calls directly in the browser.

## Generated API Client

The project includes a pre-generated TypeScript API client in the `libs/api-client` library. This client is auto-generated from the backend's OpenAPI specification.

**Location:** `libs/api-client/src/generated/Api.ts`

The API client provides type-safe methods for all endpoints, so you do not need to write HTTP calls manually.

## Generated React Query Hooks

For the React frontend, TanStack Query hooks are auto-generated in the `libs/react-query-client` library.

**Key files:**

| File             | Description                           |
| ---------------- | ------------------------------------- |
| `schemas.gen.ts` | Generated request/response schemas    |
| `types.gen.ts`   | Generated TypeScript type definitions |

These hooks handle data fetching, caching, and state management automatically.

## Authentication

The API accepts either a **session cookie** or a self-managed API token. When you log in through `/api/auth/login`, a session cookie is set and sent with subsequent requests. Create API tokens from the Account security page, then send them with `Authorization: Bearer <token>`.

Each API token has an explicit permission allow-list. Requests receive only the intersection of that allow-list and the token owner's current permissions, so removing an owner permission takes effect immediately.

> [!NOTE]
> In the Vite development setup, the frontend proxies all `/api` requests to the backend, so cookies work seamlessly on the same origin.

### Changing accounts

| Route                              | Who                                  | Notes                                                                                                                          |
| ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/users/me/password`      | Session only                         | Body: `currentPassword`, `password`, and `twoFactorCode` when two-factor authentication is enabled. Ends every other session.  |
| `PATCH /api/users/me/email`        | Session only                         | Body: `email` and `identityCheck`.                                                                                             |
| `GET /api/users/me/identity-check` | Session only                         | What the user can prove themselves with: `password`, `passkey` or `sso`. Registering a passkey takes the same `identityCheck`. |
| `POST /api/users/:id/password`     | `users.update`                       | Your own ID answers `400 ChangeOwnPasswordUseSelfEndpoint`.                                                                    |
| `PATCH /api/users/:id/email`       | `users.update`, not an MCP tool      | Your own ID answers `400 ChangeOwnEmailUseSelfEndpoint`.                                                                       |
| `DELETE /api/users/:id`            | `users.delete`                       |                                                                                                                                |
| `/api/auth/two-factor/policy`      | Session and `system.settings.manage` | Reads (`GET`) and changes (`POST`) the two-factor policy.                                                                      |

The three routes with an `:id` answer `403 UserPermissionsExceedYourOwn` when the user has a permission the caller lacks. An API token is measured by its own allow-list: with only `users.update`, it cannot set the password of a user who holds `resources.read`. Failed identity checks answer `403`, never `401`; a locked account answers `423` with `Retry-After`.

## Key API Modules

| Module        | Base Path        | Description                                                           |
| ------------- | ---------------- | --------------------------------------------------------------------- |
| **Auth**      | `/api/auth`      | Login, logout, registration, SSO                                      |
| **Users**     | `/api/users`     | User management                                                       |
| **Resources** | `/api/resources` | Resource CRUD, usage sessions                                         |
| **Projects**  | `/api/projects`  | Project management                                                    |
| **Settings**  | `/api/settings`  | System configuration                                                  |
| **Attractap** | `/api/attractap` | RFID reader management                                                |
| **MQTT**      | `/api/mqtt`      | MQTT server configuration                                             |
| **Devices**   | `/api/devices`   | All devices; `/api/devices/http` and `/api/devices/mqtt` for your own |
| **Billing**   | `/api/billing`   | Billing and transactions                                              |
| **Plugins**   | `/api/plugins`   | Plugin management                                                     |

## Attractap WebSocket: stop session

The authenticated reader sends an `EVENT` with `data.type: "STOP_RESOURCE_USAGE_SESSION"` and `data.payload: { resourceId: number, requestId?: number }`. The reply uses the same event type and echoes the optional request ID. Required end forms postpone the stop and success reply until submitted; failures return `error: string` rather than success. A refused stop answers with a code only: `SESSION_ALREADY_ENDED` (the named own session and every continuation of it have ended; nothing was ended), `SESSION_CHANGE_IN_PROGRESS` (a project switch is pending or another start or stop still holds the machine; retry), `MachineBusyError` (the machine was busy for too long; retry), `SessionChangeInterruptedError` (the server restarted during a session change; nothing was recorded), `SESSION_NOT_ACTIVE` (the named session, or the only one, no longer runs), `NoOwnActiveSessionError` (the card holder has no session of their own on a shared machine; choose the session to end), `NOT_ALLOWED_TO_END_SESSION`, `USER_NOT_FOUND`, the codes of the end forms, or `STOP_FAILED` for anything else (the message stays in the server log). After `SESSION_ALREADY_ENDED`, `SESSION_NOT_ACTIVE` and the retryable codes the reader also receives a fresh row of the resource. The web endpoints keep their messages.

A successful reply contains `success: true` and `endedOwnSession: boolean`, comparing the ended usage's owner with the authenticated actor. `durationSeconds?: number` is elapsed session time from the committed start/end timestamps, rounded down to whole seconds and clamped to zero. Invalid or unavailable timestamps omit it. This is not operating time or billed minutes.

`billingSummary?: { amount: number, total: string }` appears only for the owner's nonzero charge. `amount` is in database currency units; `total` is the existing formatted currency/credits string and must be displayed unchanged. Billing lookup failure does not fail the completed stop or remove duration/ownership. New firmware accepts whole duration values in the range 0–4294967295 and falls back to legacy feedback for missing or invalid summary metadata. Older firmware ignores the additive fields.

```json
{
  "event": "EVENT",
  "data": {
    "type": "STOP_RESOURCE_USAGE_SESSION",
    "payload": {
      "success": true,
      "requestId": 42,
      "endedOwnSession": true,
      "durationSeconds": 1440,
      "billingSummary": { "amount": 290, "total": "2,90 EUR" }
    }
  }
}
```

Unbilled reply (including zero charges):

```json
{
  "event": "EVENT",
  "data": {
    "type": "STOP_RESOURCE_USAGE_SESSION",
    "payload": { "success": true, "requestId": 43, "endedOwnSession": true, "durationSeconds": 1440 }
  }
}
```

**Maintenance check.** A reader that asked "Is the machine OK?" and got "Needs maintenance" adds `maintenanceRequest: { reason: string }` (3–2000 characters) to the STOP payload, and sends the same answer again with the STOP that follows the end forms. The server files the request in the name of the card holder only after the session ended; a failed stop files nothing. The success reply then contains `maintenanceRequestFiled: boolean`. It is `false` without the maintenance license module, for an invalid reason, or when filing failed; the session is ended anyway. Without `maintenanceRequest` the field is absent. The web end call (`PUT /api/resources/{resourceId}/usage/end`) takes the same `maintenanceRequest` and answers with the same field; unlike the reader's STOP, it refuses a reason outside 3–2000 characters with `400`, and the session keeps running. The server never requires the answer.

## Attractap WebSocket: report a problem

The reader sends `data.type: "CREATE_MAINTENANCE_REQUEST"` with `data.payload: { resourceId: number, reason: string, requestId?: number }` while a card holder is signed in. The server files a maintenance request for that user, like `POST /api/resources/{resourceId}/maintenance-requests`, with the same notifications. It answers with the same event type, the echoed request ID and either `success: true` or `error: string`: the codes of the other reader actions (for example `RESOURCE_NOT_ASSOCIATED_WITH_READER` or `USER_NOT_AUTHENTICATED`), `MAINTENANCE_NOT_LICENSED`, `RESOURCE_NOT_FOUND` (the user may not see the resource, as in the web), `INVALID_REASON` (not 3–2000 characters) or `REQUEST_FAILED`.

The resource list tells the signed-in card holder per resource whether to offer this: `canRequestMaintenance` (maintenance license module, the user may see the resource and cannot manage its maintenance) and `askMaintenanceCheckOnEnd` (`canRequestMaintenance` and the resource setting `askMaintenanceCheckOnSessionEnd`).

## Attractap WebSocket: maintenance, problem reports and faults

A server that supports this announces `capabilities.maintenance: true` in `READER_AUTHENTICATED`; a reader announces the same in `READER_FIRMWARE_INFO`. Only such readers get the list fields below. All requests need a signed-in card and carry `resourceId`, `requestId` and `cardSessionId`; the answer has the same event type, echoes `requestId`, and carries either `success: true` or `error`. It also echoes `resourceId`, except in the general refusals of every reader action, for example `USER_NOT_AUTHENTICATED`. The server checks permission, visibility and license again for every request: starting, finishing and reports need the maintenance license module and the right to manage the resource's maintenance, clearing a fault only the latter.

`RESOURCE_LIST` adds per resource:

| Field                   | For whom                                   | Content                                                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `maintenance`           | everybody, during a maintenance            | `count`, `reason` (at most 160 characters; several reasons separated by line breaks; empty without one), `reasonShortened`, `startTime`, `endTime` (ISO, `null` when open), each with `…UtcOffsetMinutes`, and `overdue` |
| `maintenanceManagement` | the card holder who may manage maintenance | `licensed`, `openReports` and `newestReportAgeSeconds` (or `null`)                                                                                                                                                       |

| Event                        | Request                                            | Answer                                                                                                                            |
| ---------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `MAINTENANCE_DETAILS`        | –                                                  | `maintenances` (`id`, full `reason`, times, `overdue`) and `faults` (`id`, `name`, `text`, `reportedAt`); for everybody signed in |
| `START_MAINTENANCE`          | `reason?`, `expectedDurationMinutes?`, `reportId?` | `success`. With `reportId` the report becomes the maintenance; without `reason` its full text is the reason                       |
| `FINISH_MAINTENANCE`         | `maintenanceId`                                    | `activeMaintenances`, `remainingFaults`, `firstFault?`                                                                            |
| `MAINTENANCE_REPORTS`        | `page?`                                            | `page`, `limit`, `total` and `reports` (`id`, shortened `text`, `reporter`, `createdAt`)                                          |
| `MAINTENANCE_REPORT`         | `reportId`                                         | `report` with the full `text`                                                                                                     |
| `DISMISS_MAINTENANCE_REPORT` | `reportId`                                         | `openReports`                                                                                                                     |
| `CLEAR_RESOURCE_FAULT`       | `faultId`                                          | like `FINISH_MAINTENANCE`                                                                                                         |

Error codes: `MAINTENANCE_NOT_LICENSED`, `MAINTENANCE_NOT_ALLOWED`, `RESOURCE_NOT_FOUND`, `MAINTENANCE_ALREADY_ACTIVE`, `MAINTENANCE_ALREADY_FINISHED`, `MAINTENANCE_REPORT_RESOLVED`, `FAULT_NOT_FOUND`, `INVALID_REASON`, `INVALID_PARAMS`, `REQUEST_FAILED` and the codes of the other reader actions. Somebody who repeats their own action within two minutes, because its answer was lost, gets `success: true` and changes nothing twice (a start counts as repeated only with the same reason and duration). Only a repeated `CLEAR_RESOURCE_FAULT` answers `FAULT_NOT_FOUND`: the fault is gone already.

## Attractap WebSocket: introductions and documentation

A reader announces `introductions: true` and `documentation: true` in the capabilities of `READER_FIRMWARE_INFO`. Only such readers get the list fields below; a reader offers an action only when its field is there. All requests need a signed-in card and carry `resourceId`, `requestId` and `cardSessionId`; the answer has the same event type, echoes `requestId`, and carries `resourceId` with its result or `error`. An error of the first checks (resource on this reader, signed-in person) may come without `resourceId`. The server checks permission, visibility and target again for every request.

`RESOURCE_LIST` adds per resource:

| Field                    | For whom                                   | Content                                                                                                                                                                            |
| ------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `introductionRequest`    | the card holder without an introduction    | `state` (`allowed`, `nobody` without an introducer, `denied`), `receivers` (at most 8 names), `receiverCount`, `requestedAt` and `requestedAtUtcOffsetMinutes` of the last request |
| `introductionManagement` | the card holder who may give introductions | `groups` (`id`, `name`, `resourceCount`) the person may introduce people to                                                                                                        |
| `hasDocumentation`       | the card holder who may see the resource   | `true` when there is a text or a link                                                                                                                                              |

Every resource in `RESOURCE_LIST` carries `imageVersion`: a short string that changes whenever the picture of the resource changes, empty when it has none. The reader fetches the picture with `GET_RESOURCE_IMAGE`, one piece after the other (`offset` is the number of bytes it already has), and loads it again when the version differs. An answer with `error: "IMAGE_NOT_AVAILABLE"` and `stale: true` means the version is out of date; the next `RESOURCE_LIST` has the new one. The server cuts each variant around the main object of the picture, so the reader needs no further scaling.

| Event                        | Request                                      | Answer                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REQUEST_INTRODUCTION`       | `message`, `attempt?`                        | `success`, `requestedAt`, `requestedAtUtcOffsetMinutes`                                                                                                                                                                                                                                                                                              |
| `CONFIRM_INTRODUCTION_GRANT` | `grantId`, `groupId?`                        | `success`, `alreadyIntroduced`                                                                                                                                                                                                                                                                                                                       |
| `START_MASS_INTRODUCTION`    | `groupId?`                                   | `success`; the scan screen itself arrives as `MASS_INTRODUCTION_START`                                                                                                                                                                                                                                                                               |
| `GET_DOCUMENTATION`          | `page?`, `version?`                          | `kind: "url"` with `url` and `qrUrl`, or `kind: "markdown"` with `version`, `truncated`, `pages` (without `page` only), `page`, `blocks` and `links`; both with `webUrl` (or `null`)                                                                                                                                                                 |
| `GET_DOCUMENTATION_IMAGE`    | `version`, `image`, `offset`                 | `image`, `offset`, `size`, `width`, `height` and `data`: up to 12 KB of a baseline JPEG as Base64. `image` is a number from the text, never an address                                                                                                                                                                                               |
| `GET_RESOURCE_IMAGE`         | `resourceId`, `variant`, `version`, `offset` | `offset`, `size` and `data`: up to 12 KB of a baseline JPEG as Base64. `variant` is `thumb` (72 x 72), `badge` (136 x 136), `banner` (480 x 190) or `background` (480 x 480); `version` is the resource's `imageVersion`. A reader may ask for the pictures of the resources in its list, also without a card holder; otherwise `RESOURCE_NOT_FOUND` |

The other person's card is an ordinary `CARD_DETECTED` with `purpose: "introduction-grant"`, `resourceId` and `cardSessionId`. The server checks the card and answers `INTRODUCTION_GRANT_CARD` with `grantId` and `displayName`, or `error`. Nothing is saved until `CONFIRM_INTRODUCTION_GRANT`; a grant is valid for five minutes, on this connection and for this introducer only.

For a mass introduction started at the reader, `MASS_INTRODUCTION_START` also carries `startedAtReader: true` and what people need to take part by phone (`joinUrl`, `codes`, `codeChangesInMs` for the first and `codePeriodMs` for every further code). `MASS_INTRODUCTION_UPDATE` reports people who joined by phone, and `MASS_INTRODUCTION_FINISH` with `sessionId` ends it everywhere. `MASS_INTRODUCTION_END` then carries the summary: `participantCount` and `participants` (at most 8, each with `displayName` and `alreadyIntroduced`).

A reader that got no answer to `REQUEST_INTRODUCTION` repeats it with the same number in `attempt`, so the message is sent once. `qrUrl`, also in each entry of `links`, is the address for the QR code: the address itself, or `webUrl` when it is too long for one. Text that is too large or too complex for a reader is answered like a link to `webUrl`.

Error codes: `NO_INTRODUCER`, `INVALID_MESSAGE`, `RATE_LIMITED`, `NOT_AUTHORIZED`, `OWN_CARD`, `CARD_NOT_FOUND`, `CARD_NOT_ACTIVE`, `UID_ONLY_CARDS_DISABLED`, `GRANT_EXPIRED`, `READER_BUSY`, `NO_DOCUMENTATION`, `DOCUMENTATION_CHANGED` (start again without `version`), `PAGE_NOT_FOUND`, `IMAGE_NOT_AVAILABLE`, `INVALID_VARIANT`, `RESOURCE_NOT_FOUND`, `INVALID_PARAMS`, `REQUEST_FAILED` and the codes of the other reader actions.

## Session duration and extension

Machines can have a **max session time** and can **require a duration estimate** (resource fields `maxSessionDurationMinutes`, `requireSessionDurationEstimate` and `defaultSessionDurationEstimateMinutes`; machines only, doors ignore them). A session stores its deadline when it starts: `autoEndAt` (when the server ends it), `maxAutoEndAt` (the latest the end can be extended to; `null` without a max session time, then the 30 day limit applies) and `estimatedDurationMinutes`. Changing the resource settings later does not change running sessions.

**Starting.** `POST /api/resources/{resourceId}/usage/start` accepts the optional `estimatedDurationMinutes` (1–43200). It is ignored on resources that do not require an estimate. Errors are `400` with a machine-readable `code`:

| Code                                        | Meaning                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `SESSION_DURATION_ESTIMATE_REQUIRED`        | The resource requires an estimate and the request has none. The body names `maxSessionDurationMinutes` (or `null`). |
| `SESSION_DURATION_ESTIMATE_EXCEEDS_MAXIMUM` | The estimate is above the max session time.                                                                         |

> [!WARNING]
> API-token and MCP clients that start sessions fail with `SESSION_DURATION_ESTIMATE_REQUIRED` on every resource where an admin turns on **Require duration estimate**. Send `estimatedDurationMinutes` there. This also applies to a supervised start request (`POST /api/resources/{resourceId}/usage/supervision/request`): the server checks the estimate when the request is made, not when the supervisor approves it.

**Extending.** `POST /api/resources/{resourceId}/usage/extend` moves `autoEndAt` later. The body takes `usageId`, `extendByMinutes` or `toMax`:

```json
{ "usageId": 123, "extendByMinutes": 60 }
```

`usageId` is optional; `extendByMinutes` is one of 60, 120, 240, 360, 720 or 1440; `toMax` (boolean) replaces it. Without `usageId` your own session is extended. The session owner and everybody allowed to end the session may extend it. `toMax: true` sets exactly the start plus the max session time. The response is the session with its new `autoEndAt`; the change is audited (`usage_session.extended`) and pushed to the web app and to readers. Errors are `400` with a `code` (or `403` if you may not end the session); nothing is clipped:

| Code                                | Meaning                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `SESSION_EXTENSION_EXCEEDS_MAXIMUM` | The new end would be later than `maxAutoEndAt` (or the 30 day limit). The body has `maxAutoEndAt`.                             |
| `SESSION_EXTENSION_NOT_POSSIBLE`    | The session has no automatic end, it has passed, the session is being ended, or `toMax` on a machine without max session time. |
| `SESSION_EXTENSION_INVALID`         | Neither a permitted `extendByMinutes` nor `toMax` was sent.                                                                    |

**Automatic end.** A job ends sessions that reached `autoEndAt` as the system, normally within a minute: end forms are skipped, stop flows run, billing is unchanged, and the end note is "Automatically ended: maximum session time reached" or "Automatically ended: estimated duration elapsed". The audit entry carries the end reason (`auto_maximum` or `auto_estimate`).

## Attractap WebSocket: session duration

A reader announces `capabilities.sessionDuration: true` in `READER_FIRMWARE_INFO` when it has a duration input and extend controls. The resource list then carries, per machine, `requireSessionDurationEstimate` and `maxSessionDurationMinutes`. Every listed session may carry `autoEndAt` (ISO), `autoEndUtcOffsetMinutes`, `autoEndInSeconds`, `hasMaxSessionTime` and `extendLimitInSeconds` (seconds until the latest possible end), counted from the moment the list was built.

`START_RESOURCE_USAGE_SESSION` accepts the optional `estimatedDurationMinutes`; the server validates it like a web start. A start from a reader without the capability is never refused for a missing estimate: the deadline is the max session time, or the default estimate (60 minutes if unset) without a max.

`EXTEND_RESOURCE_USAGE_SESSION` with `payload: { resourceId, usageId?, extendByMinutes?, toMax?, requestId? }` extends the card holder's session under the same identity rules as a stop. The reply is `{ success: true, usageId }` or `{ error }` with the codes above. The reader receives a fresh resource list, also when the session was extended elsewhere.

## Change the project of a running session

`POST /api/resources/{resourceId}/usage/sessions/active/project` moves your own running machine session to another of your projects, or to none, without stopping the machine (see [Changing the project of a running session](resources/usage-tracking.md#changing-the-project-of-a-running-session)). The body:

```json
{ "mode": "whole-session", "projectId": 12, "usageId": 123, "formSubmissions": [] }
```

`mode` is required and has no default:

| `mode`          | What happens                                                                                                                           | Response (`201`)                                                  | Forms and flow trigger                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------- |
| `whole-session` | The running usage record only changes its project. Nothing is metered or billed. Earlier parts of a split session keep their projects. | The same record                                                   | `project-reassign`, `input.resource.usage.project-reassigned` |
| `split`         | The running record ends and keeps its project; a continuation starts at the same instant.                                              | The continuation; its `previousUsageId` names the part that ended | `project-switch`, `input.resource.usage.project-switched`     |

`projectId` is a project you are a member of, or `null` for no project. `usageId` is optional and names the running session, so a session that ended or was split meanwhile is not mistaken for its successor. `expectedProjectId` is optional too: the project you saw the session on, or `null` for no project. When the session is on another project by now, for example because the whole session was moved elsewhere, the change is refused with `409`, also when the session is already on `projectId`; no flow runs and nothing changes. Without the field the current project is not checked. `formSubmissions` answers the forms required for the action of the chosen mode. If a required flow, or with `split` a meter reading or the balance check, fails, nothing changes. For ended sessions use `PUT /api/resources/{resourceId}/usage/sessions/{usageId}/project` as before. Errors:

| Status | Meaning                                                                                                                                                                                                                                                                                                                                                                    |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | `mode` is missing or unknown, `projectId` is missing or not a positive whole number, the session already belongs to this project, it is not a running machine session, or a required form is missing. With `split` also: the balance does not cover a new session (when the resource charges a split as one), or a billed meter could not be read (`METER_SWITCH_FAILED`). |
| `403`  | The session named by `usageId` belongs to somebody else (only its owner can change it), or the network restriction for starting a session applies.                                                                                                                                                                                                                         |
| `404`  | No running session of yours on the resource, or the project does not exist (any more) or you are not a member of it.                                                                                                                                                                                                                                                       |
| `409`  | Another change of the machine's sessions is in progress, or the session changed during the change: try again. Or `The project of this session was changed meanwhile`: the session is not on `expectedProjectId`; read it again before you decide.                                                                                                                          |
| `422`  | A flow of the chosen mode failed (`FLOW_EXECUTION_ERROR`).                                                                                                                                                                                                                                                                                                                 |
| `503`  | A device or service a flow of the chosen mode needs failed (`External effect failed`), the machine was busy with another session change for too long (`MachineBusyError`), or the change was interrupted (`SessionChangeInterruptedError`).                                                                                                                                |

`GET /api/billing/usages/{usageId}/running-part` returns how the running part of a continuation will be billed, for estimating its bill: `flatCredits` (the fee per usage this part pays, `0` when an earlier part paid it), `roundingStartTime` (minutes are counted from here) and `priorCredits` (what earlier parts of the same rounding charged, before the billing factor). It answers the session's owner, billing managers and resource managers; for anybody else, and for a session that is not running, it answers `404`.

## Attractap WebSocket: change the project

A reader announces `capabilities.projectSwitch: true` in `READER_FIRMWARE_INFO` when it can change the project of a running session. Only such readers get the fields below and may send the event; others are refused with `PROJECT_SWITCH_NOT_SUPPORTED`.

| Direction       | Event                    | Payload                                                                                                                                                                                                                                                                                                            |
| --------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Server → reader | `RESOURCE_LIST`          | per machine with a running session of the card holder: `canSwitchProject: true`, `ownProjectId` (int or `null`), `ownProjectName` (string or `null`) and `ownSessionContinued` (whether the running record continues a split). Left out when the session has no project and the card holder has none to switch to. |
| Reader → server | `SWITCH_SESSION_PROJECT` | `resourceId`, `usageId` (the running session shown), `mode` (`whole-session` or `split`, required), `projectId` (int, or `null` for no project), `expectedProjectId` (optional: the project the reader shows the session on, int or `null`), `cardSessionId`, `requestId`                                          |
| Server → reader | `SWITCH_SESSION_PROJECT` | `success: true` with `usageId` (the running record: unchanged for `whole-session`, the continuation for `split`) and `projectName` (or `null`), or `error`                                                                                                                                                         |

Error codes: `PROJECT_SWITCH_NOT_SUPPORTED`, `INVALID_PROJECT_ID`, `INVALID_PROJECT_CHANGE_MODE`, `USER_NOT_FOUND`, `INSUFFICIENT_BALANCE` (with `sumUpEnabled`), `METER_SWITCH_FAILED`, `FLOW_EXECUTION_ERROR`, `PROJECT_SWITCH_SESSION_CHANGED` (the named session no longer runs but another session of the card holder does, for example the continuation of a split made elsewhere, or the session is not on `expectedProjectId`; checked before forms are asked for and again when the change is made), `BUSY` (the session is just being ended or changed, or the machine was busy for too long), `NoOwnActiveSessionError` (no session of the card holder runs any more); any other refusal carries the server's message. Required forms of the chosen mode go through the same forms exchange as a start. When the change itself is refused, the reader receives a fresh row of the resource (a request rejected as invalid, or from a reader without the capability, only gets the error); after a change, made there or elsewhere, a fresh resource list.

## Attractap WebSocket: balance, prices, cost and top-up

A reader announces `capabilities.billing: true` in `READER_FIRMWARE_INFO` when it shows the billing of the card holder. Only such readers get the fields below, and only while a card holder is signed in and the license includes billing. Every request concerns the card holder of this connection; a reader cannot name a user. Amounts are formatted texts in the configured currency (`12,50 EUR`): the server calculates, the reader only shows.

| Direction       | Event                  | Payload                                                                                                                                                                                                                                                                                                                                                                               |
| --------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server → reader | `RESOURCE_LIST`        | `billing: { currency }`, and per machine that costs something `price`: `use`, `min` and `op` (amounts per use, minute and operating minute), `meter` and `items` (`true` when there are such prices), `factor` (the card holder's billing factor in percent, left out at 100)                                                                                                         |
| Reader → server | `BILLING_GET_BALANCE`  | `requestId`                                                                                                                                                                                                                                                                                                                                                                           |
| Server → reader | `BILLING_GET_BALANCE`  | `requestId`, `balance`, `negative`, `topUpAvailable` (a payment terminal exists), `runningSession`, or `error`                                                                                                                                                                                                                                                                        |
| Reader → server | `BILLING_GET_PRICES`   | `requestId`, `resourceId`                                                                                                                                                                                                                                                                                                                                                             |
| Server → reader | `BILLING_GET_PRICES`   | `requestId`, `resourceId`, `rows` (`kind`: `use`, `minute`, `operatingMinute`, `meter` or `item`; `name`; `amount`), `factor`, `omitted` (rows that did not fit into the message), or `error`                                                                                                                                                                                         |
| Server → reader | `RESOURCE_USAGE_STATS` | `usage.cost` for the card holder's own session: `state` (`amount`, `waiting`, `afterUse` or `unavailable`), `total`, `rows` (`kind`: `use`, `minutes`, `meter` or `factor`; `minutes`, `quantity` or `factor`; `name`, `rate`, `shared`, `amount`), `omitted`, `missing` (parts known only at the end: `operating`, `items`, `moreItems`), `provisional`, `provisionalMeter`, `split` |
| Reader → server | `BILLING_TOPUP_START`  | `requestId`, `amount` (whole units of the currency), `cardSessionId`                                                                                                                                                                                                                                                                                                                  |
| Server → reader | `BILLING_TOPUP_START`  | `requestId`, `topUpId`, `amount`, `terminal`, or `error`                                                                                                                                                                                                                                                                                                                              |
| Server → reader | `BILLING_TOPUP_RESULT` | `topUpId`, `status` (`paid` or `failed`), `amount`, `balance` (only with `paid`). Sent only to the connection that started the top-up, and only while the same person is signed in there. A payment that is confirmed later is credited without it.                                                                                                                                   |

Error codes: `BILLING_NOT_LICENSED`, `BILLING_UNAVAILABLE`, `USER_NOT_AUTHENTICATED`, `USER_NOT_FOUND`, `INVALID_AMOUNT`, `SUMUP_NOT_ENABLED`, `NO_SUMUP_TERMINALS_AVAILABLE`, `SUMUP_TOPUP_FAILED`, `TOPUP_IN_PROGRESS`; for `BILLING_GET_PRICES` also `INVALID_RESOURCE_ID`, `READER_NOT_FOUND`, `RESOURCE_NOT_ASSOCIATED_WITH_READER`, `RESOURCE_NOT_FOUND`. Readers without the capability keep using `BILLING_REQUEST_TOPUP`.

## Regenerating Clients

After making changes to API endpoints, regenerate the client libraries to keep them in sync with the backend. Refer to the project's build scripts for the exact regeneration commands.

## See Also

- [Developer Overview](developer/overview.md) – Getting started
- [Architecture](developer/architecture.md) – Project structure
- [Contributing](developer/contributing.md) – How to contribute
