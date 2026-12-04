# SCADA feed (Sparkplug B)

<!-- llms-description: How to publish the live state of all resources as a Sparkplug B edge node and set up RabbitMQ and WAGO VC Hub for it, with the metric reference. -->

Attraccess can publish the live state of all resources as a **Sparkplug B edge node**. Sparkplug B is an open industrial standard (Eclipse Foundation) on top of MQTT that SCADA systems such as WAGO VC Hub or Ignition read natively. You do not need to build flows for it.

The feed is **read-only**. Attraccess handles one command, `Node Control/Rebirth`. Device commands (DCMD) are logged and ignored.

> The feed needs the license module `scada`. The non-profit license includes it.

## Setup

1. [Add the MQTT server](devices/mqtt/server-setup.md) that your SCADA system uses.
2. Open **Devices → MQTT Servers**, edit the server and find the section **SCADA feed (Sparkplug B)**. Everyone who can edit resources (`resources.update`) can change the feed, including its personal-data setting.
3. Set the fields and switch on **Publish the SCADA feed**, then click **Save SCADA feed**. The feed is saved separately from the server settings: **Update Server** does not save it.

| Field                            | Default               | Description                                                                                                                                                                                                                                                                                                    |
| -------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Group ID                         | `Attraccess`          | The Sparkplug group under which the SCADA system finds this instance. 1 to 64 characters without `+`, `/` or `#`, and not only spaces.                                                                                                                                                                         |
| Edge node ID                     | from the instance URL | Name of this Attraccess instance in the group. Same rules.                                                                                                                                                                                                                                                     |
| Primary host ID                  | empty                 | The host ID of your SCADA host application. When set, Attraccess publishes births only while that host reports online.                                                                                                                                                                                         |
| Data categories                  | all on                | Which data the feed contains, see [categories](#categories).                                                                                                                                                                                                                                                   |
| Personal data                    | Off                   | See [privacy](#privacy).                                                                                                                                                                                                                                                                                       |
| Send current values after births | On                    | After every NBIRTH and DBIRTH, sends the same values once more as NDATA and DDATA, for SCADA hosts such as [WAGO VC Hub](#wago-vc-hub-as-the-scada-host) that take no values from births. Switch it off for hosts that do read birth values (such as Ignition) to save about one message per device and birth. |

Every change restarts the edge node session: an NDEATH, then new birth messages. The status panel shows whether the node is connected or waiting for its primary host, the connection counter `bdSeq`, the last full publish (NBIRTH), the number of devices and of messages sent on this connection, and the last error. **Send rebirth now** sends all birth messages again; it is available while the feed is connected. With **Send current values after births** on, a new connection (also after every save) shows as connected only once its values are out, about 10 seconds after the births.

Every enabled feed on a broker needs its own identity. Attraccess refuses to enable a feed that would use the same group and edge node ID, or the same MQTT client ID (the server's client ID plus the edge node ID), as another enabled feed on the same host and port. For the same reason it refuses (409) an edit of an MQTT server's host, port or client ID that would do this: change the edge node ID in that server's SCADA feed section first, or keep the old host, port and client ID. It cannot check this for other installations or for a second address of the same broker. If two clients share a client ID, the broker keeps throwing one of them off: the feed then reconnects at growing intervals, and the status shows that the connection closed.

### Subscribing with VC Hub or Ignition

- Point the Sparkplug consumer (VC Hub, or Ignition with the MQTT Engine module) at the same broker, with credentials that may read `spBv1.0/#` and write `spBv1.0/<group>/NCMD/#`. A primary host also needs to publish `spBv1.0/STATE/<hostId>`.
- Attraccess uses metric **names**; it uses no aliases and no templates.
- A consumer that starts later gets the full state by writing `Node Control/Rebirth = true`, or when you click **Send rebirth now**. With **Send current values after births** on, that state also arrives as data messages. A consumer that is the primary host gets it automatically: enter its host ID as **Primary host ID**.
- For VC Hub, see [WAGO VC Hub as the SCADA host](#wago-vc-hub-as-the-scada-host). On RabbitMQ, switch on its [Sparkplug mode](#rabbitmq-as-the-broker) first.
- The broker account Attraccess uses needs to publish `spBv1.0/<group>/#` and subscribe to `spBv1.0/<group>/NCMD/<node>`, `spBv1.0/<group>/DCMD/<node>/+` and, with a primary host, `spBv1.0/STATE/<hostId>` and `STATE/<hostId>`.
- Use the broker's ACLs to restrict who may publish to `spBv1.0/<group>/NCMD/<node>` and to the STATE topics of your primary host. Anyone who may can request rebirths at will, or take the feed offline by reporting the primary host as offline.

## Topics and behaviour

| Topic                                    | Message                                                                                                  |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `spBv1.0/<group>/NBIRTH/<node>`          | Node birth: `seq` 0, `bdSeq` and all node metrics                                                        |
| `spBv1.0/<group>/NDEATH/<node>`          | Node death, set as MQTT Will (QoS 1, not retained)                                                       |
| `spBv1.0/<group>/NDATA/<node>`           | Changed node metrics; with values after births on, also all of them after a birth                        |
| `spBv1.0/<group>/DBIRTH/<node>/<device>` | Device birth with all its metrics and values                                                             |
| `spBv1.0/<group>/DDATA/<node>/<device>`  | Changed device metrics; with values after births on, also all of them after its birth                    |
| `spBv1.0/<group>/DDEATH/<node>/<device>` | Device removed                                                                                           |
| `spBv1.0/<group>/NCMD/<node>`            | Rebirth command (subscribed)                                                                             |
| `spBv1.0/STATE/<hostId>`                 | Primary host state (subscribed). The 2.2 topic `STATE/<hostId>` with `ONLINE`/`OFFLINE` is accepted too. |

- Behaviour follows Sparkplug B 3.0. Each feed has its own MQTT connection (client ID `<server client ID or attraccess>-spb-<edge node ID>`, clean session). `bdSeq` counts up with every connection and wraps after 255.
- Births and data use QoS 0, not retained. Every payload and metric has a UTC timestamp in milliseconds. `seq` counts from 0 to 255 and wraps.
- Apart from the values after births (next point), data is sent only when something changes. Changes within about 200 ms are combined.
- With **Send current values after births** on (the default), every birth is followed by the current values as data, from the same read: the order is NBIRTH (`seq` 0), every DBIRTH, one NDATA with every node metric except `bdSeq`, then one DDATA per device in the order of the DBIRTHs, each with all metrics of its DBIRTH. `seq` simply continues. On a new connection, the values follow the births after 10 seconds, because VC Hub drops data that comes too soon after the births of a node that was offline; after a rebirth they follow at once. A device born later (a new resource or reader, or a device whose metrics changed) gets its DDATA right after its DBIRTH. A change made during a birth or that wait follows as normal data after the values.
- A metric without a value (for example `Session/Id` while nothing runs) is sent with `is_null`. It is still part of the birth.
- A metric that is not in the current birth is never sent as data. When the metrics of a device change (a meter is added or removed, a plugin changes its metrics, a firmware version becomes known), the device gets a DDEATH and a new DBIRTH.
- A new resource, reader or plugin device gets a DBIRTH; a removed one a DDEATH.
- Disabling the feed, losing the license module or stopping the API sends an NDEATH before disconnecting. A license change takes effect within a minute.
- Every 60 seconds Attraccess re-reads the whole state. This covers changes that come with time, such as a planned maintenance starting.

### RabbitMQ as the broker

RabbitMQ's MQTT plugin maps the `.` and `/` of MQTT topics to AMQP routing keys and back. Without its Sparkplug mode, `spBv1.0/...` therefore arrives as `spBv1/0/...`, and Sparkplug hosts never see the feed. Switch the Sparkplug mode on in `rabbitmq.conf`, or in a file of its own in `/etc/rabbitmq/conf.d/`:

```ini
mqtt.sparkplug = true
```

Then restart RabbitMQ. The Docker Compose files that Attraccess ships (development services, Coolify, balena, WAGO CC100 simulator) already write this setting to `/etc/rabbitmq/conf.d/90-attraccess-sparkplug.conf` before RabbitMQ starts. If that file cannot be written (for example because you mount your own `/etc/rabbitmq`), RabbitMQ starts without Sparkplug mode, so check it as described below.

> [!WARNING]
> On a broker already in use, the setting changes the AMQP routing key of `spBv1.0/...` topics: it then starts with `spBv1___0.` (for example `spBv1___0.Attraccess.NBIRTH.Makerspace`). Check AMQP consumers bound to the old key and topic permissions written for it. The RabbitMQ plugin of Attraccess cannot provision topic permissions that contain a dot. If topic permissions restrict the feed's account, set them by hand against the new key, for example `^spBv1___0\.Attraccess\..*` for the feed's own topics. With a primary host, the account also needs to read `^spBv1___0\.STATE\..*` and `^STATE\..*`.

To check it, subscribe to all Sparkplug topics, for example with `mosquitto_sub` (or MQTT Explorer, or the Attraccess Message Explorer):

```bash
mosquitto_sub -h <broker> -u <user> -P <password> -t 'spBv1.0/#' -v
```

Click **Send rebirth now** in the feed's status panel. The topics must read `spBv1.0/<group>/NBIRTH/<node>`, not `spBv1/0/...`. On the broker itself, `rabbitmqctl eval 'application:get_env(rabbitmq_mqtt, sparkplug).'` prints `{ok,true}`.

### WAGO VC Hub as the SCADA host

WAGO VC Hub reads the feed with its **MQTT SparkplugB** driver. It can use its own built-in broker:

1. In VC Hub, open **Node → MQTT Broker**, switch on **Enable TCP** (**TCP Port** `1883`) and confirm the **Security Warning**. Then click **OK** at the bottom of the page to save. Plain TCP sends the credentials, and with personal data on also names or pseudonyms, unencrypted: use it only in a trusted network.
2. Open **Devices → Devices**, tab **MQTT SparkplugB**. Click **Add Group** (**Group Name**, for example `Attraccess`), then **Add Node** on the group row (**Node Name**, for example `Makerspace`). Both names must match the feed's **Group ID** and **Edge node ID**. A new node is disabled: set its **Enabled Status** to enabled. **View** on the node shows, in the section **Basic**, the edge credentials: the **Username** `<Group>.<Node>` (here `Attraccess.Makerspace`) and the **Password**.
3. In Attraccess, [add an MQTT server](devices/mqtt/server-setup.md) with the VC Hub computer as host, port `1883` and those credentials. In its SCADA feed section, enter the same **Group ID** and **Edge node ID** (the edge node ID is prefilled, so replace it), switch on **Publish the SCADA feed** and click **Save SCADA feed**.
4. In VC Hub, open **Tags → Asset**, click **Manage Tags** on an asset, then **+ → I/O Tag**. Set **Name** and **Data Type** first, because the picker only shows metrics of that type. Click the link icon next to **Data Source**, choose **MQTT SparkplugB → Attraccess → Makerspace** (and `resource-<id>` for a resource), tick the metric and confirm with **OK**. Expand the tag row to see its **Quality**.

VC Hub 5.2.0 takes only the metric definitions from birth messages, never their values. Keep **Send current values after births** on (the default), so tags get their values after every connect (about 10 seconds after the births) and after every rebirth, static ones such as `Info/Name`, `Info/Version` or `Stats/Resources` included. After you add or delete tags, VC Hub reloads them: they keep their last value but show `Bad_NotConnected`. Click **Send rebirth now** to fill them.

- VC Hub shows a metric without a value (such as `Session/Id` with no session running) as `0` with `Good` quality on an Integer tag.
- After a resource is deleted, VC Hub can keep its tags at their last value with `Good` quality until the next connect.

### Several API instances

With several API instances, **exactly one** publishes each feed. A PostgreSQL advisory lock picks it. If it stops or loses its database connection, another instance takes over with a new `bdSeq` and full birth messages. Changes made on other instances reach the publisher through Valkey (`VALKEY_URL`); the 60-second re-read repairs a lost message.

## Devices

| Device ID                   | Content                                             |
| --------------------------- | --------------------------------------------------- |
| `resource-<id>`             | One per resource                                    |
| `reader-<id>`               | One per Attractap reader (category _Device health_) |
| `reader-plugin-<id>`        | One per plugin reader (category _Device health_)    |
| `plugin-<pluginName>-<key>` | Devices that plugins own                            |

Device IDs are built from IDs, so a rename keeps the history in your SCADA system. Names are the metric `Info/Name`.

## Categories

Resource metrics are grouped by category. The metrics of a switched-off category are not in the birth messages. `Info/*` is always published. The categories are **Resource state**, **Usage sessions**, **Release decisions**, **Meters & consumption**, **Maintenance** and **Device health**. In addition, each plugin that contributes data has its own entry. It is on by default, unless the plugin marks some of its data as personal: then it stays off until you switch it on.

## Privacy

**Personal data is off by default.** While it is off, no user name, username, e-mail address, user ID or pseudonym is part of any core metric.

| Setting   | Value of the user metrics                                                                                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Off       | The user metrics are not published at all                                                                                                                                                                 |
| Pseudonym | The first 16 hex characters of HMAC-SHA256(user ID) with a random secret of the feed. Stable per feed. **Regenerate pseudonyms** creates a new secret, so old and new records can no longer be connected. |
| Name      | First and last name, or the username if neither is set                                                                                                                                                    |

Keep in mind:

- Pseudonyms are still personal data under the GDPR.
- The free texts `Health/Reason` and `Maintenance/Reason` are entered by administrators, flows or plugins. A maintenance request converted without a new reason copies the text its reporter wrote into `Maintenance/Reason`. These texts are not treated as personal data and are published whenever their category is on. Do not write names into them. The same applies to resource, meter, reader and project names.
- A plugin that marks some of its metrics as personal is off until you switch it on in the data categories. Even then, its personal metrics are only published while personal data is not _Off_. Attraccess tells plugins each feed's setting, and a plugin writes its personal values separately for each feed: with names for _Name_, and without them for _Pseudonym_, using the same pseudonyms as the user metrics. A feed only publishes what was written for it under its present setting; until then, and again after you change _Personal data_ (also back to an earlier value), switch the feed off and on, or regenerate pseudonyms, such a metric has no value. Each of these deletes the personal values plugins wrote for the feed, and so does deleting its MQTT server; the plugins write them again once Attraccess tells them about the change. Attraccess cannot check what a plugin writes, so this relies on the plugin being honest about what is personal and what is anonymous.
- A plugin with the permission `PUBLISH_SCADA_DATA` can ask for the pseudonym of any user in a _Pseudonym_ feed, so it can tell who is behind a code. Only grant this permission to plugins you trust.
- Without the license module `scada`, plugins see no feeds and get no pseudonyms, and their personal values are not stored. An uninstalled plugin whose code still runs until the next restart gets no feeds and no pseudonyms either.

## Release decisions

Every attempt to start or take over a session, from the web, the API, an Attractap reader, a plugin reader or a supervision request, is counted exactly once with its final outcome. An attempt on a resource the user cannot see, which is answered as if the resource did not exist (404), is not counted. Changing the project of a running session is not an attempt. Releasing a door (unlock, unlatch, open) counts too; locking does not. An attempt the user cancels at a question is neither granted nor denied. A supervision request that is rejected, or that nobody answers in time, counts as `not_permitted`. So does a request that the supervision rules refuse (supervision not supported, no eligible supervisor, or the wrong one). One that the requester cancels, or that the chosen reader cannot take (offline, busy, or another request of theirs is still waiting at a reader), is not counted. The counters survive restarts, are shared by all API instances, are never reset by the feed, and are deleted with the resource.

Reader taps that never ask for a start are not attempts, with one exception: an unknown card on a reader of the resource counts as `unknown_card`. A deactivated card that is already refused when the reader authenticates it is therefore not counted.

Attraccess does not judge whether a decision was correct. Compare the counters with your own ground truth in your SCADA or reporting system.

## Metric reference

The type is the Sparkplug data type.

### Edge node

| Metric                 | Type    | Meaning and unit                                                                                                                                |
| ---------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `bdSeq`                | Int64   | Birth/death sequence number of the connection, 0–255. Also in the NDEATH.                                                                       |
| `Node Control/Rebirth` | Boolean | Writable. Write `true` in an NCMD to get all birth messages again. The only command Attraccess handles.                                         |
| `Info/Version`         | String  | Attraccess version                                                                                                                              |
| `Info/SchemaVersion`   | Int32   | Version of this metric catalogue, currently 1                                                                                                   |
| `Info/InstanceUrl`     | String  | URL of the Attraccess instance, empty if not configured                                                                                         |
| `Stats/Resources`      | Int32   | Number of resources                                                                                                                             |
| `Stats/ResourcesInUse` | Int32   | Resources with at least one running session                                                                                                     |
| `Stats/ActiveSessions` | Int32   | Running usage sessions                                                                                                                          |
| `Stats/ReadersOnline`  | Int32   | Attractap readers that are connected                                                                                                            |
| `Release/GrantedCount` | UInt64  | Granted attempts over all resources. It drops when a resource is deleted, together with that resource's attempts. Category _Release decisions_. |
| `Release/DeniedCount`  | UInt64  | Denied attempts over all resources. It drops when a resource is deleted. Category _Release decisions_.                                          |

### Resource devices: always

| Metric      | Type   | Meaning and unit |
| ----------- | ------ | ---------------- |
| `Info/Name` | String | Resource name    |
| `Info/Id`   | Int64  | Resource ID      |

### Resource state

| Metric                | Type    | Meaning and unit                                                                                           |
| --------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| `State/Status`        | String  | `free`, `in_use`, `out_of_order` or `maintenance`. Precedence: maintenance > out_of_order > in_use > free. |
| `State/StatusCode`    | Int32   | The status as a number for alarming: 0 free, 1 in_use, 2 out_of_order, 3 maintenance                       |
| `State/InUse`         | Boolean | At least one session is running                                                                            |
| `State/OutOfOrder`    | Boolean | The resource health is unhealthy                                                                           |
| `State/InMaintenance` | Boolean | A maintenance is active                                                                                    |
| `State/Operating`     | Boolean | The machine is operating (operating intervals reported by flows)                                           |
| `Health/Reason`       | String  | Reasons of the unhealthy health entries, joined with `; `. Empty while healthy. Free text.                 |

### Usage sessions

| Metric                        | Type     | Meaning and unit                                                                                                                                                               |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Session/Active`              | Boolean  | A session is running                                                                                                                                                           |
| `Session/ActiveCount`         | Int32    | Running sessions (a resource can hold several)                                                                                                                                 |
| `Session/Id`                  | Int64    | Most recently started running session. Null without one.                                                                                                                       |
| `Session/StartedAt`           | DateTime | Its start (UTC). Compute the running duration from it.                                                                                                                         |
| `Session/ProjectId`           | Int64    | Its project, 0 for none                                                                                                                                                        |
| `Session/ProjectName`         | String   | Name of the project, empty for none                                                                                                                                            |
| `Session/Supervised`          | Boolean  | The session is supervised                                                                                                                                                      |
| `LastSession/Id`              | Int64    | Session that ended last. Null before the first one.                                                                                                                            |
| `LastSession/EndedAt`         | DateTime | Its end (UTC)                                                                                                                                                                  |
| `LastSession/DurationSeconds` | Int64    | Its duration in seconds                                                                                                                                                        |
| `LastSession/ProjectId`       | Int64    | Its project, 0 for none                                                                                                                                                        |
| `LastSession/ProjectName`     | String   | Name of that project                                                                                                                                                           |
| `LastSession/EndReason`       | String   | `user` (owner), `supervisor`, `admin` (someone else who may end it), `takeover`, `auto_end` (time limit reached) or `flow`. Empty for sessions that ended before this version. |

A session keeps its identity when its [project is changed](resources/usage-tracking.md#changing-the-project-of-a-running-session) while it runs, whether the whole session moves or it is split into a part per project. The feed sends only the new `Session/ProjectId` and `Session/ProjectName`: `Session/Id` and `Session/StartedAt` stay, the meters' `SessionConsumption` keeps counting, no session ends or starts, and no release decision is counted. When the session ends, the `LastSession/*` metrics describe all of it: the ID and duration from its first start, the consumption of all parts, and the project and end reason it ended with. After a split, Attraccess stores one usage record per part, so `Session/Id` is the ID of the first record.

#### Personal data

Published only while _Personal data_ is not _Off_ and _Usage sessions_ is on.

| Metric             | Type   | Meaning and unit                                                                                |
| ------------------ | ------ | ----------------------------------------------------------------------------------------------- |
| `Session/User`     | String | User of the running session                                                                     |
| `LastSession/User` | String | User of the last ended session                                                                  |
| `Release/LastUser` | String | User of the newest release decision; empty for an unknown card. Also needs _Release decisions_. |

### Release decisions

| Metric                                   | Type     | Meaning and unit                                                                                                                                                                                                                                         |
| ---------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Release/LastDecision`                   | String   | `granted` or `denied`, empty before the first attempt                                                                                                                                                                                                    |
| `Release/LastReason`                     | String   | Denial reason of the newest decision (see below), empty when granted                                                                                                                                                                                     |
| `Release/LastAt`                         | DateTime | Time of the newest decision                                                                                                                                                                                                                              |
| `Release/GrantedCount`                   | UInt64   | Granted attempts                                                                                                                                                                                                                                         |
| `Release/DeniedCount`                    | UInt64   | Denied attempts                                                                                                                                                                                                                                          |
| `Release/Denied/NoIntroductionCount`     | UInt64   | Denied as `no_introduction`: no introduction                                                                                                                                                                                                             |
| `Release/Denied/RetrainingRequiredCount` | UInt64   | Denied as `retraining_required`: introduced, but retraining blocks access                                                                                                                                                                                |
| `Release/Denied/MaintenanceCount`        | UInt64   | Denied as `maintenance`: the resource is in maintenance                                                                                                                                                                                                  |
| `Release/Denied/OutOfOrderCount`         | UInt64   | Denied as `out_of_order`: the resource reports itself unhealthy                                                                                                                                                                                          |
| `Release/Denied/InUseCount`              | UInt64   | Denied as `in_use`: busy, full, or the user already has a session on it                                                                                                                                                                                  |
| `Release/Denied/NotPermittedCount`       | UInt64   | Denied as `not_permitted`: forbidden otherwise: supervision and takeover rules, network restriction, rejected or unanswered supervision request, a plugin reader tap refused because the card or its owner was disabled after the card was authenticated |
| `Release/Denied/PluginBlockedCount`      | UInt64   | Denied as `plugin_blocked`: a plugin refused the start, for example a reservation or a time outside the allowed hours                                                                                                                                    |
| `Release/Denied/UnknownCardCount`        | UInt64   | Denied as `unknown_card`: an unknown card was tapped on a reader of the resource                                                                                                                                                                         |
| `Release/Denied/OtherCount`              | UInt64   | Denied as `other`: any other failure, for example insufficient balance or a failing start flow                                                                                                                                                           |

### Meters & consumption

| Metric                                    | Type     | Meaning and unit                                                                          |
| ----------------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `Meter/<meterId>/Name`                    | String   | Meter name. Meters have no physical unit; the name carries it.                            |
| `Meter/<meterId>/Value`                   | Double   | Lifetime value of the meter                                                               |
| `Meter/<meterId>/ObservedAt`              | DateTime | Time of the newest reading, null before the first                                         |
| `Meter/<meterId>/SessionConsumption`      | Double   | Consumption of the running session so far (its share on a shared meter), null without one |
| `LastSession/Meter/<meterId>/Consumption` | Double   | Consumption of the last ended session, null while unknown                                 |

One set of meter metrics exists per meter that is not archived.

### Maintenance

| Metric                     | Type     | Meaning and unit                                                                                                                 |
| -------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `Maintenance/Active`       | Boolean  | A maintenance is active                                                                                                          |
| `Maintenance/Reason`       | String   | Its reason, free text. A maintenance created by a schedule has a generated English text: the schedule name and what was reached. |
| `Maintenance/Since`        | DateTime | Its start. "Overdue" is not an Attraccess concept: derive it from this.                                                          |
| `Maintenance/Due`          | Boolean  | An active maintenance was created by a schedule: service is due                                                                  |
| `Maintenance/OpenRequests` | Int32    | Open maintenance requests                                                                                                        |

### Device health on resources

| Metric           | Type  | Meaning and unit                      |
| ---------------- | ----- | ------------------------------------- |
| `Readers/Total`  | Int32 | Readers assigned to the resource      |
| `Readers/Online` | Int32 | Of those, connected Attractap readers |

### Reader devices

| Metric            | Type     | Meaning and unit                                                                                             |
| ----------------- | -------- | ------------------------------------------------------------------------------------------------------------ |
| `Info/Name`       | String   | Reader name                                                                                                  |
| `Online`          | Boolean  | Connected to any API instance. Null for plugin readers: Attraccess does not know whether they are reachable. |
| `LastConnection`  | DateTime | Last connection, null for plugin readers                                                                     |
| `FirmwareVersion` | String   | Firmware version; only present while it is known                                                             |

### Plugin data

On resource devices, a plugin's metrics are named `Plugins/<pluginName>/<metric>`. Its own devices are named `plugin-<pluginName>-<key>` and carry the metrics under the plugin's names. Names, types and meanings are defined by each plugin. If two plugins arrive at the same device id or metric name (names and keys may contain `-` and `/`), neither is published and the server logs a warning. See the [plugin developer guide](plugins/developing-plugins.md#scada-feed-data).

### WAGO CC100

The WAGO plugin publishes one device `plugin-wago-cc100-<controllerId>` per controller that is claimed or has a name:

| Metric           | Type    | Meaning and unit                                                    |
| ---------------- | ------- | ------------------------------------------------------------------- |
| `Info/Name`      | String  | Controller name                                                     |
| `Online`         | Boolean | Connectivity is `online`                                            |
| `Connectivity`   | String  | `online`, `stale`, `untrusted`, `runtime_check` or `runtime_update` |
| `RuntimeVersion` | String  | Runtime version on the controller; only present while known         |

On every resource whose flows use a CC100 it adds `Plugins/wago/ControllerOnline` (Boolean): true while all those controllers are online. The plugin updates these values every few seconds.

## Stability policy

The metric names and types above are a public contract. SCADA projects are built on them.

- A metric is **never renamed and never retyped**.
- New metrics are **additive**: they can appear in any release. `Info/SchemaVersion` stays the same. A consumer must ignore metrics it does not know.
- `Info/SchemaVersion` is raised only for a **breaking** change.
- A metric is only **removed in a major version**, after a documented deprecation.
- New values of text enumerations (a new status, end reason or denial reason) can appear. Treat unknown values as "other".

This policy covers core metrics. Each plugin is responsible for the metrics it publishes.
