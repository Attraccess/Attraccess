# Audit log

<!-- llms-description: How to browse, filter, inspect and export the audit log of recorded activity and control recording and retention. -->

Open **Settings → Audit log** to inspect recorded activity. The **Activity** tab shows the newest events first; **Logging settings** controls future capture and retention.

## Access

Reading and exporting events requires `system.audit.read`. Changing logging settings requires `system.settings.manage`. API tokens need the corresponding permission in their own permission set as well as the owner's permissions. A user who can read the audit log can inspect activity without being allowed to change its settings.

## Find an event

1. Choose a domain and, if useful, an event prefix such as `maintenance_schedule`.
2. Set **From** and **To** to narrow the time range. Dates are entered in your local time zone.
3. Open **More filters** for an actor ID, target ID/type, or outcome.
4. Select **Apply filters**. On small screens, open **Filters** first; applying them brings the activity list back into view.

Use **Older** and **Newer** to move through the result. **Refresh** returns to the newest matching events. **Clear filters** removes all active constraints. An empty result means no retained events match the current filters; a loading failure is shown separately with a retry action.

## Inspect changes

Select **View event** to open the detail drawer. It shows the actor, target, time, outcome, source, and operation ID. Where the event contains safe before/after snapshots, **What changed** compares the recorded values. Events may instead contain a decision, a result, or a compact summary. Plugin configuration summaries use the same comparison view.

Names marked **current** are looked up when you read the log; they may have changed since the event. Names marked **recorded** were saved with the event. Stable IDs remain visible in the details and export, including when the original user, resource, or other target has been deleted.

The details also show an API token ID, integration ID, IP address, and user agent when that information was recorded. A background or device operation may have no identified user or authentication method; missing context is not inferred from another event.

Audit records are historical and cannot be edited from the application. An event records the information available at that operation; it does not imply that every field of the underlying object was copied. A changed field without a recorded before or after value is shown as **Not recorded**.

Changes to the system default language use the existing `settings.updated` event in the administration domain. Its details identify `app.defaultLanguage` and record the previous and new canonical values (`de` or `en`). When recording is enabled for this domain, successful language changes appear under that event; a failed settings write does not record a successful change.

## Flow changes

Every change to a flow is recorded in the **Resources** domain (`resource`), with the acting user (or API token), the time and what changed:

| Event                                                                                                                                 | Recorded when                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resource_flow.created`, `resource_flow.details_updated`, `resource_flow.deleted` (Resource flow created / details updated / deleted) | A flow of a resource is created, its name, description or on/off switch changes, or it is deleted. Target: the resource; the details name the flow.                                                                                                               |
| `resource_flow.updated` (Resource flow updated)                                                                                       | The canvas of a resource's flow is saved with a change. Target: the resource; the details name the flow.                                                                                                                                                          |
| `flow.created`, `flow.updated`, `flow.deleted` (Global flow created / updated / deleted)                                              | A global flow is created, its name, description or on/off switch changes, or it is deleted. Target type: `flow`.                                                                                                                                                  |
| `flow.canvas_updated` (Global flow canvas updated)                                                                                    | A global flow's canvas is saved with a change. Target type: `flow`.                                                                                                                                                                                               |
| `flow_variable.set`, `flow_variable.deleted` (Flow variable set / deleted)                                                            | A user or API token sets a flow variable to a new value, or deletes an existing one, through a resource's flow variables. Target: the resource, or the global flow when it was done in a global flow's editor. Variables of a flow record the flow's id and name. |

Canvas events list the node and connection counts before and after, the added, removed and changed nodes (ID and type) and the added and removed connections. A node counts as changed when its type or settings change; merely moving a node does not. A save that changes nothing, including one that only moves nodes, is not recorded. Saving an empty canvas over a filled one is always recorded.

The details also hold the previous canvas as JSON (**Previous flow (JSON)**), so a flow that was lost can be rebuilt by hand from the entry or the CSV export. Details are limited to 4,096 bytes. When an event would be larger, the previous canvas is reduced first, step by step: first without node positions, then without node settings (only IDs, types and connections remain), and finally left out. The **Previous flow detail level** field shows which step applied (`full`, `no_positions`, `no_data`, `omitted`). Only if the details are still too large after that are the lists shortened: long lists of added, removed and changed nodes and connections are shortened; the counts stay complete.

Credentials are masked: they are recorded as `[redacted]`. This covers all HTTP header values; every setting whose name looks like a credential (password, token, secret, API key, authorization, credential); in key/value lists (for example the **Set Variables** and **Set Payload** nodes), the value of an entry whose key looks like a credential or is a header; the password and credential-like query parameters in URLs; and flow variable values whose key looks like a credential, as well as credential-like fields inside object-valued variables. This is best effort: credentials inside free text, such as a request body or an MQTT payload, are recorded as entered. Do not keep secrets in free-form node settings.

Everyone who can read the audit log sees the masked node settings and variable values recorded with these events.

Deleting a flow, global or of a resource, records the flow and its nodes and connections as they were before deletion. Deleting a resource keeps its flows in the database, but the `resource.deleted` event notes how many flow nodes (`flowNodeCount`) and connections (`flowEdgeCount`) it had. Values that a running flow writes to flow variables are not recorded.

## Account and two-factor policy changes

These events are recorded in the **Identity and access** domain:

| Event                                | Recorded when                                                                                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identity.user_updated`              | A user's password or email address was changed, by an administrator or by the user. The details name the field, never the value.                                                                                                |
| `identity.identity_check`            | A signed-in user failed to confirm who they are before a change of their own account. The details name the method (password, passkey or SSO) and the reason. Passed checks are covered by the event of the change they allowed. |
| `identity.two_factor_policy_updated` | The two-factor policy was changed. The details hold the previous and the new policy.                                                                                                                                            |

