# Installing Plugins

<!-- llms-description: How to upload, enable, disable and remove plugins in the web interface, with troubleshooting. -->

Plugins are installed by uploading them through the Attraccess web interface. This page explains how to upload, enable and manage plugins.

## Prerequisites

- You must have **administrator access** to manage plugins
- The plugin system must not be disabled (see [Environment Variables](installation/environment-variables.md))

## Marketplace dependencies

Open **Settings → Plugins → Install plugin → Browse marketplace** and select a plugin. Its details and install confirmation show required plugins, including transitive dependencies, resolved versions, permissions, and whether each plugin will be installed or reused. Confirm once to install the complete tree. Dependency conflicts or cycles prevent installation and explain which packages need attention.

Updates and downgrades cannot break the dependency graph. If a required plugin is removed, the confirmation lists its dependants: cancel to keep it, or explicitly approve removing those plugins together. Automatically installed dependencies remain normal plugins. Removing a provider does not automatically remove its dependencies. Removal keeps plugin data and secrets unless you choose to delete the data (see [Removing a Plugin](#removing-a-plugin)).

If a dependency fails to load, its dependants stay inactive. Open the failure details in **Settings → Plugins**, repair or retry the failed dependency, then restart.

## Restart to apply changes

Installing, updating, downgrading, uploading or removing a plugin saves the change to disk, but Attraccess keeps
running. The change takes effect after the next restart, so you can install or update several plugins first and
restart once.

While changes are pending, plugin administrators (users with the `system.plugins.manage` permission) see a
**Restart required** banner at the top of every page. It cannot be dismissed. Choose **Restart now** in the banner and
confirm: Attraccess is unavailable for a moment, open sessions and reader connections reconnect on their own, and the
page reloads when the server is back. The banner then disappears and the changed plugins are active.

- Until the restart, an installed or updated plugin is on disk but not loaded. An updated plugin keeps running in its
  old version, and its pages stay on that version too.
- A removed plugin keeps running in the background until the restart, but it is no longer listed and can no longer
  add readers or use Bluetooth. Removing a plugin reloads the page once, because its pages are gone.
- Two actions still restart Attraccess at once: **Retry and restart** on a plugin that failed to load, and a license key change
  that changes which plugins may load (see [License missing](#license-missing)). Such a restart also applies pending
  changes.
- Attraccess also restarts by itself when [a plugin fails during startup](#a-plugin-that-fails-during-startup).
- [Automatic updates](#automatic-updates), if a plugin manager turned them on, restart Attraccess themselves inside
  their update window. That restart also applies pending changes.
- With several API instances, each instance tracks its own pending changes, and **Restart now** restarts the instance
  that answers the request.

## A plugin that fails during startup

If a plugin's code throws while Attraccess starts, for example because a file or an MQTT server it needs is missing,
only that plugin is disabled:

1. This start fails, and the server log names the plugin and the error.
2. Attraccess restarts by itself without the plugin. All other plugins start as usual, except those that require it. (In
   Docker the container exits; it starts again only if it has a restart policy such as `unless-stopped`.)
3. **Settings → Plugins** shows the plugin with the status **Failed to load**. Select the status to read the reason, for
   example "Disabled because it failed during startup (onModuleInit in ExampleService): …". Plugins that require it stay
   inactive. The reason is shown to plugin managers only.
4. Fix the cause, select the status again and choose **Retry and restart**. Attraccess enables the plugin and restarts.
   If it still fails, it is disabled again in the same way, with one more automatic restart.

A plugin that fails while it is being loaded or while its database tables are migrated is disabled in the same start,
without a restart. In both cases, if the audit log records administration events, it shows **Plugin startup failed**
(by **System or anonymous**) once a start has completed, with the plugin's name, version and, where known, the phase of
the startup. The audit log does not contain the error message: it appears only in **Settings → Plugins** and the server
log.

Sometimes a start stops and Attraccess cannot tell which plugin is responsible. The cause may not be a plugin at all,
for example if the process ran out of memory or the machine lost power. Attraccess then disables nothing at first and does not restart by itself: your
restart policy or service manager has to start it. At that next start, it disables every plugin that was active, with
the reason "Plugin was disabled after an incomplete startup with no attributable stack frame." Fix the cause, then use
**Retry and restart** to enable the plugins again, one by one.

## Release channels

Official plugins are published to npm under these dist-tags:

| Tag      | Moved by               | Contents                                                                                                                                    |
| -------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `latest` | Attraccess releases    | The plugin version published with an Attraccess release. **A release host's marketplace shows and installs this version.**                  |
| `next`   | Nightly builds of main | Builds from green, hardware-gated main builds, versioned like `0.2.0-nightly.1180.1` (the plugin version, then `-nightly.<run>.<attempt>`). |
| `alpha`  | Nobody (legacy)        | Frozen builds from before release channels existed.                                                                                         |

### Which channel a host uses

Every Attraccess host has a plugin channel, set by the `ATTRACCESS_PLUGIN_CHANNEL` environment variable (see [Environment Variables](installation/environment-variables.md#plugins)):

- **Release images** use `latest`. The marketplace shows and installs the `latest` version.
- **Nightly images** (`nightly-<sha>`, `nightly-latest`) use `next`. Their marketplace shows, and an install without a chosen version installs, the higher of the `next` and `latest` versions of a plugin that the host can run. A plugin without a `next` build, or whose `next` build needs a newer host, stays on `latest`. `next` points to the newest nightly build of a plugin, which can be newer than your image.

A version you choose explicitly (**Manage version** or the API) wins. The exception is `next` on a nightly host: it follows the rule above and gives the higher of `next` and `latest`.

### Nightly hosts and `next`

A plugin installed on a nightly host from the marketplace, or through the API without a version, records `next` as its requested version. The host then offers newer `next` builds (or `latest`, if that is higher) as updates: from one nightly to the next, and from a nightly to the release. **It installs none of them on its own** until a plugin manager turns [automatic updates](#automatic-updates) on. Plugins that request `latest` are offered releases only, and a release host never offers a nightly build through `next`, unless `prerelease` was set to `true` through the [API](#api).

### The Manage version dialog

The **Manage version** dialog shows the current version, the available versions (versions that cannot be installed
say why; older ones of those are folded away behind **Show … older incompatible versions**), the changes and approvals of the version you select, and the package's **Update settings**. Saving the
update settings only changes which versions update checks offer and [automatic updates](#automatic-updates) may
install; it installs nothing right away. **Update to …** or
**Downgrade to …** installs the selected version, which takes effect after a [restart](#restart-to-apply-changes).

### Switching a plugin to `next`

A plugin that was installed as `latest` stays on `latest`, also on a nightly host. To switch it, open **Settings → Plugins**, open the installed plugin's actions menu (**⋯**), choose **Manage version**, enter `next` (or a specific nightly version) as **Requested version or channel** under **Update settings** and click **Save update settings**. Then select the version under **Available versions**, click **Update to …** and [restart](#restart-to-apply-changes). **Update to …** alone does not save what you typed. You can also remove the plugin and install it again from the marketplace; its data is kept.

Once a plugin has had a release, the marketplace of a release host offers only released versions. npm sets `latest` automatically on a package's first publish, so a plugin first published by a nightly has a nightly `latest` until its first release. The release treats a nightly `latest` as never released and publishes the plugin.

## Automatic updates

Attraccess can install updates of plugins installed from npm on its own and restart to activate them. This is **off by default on every host**, release and nightly: until a plugin manager turns it on, Attraccess installs no update and restarts for none. Plugins uploaded as a ZIP file are not updated.

**Looking for updates is on by default** and installs nothing. About once an hour, and again when an update window opens, the host asks each plugin's registry for newer versions. **Settings → Plugins** announces the updates that the **Largest update step** and the safeguards below allow; newer versions outside them are listed only under **Manage version**. The **Automatic updates** panel always shows the **Largest update step**, also while automatic updates are off, because it limits what is announced as well as what is installed. Whether an update needs additional plugins is only checked when it is installed, so such an update is announced too. **Check all now** on that page checks at once.

### Turning automatic updates on

You need the permission to manage plugins (`system.plugins.manage`).

1. Open **Settings → Plugins**. The **Automatic updates** panel is at the top.
2. Switch on **Install updates automatically**.
3. Choose the **Largest update step**:
   - **Patch only**
   - **Patch and minor** (the preselected step; minor releases of `0.x` versions count as minor)
   - **Follow package policy**: updates within each plugin's requested version, range or channel
4. Choose at least one **weekday**, the **start time**, the **duration** (1 minute to 24 hours); the window is read in the server's time zone, which the panel names.
5. Check the **next update window** shown below the fields, click **Turn on automatic updates** and confirm.

To turn them off again, switch **Install updates automatically** off and save. With **Check for plugin updates** off, nothing is looked up and nothing is installed.

### The update window

- Attraccess **installs updates and restarts only inside the window**, on the chosen weekdays. After installing the updates that are due, it restarts once, without waiting for the [Restart required](#restart-to-apply-changes) banner; that restart also applies changes made by hand that still wait for one. The restart interrupts use for a short time, so choose a time when that is acceptable.
- A window belongs to the weekday on which it starts and may run past midnight: a Monday window starting at 23:00 for two hours ends on Tuesday at 01:00.
- The start is a clock time in the server's time zone (`TZ`; without it the system time zone, UTC in the Docker image), so daylight saving changes do not move it. A start time that the clock skips on that night moves forward by the skipped hour; one that occurs twice opens the window the first time. The duration is elapsed time, so on the day the clocks go back, a 24-hour (1440-minute) window that starts at the same local time every day leaves one hour uncovered, and on the day they go forward, consecutive windows overlap by an hour.
- Attraccess does not start an installation in the last two minutes of a window (in windows shorter than four minutes: in their second half). If an installation is still running when the window closes, or automatic updates are switched off in the meantime, Attraccess does not restart then. The **Restart required** banner stays until you choose **Restart now**, Attraccess restarts for another reason, or an update window opens while automatic updates are on.

### What is installed

- The newest version the update step allows. On a nightly host, plugins that request `next` also move to newer nightly builds with **Patch and minor** and **Follow package policy** (with **Patch only** they do not move to newer nightly builds, only to patch releases).
- **Never installed automatically:** a new major version, a version that asks for more permissions, a deprecated version, a version that is not compatible with the host, an update that would also need other plugins installed or changed, a version published by a different npm user than the installed one (the npm user the registry recorded for each version, not a name the package gives itself; a registry that records none, such as some private registries, cannot be checked this way), any update while the registry no longer lists the installed version, and any version from a registry on another machine that does not use HTTPS. Versions refused for these last two reasons are still announced as updates while automatic updates are off; while they are on, they are not announced and appear only under **Manage version**, where you can install them by hand. Prereleases are not installed either, except for the `next` channel builds of plugins that request `next` on a nightly host, or if `prerelease` was set to `true` through the [API](#api). Install those yourself with **Manage version**.
- **Failures:** if an update cannot be installed, the installed version stays, the server log names the reason and Attraccess tries that version again after 24 hours at the earliest. A newer version is tried without this pause. If a new version is installed but fails to load or to [start](#a-plugin-that-fails-during-startup) after the restart, it is disabled, and Attraccess starts without it (after one more restart if it failed during startup). Attraccess does not go back to the previous version: **Settings → Plugins** shows the error, and you can choose another version with **Manage version**. A later update is still installed automatically. That includes the broken version if you go back to an earlier one, so first set **Plugin automatic update policy** to **Off** under **Manage version**.
- **Audit log:** changes to these settings are recorded with the user who made them. Each automatic installation, successful or not, and its activation after the restart are recorded without a user (shown as **System or anonymous**).

### Settings for a single plugin

Under **⋯ → Manage version → Update settings**, **Plugin automatic update policy** replaces the global update step for that plugin: **Off**, **Patch only**, **Patch and minor** or **Follow package policy**; **Inherit global policy** uses the global one. The global switch comes first: **while automatic updates are off, no plugin setting installs anything**. The weekdays and the window always apply.

> [!WARNING]
> A requested version does not hold a plugin at that version under **Patch only** or **Patch and minor**: if you install an older version, the next update window can update it again. To keep a plugin at its current version, set its automatic update policy to **Off**. The requested version or range limits automatic updates only with **Follow package policy**.

### After upgrading Attraccess

An update policy saved through the API by an earlier version does not count as turned on: after the upgrade, automatic updates are **off**. Whether the host looks for updates is kept, and the old daily window is kept as a schedule on every weekday, in the server's time zone (`TZ`). A policy saved with the old mode `off` comes back as **Patch and minor** with automatic updates off, so **Settings → Plugins** starts announcing updates again; to stop that, turn **Check for plugin updates** off. Per-plugin update policies other than **Inherit global policy** and **Off** are reset to **Inherit global policy**. The server log says so once. A plugin manager turns automatic updates on in the panel.

### API

The panel uses `GET` and `POST /api/plugins/update-policy` (permission `system.plugins.manage`). `POST` changes the fields it contains:

```json
{
  "checksEnabled": true,
  "automaticUpdates": true,
  "mode": "minor",
  "schedule": { "weekdays": [1, 2, 3, 4, 5], "startMinute": 120, "durationMinutes": 120 },
  "prerelease": false
}
```

Weekdays are numbered from 1 (Monday) to 7 (Sunday), and `startMinute` is the minute of the day (120 is 02:00). The window always runs in the server's time zone (`TZ`); a `timeZone` sent in `schedule` is accepted and ignored (an update policy that saved one before keeps working). The response names that zone in the read-only field `serverTimeZone`. Invalid values, unknown fields (including the former `maintenanceWindow`) and switching on without a weekday are answered with `400`.

## Uploading a Plugin

1. Open **Settings** in the sidebar and select the **Plugins** section
2. Click the **Upload Plugin** button
3. Select the plugin file from your computer
4. The plugin is uploaded and appears in the plugin list. It becomes active after a
   [restart](#restart-to-apply-changes).

<!-- TODO: Screenshot of upload plugin dialog -->

> [!NOTE]
> After uploading, the plugin may need to be enabled before it becomes active. See the next section.

## Enabling and Disabling Plugins

Plugins can be toggled on or off without removing them:

1. Open **Settings** in the sidebar and select the **Plugins** section
2. Find the plugin in the list
3. Toggle the **Enable/Disable** switch
4. The plugin becomes active or inactive immediately

<!-- TODO: Screenshot of plugin enable/disable toggle -->

> [!WARNING]
> Disabling a plugin removes its pages from the frontend and its API endpoints from the backend. Users will no longer be able to access features provided by the plugin until it is re-enabled.

## License missing

Some plugins need a paid license module: the **WAGO** plugin needs the `wago` module and the **Reservations** plugin
needs the `reservations` module. The free community license for private users and non-profits (the key for non-profit
use) includes neither module.

If the license does not cover a plugin, **Settings → Plugins** shows it with the status **License missing** and names
what it needs, for example "Requires license module: wago". The plugin is not loaded: it has no menu entries, pages,
flow nodes or background activity, and Attraccess shows no error message for it. A plugin that requires it as a
dependency does not load either and shows the usual dependency error.

When you add a license key under **Settings → General → License keys** that changes which plugins may load, Attraccess
restarts automatically and the plugin loads (or stops loading). Removing a key works the same way. If the change affects
no plugin, there is no restart. A key that is invalid, expired or cannot be verified is not added. There is also no
restart while keys are stored and none of them is valid, because Attraccess would refuse to start: add a valid key
or remove the invalid ones first. A license that expires while Attraccess runs takes
effect at the next start. If a valid license shows **License missing**, the license could not be checked at startup:
restart Attraccess.

## Removing a Plugin

1. Open **Settings** in the sidebar and select the **Plugins** section
2. Find the plugin in the list
3. Open the plugin's actions menu (**⋯**) and choose **Remove plugin**
4. Confirm the removal

Removing a plugin works the same whichever way it was installed (marketplace, npm, ZIP upload or the plugins folder):
its files and registrations are removed, and its code keeps running until the restart. Its **data is kept** by
default: its tables (and the secrets in them), its readers and its BLE endpoints. Installing the plugin again, by any
method, continues with the data.

To delete the data too, turn on **Also delete the plugin's data permanently** in the confirmation dialog. It is off by
default and has the same effect for every install type. When a removal takes dependent plugins with it, the switch
applies to each of them, and the dialog lists which of them have data and which data is protected, whether the switch is
on or off. If Attraccess has no record of the tables of one of them, the switch is disabled for all of them; the data of
the others can be deleted afterwards under [Data of removed plugins](#data-of-removed-plugins). A plugin without data
shows no switch. Some plugins declare their data **protected** (Matter does, because its fabric is in its tables): the
dialog then shows the plugin's reason, and **Remove** stays disabled until you type the plugin name. Permission grants,
audit entries and notification templates are not plugin data and stay in every case.

| What is removed                      | Files and registrations | Tables, readers, BLE endpoints                                                                               |
| ------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| Any plugin, switch off (the default) | Removed                 | **Kept.** Installing the plugin again, by any method, continues with them.                                   |
| Any plugin, switch on                | Removed                 | **Deleted permanently.** Protected data needs the plugin name typed first.                                   |
| A refused plugin (for example 1.x)   | Removed, code never run | **Kept** by default, like any plugin. The switch is disabled only if Attraccess has no record of its tables. |

If deleting the data fails partly, the plugin is still removed, a notice says so, and what is left is listed under
[Data of removed plugins](#data-of-removed-plugins).

> [!WARNING]
> Deleting a plugin's data cannot be undone. Create a [backup](installation/backup-restore.md) first if you might need
> it again.

### Data of removed plugins

**Settings → Plugins** lists the data of plugins that are no longer installed below the installed plugins: each
plugin's tables, readers and BLE endpoints, and whether the data is protected. Attraccess keeps its own record of each
plugin's tables, so the list needs no plugin files. Choose **Delete data** in a row's actions menu (**⋯**) to delete
that data permanently; protected data needs the plugin name typed. Every delete is recorded in the audit log. Installing
a plugin again takes its data back and drops it from the list. The list is hidden while there is nothing in it. It
needs the `system.plugins.manage` permission.

### Switching how a plugin is installed

A plugin's identity follows its name, not how it was installed. Removing a plugin installed from npm and uploading the
same plugin as a ZIP (or the reverse) keeps its data, its secrets, its readers and its BLE endpoints usable. Values a
plugin encrypted before this behaviour existed stay readable.

## Upgrading to Attraccess 2.0

Attraccess 2.0 changed the plugin SDK: plugins have no database access any more and keep their own data in tables the
host manages (see [Plugin Storage](plugins/plugin-storage.md)). Plugins built for 1.x are not loaded: they stay in the
plugin list with an error that names the plugin, states the reason and links the
[migration guide](plugins/migrating-to-2.md). Typical reasons:

- the plugin targets the SDK 1.x (it declares no minimum host version of `2.0.0-0` or higher);
- it requests the removed `DATABASE_ACCESS` permission (2.0 plugins ask for `PLUGIN_STORAGE`);
- it still declares `persistence.backends` or a TypeORM migrations entry, or its bundle imports TypeORM or a database
  driver.

Every 1.x installation keeps its data in SQLite and moves it to PostgreSQL on the first start of 2.0. That move takes
only the core data: plugin data is not moved, so every plugin starts with empty storage and has to be set up again (see
[Plugin data is not moved](installation/updating.md#plugin-data-is-not-moved)). Install the 2.0 builds after the
upgrade, and delete the refused 1.x builds from the list. Deleting a refused plugin removes its files without running
its code.

## Troubleshooting

If a plugin does not work as expected:

- Check that the plugin is **enabled** in the plugin list
- Check that its status is not **License missing** (see [License missing](#license-missing))
- Verify that the `DISABLE_PLUGINS` environment variable is not set to `true`
- Check the server logs for error messages related to the plugin
- Contact the plugin developer for support

An install that fails with `Installation blocked: …` installs nothing: your Attraccess version does not accept the package, for example its [storage declaration](plugins/plugin-storage.md). Install a release of the plugin built for your Attraccess version, or ask its publisher for one.

## See Also

- [Plugins Overview](plugins/overview.md) -- What are plugins?
- [Developing Plugins](plugins/developing-plugins.md) -- Build your own plugins
- [Environment Variables](installation/environment-variables.md) -- Plugin-related settings
