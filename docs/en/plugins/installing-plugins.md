# Installing Plugins

<!-- llms-description: How administrators install, update and remove plugins, turn on automatic updates and fix a plugin that does not load. -->

Administrators manage [plugins](plugins/overview.md) under **Settings → Plugins**: install, update and remove them. Every change takes effect after a restart of Attraccess, which you start from a banner.

```mermaid
flowchart LR
  accTitle: From the marketplace to a running plugin
  choose[Choose a plugin] --> confirm[Confirm source and permissions]
  confirm --> restart[Restart now]
  restart --> active[Plugin is active]
```

## Install from the marketplace

1. Open **Settings → Plugins**.
2. Select **Install plugin → Browse marketplace**.
3. Open a plugin with **Details** and select **Install**.
4. Check the source and the requested permissions, and tick **I acknowledge this source and its requested permissions.**
5. If the plugin needs other plugins, they are listed. Tick the box below the list to install them too.
6. Select **Install plugin**.
7. [Restart](#restart-to-apply-changes) when it suits you.

![The marketplace with official and community plugins](../../_media/app/en/plugins-marketplace.webp)

**Official** plugins are maintained or approved by Attraccess. **Community** plugins come from others: check who publishes them. A plugin from a ZIP file is shown as **Installed from file** in the list: Attraccess cannot check where it comes from.

If plugins contradict each other or need a different version of Attraccess, the dialog names the reason and installs nothing.

**A registry of your own:** the marketplace searches the public npm registry. With **Manage registries** you add another one, for example a private one, with its address and an access token. If you remove a registry later, plugins installed from it can no longer be updated, even if you add it again.

## Install from a file

1. Open **Settings → Plugins**.
2. Select **Install plugin → Upload ZIP file** and choose the file.
3. Select **Upload or update**. If a plugin of the same name is installed, the file replaces it.
4. [Restart](#restart-to-apply-changes).

Plugins from a file never update themselves: upload the newer file.

## Restart to apply changes

After every change, administrators see the banner **Restart required** at the top of every page. You can make several changes first and restart once.

1. Select **Restart now** in the banner and confirm.
2. Attraccess is unavailable for a moment. Browsers and readers reconnect on their own, and the page reloads.

Until then an updated plugin keeps running in its old version. A removed plugin is gone from the list, but still runs in the background.

With several Attraccess servers, **Restart now** restarts only the one that answers. Restart the others as well.

## Removing a plugin

1. Open **Settings → Plugins**.
2. Open the **⋮** menu of the plugin and choose **Remove plugin**.
3. Decide whether to delete its data too (see below) and confirm with **Remove**.
4. [Restart](#restart-to-apply-changes).

![The dialog that asks whether the data of the plugin should be deleted too](../../_media/app/en/plugins-remove.webp)

| Also delete the plugin's data permanently | What happens                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| Off (as preset)                           | The data stays. If you install the plugin again, from any source, it continues where it was. |
| On                                        | Its data and its readers are deleted for good.                                               |

> [!WARNING]
> Deleted plugin data cannot be restored. Make a [backup](installation/backup-restore.md) first if you might need it again.

- **Protected data:** for some plugins, such as Matter, you have to type the plugin name before the data is deleted.
- **Other plugins need it:** the dialog lists them. Cancel, or approve removing them together. The switch for the data then applies to all of them.
- **Delete the data later:** below the list, **Data of removed plugins** shows what is left of plugins you removed. Choose **Delete data** in the **⋮** menu.

Permissions you granted and entries in the audit log stay in any case.

## Update a plugin

If there are updates, a notice on **Settings → Plugins** says so. Attraccess looks for them about once an hour; **Check all now** looks at once.

1. Open the **⋮** menu of the plugin and choose **Manage version**.
2. Select a version under **Available versions**. A version you can't install says why.
3. Read what changes and tick the approvals, if there are any.
4. Select **Update to …** or **Downgrade to …**.
5. [Restart](#restart-to-apply-changes).

An older version may not understand the data of the newer one: make a [backup](installation/backup-restore.md) before a downgrade.

## Automatic updates

You get bug fixes without having to think of them: Attraccess can install plugin updates and restart on its own, only at the times you choose. In return, a restart happens while nobody is watching. [Our advice](best-practices/operation.md#updates)

This is off until you turn it on, and only works for plugins from the marketplace.

1. Open **Settings → Plugins**. The panel **Automatic updates** is at the top.
2. Switch on **Install updates automatically**.
3. Choose the **Largest update step**.
4. Choose the weekdays, the **Start time** and the **Duration (minutes)**. Attraccess restarts in this window, so choose a time when nobody works.
5. Select **Turn on automatic updates** and confirm.

![The panel with the update step, weekdays, start time and duration](../../_media/app/en/plugins-automatic-updates.webp)

| Largest update step       | What is installed                                                             |
| ------------------------- | ----------------------------------------------------------------------------- |
| **Patch only**            | Bug fixes (1.4.2 → 1.4.3)                                                     |
| **Patch and minor**       | Bug fixes and new features (1.4.2 → 1.5.0)                                    |
| **Follow package policy** | What the **Requested version or channel** of each plugin allows, nothing else |

The step also limits which updates are announced. Other versions are listed under **Manage version**.

**Never installed on their own** are versions that

- are a new major version (1.x → 2.0) or a preview,
- ask for more permissions or need further plugins,
- come from a different publisher than the installed one,
- are deprecated or don't fit your Attraccess version,
- come over a connection without encryption (HTTPS) from another computer.

You can install these yourself with **Manage version**.

**If an update fails**, the installed version stays and Attraccess tries again after a day. If the new version is installed but does not start, it is switched off and the list shows the error. Attraccess does not go back to the old version by itself: choose another one under **Manage version**.

**The window** follows the clock of the server; the panel names its time zone. It may run past midnight and belongs to the day on which it starts. If an installation is still running when it ends, Attraccess does not restart; the banner **Restart required** stays.

### Settings for a single plugin

1. Open the **⋮** menu of the plugin and choose **Manage version**.
2. Under **Update settings**, change **Plugin automatic update policy**: another step, or **Off**.
3. Select **Save update settings**.

While automatic updates are off for all plugins, this setting installs nothing.

> [!WARNING]
> To keep a plugin at an older version, set its policy to **Off**. Otherwise the next window updates it again.

## License missing

**Reservations** and **WAGO** each need a paid licence module. The free community licence includes neither.

If the module is missing, the plugin shows the status **License missing** and what it needs, for example "Requires license module: wago". It is installed but does nothing: no menu entries, no pages, no flow steps.

To use one of them, please contact us: [contact@attraccess.com](mailto:contact@attraccess.com). Once your licence includes the module, Attraccess restarts by itself and loads the plugin.

- If a licence expires, the plugin runs until the next start.
- If the status stays although the licence is valid, it could not be checked at the start: restart Attraccess.

## If a plugin does not work

Look at the **Status** in **Settings → Plugins**:

| Status              | Meaning                                                        | What to do                                                                     |
| ------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Loaded**          | It runs.                                                       | If something is wrong anyway, look at the server log.                          |
| **Failed to load**  | It reported an error and was switched off.                     | See [below](#a-plugin-that-fails-during-startup).                              |
| **License missing** | The licence does not include it.                               | See [License missing](#license-missing).                                       |
| **Switched off**    | Its license module is switched off.                            | Switch the module on under [Settings → License](settings/overview.md#modules). |
| **Refused**         | It is damaged, or built for a different Attraccess version.    | Install a working, matching version, or remove it.                             |
| **Frontend only**   | It only adds pages, so there is nothing to load on the server. | Nothing.                                                                       |

- **All plugins are off:** the page says that plugins are disabled. Remove `DISABLE_PLUGINS=true` from the [environment variables](installation/environment-variables.md#plugins) and restart.
- **"Installation blocked: …":** nothing was installed, because the plugin does not fit your Attraccess version. Choose another version.

### A plugin that fails during startup

A broken plugin does not keep Attraccess from starting. Attraccess switches it off, restarts once if needed, and everything else works, except plugins that need it.

```mermaid
flowchart TD
  accTitle: What happens when a plugin fails during startup
  start[Attraccess starts] --> fails[A plugin fails]
  fails --> off[Attraccess restarts without it]
  off --> status[Status: Failed to load]
  status --> fix[You fix the cause]
  fix --> retry[Retry and restart]
  retry --> start
```

1. Select the status **Failed to load** and read the reason.
2. Fix the cause, for example a server that can't be reached.
3. Select **Retry and restart**. Attraccess restarts at once.

> [!NOTE]
> With Docker, the container needs a restart policy such as `unless-stopped`, or it stays off after the failed start.

If a start breaks off and it is unclear why, for example after a power cut or when memory ran out, Attraccess switches off **all** plugins at the next start. Select **Retry and restart** for each of them, one after the other.

## Release channels

You only need this if you run nightly builds of Attraccess.

| Channel  | Contents                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------- |
| `latest` | Released plugin versions. Used by released versions of Attraccess.                                       |
| `next`   | Builds from main, versioned like `0.2.0-nightly.1180.1`. Used by nightly images, if newer than `latest`. |
| `alpha`  | Old builds that no longer change.                                                                        |

`ATTRACCESS_PLUGIN_CHANNEL` sets the channel (see [Environment Variables](installation/environment-variables.md#plugins)).

A plugin installed as `latest` stays there, also on a nightly server. To switch it:

1. Open the **⋮** menu of the plugin and choose **Manage version**.
2. Enter `next` as **Requested version or channel** and select **Save update settings**.
3. Select the version under **Available versions**, then **Update to …**.
4. [Restart](#restart-to-apply-changes).

On a nightly server, automatic updates follow `next` too, except with **Patch only**.

## Upgrading to Attraccess 2.0

- **Plugins for 1.x** no longer load. They stay in the list with the status **Refused** and the reason.
- **The data of plugins** is not moved: every plugin starts empty and has to be set up again (see [Plugin data is not moved](installation/updating.md#plugin-data-is-not-moved)).

1. Upgrade Attraccess.
2. Remove the refused plugins.
3. Install the current versions from the marketplace.

If you develop a plugin yourself, read [Migrating Plugins to SDK 2.0](plugins/migrating-to-2.md).
