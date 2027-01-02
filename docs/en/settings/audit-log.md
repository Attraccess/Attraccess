# Audit log

<!-- llms-description: How to find out who changed what and when in Attraccess, how to export events, what is recorded, and how to set recording and retention. -->

A setting is suddenly different, or somebody has rights they shouldn't have: the audit log answers the question "Who changed that?". It records sign-ins, changes to resources, users, settings and more, with the person and the time.

![The audit log with filters and a list of events](../../_media/app/en/settings-audit-log.webp)

## Find an event

1. Open **Settings → Audit log**. The newest events are at the top.
2. Choose a **Domain**, for example **Resources**, and a time with **From** and **To**.
3. Need more? **More filters** narrows the list to one person, one target or one outcome.
4. Click **Apply filters**. On a phone, open **Filters** first.
5. Click an event to see the details.

![Details of an event with the person, the time and what changed](../../_media/app/en/settings-audit-event.webp)

**What changed** shows the value before and after. Names marked **current** are looked up now and may have changed since; names marked **recorded** were saved with the event, so you can still see who it was after a user or resource is deleted.

An entry without a person comes from the system or a device. If something was not recorded, the entry says **Not recorded**.

## Export

**Export CSV** saves all events that match the applied filters, not only the page you see. A filter counts only after **Apply filters**.

## Control recording

Go to the tab **Logging settings**:

