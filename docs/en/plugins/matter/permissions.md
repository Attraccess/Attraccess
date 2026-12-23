# Matter: Permissions

<!-- llms-description: Which permission lets people see, add, manage and switch Matter devices, which roles have them, and why Update Resources also opens doors. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Matter has its own permissions. You find them in the group **Matter & Thread** when you [edit a role](user-management/permissions.md) or create an API token.

> [!WARNING]
> **Update Resources** alone is enough to use every Matter device. Whoever has it sees all devices and their values, and can switch them and **unlock every door**, with a flow or on the page of the device. Give it only to people you would trust with the keys.

## The permissions

| Permission                      | Key                             | Allows                                                     |
| ------------------------------- | ------------------------------- | ---------------------------------------------------------- |
| **View Matter devices**         | `matter.devices.read`           | See the connection, batteries, details and history         |
| **Manage Matter devices**       | `matter.devices.manage`         | Set up Matter, change the connection, rename devices       |
| **Commission Matter devices**   | `matter.devices.commission`     | Add, share and remove devices                              |
| **Send direct Matter commands** | `matter.devices.command-direct` | Use the test controls on **Parts · Matter**                |
| **View Thread network**         | `thread.network.read`           | See the **Thread Network** tab                             |
| **Manage Thread network**       | `thread.network.manage`         | Reserved for Thread, which Attraccess does not support yet |

**Administrator** and **Resource Manager** have all of them from the start. **System Administrator** has none. Add them to your own roles yourself.

## What goes together

| To let somebody …                    | give the role                                                                     |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| use devices in flows                 | **Update Resources**                                                              |
| add and remove devices               | **Update Resources** and **Commission Matter devices**                            |
| rename devices                       | **Update Resources** and **Manage Matter devices**                                |
| open **Settings → Matter**           | **Manage System Settings** and **View Matter devices**                            |
| change the connection to the sidecar | **Manage System Settings**, **View Matter devices** and **Manage Matter devices** |

**Manage Matter devices** means full control: it can connect Attraccess to a different sidecar. Give it only to people you would also let switch every device. For a new address or certificate, Attraccess asks for the token again.

## Confirmation for direct commands

Before the first test on a device page you have to unlock the controls. This ends when you leave the page. **Unlock** and **Unbolt (open door)** on a door lock ask every time. A flow never asks.

In the API, a command that switches on, unlocks or unbolts needs `confirm: true`. Without it the answer is `confirmation_required`.

## Who did what

The [audit log](settings/audit-log.md) shows who set up Matter, added, renamed, shared or removed a device or sent a direct command. Refused attempts are not in it. It never contains tokens, keys or setup codes.
