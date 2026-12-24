# Running Attraccess Reliably

<!-- llms-description: Our advice for everyday operation: a plan for outages, backups, updates, roles, people who leave, and what to check every month and every year. -->

People get used to Attraccess quickly, and then a whole workshop depends on it. A few habits keep a small fault from closing it.

## Have a plan for an outage

If the server or the network fails, nobody can start a machine or open a door through Attraccess. Sessions that are already running go on.

- **Doors:** keep a normal key, and make sure two people know where it is.
- **Machines:** decide who may bridge a machine by hand, and write down how. Not everybody should know.
- **Who to call:** put a note with a name and a phone number next to the door.

## Backups

- Let the [backup](installation/backup-restore.md) run by itself every night, and copy it to another building or a cloud storage.
- Save the storage folder with it. It holds the [main secret](settings/security.md#main-secret): without it, all cards, readers and passwords of devices in the backup are lost.
- **Restore it once** on a spare computer. A backup nobody has tried is only a hope.

## Updates

| Advice                                                             | Because                                                                       |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Update every few weeks, not once a year                            | Small steps go wrong less often, and security fixes arrive in time            |
| Read the [notes](installation/updating.md) and make a backup first | There is no way back without a backup                                         |
| Choose a quiet time                                                | Attraccess is away for a moment, and readers may restart to update themselves |
| Then start and stop **one** machine and open **one** door          | You notice a problem before your members do                                   |

[Automatic updates of plugins](plugins/installing-plugins.md#automatic-updates) are a good idea with **Patch only**: you get bug fixes without surprises. The downside is a restart you don't see, so choose a night nobody works.

## People and rights

- Give everybody the [role](user-management/permissions.md#roles-that-come-with-attraccess) with the **fewest** rights that is enough. Whoever looks after machines is a **Resource Manager**, not an administrator.
- **Update Resources** is more powerful than it sounds: whoever has it can switch every device and open every door that Attraccess controls.
- No shared accounts. Otherwise nobody knows later who it was, and you can't take the access away from one person.
- Somebody leaves: [disable the account](user-management/overview.md#disabling-users). With single sign-on, too: the person can no longer sign in, but **their card still works** until you disable the account in Attraccess.

## Do you need monitoring?

Usually not. Attraccess tells you by itself with [system alerts](settings/system-alerts.md) when emails or MQTT fail. [Prometheus and Grafana](monitoring/overview.md) are worth it if you run many readers or already have an IT team that uses them. Otherwise you have two more programs to look after.

## What to check, and when

| When              | What                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| **Every month**   | Did the last backup work? Is there an update? Are all [readers](attractap/overview.md) online?                  |
| **Every quarter** | Who has admin rights, and do they still need them? Which accounts belong to people who have left?               |
| **Every year**    | Try to restore a backup. Go through the plan for an outage. Which settings and forms does nobody need any more? |

## See also

- [How Much Security Do You Need?](best-practices/security.md)
- [Audit log](settings/audit-log.md): who changed what
