# Roles and Permissions

<!-- llms-description: How roles give permissions, the built-in roles, giving roles to users, creating your own roles, the full permission list, plugin permissions and roles from single sign-on. -->

A **permission** allows one thing, for example "Update Resources". A **role** is a bundle of permissions. You give people roles, never single permissions.

```mermaid
flowchart LR
  accTitle: From user to permission
  U["User"] -->|has| R["Roles"]
  R -->|contain| P["Permissions"]
```

Someone with several roles may do everything that any of them allows. Changes take effect at once.

## Give a User a Role

![Roles of a user, with a switch for each role](../../_media/app/en/users-assign-roles.webp)

1. Open **Users** in the sidebar and select the person.
2. Click **Edit** next to **Roles** (on a narrow screen, the **Roles** tile) and switch the roles on or off. **What these roles allow** follows the switches before you save.
3. Click **Save**.

You need the permission **Manage User Roles**, and you can only give or take away roles whose permissions you all have yourself. Your own roles are read-only: another administrator has to change them.

## Roles That Come with Attraccess

You cannot change or delete these roles.

| Role                     | For whom                                                                      | Key for CSV import |
| ------------------------ | ----------------------------------------------------------------------------- | ------------------ |
| **User**                 | Everyone. Sees machines.                                                      | `user`             |
| **Resource Manager**     | Looks after machines: creates and edits them, gives access, plans maintenance | `resource-manager` |
| **User Manager**         | Looks after accounts and roles                                                | `user-manager`     |
| **Billing Manager**      | Looks after prices, credit and transactions, and exports reports              | `billing-manager`  |
| **System Administrator** | Looks after settings, single sign-on and plugins                              | `system-admin`     |
| **Administrator**        | May do everything, including everything plugins add                           | `administrator`    |

