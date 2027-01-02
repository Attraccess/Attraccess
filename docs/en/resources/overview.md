# Resources

<!-- llms-description: What resources are (machines, tools, doors), how the Resources page works, who sees which machine and how a new machine gets ready for use. -->

A resource is anything whose access and use you manage: a machine, a tool, a shared workplace or a door. You decide who may use it, and Attraccess records who used it and when.

![The Resources page: one box per group with the machines in it, each with a picture and its status](../../_media/app/en/resources-overview.webp)

## From New Machine to First Use

```mermaid
flowchart LR
  accTitle: From a new machine to its first use
  A[Create it] --> B[Set it up] --> C[Introduce people] --> D[People use it]
```

1. [Create the resource](resources/creating-resources.md) and set how it behaves.
2. Add [documentation](resources/documentation.md), above all the safety notes.
3. Name [introducers](resources/introductions.md) who show others how to use it.
4. People start and end [sessions](resources/usage-tracking.md). You look after [maintenance](resources/maintenance.md).

## Machine or Door?

|                    | Machine                                              | Door                                                                    |
| ------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| **Good for**       | Printers, saws, lab devices, workbenches             | Entrances, rooms, gates                                                 |
| **What people do** | Start a session, work, end the session               | Tap **Unlock** or **Lock**, or just **Open**                            |
| **What you see**   | Who used it, for how long and for which project      | Who opened or locked it, and when                                       |
| **Extras**         | Time limits, several people at once, takeover, forms | [Unlatch and access only](resources/creating-resources.md#door-options) |

## The Resources Page

Open **Resources** in the sidebar. Resources without a group are listed under **Ungrouped**, all others in the box of their [group](resources/resource-groups.md).

| Status             | Meaning                                                                    |
| ------------------ | -------------------------------------------------------------------------- |
| **Available**      | Free to use                                                                |
| **In Use**         | Somebody is using it. **In use 1/3** means there is still room for others  |
| **Full**           | As many people as allowed are using it                                     |
| **In Maintenance** | Blocked until the [maintenance](resources/maintenance.md) is done          |
| **Out of Order**   | A connected device [reports a problem](flows/node-types.md#health-changed) |

- **Search** finds a resource by its name.
- The **filter** button inside the search field narrows the list. **I am already introduced / authorized** is on at first. People without any introduction see **Show all machines** instead of an empty list. Turn the filter off to see machines you still need an introduction for.
- The **scanner** button reads the [QR code](resources/qr-codes.md) on a machine and opens its page.
- If you have running sessions, a banner offers **Show mine** and **End all**. **End all** skips sessions that need a form at the end; end those on the page of the resource.

## Who Sees Which Machine

On a new installation, people see the machines they are introduced to and the machines that allow supervised use. People with **Update Resources** or **Manage Resource Access** see everything. You can change this in the settings:

- [Machine list visibility](settings/overview.md#machine-list-visibility): which machines people see
- [Resource activity visibility](settings/overview.md#resource-activity-visibility): who sees that a machine is in use, and by whom

You can also [hide a whole group](resources/resource-groups.md#hiding-a-group) from people who are not part of it.

## Permissions

A [role](user-management/permissions.md) such as **Resource Manager** gives people these rights:

| Permission                      | Allows                                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Create Resources**            | Create resources                                                                                     |
| **Update Resources**            | Change settings, documentation, groups and forms; use every resource                                 |
| **Delete Resources**            | Delete resources                                                                                     |
| **Manage Resource Access**      | Manage introductions, introducers and maintainers                                                    |
| **Manage Resource Maintenance** | Manage maintenance of every resource                                                                 |
| **Export Resource Reports**     | See everybody's [statistics](resources/statistics.md), use the [CSV export](resources/csv-export.md) |

## See Also

- [The page of a resource](resources/resource-details.md)
- [Reservations](plugins/reservations/overview.md): let people book machines in advance (paid add-on)
