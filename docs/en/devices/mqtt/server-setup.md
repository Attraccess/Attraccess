# MQTT Server Setup

<!-- llms-description: How to connect Attraccess to an MQTT server and test the connection, what its status means, and how to run Mosquitto or use RabbitMQ. -->

Connect Attraccess to your MQTT server once, then add as many [MQTT devices](devices/mqtt-devices.md) as you like. New to MQTT? Read [what MQTT is](devices/mqtt/overview.md) first. No MQTT server yet? [Start Mosquitto](#mosquitto-with-docker).

You need the permission **Update Resources** (`resources.update`).

## Adding an MQTT Server

![The first step of the wizard with name, host and port of the MQTT server](../../../_media/app/en/mqtt-server-new.webp)

1. Open **Devices** → **MQTT Servers** and press **Add New Server**.
2. **Address**: enter a name, the host and the port. The port is usually `1883`, or `8883` with **Use TLS/SSL**, the encrypted connection.
3. **Login**: enter the username and password if the server asks for them.
4. **Test & save**: Attraccess tests the connection at once. Press **Save**. If the test failed, **Save anyway** still works, for example when the server is not running yet.

The server alone does nothing yet. Next, [add an MQTT device](devices/mqtt-devices.md).

> [!WARNING]
> **Give every connection its own client ID.** If the field **Client ID** under **Advanced** (in the step **Login**) is empty, Attraccess always uses `attraccess-client`. An MQTT server allows each ID only once and throws the older connection out, so the two connect and disconnect in turns. Enter a different ID, for example `attraccess-lab`, when a second Attraccess uses the same MQTT server or when you add the same server twice.

## Test the connection

**Test connection** checks what is in the form, saved or not. It changes nothing and does not disturb the running connection.

```mermaid
flowchart LR
  accTitle: What the connection test checks one after the other
  dns[DNS<br/>is the name known?] --> tcp[TCP<br/>does the port answer?]
  tcp --> tls[TLS<br/>is the certificate valid?]
  tls --> login[Login<br/>is the password right?]
```

The step that failed tells you where to look:

| Step      | What to check                                                                |
| --------- | ---------------------------------------------------------------------------- |
| **DNS**   | The host name is spelled correctly. Try the IP address                       |
| **TCP**   | The MQTT server runs, the port is right and no firewall blocks it            |
| **TLS**   | The certificate. Without TLS on the server, turn **Use TLS/SSL** off         |
| **Login** | Username and password, and whether the server only allows certain client IDs |

If you changed the address or TLS settings, type the password again to test: the saved one is never sent to another address. A server that only allows certain client IDs can refuse the test although the connection works: the test uses your client ID plus `-test-` and a random part.

## Connection Status

| Status          | Meaning                                                                       |
| --------------- | ----------------------------------------------------------------------------- |
| **Connected**   | All is well                                                                   |
| **Connecting…** | Attraccess is trying to connect                                               |
| **Error**       | The last attempt failed. The reason is shown below it                         |
| **Not in use**  | Nothing uses this server at the moment, so there is no connection. No problem |
| **Unknown**     | The status could not be loaded. It is tried again by itself                   |

If a server stays disconnected for 5 minutes, everyone with **Update Resources** gets a [system alert](settings/system-alerts.md).

## Change or delete a server

Select the server in the list. The page has the same settings, plus the [SCADA feed](devices/mqtt/sparkplug-b.md), the [Message explorer](devices/mqtt/message-explorer.md) and, with its plugin, [RabbitMQ](plugins/rabbitmq/overview.md).

- **Password**: a saved password is never shown. Leave the field empty to keep it, or tick **Clear saved password** to remove it.
- **Advanced**: client ID and the defaults for QoS (how carefully a message is delivered) and retain. Leave QoS and retain as they are unless your device asks for something else.
- **Delete** is refused while devices use the server. Attraccess lists them.

With TLS you can add your own CA certificate and a certificate host name. Skip the certificate check only in a network you trust: the connection can then be read by somebody in between.

## Which MQTT server?

| Server        | Good for                                                                             |
| ------------- | ------------------------------------------------------------------------------------ |
| **Mosquitto** | Most workshops: small, free, and everything in Attraccess works with it              |
| **RabbitMQ**  | Those who already run it. [Some things work differently](#rabbitmq-with-mqtt-plugin) |
| **HiveMQ**    | Large companies                                                                      |

### Mosquitto with Docker

1. Create the file `mosquitto/mosquitto.conf`:

   ```ini
   listener 1883
   password_file /mosquitto/config/passwords
   persistence true
   persistence_location /mosquitto/data/
   ```

2. Add Mosquitto to your `docker-compose.yml`, for example the one of Attraccess:

   ```yaml
   services:
     mosquitto:
       image: eclipse-mosquitto:2
       restart: unless-stopped
       ports:
         - '1883:1883'
       volumes:
         - ./mosquitto:/mosquitto/config
         - mosquitto-data:/mosquitto/data

   volumes:
     mosquitto-data:
   ```

3. Create a user and choose a password, then start it:

   ```bash
   docker compose run --rm mosquitto mosquitto_passwd -c -b /mosquitto/config/passwords attraccess <password>
   docker compose up -d mosquitto
   ```

4. In Attraccess, use the IP address of the computer as host, port `1883`, and this user. In the same `docker-compose.yml`, the host is `mosquitto`.

### RabbitMQ with MQTT Plugin

Switch on MQTT in RabbitMQ. It then listens on port `1883`:

```bash
rabbitmq-plugins enable rabbitmq_mqtt
```

> [!WARNING]
> **RabbitMQ hands out kept (retained) messages only for an exact topic, not for a search with `+` or `#`.** This is why [Find devices](devices/mqtt-devices.md#find-devices) usually finds nothing, and why the message explorer and the suggestions in the device form show only messages that arrive from now on. Add devices with a [template](devices/mqtt-devices.md#templates) instead. Devices you have added work normally.

For the [SCADA feed](devices/mqtt/sparkplug-b.md#rabbitmq-as-the-broker), also set `mqtt.sparkplug = true` in `rabbitmq.conf`. On a RabbitMQ that is already in use, read the note there first.
