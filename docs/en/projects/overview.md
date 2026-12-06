# Projects

<!-- llms-description: Introduces projects that group usage sessions across resources under a common purpose and for collaborating teams. -->

Projects help you organize work across multiple resources. They let you group usage sessions under a common purpose and manage teams of people who collaborate on shared tasks.

## What is a Project?

A project in Attraccess is a way to:

- **Organize work** -- Group related usage sessions together (e.g. all laser cutting and 3D printing for a prototype)
- **Manage teams** -- Invite members and coordinate who works on what
- **Track usage** -- See all resource usage linked to a specific project

## Project Overview

The **Projects** page in the sidebar shows all projects you have access to in a table with their logo, name, description, owner and creation date. On narrower screens the description column is hidden, and on phones the owner column too. From here you can:

- **Search** projects by name. The search ignores upper and lower case and finds the text anywhere in the name.
- **Sort** by name or by creation date, ascending or descending, by clicking the column header. By default the table is sorted by name.
- **Page** through the list, 25 projects per page.
- Set **Archived projects** to **Show** to include archived projects. They are marked **Archived**.
- **Create** new projects.
- **Open** a project with its details and team members by clicking its row, or by moving to the row with the arrow keys and pressing Enter.

Search, sort, the archived filter and page are kept in the page address, so reloading the page or sharing the link shows the same view.

<!-- TODO: Screenshot of the projects overview page -->

> [!NOTE]
> You see all projects you are a member of. Administrators can see all projects in the system.

## Linking Usage to Projects

When starting a usage session on a resource, users can select a project to link the session to. This makes it easy to track which resources were used for which project. The owner of a running machine session can also change its project with **Change project**: for the **whole session** (the default), or by **splitting** it, so that the usage up to then stays with the previous project (see [Changing the project of a running session](resources/usage-tracking.md#changing-the-project-of-a-running-session)).

> [!TIP]
> Encourage your team members to always select a project when starting a session. This gives you a complete overview of resource usage per project.

## Usage Statistics

The project page shows the usage of the project in summary cards, a daily chart and a table of the most used resources. Durations are shown in hours:

- **Person hours**: the duration of all sessions of the project added up.
- **Machine hours**: the time in which at least one session of the project was running on a resource. Sessions of the project that overlap on a shared machine count once. Sessions of other projects on the same machine are not included.

On a machine that allows only one session at a time, both figures are equal. See [Machine hours and person hours](resources/usage-tracking.md#machine-hours-and-person-hours).

## See Also

- [Creating Projects](projects/creating-projects.md) -- How to create a new project
- [Team Management](projects/team-management.md) -- Inviting and managing team members
- [Usage Tracking](resources/usage-tracking.md) -- Viewing usage history
