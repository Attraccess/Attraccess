# Reservations API

<!-- llms-description: Reference for the Reservations plugin API, including error codes. -->

> [!NOTE]
> Only available when the **Reservations** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

All endpoints are under `/api/reservations` and accept a session cookie **or** an API token
(`Authorization: Bearer <token>`, see the [API reference](developer/api-reference.md)). Times are ISO 8601.
An API token acts with the token's permissions: manager actions (approving, cancelling or ending other people's
bookings, the manager list, resource settings, managers-only booking) need `resources.update` on the token itself.
Maintainer and introducer rights from your roles still apply.
Creating a calendar feed and regenerating its URL need a browser session (403 with an API token), because a feed URL
shows your bookings with all your rights, like an API token does.
Starting a resource with an API token goes through the core start check and the plugin's start check, and both apply
the token's permissions: without `resources.update` on the token (and without a maintainer or introducer role) you get
the block instead of the override confirmation, and the block names the holder only if the token may see who uses the
machine.

| Method and path                                                       | Purpose                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /resources/:resourceId/availability?from=&to=`                   | Bookings, rules and your booking permission for a range (at most 62 days).                                                                                                                                                                                                                                                                      |
| `GET /resources/:resourceId/booking/options?durationMinutes=&date=`   | Durations, suggested free times and your own bookings of a resource. With `date` (`YYYY-MM-DD`) only that day's times: the earliest and the first from 12:00, 15:00 and 18:00 on. The day is in the server's time zone; an invalid value answers `INVALID_RANGE` (400). Also lists the `maintenance` windows ahead; they never block a booking. |
| `GET /resources/:resourceId/booking/month?month=&durationMinutes=`    | For each day of a month (`YYYY-MM`) how much is still free for a duration.                                                                                                                                                                                                                                                                      |
| `GET /resources/:resourceId/booking/day?date=&durationMinutes=&near=` | One day: free and taken times, the possible starts and the one closest to `near` (`HH:mm`). Also lists the `maintenance` windows over the day and over a booking of this length that starts on it.                                                                                                                                              |
| `GET /resources/:resourceId/pending-decision`                         | Your running booking awaiting a keep/free answer, or `null`.                                                                                                                                                                                                                                                                                    |
| `POST /`                                                              | Book (`resourceId`, `startTime`, and `endTime` or `durationMinutes`, optional `note`).                                                                                                                                                                                                                                                          |
| `GET /mine?scope=upcoming\|past&status=`                              | Your bookings.                                                                                                                                                                                                                                                                                                                                  |
| `GET /calendar?from=&to=&scope=mine\|all`                             | Bookings of any status overlapping the range (at most 62 days), earliest first, as `{ items, truncated }`. `mine` (default): your own; `all`: also those of the resources you manage (403 if you manage none).                                                                                                                                  |
| `GET /manage?resourceId=&status=&from=&to=&page=`                     | Bookings of the resources you manage (25 per page); 403 if you manage none.                                                                                                                                                                                                                                                                     |
| `GET /manage/awaiting-decision`                                       | Pending bookings and bookings with a requested new time of the resources you manage that have not started, earliest first (at most 500); 403 if you manage none.                                                                                                                                                                                |
| `GET /manage/access`                                                  | Whether you manage any resource.                                                                                                                                                                                                                                                                                                                |
| `GET /:id`                                                            | One booking (holder or manager).                                                                                                                                                                                                                                                                                                                |
| `PATCH /:id`                                                          | Change the time or the note (holder or manager; `startTime`, and `endTime` or `durationMinutes`, `note`).                                                                                                                                                                                                                                       |
| `POST /:id/cancel`                                                    | Cancel (optional `reason`, used by managers, and `changeCount`).                                                                                                                                                                                                                                                                                |
| `POST /:id/end-early`                                                 | End a running booking now (optional `changeCount`).                                                                                                                                                                                                                                                                                             |
| `POST /:id/keep`                                                      | Confirm that you still need the booking (holder only): the answer to the 48 h reminder, and "keep the rest" after a session ended. A booking waiting for the reminder's answer has `awaitsConfirmation: true` until you answer, it starts or its start changes.                                                                                 |
| `POST /:id/approve`, `POST /:id/reject`                               | Decide a pending booking (managers, optional `reason` and `changeCount`).                                                                                                                                                                                                                                                                       |
| `POST /:id/change/approve`, `POST /:id/change/reject`                 | Decide a requested new time (managers, optional `reason` and `changeId`).                                                                                                                                                                                                                                                                       |
| `POST /:id/change/withdraw`                                           | Take your requested new time back (holder only, optional `changeId`).                                                                                                                                                                                                                                                                           |
| `GET /resources/:resourceId/manager-access`                           | Whether you manage the resource.                                                                                                                                                                                                                                                                                                                |
| `GET` / `PUT /resources/:resourceId/settings`                         | Read or update the resource's settings (managers). `PUT` is a partial update.                                                                                                                                                                                                                                                                   |
| `GET /resources/:resourceId/settings/future-bookings-count`           | Bookings that disabling would cancel.                                                                                                                                                                                                                                                                                                           |
| `GET /settings/global`                                                | Plugin-wide settings, read-only: the time zone is the server's (`TZ`). There is no `PUT`.                                                                                                                                                                                                                                                       |
| `GET`, `POST /ical/feeds`                                             | List or create your calendar feeds.                                                                                                                                                                                                                                                                                                             |
| `PATCH`, `DELETE /ical/feeds/:id`                                     | Rename or re-select a feed, or revoke it.                                                                                                                                                                                                                                                                                                       |
| `POST /ical/feeds/:id/regenerate`                                     | Issue a new secret URL.                                                                                                                                                                                                                                                                                                                         |
| `GET /ical/<token>.ics`                                               | The calendar (no session; the token is the credential).                                                                                                                                                                                                                                                                                         |

Example: book a resource for 60 minutes with an API token.

```bash
curl -X POST https://your-attraccess-instance/api/reservations \
  -H "Authorization: Bearer $ATTRACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "resourceId": 3, "startTime": "2026-12-01T14:00:00Z", "durationMinutes": 60 }'
