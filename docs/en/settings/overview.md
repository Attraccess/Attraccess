# System Settings

<!-- llms-description: Administrator overview of the Settings page: where each setting is, application settings, license keys, and who can see machines and their use. -->

Under **Settings** in the sidebar, administrators decide how Attraccess works for everyone. The page is a directory: pick a section, or type what you are looking for into **Find a setting…**.

![The settings page with its sections in the groups Instance, Access and Operations](../../_media/app/en/settings-directory.webp)

You see only the sections you may open. Most need the permission **Manage System Settings**. See [Permissions](user-management/permissions.md).

## Which section holds what

| Section                  | What you do there                                                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **General**              | Addresses, language, [upload size](#address-uploads-and-image-cache), [license keys](#license-keys), [who sees machines](#machine-list-visibility) and their use             |
| **Email**                | Connect a [mail server](setup/smtp-email.md) and edit the [email templates](setup/email-templates.md)                                                                        |
| **Messaging**            | [Message limits](#messaging-limits-and-push-keys) and the keys for push notifications                                                                                        |
| **About**                | Version, available update and key figures of this instance                                                                                                                   |
| **Security**             | Two-factor requirement, registration, password rules, [connections](settings/security.md#approved-websites), [network restriction](settings/security.md#network-restriction) |
| **Attractap security**   | [Security of the card readers](attractap/reader-security.md)                                                                                                                 |
| **Roles**                | [Roles and their permissions](user-management/permissions.md)                                                                                                                |
| **Single sign-on**       | [Sign-in with an account from elsewhere](user-management/sso-overview.md) (needs **Manage SSO**)                                                                             |
| **Monitoring**           | Key and switches for [technical monitoring](monitoring/setup.md)                                                                                                             |
| **RFID card enrollment** | How [cards are set up](attractap/rfid-cards.md)                                                                                                                              |
| **Audit log**            | [Who changed what, and when](settings/audit-log.md)                                                                                                                          |
| **Plugins**              | [Install and update plugins](plugins/installing-plugins.md) (needs **Manage Plugins**)                                                                                       |

Plugins can add sections of their own with the name of the plugin, for example **Matter**, **Shelly** or **WAGO**. There you find what concerns the whole plugin. Its devices are on the [device pages](devices/overview.md#the-device-page).

> [!TIP]
> A change waits until you press **Save** in the bar at the bottom of the page. A few things, such as license keys, apply at once.

## Application Settings

Open **Settings → General**.

![The General section with the addresses and the default language](../../_media/app/en/settings-general.webp)

| Setting                     | What it is for                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Application URL**         | The address people open Attraccess at. Links in emails are built from it.                                                                               |
| **Public Internet URL**     | Only needed if payment services such as SumUp reach Attraccess at a different address.                                                                  |
| **Default system language** | German or English for everyone without a language of their own. The language a person chose, or that of their browser, comes first. Readers use it too. |

> [!WARNING]
> **Changing the Application URL has consequences.** Passkeys have to be registered again, SSO providers need the new callback addresses, and licenses are bound to the address. Set up the new address first, then change it here.

### Address, uploads and image cache

| Setting                       | At the start | What it is for                                                                                                                                                                                                                    |
| ----------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Separate frontend address** | empty        | Only if the web pages run at another address than the Application URL. It is an [approved website](settings/security.md#approved-websites), and signing out with single sign-on and the consent page of AI assistants lead there. |
| **Maximum upload size (MB)**  | 10           | The largest image people can upload, at most 100 MB                                                                                                                                                                               |
| **Image cache (days)**        | 7            | How long browsers may keep uploaded images, up to 365 days                                                                                                                                                                        |

### Hide payments and billing

If using your machines costs nothing, switch on **Hide payments and billing**. The **Billing** menu entry, balances, prices, project spending and the cost email after a session then disappear for everyone, also on the readers. Readers follow at the next sign-in, pages that are already open after a reload.

> [!WARNING]
> Hiding does not turn billing off. Configured prices are still charged, and people without enough balance cannot start a session. Set the prices to 0 first.

Only what Attraccess needs before it can open its database, and a few technical options, are [environment variables](installation/environment-variables.md).

## License Keys

Under **General**, **License keys** shows every key, what it unlocks and how long it is valid. The [license server](installation/license-server.md) can bring keys by itself.

![License keys and the license server card](../../_media/app/en/settings-licenses.webp)

To add a key:

1. Open **Settings → General** and go to **License keys**.
2. Click **Add license key** and paste the key. If you [may use Attraccess for free](getting-started/overview.md#licensing), click **Use community / non-profit license** instead.
3. Attraccess checks the key. If it is invalid or expired, you see why, and nothing is saved.

Keep your own copy: a saved key is never shown again. The list shows only a short fingerprint of it.

| Badge       | Where the key comes from                           | Remove it                         |
| ----------- | -------------------------------------------------- | --------------------------------- |
| **Manual**  | You added it here. Up to 20 are possible.          | **Remove** in the menu of the row |
| **Managed** | From the license server. Does not count to the 20. | Disappears by itself              |

**Several keys add up:**

- You can use every module that one of the keys unlocks.
- For the number of users and resources, the most generous key counts. A limit of 0 means unlimited, and so does a limit that no key sets.
- An expired or invalid key is marked in the list and grants nothing. The others keep working.

> [!WARNING]
> If keys are stored but none of them is valid, Attraccess refuses to start.

If a change decides whether a plugin may run, Attraccess restarts by itself. See [License missing](plugins/installing-plugins.md#license-missing).

### License server

The **License server** card shows whether the connection works, when it was last used, and the last error. **Sync now** asks for new keys right away. The card also says whether a daily usage report is sent; [this page](installation/license-server.md) explains what is in it and how to switch it off. Attraccess keeps working while the server cannot be reached.

## Machine List Visibility

Under **General**, **Who can see the machine list** decides who learns which machines you have. If everyone sees them, new members discover what there is to learn. If not, strangers don't find out what is worth stealing. [Our advice](best-practices/security.md#who-sees-what)

```mermaid
flowchart TD
  accTitle: Who sees a machine
  open[Someone opens the machine list] --> manager{Manages machines?}
  manager -- Yes --> sees[Sees the machine]
  manager -- No --> mode{Who can see the machine list}
  mode -- Everyone with Read Resources --> sees
  mode -- Only people introduced --> intro{Introduced, or supervised use possible?}
  intro -- Yes --> sees
  intro -- No --> hidden[Does not see it]
```

| Option                                  | Who sees a machine                                                                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Everyone with Read Resources**        | Everyone with the permission **Read Resources** sees all machines.                                                                                                                                                              |
| **Only people introduced to a machine** | People see machines they are introduced to, introduce others to, maintain or are using right now, directly or through a group. Machines with [supervised use](resources/introductions.md#supervision-mode) stay visible to all. |

New installations start with **Only people introduced to a machine**. Anyone with **Update Resources** or **Manage Resource Access** always sees all machines. Nobody sees machines without signing in.

A hidden machine is missing in every list, in groups, on the dashboard and in messages. Whoever opens its address or scans its QR label sees "not found".

> [!NOTE]
>
> - A person whose introduction is blocked until retraining still sees the machine. If the introduction is revoked, it disappears.
> - A role that may create or delete resources also needs **Update Resources**. Otherwise its members cannot see the machine they just created.
> - Accounts without **Read Resources** always get the narrow view.
> - Kiosk accounts are normal accounts: introduce them, or give them **Update Resources**.

These places show machines whatever you choose here:

- **[Status walls](plugins/status-wall/overview.md):** everyone with the link sees what the wall was set up with.
- **[Reservations](plugins/reservations/using-reservations.md):** your own bookings on a machine that was hidden later stay visible to you.
- **Projects:** members see the machines that were used in the project.
- **Reports:** exports cover all machines.
- **Readers and notifications of plugins** are not narrowed.

> [!WARNING]
> Plugins from other sources follow this setting only if their developers [built it in](plugins/developing-plugins.md#machine-visibility). Check them before you rely on it.

## Resource Activity Visibility

Under **General**, **Who can see resource activity** decides who sees which machines are in use, and by whom. That helps people find a free machine or talk to each other, but it also shows when somebody is working.

| Option                                     | Who sees the activity                                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Everyone with Read Resources** (default) | Everyone with the permission **Read Resources**                                                                                                              |
| **Only people introduced to the resource** | People introduced to it (directly or through a group), its introducers and maintainers, and everyone with **Update Resources** or **Manage Resource Access** |

With the second option, all others still find the machine in the list, but don't see whether it is in use. The total of its [meters](flows/energy-metering.md) is hidden from them too, because a rising number would give it away. If the machine offers [supervised use](resources/introductions.md#supervision-mode), they see **Available** or **In Use**, without a name.

You always see your own session. The names of introducers and maintainers stay visible, so people know whom to ask. Email addresses are never shown.

## Messaging limits and push keys

**Settings → Messaging** keeps people from flooding others with [messages](end-user/messages.md): by default, a person can send 30 messages a minute and start 10 new conversations a minute.

> [!WARNING]
> **Regenerate keys** and **Use custom keys** on this page switch off push notifications for everyone. Each person then has to switch them on again on every device. You normally never need this.

## Version and updates

**Settings → About** shows your version and whether a newer one is available. How to install it: [Updating](installation/updating.md).

![The About section with version, update status and system overview](../../_media/app/en/settings-about.webp)

## See Also

- [Security](settings/security.md)
- [Audit log](settings/audit-log.md)
- [System alerts](settings/system-alerts.md)
- [Branding](setup/branding.md)
- [Environment Variables](installation/environment-variables.md): settings that are made on the server
