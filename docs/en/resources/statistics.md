# Statistics

<!-- llms-description: Evaluate usage: most active members, longest sessions and most used machines for the members' meeting, and an anonymous comparison for each member. -->

Who was most active, how long was the longest print, and when is the workshop busy? The **Statistics** page answers this for a time range of your choice, for example last month or last year.

## Your own usage

Every member sees their own hours, sessions, active days and machines under **Statistics**. **In comparison** shows how that relates to everybody else's usage.

The comparison is anonymous: it shows no names, no ranking and no totals, and its figures are rounded. It appears only when the range has at least 28 days and at least 5 other members were active. Otherwise it would be clear who is meant.

## All members

Only people with the permission [**Export Resource Reports**](user-management/permissions.md) see the **All members** tab.

| Section                 | Shows                                                                        |
| ----------------------- | ---------------------------------------------------------------------------- |
| Tiles                   | Hours, sessions and active members, also for the equally long range before   |
| **Most active members** | Hours, sessions, active days, different resources, longest session. Sortable |
| **Longest sessions**    | The ten longest sessions                                                     |
| **Most used resources** | Hours, sessions and members per machine                                      |
| **Hours per month**     | The development within the range                                             |
| **When is it busy?**    | Session starts by weekday and hour                                           |
| **Engagement**          | Who gave introductions, supervised sessions or finished maintenances         |

For the longest 3D prints, choose the group of your printers under **Resource group**.

> [!WARNING]
> The rankings are personal data. Turn on **Hide names** before you show the page at a meeting, or ask the members it names first.

## On the dashboard

Two widgets show the hours and sessions of today and this year. At the large size they also list the most used machines. Add them on the dashboard under **Resources**.

- **My usage**: your own figures, for every member.
- **Total usage**: the figures of all members without names, only with the permission **Export Resource Reports**.

## What the figures mean

- Finished sessions that **start** in the range count, with their full length. Running sessions are missing.
- A session that was [split between projects](resources/usage-tracking.md#split-from-now) counts once.
- Door openings do not count.
- Deleted accounts stay in the totals, but not in the rankings.
- A session nobody ended can be very long and lead the ranking. Leave such sessions out under **Session length**, for example with **Only up to 48 hours**.

## See also

- [CSV Export](resources/csv-export.md)
- [Usage Tracking](resources/usage-tracking.md)
