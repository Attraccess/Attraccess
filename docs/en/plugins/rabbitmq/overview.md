# RabbitMQ

<!-- llms-description: Watch and manage a RabbitMQ broker on the page of its MQTT server in Attraccess: status, users, connections and statistics, with the permissions and limits. -->

Is your [MQTT server](devices/mqtt/overview.md) a RabbitMQ? With the **RabbitMQ** plugin you see in Attraccess whether it is well, who is connected, and you manage its users. Devices and flows do not need the plugin.

![The RabbitMQ panels on the page of an MQTT server: status, users, connections and statistics](../../../_media/app/en/devices-rabbitmq.webp)

> [!NOTE]
> Only available when the **RabbitMQ** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

## Set it up

1. In RabbitMQ, switch on MQTT and the management page:

   ```bash
   rabbitmq-plugins enable rabbitmq_mqtt rabbitmq_management
   ```

2. [Add RabbitMQ as an MQTT server](devices/mqtt/server-setup.md) in Attraccess. Use a RabbitMQ user with the tag `administrator`, or `monitoring` if you only want to watch.
3. Open **Devices** → **MQTT Servers** and select the server. The card **RabbitMQ** shows the status and the panels below.

**Not detected?** The card names the address it tried and the reason. If the management page of your RabbitMQ uses another port than `15672` (`15671` with TLS), enter it as **Management port** and press **Save port**. **Detect again** repeats the check.

## The panels

| Panel                 | What you see or do                                               | RabbitMQ tag                           |
| --------------------- | ---------------------------------------------------------------- | -------------------------------------- |
| **RabbitMQ**          | Whether it is reachable, whether the login is right, the version | `monitoring`                           |
| **RabbitMQ users**    | Create, edit and delete users, and set what they may do          | `administrator`                        |
| **Connections**       | Who is connected right now. You can close a connection           | `monitoring`, to close `administrator` |
| **Broker statistics** | Messages, nodes and queues                                       | `monitoring`                           |

If the RabbitMQ user lacks the tag, the panel says which one is missing.

> [!WARNING]
> A device whose user you delete or whose connection you close can no longer be switched by flows, or not until it connects again. Do not delete the user that Attraccess itself uses.

## Who can do what

| Permission                                            | Allows                                                      | In these roles by default                           |
| ----------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------- |
| **View RabbitMQ broker** (`rabbitmq.broker.read`)     | See all panels                                              | `administrator`, `resource-manager`, `system-admin` |
| **Manage RabbitMQ broker** (`rabbitmq.broker.manage`) | Change users, close connections, change the management port | `administrator`, `system-admin`                     |

The page of the MQTT server also needs **Update Resources** (`resources.update`).

## Good to know

- **Searching for devices usually finds nothing with RabbitMQ**, because it does not hand out kept messages to a search. Add devices with a template instead, see [RabbitMQ with MQTT Plugin](devices/mqtt/server-setup.md#rabbitmq-with-mqtt-plugin).
- For the SCADA feed, RabbitMQ needs its [Sparkplug mode](devices/mqtt/sparkplug-b.md#rabbitmq-as-the-broker).
- The [Shelly plugin](plugins/shelly/overview.md#mqtt) can create a RabbitMQ user for each Shelly by itself.
- To watch messages, use the [message explorer](devices/mqtt/message-explorer.md). It works with every MQTT server.