## HTTP and MQTT devices

Changes to [HTTP devices](devices/http-devices.md) and [MQTT devices](devices/mqtt-devices.md) are recorded in the **Administration** domain: `custom_device.created`, `custom_device.updated` and `custom_device.deleted` with the kind of the device (`http` or `mqtt`), its name and the number of its connections, states, events and actions, and `custom_device.action_tested` when somebody tried an action, with its name, the server or topic and the outcome. Login data and messages are never recorded. What flows do with devices is in the [log of the flow](flows/flow-editor.md#execution-logs), not here.

## Devices of all sources

What somebody does on the [device page](devices/overview.md#the-device-page) of any device, whether it is your own or comes from a plugin such as Shelly, Matter, WAGO or CESentry, is recorded in the **Administration** domain:

| Action                 | Event title             | Recorded details                                                                                                                                                                                                        |
| ---------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `device.renamed`       | Device renamed          | Source, device ID, new name and previous name                                                                                                                                                                           |
| `device.deleted`       | Device deleted          | Source, device ID and name                                                                                                                                                                                              |
| `device.action_tested` | Device action tried out | Source, device ID, name, part, action, the arguments the action declares (text arguments only as `…`, so typed codes are never recorded) and the outcome (confirmed, sent, rejected, unconfirmed, refused, unreachable) |

A test run counts as succeeded when the device confirmed it or it was sent and cannot be confirmed; every other outcome counts as failed. A guarded action that was not confirmed is refused before anything is sent and is not recorded as a run. **Read now** and looking at a device are not recorded. For an HTTP or MQTT device, the `custom_device.*` events above are recorded as well.

An uploaded [picture of a device](devices/overview.md#pictures-of-devices) is recorded in the same domain as `device.picture_uploaded` (Device picture uploaded) and `device.picture_removed` (Device picture removed), with source, device ID and name. Switching **Download product pictures** is recorded as a change of the settings.

## Export

**Export CSV** downloads all retained events matching the applied filters, including pages you have not opened. It includes stable identifiers, event/outcome, timestamps, operation IDs, and recorded details. Changing a filter without applying it does not change the export. Spreadsheet formula-like text is escaped so it is treated as data.

## Control recording

On **Logging settings**:

- **Record audit activity** pauses or resumes future capture globally.
- Each **Activity domain** can be selected independently. Changing one domain preserves the others. Domains contributed by an installed plugin record while the plugin is installed and are switched off through the same list.
- **Retention period** accepts 1–3,650 days. Older records stop appearing in queries and are removed automatically.

Select **Save** to persist changes, or **Discard** to return to the saved settings. A failed save keeps the draft available for another attempt. Pausing capture does not erase retained history; actions performed while capture is paused are not reconstructed later.

The available domains follow the installed application version and integrations. Activity from an installed plugin appears under its own domain. The audit log records selected administrative and operational events, rather than raw device telemetry, complete credentials, or unfiltered request bodies.

Some plugins record what a device reported, not only what a user did: the Matter plugin records lock operations, lock errors and alarms, door states and administrator changes of its devices as its [Actuation History](plugins/matter/data-model.md#health-and-actuation-history). Such entries name the system as the actor and say in their details where the action came from (for example the keypad or another smart-home system). They never name an Attraccess user who did not act. A plugin can read back its own entries to show them on its pages. The retention period applies to those reads too; the domain settings do not, so entries recorded before a domain was switched off stay readable. While recording is paused or the plugin's domain is switched off, nothing new is recorded, so the plugin's history has a gap for that time. A plugin cannot change or delete entries.

## Related pages

- [Permissions](user-management/permissions.md)
- [Security and authentication log format](settings/security.md)
