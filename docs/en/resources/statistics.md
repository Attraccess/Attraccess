# Statistics

<!-- llms-description: Evaluate usage: your own figures with an anonymous comparison, and with permission those of all or selected members, filtered by resource and time range, and saved as views. -->

Who was most active, how long was the longest print, and when is the workshop busy? The **Statistics** page answers this for a time range of your choice, for example last month or last year.

Every member sees their own figures. With the permission [**Export Resource Reports**](user-management/permissions.md) you also see those of all members or of the ones you select.

## Filtering

The filters are one line of buttons below the title. Each button shows what is set, and a set filter is highlighted. **Reset** returns to the standard: the last 12 months, everyone, all resources, all groups and all sessions. **Resource group**, **Session length** and **Hide names** are under **More**. On a phone or in a narrow window, the time range has its own button and the other filters are under **Filters**.

| Filter             | Effect                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------- |
| **Time range**     | The sessions that start in it                                                          |
| **People**         | Everyone, or the people you select. **Only me** selects yourself. Only with permission |
| **Resources**      | All resources, or the ones you select. The list offers those you can see               |
| **Resource group** | The resources of one group. Together with **Resources**, a session has to match both   |
| **Session length** | Leaves out very long sessions, for example ones that nobody ended                      |

Select a resource in a table to see only its figures, and with permission a member to see only theirs. The browser's back button returns to the selection before.

With permission you also find **Statistics** in the menu of a resource page and on the page of a user, already filtered to it.

For the longest 3D prints, choose the group of your printers under **Resource group**.

## Saved views

Save the filters you look at often under **Saved views** with **Save as new view…**. A view keeps the time range, people, resources, resource group and session length, but not **Hide names**. A time range such as **Last month** moves along: it always means the month before the day you open the view. A custom time range keeps its dates. You can save up to 50 views, and only you see them.

The button shows the name of the open view; where there is no room for it, only its icon is highlighted. If you change a filter, the view counts as changed, and **Save changes** stores the new filters in it. The **⋮** menu of a view renames or deletes it.

- **Start view:** choose **Use as start view** to open **Statistics** with this view, for example from the sidebar. A link that already names filters shows those filters, and **Reset** shows the standard.
- **Dashboard:** while a view is open, the **star** at the top pins the view to your [dashboard](end-user/dashboard.md) instead of the whole page.
- **Deleted entries:** if a person, resource or group in a view is deleted or hidden from you, it stays in the view and keeps limiting the figures. The page says so.
- **Without permission:** if you lose **Export Resource Reports**, a view that names people shows only your own figures. You can rename or delete it, but not save other filters in it.

## Sharing a selection

Once you have changed a filter, the address of the page contains all of them. Send it to somebody, and they see the same selection as far as their permissions allow.

## What you see

The page adapts to how many people you select. If you only see your own figures, it looks like **One person**.

| Section                                   | Everyone                | One person           | Several people       |
| ----------------------------------------- | ----------------------- | -------------------- | -------------------- |
| Hours and sessions, with the range before | ✓                       | ✓                    | ✓                    |
| Active members                            | ✓                       | –                    | ✓                    |
| Newly active                              | ✓                       | –                    | –                    |
| Active days and longest session           | –                       | ✓                    | –                    |
| **In comparison**                         | –                       | ✓                    | –                    |
| Table of people                           | **Most active members** | –                    | **Selected members** |
| Longest sessions                          | ✓                       | ✓                    | ✓                    |
| Resources                                 | ✓                       | ✓                    | ✓                    |
| Hours per month and busy hours            | ✓                       | ✓                    | ✓                    |
| **Engagement**                            | Table and totals        | That person's totals | Table and totals     |

**Engagement** shows who gave introductions, supervised sessions or finished maintenances. With exactly one resource selected, the number and the table of resources are hidden.

## The comparison

**In comparison** shows how one person's usage relates to everybody else's. It is anonymous: it shows no names, no ranking and no total hours or sessions, and its figures are rounded. It appears only when the range has at least 28 days and at least 5 other members were active, and no resource, resource group or session length filter is set. Otherwise it would be clear who is meant.

## Showing it to others

> [!WARNING]
> The rankings are personal data. Turn on **Hide names** before you show the page at a meeting, or ask the members it names first.

While names are hidden, the people filter only shows how many are selected, and **Saved views** does not show the name of the open view on its button. Names you gave your views are visible once you open the menu.

## Exporting

**CSV export** at the top of the page opens the [CSV Export](resources/csv-export.md) with the same time range. You need the permission **Export Resource Reports**.

## On the dashboard

Two widgets show the hours of today and this year, from the medium size on also the sessions. At the large size they also list the most used resources. Add them on the dashboard under **Resources**.

- **My usage**: your own figures, for every member.
- **Total usage**: the figures of all members without names, only with the permission **Export Resource Reports**.

## What the figures mean

- Finished sessions that **start** in the range count, with their full length. Running sessions are missing.
- A session that was [split between projects](resources/usage-tracking.md#split-from-now) counts once.
- Door openings do not count.
- **Newly active** counts members whose first session ever started in the range, whatever the session length filter says. With resources or a group chosen, it is their first session on those.
- Deleted accounts stay in the totals, but not in the rankings.
- A session nobody ended can be very long and lead the ranking. Leave such sessions out under **Session length**, for example with **Only up to 48 hours**.

## See also

- [CSV Export](resources/csv-export.md)
- [Usage Tracking](resources/usage-tracking.md)
