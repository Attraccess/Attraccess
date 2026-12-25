# Status Wall

<!-- llms-description: The Status Wall plugin shows on a big screen which machines are ready, in use or under maintenance, live and without signing in. -->

> [!NOTE]
> Only available when the **Status Wall** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

A status wall is a page for a big screen, for example at the entrance. Everybody sees from across the room which machines are free. Nobody has to sign in.

![A status wall with a tile for each machine, framed in green, amber or red](../../../_media/app/en/status-wall-display.webp)

| Colour | Meaning                                   |
| ------ | ----------------------------------------- |
| Green  | **Ready**: nobody is using it             |
| Amber  | **In use**, with the time since the start |
| Red    | **Maintenance**, with the time since then |

The tiles always fill the screen, whether there are 4 machines or 60.

## Set up a wall

1. Open **Status walls** in the sidebar and select **New status wall**.
2. Enter a name.
3. Choose what it shows: **Show all resources**, or only some groups and resources.
4. Select **Create**. The link of the wall appears.
5. Open the link in the browser of the big screen.
6. Double-click the wall for full screen.

![The dialog for a new status wall with a name and the choice of resources](../../../_media/app/en/status-wall-create.webp)

You can set up several walls, for example one per hall. A wall with a group also shows machines you add to the group later.

You need the permission **Manage status walls**. Administrators and resource managers have it from the start.

## The link

> [!WARNING]
> Anybody who has the link can see the wall. It shows names, pictures and states of the machines, but never who uses them or why one is under maintenance.

You find the link again in the **⋮** menu of the wall under **Show link**. **New link** replaces it, and **Delete** removes the wall and its link. Open screens with the old link show "This link is no longer valid" after two to three minutes.

## Good to know

- **Live:** a change appears within about a second. New names and pictures take up to a minute.
- **No connection:** the wall keeps the last state and shows an icon at the top. It carries on by itself once the server is back.
- **Hidden machines:** you can only choose machines and groups you may see yourself. But a group shows all of its machines, also ones hidden from you, and **Show all resources** is only possible if your own list is complete (see [Machine List Visibility](settings/overview.md#machine-list-visibility)).
- **A wall can't be saved** if it contains something you may no longer see. Clear the selection and choose again, or ask somebody who may see everything.