Even without further roles, everyone can manage their own account, use machines they are [introduced](resources/introductions.md) to and take part in projects. Which machines they see depends on the [visibility of the machine list](settings/overview.md#machine-list-visibility).

### The Administrator Role

You cannot give or take away **Administrator** on the page of a user. To make someone else an administrator, use one of these ways:

- [CSV import](user-management/creating-users.md#invite-many-people-from-a-csv-file) with `administrator` in the role column, for a new account
- a [role mapping](user-management/sso-overview.md#permission-mapping), for people who use single sign-on

## Create Your Own Role

The roles above are enough for most workshops. Create your own if somebody should do only one part of a job, for example look after maintenance but not change prices or flows.

You need the permission **Manage System Settings**.

![Dialog for a new role with name, description and permissions](../../_media/app/en/roles-create.webp)

1. Open **Settings** > **Roles**.
2. Click **Create role**.
3. Enter a name and choose the permissions. Permissions you do not have yourself are locked.
4. Click **Create**.

![List of roles with their permissions and users](../../_media/app/en/roles-list.webp)

The list shows how many people have each role. When you **delete a role** that is in use, you choose: **Remove assignments** takes it away from these people, **Reassign to another role** gives them a different one.

## All Permissions

The key is the technical name. You need it for the API and find it in the audit log.

### Resources

| Permission                      | Allows                                                                                                                                                                                       | Key                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| **Read Resources**              | See machines                                                                                                                                                                                 | `resources.read`               |
| **Create Resources**            | Add machines                                                                                                                                                                                 | `resources.create`             |
| **Update Resources**            | Edit machines and flows, add and use [devices](devices/overview.md#who-can-do-what)                                                                                                          | `resources.update`             |
| **Delete Resources**            | Delete machines, Companion PCs and iPads                                                                                                                                                     | `resources.delete`             |
| **Manage Resource Access**      | Manage [introductions](resources/introductions.md) for all machines                                                                                                                          | `resources.access.manage`      |
| **Manage Resource Maintenance** | Plan maintenance and handle problem reports                                                                                                                                                  | `resources.maintenance.manage` |
| **Export Resource Reports**     | See the [statistics](resources/statistics.md) of all members and use the [CSV export](resources/csv-export.md). Together with **Read Billing** also transactions, including email addresses. | `resources.reports.export`     |

### Users

| Permission                     | Allows                                                                                                                                                                                  | Key                       |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| **Read Users**                 | See the user list and the page of each user                                                                                                                                             | `users.read`              |
| **Create Users**               | Invite people                                                                                                                                                                           | `users.create`            |
| **Update Users**               | Edit, disable and unlock accounts. Password, email and unlocking only for people with [no more permissions than you](user-management/overview.md#users-with-more-permissions-than-you). | `users.update`            |
| **Delete Users**               | Delete accounts, with the same limit                                                                                                                                                    | `users.delete`            |
| **Manage User Roles**          | Give and take away roles                                                                                                                                                                | `users.roles.manage`      |
| **Manage API Tokens**          | Create and revoke your own API tokens                                                                                                                                                   | `users.api-tokens.manage` |
| **Manage User RFID Cards**     | Manage the cards of everyone                                                                                                                                                            | `users.rfid-cards.manage` |
| **Recover Two-Factor Sign-In** | [Help people](user-management/two-factor-auth.md#administrator-recovery) who lost their authenticator app                                                                               | `users.two-factor.reset`  |

### System and Billing

| Permission                 | Allows                                                                                                                                         | Key                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **Manage System Settings** | Change the settings, including roles, email and the two-factor requirement                                                                     | `system.settings.manage` |
| **Manage SSO**             | Set up [single sign-on](user-management/sso-overview.md)                                                                                       | `system.sso.manage`      |
| **Manage Plugins**         | Install and configure [plugins](plugins/overview.md)                                                                                           | `system.plugins.manage`  |
| **Read audit log**         | Read the [audit log](settings/audit-log.md), with [photos of people](settings/audit-log.md#use-of-the-pin-on-pcs-and-ipads) if iPads take them | `system.audit.read`      |
| **Read Billing**           | See prices, balances and transactions                                                                                                          | `billing.read`           |
| **Manage Billing**         | Change prices, balances and billing settings                                                                                                   | `billing.manage`         |

> [!NOTE]
> Everyone with a permission outside "Resources" counts as an administrator for the [two-factor requirement](user-management/two-factor-auth.md#who-must-use-2fa), including permissions of plugins.

## Plugin Permissions

Some plugins bring their own permissions. They appear as a separate group when you create a role.

| Plugin                                           | Permissions                                         | Given at first installation to                           |
| ------------------------------------------------ | --------------------------------------------------- | -------------------------------------------------------- |
| [3D Printers](plugins/printers/overview.md)      | **Manage 3D printers**                              | Resource Manager, System Administrator                   |
| [Matter & Thread](plugins/matter/permissions.md) | See, set up, add and directly switch Matter devices | Resource Manager                                         |
| [RabbitMQ](plugins/rabbitmq/overview.md)         | See the broker, manage the broker                   | System Administrator (both), Resource Manager (see only) |
| [Status Wall](plugins/status-wall/overview.md)   | **Manage status walls**                             | Resource Manager                                         |

**Administrator** always has all of them. Your own roles never get them by themselves: add them where you need them.

### When a Plugin Is Uninstalled or Fails to Load

Its permissions disappear from the lists and allow nothing. Attraccess remembers who had them. When the plugin is back, they work again.

## SSO-Managed Roles

Roles that come from [single sign-on](user-management/sso-overview.md#permission-mapping) are updated at every sign-in. On the page of the user they are locked and marked with the name of the provider. To take one away, change it in your sign-in service.

Roles you give by hand stay, also for these people.

When you [delete a sign-in service](user-management/sso-overview.md#delete-a-service) or [disconnect a person](user-management/sso-overview.md#disconnect-a-person) from it, you choose whether the roles it gave are removed or stay as manual roles. Roles left over from services deleted earlier become manual roles when you upgrade.

## See Also

- [User Management](user-management/overview.md)
- [Introductions](resources/introductions.md): who may use which machine
- [Single Sign-On](user-management/sso-overview.md)