| Setting                             | What it does                                                                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Record audit activity**           | Off: nothing new is recorded. What is already there stays.                                                                                                  |
| **Activity domains**                | Switch single areas on or off. Installed plugins have their own area here.                                                                                  |
| **Retention period (days)**         | 1 to 3,650 days, 90 at the start. Older events are deleted for good.                                                                                        |
| **Allow photos after a wrong PIN**  | On at the start. Off: no iPad takes [photos](devices/companion-ipad.md#photos-after-a-wrong-pin), whatever is set for it. Photos that already arrived stay. |
| **Show a notice on the PIN screen** | On at the start. An iPad that takes photos says so below the PIN field. If you switch it off, inform people in another way.                                 |

Click **Save**. What happens while recording is off cannot be added later.

> [!NOTE]
> Nobody can edit or delete single events, not even an administrator or a plugin.

## Access

| You want to                            | Permission                                         |
| -------------------------------------- | -------------------------------------------------- |
| Read and export events, and see photos | **Read audit log**. The Administrator role has it. |
| Change the logging settings            | **Manage System Settings**                         |

An [API token](developer/api-reference.md) needs the permission itself, and so does its owner.

## What is recorded

The log holds changes and decisions. It does not hold measured values of devices, passwords, or everything that was typed. A [PIN](#use-of-the-pin-on-pcs-and-ipads) is never in it. Photos are only in it if you switched them on for an iPad.

### Flow changes

In the domain **Resources** you see who created, changed or deleted a [flow](flows/overview.md), switched it on or off, or set a flow variable.

- When somebody saves a changed flow, the details name the added, removed and changed nodes. Only moving nodes around is not recorded.
- **Previous flow (JSON)** holds the flow as it was before. With it you can rebuild a lost flow by hand. For very large flows, positions, then settings, and finally the whole copy are left out; **Previous flow detail level** tells you.
- Deleting a flow records it with all its nodes. Deleting a resource records how many nodes and connections its flows had.
- Values that a running flow writes to its variables are not recorded.

> [!WARNING]
> Passwords and keys in flows are replaced by `[redacted]` where Attraccess recognizes them: in headers, in addresses, and in fields with names such as "password" or "token". It cannot recognize them in free text, such as the body of a request or an MQTT message. Everyone who can read the audit log sees such text, so keep secrets out of it.

### Sessions

In the domain **Resources**, the event **Usage ended** also says when a session did not end the normal way:

| Detail                               | Meaning                                                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ended although the device failed** | A [device did not react](resources/usage-tracking.md#if-a-session-cannot-be-ended). Somebody forced the end, or it was the second failed try, with its result |
| **Form skipped**                     | Somebody ended another person's session without the required form                                                                                             |

### Account and two-factor policy changes

In the domain **Identity and access**:

| Event                                       | Recorded when                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **User updated**                            | A password or email address was changed. The entry names the field, never the value.                                                                                                              |
| **User unlocked**                           | An administrator [unlocked an account](settings/security.md#auth-rate-limiting-and-account-lockout) after too many wrong passwords.                                                               |
| **Identity check before an account change** | A person could not [prove who they are](settings/security.md#identity-check-for-account-changes). The entry names the reason.                                                                     |
| **Two-factor policy updated**               | The two-factor requirement was changed, with the old and the new value.                                                                                                                           |
| **User disconnected from SSO**              | An administrator [disconnected a person](user-management/sso-overview.md#disconnect-a-person) from single sign-on. The entry holds the ID of the provider and what happened to the roles from it. |

### Devices of all sources

In the domain **Administration** you see what somebody did on a [device page](devices/overview.md#the-device-page), whether the device is your own or comes from a plugin:

| Event                                              | Details                                                                                                                                                     |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Device renamed**                                 | Old and new name                                                                                                                                            |
| **Device deleted**                                 | Name of the device                                                                                                                                          |
| **Device picture uploaded**                        | Name of the device whose [own picture](devices/overview.md#pictures-of-devices) was added or replaced                                                       |
| **Device picture removed**                         | Name of the device                                                                                                                                          |
| **Device action tried out**                        | The action and whether it worked. Typed text, such as a door code, is never recorded.                                                                       |
| **Device setting “After an interruption” changed** | The new and the previous choice                                                                                                                             |
| **Device restored after an interruption**          | The part, the action and what became of it. The entry names the system. Only what Attraccess sent is recorded, not an attempt that did not reach the device |

For [HTTP](devices/http-devices.md) and [MQTT devices](devices/mqtt-devices.md), creating and changing them is recorded too, without login data. What flows do with devices is in the [log of the flow](flows/flow-editor.md#execution-logs).

### Use of the PIN on PCs and iPads

[Companion PCs](devices/companion.md#who-used-the-pin) (app version 1.9.1 or newer) and [iPads](devices/companion-ipad.md#open-the-ipad-with-the-pin) report what somebody does with their PIN. The entries are in the domain **Administration**:

| Event                                  | Recorded when                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PIN entered**                        | Somebody entered the right PIN (**Succeeded**) or a wrong one (**Failed**). A wrong one also shows how many were wrong in a row and, on a PC, what the PIN was for |
| **Device opened with the PIN**         | Somebody opened the device without a session. **Failed** means that it stayed locked                                                                               |
| **Device handed back to the server**   | Attraccess locks and unlocks the device again                                                                                                                      |
| **PIN changed**                        | Somebody set a new PIN                                                                                                                                             |
| **Registration removed on the device** | Somebody disconnected the PC or chose **Set up again** on the iPad                                                                                                 |
| **App quit with the PIN**              | Somebody quit the app. PCs only                                                                                                                                    |
| **Photos after a wrong PIN changed**   | The choice for this iPad, with the old and the new value                                                                                                           |

- **Nobody is named:** the device only knows that somebody had the PIN, not who. Such entries name the system. Only a change on the page of the iPad names the person.
- **The PIN itself is never recorded**, nor its length or a hint about it. Tries during the pause after a wrong PIN are not checked and leave no entry.
- **Late entries:** without a connection, the device sends its entries later. The list is sorted by when an entry arrived. If it arrived late, the details show both times.
- While recording or the domain **Administration** is off, these entries are not recorded and iPads take no photos.

**With photos** marks an entry with [photos from the iPad](devices/companion-ipad.md#photos-after-a-wrong-pin). Open it to see them, and choose a photo to enlarge it. If one is missing, the entry says why. The CSV file holds only the number of photos.

![Details of a wrong PIN with a photo from the front and one from the back camera](../../_media/app/en/settings-audit-photos.webp)

> [!WARNING]
> The photos show people. Everyone with **Read audit log** sees them, also through an API token. They are deleted together with their entry, and only with it: single photos cannot be deleted. Deleting the iPad deletes neither its entries nor its photos. So choose a retention period that fits.

### Entries from plugins

Some plugins also record what a device reported by itself. The Matter plugin, for example, records lock operations and door states in its [Actuation History](plugins/matter/data-model.md#health-and-actuation-history). Such entries name the system, and the details say where the action came from, for example the keypad. While recording is off, this history has a gap.

## For scripts and exports

Each event has a fixed name. You can type its beginning into **Event prefix**, and it is in the CSV file.

| Names                                                                                                                                                | Meaning                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `resource_flow.created`, `.details_updated`, `.updated`, `.deleted`                                                                                  | Flow of a resource; `.updated` is a change of its nodes |
| `flow.created`, `.updated`, `.canvas_updated`, `.deleted`                                                                                            | Global flow; `.canvas_updated` is a change of its nodes |
| `flow_variable.set`, `.deleted`                                                                                                                      | Flow variable                                           |
| `identity.user_updated`, `identity.user_unlocked`, `identity.identity_check`, `identity.two_factor_policy_updated`, `identity.user_sso_disconnected` | Accounts and two-factor requirement                     |
| `custom_device.created`, `.updated`, `.deleted`, `.action_tested`                                                                                    | HTTP and MQTT devices                                   |
| `device.renamed`, `.deleted`, `.picture_uploaded`, `.picture_removed`, `.action_tested`, `.interruption_updated`, `.state_restored`                  | Devices of all sources                                  |
| `device.pin_entered`, `.pin_opened`, `.pin_handed_back`, `.pin_changed`, `.set_up_again`, `.pin_quit`, `.pin_photos_updated`                         | Use of the PIN on PCs and iPads                         |
| `settings.updated`                                                                                                                                   | Settings, for example `app.defaultLanguage`             |

## Related pages

- [Permissions](user-management/permissions.md)
- [Security](settings/security.md)
- [Format of the sign-in log for fail2ban](settings/security.md#auth-audit-log-format)
