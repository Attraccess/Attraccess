# Resource Groups

<!-- llms-description: How groups bundle similar resources, so that people, introductions and forms apply to all of them at once. -->

A group bundles resources that belong together, for example all 3D printers. You introduce a person once, and they may use every machine in the group.

```mermaid
flowchart LR
  accTitle: One introduction for a whole group
  A[Person] -->|one introduction| B[Group: 3D printers]
  B --> C[Printer 1]
  B --> D[Printer 2]
  B --> E[Printer you add later]
```

You need the **Update Resources** permission to manage groups.

## Creating a Group

1. Open any resource, then **Settings** → **Groups**.
2. Click **New group**.
3. Enter a **Name** and, if you like, a description.
4. If introductions for this group should run out, fill in the **Retraining Requirement**. It works as described under [Retraining](resources/introductions.md#retraining).
5. Click **Create Group**.

> [!NOTE]
> Decide on the retraining rule now. The page of the group does not offer it later.

## Adding a Resource to a Group

1. Open the resource, then **Settings** → **Groups**.
2. Click **Add** in the row of the group. **Remove** takes the resource out again.

A resource can be in several groups.

![The groups of a resource: a table with the buttons Add and Remove](../../_media/app/en/resources-groups.webp)

When you add or remove a resource, this changes at once:

- **Access:** people introduced only through the group gain or lose the right to use the resource.
- **Forms:** the [forms of the group](forms/overview.md#where-a-form-applies) start or stop applying to it.

## Managing a Group

Open the group with the gear on its box on the **Resources** page, or with **Open group** in the **⋮** menu of the table above.

![The page of a group with its name, visibility and people](../../_media/app/en/resources-group-page.webp)

- **Details:** name and description. Click **Save Changes**.
- **People & Permissions:** introduce people to the whole group or name introducers and maintainers for it. This works as on the [People tab of a resource](resources/introductions.md#granting-an-introduction).

### Hiding a Group

Turn on **Hide from users who are not part of this group** for groups that do not matter to everybody. The box of the group then disappears from their **Resources** page. Introduced people, introducers and maintainers of the group and people with **Update Resources** still see it.

> [!NOTE]
> This only tidies up the list. Who may see and use a machine is decided by [introductions](resources/introductions.md) and the [machine list visibility](settings/overview.md#machine-list-visibility).

### Deleting a Group

Click **Delete Group** on the page of the group and confirm.

> [!WARNING]
> You cannot undo this. The resources stay, but people who were introduced only through the group can no longer use them. Forms of the group are deleted; answers already given are kept.

## See Also

- [Introductions](resources/introductions.md)
- [Forms](forms/overview.md)
