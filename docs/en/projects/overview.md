# Projects

<!-- llms-description: Projects bundle sessions on different machines, so you see hours and costs of a piece of work, alone or as a team. -->

A project bundles your work on different machines. You see at a glance how many hours and how much money went into it, alone or together with others.

![A project page with sessions, person hours, machine hours, spending and two charts](../../_media/app/en/projects-details.webp)

```mermaid
flowchart LR
  accTitle: How sessions get into a project
  A[Create a project] --> B[Invite others, if you like]
  B --> C[Choose it when you start a machine]
  C --> D[See hours and costs]
```

## Your Projects

Open **Projects** in the sidebar. The list shows your own projects and those you were invited to. Click a row to open a project.

![The list of projects with search field and filter](../../_media/app/en/projects-list.webp)

- [Create a project](projects/creating-projects.md) with **Create Project**.
- [Archived](projects/creating-projects.md#archiving-a-project) projects appear when you set **Archived projects** to **Show**.

> [!NOTE]
> Only the owner and the invited members see a project. Administrators do not see projects of others either.

## Linking Usage to Projects

Choose the project under **Project** before you click **Start Using Resource**. Did you forget, or choose the wrong one? You can [change it while the session is running](resources/usage-tracking.md#changing-the-project-of-a-running-session) or later in the history.

The project does not pay for the session. It is still charged to the person who used the machine.

## Usage Statistics

| Figure            | Meaning                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| **Sessions**      | Finished sessions of the project                                                               |
| **Person hours**  | All sessions added up                                                                          |
| **Machine hours** | Time in which at least one session of the project was running. Overlapping sessions count once |
| **Spend**         | What the sessions cost                                                                         |

Below them you find a chart of hours and costs per day, the **Top resources** and the **Usage history** with all sessions of the members. The difference between the two kinds of hours is explained under [Machine hours and person hours](resources/usage-tracking.md#machine-hours-and-person-hours).

## See Also

- [Creating projects](projects/creating-projects.md)
- [Working as a team](projects/team-management.md)
