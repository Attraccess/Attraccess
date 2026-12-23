# MQTT Server Setup

<!-- llms-description: How to add and test an MQTT broker connection in Attraccess, including common brokers, multiple servers and connection status. -->

This guide explains how to connect Attraccess to an MQTT broker so you can use MQTT devices in Attraccess and in your flows.

## Prerequisites

Before you begin, you need:

- A running MQTT broker (see [Common Brokers](#common-brokers) below)
- The broker's hostname, port, and credentials
- Administrator permissions in Attraccess

## Adding an MQTT Server

1. Open the **Devices** group in the sidebar
2. Click on **MQTT Servers**
3. Click **Add New Server**. A three-step wizard opens:
   1. **Address**: name, host, port and whether to use TLS. With TLS on you can also set the CA certificate, a certificate hostname and, for a trusted network only, skip the certificate check.
   2. **Login**: username and password if the broker needs them. Under **Advanced** you find the client ID and the default QoS and retain settings.
   3. **Test & save**: Attraccess tests the connection on its own as soon as you arrive. **Test again** repeats it. **Save** is the main button when the test passed. When it failed, **Save anyway** stays available, because the broker may only be reachable later.

| Field        | Description                               | Example                          |
| ------------ | ----------------------------------------- | -------------------------------- |
| **Name**     | A descriptive name for this connection    | `Production Broker`              |
| **Host**     | Hostname or IP address of the MQTT broker | `mqtt.example.com`               |
| **Port**     | A whole number from 1 to 65535            | `1883` (default) or `8883` (TLS) |
| **Username** | Login username (if required)              | `attraccess`                     |
| **Password** | Login password (if required)              |                                  |
| **Use TLS**  | Enable encrypted connection               | Recommended for production       |

Step 1 checks the name, host and port before you can continue. Username, password and client ID must not contain control characters such as line breaks. After saving, Attraccess opens the new server's page.

<!-- TODO: Screenshot of the Add MQTT Server wizard -->

## Editing a Server

Select a server in the list to edit it. The page groups the settings in cards: **Connection**, **Login** and, with TLS on, **TLS**. **Advanced**, the **SCADA feed** and the **Message explorer** are collapsed sections below them. The header shows the live [connection status](#connection-status) next to the name, with **Test connection** and **Save**. After saving you return to the server list.

A saved password is never shown. Leave the field empty to keep it, type a new one to replace it, or tick **Clear saved password** to remove it.

## Client ID

A broker keeps only one connection per client ID. Under **Advanced** you choose which ID each running Attraccess server (API instance) uses:

| Option                      | Client ID                                                                                                                     |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Automatic** (default)     | A random ID per server, new at each start, such as `attraccess-3f9c1a7b2e04`                                                  |
| **Same ID for all servers** | Exactly the ID you enter. Only one server can be connected at a time, so use it only with a single API instance               |
| **Own ID for each server**  | The ID you list for each server name. The form offers the servers running now. A server without an entry uses an automatic ID |
| **ID plus server name**     | The ID you enter with the server name before or after it, such as `workshop-api-1`. The form shows a preview                  |

Choose one of the last three when the broker only admits certain client IDs. The server name is [`ATTRACCESS_INSTANCE_NAME`](installation/environment-variables.md), or the host name and port without it. For the last two options, give every server a name that differs from the others and stays the same after a restart.

## Testing the Connection

**Test connection** checks the settings step by step, whether or not they are saved:

| Step      | What it checks                                  |
| --------- | ----------------------------------------------- |
| **DNS**   | The host name resolves to an address            |
| **TCP**   | The port accepts a connection                   |
| **TLS**   | The certificate and handshake, only with TLS on |
| **Login** | The broker accepts the username and password    |

A failed test names the step that failed and shows the error, such as `ECONNREFUSED` or a certificate problem. The steps after it show as not run. The test uses the values in the form, not the saved ones. On the edit page, a test without a typed password uses the saved one, but only sends it to the saved host and port with the saved TLS settings. After changing those, type the password to test. Changing the form after a test marks the result as outdated. A test changes nothing and does not disturb the server's running connection.

> [!NOTE]
> If the test fails, check that the hostname, port and credentials are correct and that your firewall allows traffic on the MQTT port.

> [!NOTE]
> A broker that only accepts certain client IDs can refuse the test even though the server works. The test connects with the client ID this server uses plus a `-test-` suffix and a random part, so that it never takes over the server's real connection. Allow that pattern on the broker, or ignore the login result.

> [!TIP]
> The server alone does nothing yet. Next, [add an MQTT device](devices/mqtt-devices.md) for what is connected to it.

## Common Brokers

Here are some popular MQTT brokers you can use with Attraccess:

| Broker        | Description                                                 | Default Port |
| ------------- | ----------------------------------------------------------- | ------------ |
| **Mosquitto** | Lightweight, open-source broker. Easy to set up with Docker | `1883`       |
| **RabbitMQ**  | Full-featured message broker with MQTT plugin               | `1883`       |
| **HiveMQ**    | Enterprise MQTT broker with a free community edition        | `1883`       |

### Mosquitto with Docker

The easiest way to run an MQTT broker is with Mosquitto in Docker:

```yaml
services:
  mosquitto:
    image: eclipse-mosquitto:2
    ports:
      - '1883:1883'
    volumes:
      - mosquitto-data:/mosquitto/data
      - mosquitto-config:/mosquitto/config

volumes:
  mosquitto-data:
  mosquitto-config:
```

> [!TIP]
> If you are already running Attraccess with Docker Compose, you can add the Mosquitto service to the same `docker-compose.yml` file.

### RabbitMQ with MQTT Plugin

If you already use RabbitMQ, enable the MQTT plugin:

```bash
rabbitmq-plugins enable rabbitmq_mqtt
```

RabbitMQ then accepts MQTT connections on port `1883` by default.

For the [SCADA feed](devices/mqtt/sparkplug-b.md#rabbitmq-as-the-broker), also switch on the plugin's Sparkplug mode in `rabbitmq.conf` and restart RabbitMQ; otherwise `spBv1.0/...` topics arrive as `spBv1/0/...`. On a broker already in use, read the [note on AMQP routing keys](devices/mqtt/sparkplug-b.md#rabbitmq-as-the-broker) first:

```ini
mqtt.sparkplug = true
```

## Multiple Servers

You can connect Attraccess to multiple MQTT brokers. This is useful when:

- Different machines use different brokers
- You have separate brokers for production and testing
- Production areas or labs use separate networks

## Connection Status

The server list has a **Status** column, and the server page shows the same status next to the name. It refreshes about every 5 seconds while the page is visible, and you can sort the list by it (errors first).

| Status          | Description                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| **Connected**   | Attraccess is connected to the broker                                                                   |
| **Connecting…** | Attraccess is attempting to connect or reconnect. The list shows since when it has been retrying        |
| **Error**       | The last attempt failed. The error message is shown under the status                                    |
| **Not in use**  | Nothing subscribes to the server right now, so Attraccess holds no connection to it. This is no problem |
| **Unknown**     | The status could not be loaded. The next refresh tries again                                            |

With several Attraccess instances the status is the worst one of them.

If a broker stays disconnected for 5 minutes, the users who hold `resources.update` receive a [system alert](settings/system-alerts.md) that links to the server. It closes when Attraccess reconnects. Deleting a server or disconnecting it on purpose raises no alert.

## Managing RabbitMQ from Attraccess

With the **RabbitMQ plugin** installed, every MQTT server's page shows a **RabbitMQ** card: with the broker's panels when Attraccess detects a RabbitMQ management API, otherwise with the reason, **Detect again** and the management port. See [RabbitMQ](plugins/rabbitmq/overview.md) for the panels, required RabbitMQ user tags and Attraccess permissions.

## Troubleshooting

| Problem               | Solution                                                                    |
| --------------------- | --------------------------------------------------------------------------- |
| Connection refused    | Verify the host and port are correct. Check that the broker is running      |
| Authentication failed | Double-check the username and password                                      |
| Timeout               | Ensure the broker is reachable from the Attraccess server (check firewalls) |
| TLS errors            | Verify your TLS configuration and certificates                              |

## See Also

- [Overview](devices/mqtt/overview.md) -- What is MQTT?
- [Message Explorer](devices/mqtt/message-explorer.md) -- Watch and publish live MQTT messages
- [Examples](devices/mqtt/examples.md) -- Practical MQTT integration examples
- [MQTT Devices](devices/mqtt-devices.md) -- Turn topics into devices
- [Flows & Automation](flows/overview.md) -- Create automation workflows
- [Environment Variables](installation/environment-variables.md) -- Server configuration