```

Disabling reservations through `PUT /resources/:resourceId/settings` with `"enabled": false` answers
`409 FUTURE_BOOKINGS_EXIST` while future bookings exist, unless the request also sends
`"cancelFutureBookings": true` (cancels them) or `false` (keeps them).

### Changing a booking

`PATCH /:id` keeps the booking and its id; omitted fields stay as they are, and a new
`startTime` alone keeps the duration. If you send both `endTime` and `durationMinutes`, they must agree. The new time follows the rules of a new
booking; of a running booking only the end can change. The answer is the booking as it is afterwards. If the resource
needs approval and the holder moves or extends an approved booking, `startTime` and `endTime` stay unchanged and
`change` holds the requested time until a manager decides. Until then both times are taken, and the booking counts
once. Sending the current time takes the request back; from a manager it rejects the request. A manager's change of somebody else's booking applies at once.

While changing a booking, pass `reservationId` to `booking/month` and `booking/day`, so its own time counts as free.

```bash
curl -X PATCH https://your-attraccess-instance/api/reservations/42 \
  -H "Authorization: Bearer $ATTRACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "startTime": "2026-12-01T16:00:00Z", "durationMinutes": 90 }'
```

To decide only on what you have seen, send the `changeCount` of the booking with `approve` and `reject`, and the id of
`change` as `changeId` with `change/approve` and `change/reject`. A change (`PATCH`) takes `changeCount` too. If
something changed since, the answer is `CHANGED_MEANWHILE`. `cancel` and `end-early` take `changeCount` as well.

## Error codes

Rule violations answer with `{ "code": "...", "message": "..." }`. When the requested time of a new or changed booking
is not possible, the answer can also contain `nearestFree` with the `startTime` and `endTime` of the closest free time.
For a running booking, whose start is fixed, that is the latest end it can still have. Nothing is booked in that case.

| Code                                                                   | Status | Meaning                                                                                 |
| ---------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------- |
| `RESERVATIONS_DISABLED`                                                | 409    | Reservations are not enabled for the resource.                                          |
| `NOT_ALLOWED_TO_BOOK`                                                  | 409    | Not allowed by the "who can book" setting.                                              |
| `IN_THE_PAST`                                                          | 409    | The booking would start in the past.                                                    |
| `OFF_TIME_STEP`                                                        | 409    | Start or duration is off the time step.                                                 |
| `DURATION_TOO_SHORT`, `DURATION_TOO_LONG`                              | 409    | Outside the minimum or maximum duration.                                                |
| `BEYOND_MAX_ADVANCE`                                                   | 409    | Further ahead than the maximum advance.                                                 |
| `LEAD_TIME_TOO_SHORT`                                                  | 409    | Too late for the minimum lead time.                                                     |
| `OUTSIDE_BOOKABLE_HOURS`                                               | 409    | Not fully inside the bookable hours.                                                    |
| `USER_BOOKING_LIMIT`                                                   | 409    | Maximum active bookings per user reached.                                               |
| `OVERLAP`                                                              | 409    | Overlaps another pending or confirmed booking (with buffers).                           |
| `OWN_OVERLAP`                                                          | 409    | Overlaps another booking of the same holder on this machine.                            |
| `MAINTENANCE`                                                          | 409    | No longer returned: maintenance does not block bookings. Kept so older clients compile. |
| `NOT_PENDING`, `NOT_ACTIVE`, `NOT_CANCELLABLE`                         | 409    | The booking is not in a state that allows this action.                                  |
| `NOT_CHANGEABLE`                                                       | 409    | The booking is over, cancelled or its requested time has passed.                        |
| `NO_OPEN_CHANGE`                                                       | 409    | No requested new time is waiting for a decision.                                        |
| `CHANGED_MEANWHILE`                                                    | 409    | The booking or the requested time changed at the same moment; read it again and retry.  |
| `ALREADY_STARTED`, `ALREADY_FINISHED`                                  | 409    | The booking has already started or finished.                                            |
| `FUTURE_BOOKINGS_EXIST`                                                | 409    | Disabling would cancel future bookings; confirm explicitly.                             |
| `FEED_LIMIT`                                                           | 409    | Maximum number of calendar feeds reached.                                               |
| `INVALID_RANGE`, `INVALID_SETTINGS`, `RANGE_TOO_LARGE`, `INVALID_FEED` | 400    | The request is malformed or a value is invalid.                                         |
| `FORBIDDEN`                                                            | 403    | You may not do this.                                                                    |
| `RESERVATION_NOT_FOUND`, `RESOURCE_NOT_FOUND`, `FEED_NOT_FOUND`        | 404    | The object does not exist (or you may not see it).                                      |

> [!NOTE]
> Plugin routes appear in the **runtime** OpenAPI documentation of a running instance at `/api`. They are **not**
> part of the exported Swagger file and the generated API client, which are built without plugins.
