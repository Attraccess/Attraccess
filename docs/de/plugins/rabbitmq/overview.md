# RabbitMQ

<!-- llms-description: Einen RabbitMQ-Broker auf der Seite seines MQTT-Servers in Attraccess beobachten und verwalten: Status, Benutzer, Verbindungen und Statistiken, mit Berechtigungen und Grenzen. -->

Ist Ihr [MQTT-Server](mqtt/overview.md) ein RabbitMQ? Mit dem Plugin **RabbitMQ** sehen Sie in Attraccess, ob es ihm gut geht und wer verbunden ist, und verwalten seine Benutzer. Geräte und Flows brauchen das Plugin nicht.

![Die RabbitMQ-Bereiche auf der Seite eines MQTT-Servers: Status, Benutzer, Verbindungen und Statistiken](../../../_media/app/de/devices-rabbitmq.webp)

> [!NOTE]
> Nur verfügbar, wenn das Plugin **RabbitMQ** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

## Einrichten

1. Schalten Sie in RabbitMQ MQTT und die Verwaltungsseite ein:

   ```bash
   rabbitmq-plugins enable rabbitmq_mqtt rabbitmq_management
   ```

2. [Fügen Sie RabbitMQ als MQTT-Server hinzu](mqtt/server-setup.md). Nehmen Sie einen RabbitMQ-Benutzer mit dem Tag `administrator`, oder `monitoring`, wenn Sie nur beobachten möchten.
3. Öffnen Sie **Geräte** → **MQTT-Server** und wählen Sie den Server. Die Karte **RabbitMQ** zeigt den Status und die Bereiche unten.

**Nicht erkannt?** Die Karte nennt die versuchte Adresse und den Grund. Nutzt die Verwaltungsseite Ihres RabbitMQ einen anderen Port als `15672` (mit TLS `15671`), tragen Sie ihn als **Management-Port** ein und klicken Sie auf **Port speichern**. **Erneut erkennen** wiederholt die Prüfung.

## Die Bereiche

| Bereich                | Was Sie sehen oder tun                                                 | RabbitMQ-Tag                              |
| ---------------------- | ---------------------------------------------------------------------- | ----------------------------------------- |
| **RabbitMQ**           | Ob es erreichbar ist, ob die Anmeldung stimmt, die Version             | `monitoring`                              |
| **RabbitMQ-Benutzer**  | Benutzer anlegen, bearbeiten und löschen und festlegen, was sie dürfen | `administrator`                           |
| **Verbindungen**       | Wer gerade verbunden ist. Sie können eine Verbindung trennen           | `monitoring`, zum Trennen `administrator` |
| **Broker-Statistiken** | Nachrichten, Knoten und Queues                                         | `monitoring`                              |

Fehlt dem RabbitMQ-Benutzer das Tag, sagt der Bereich, welches fehlt.

> [!WARNING]
> Ein Gerät, dessen Benutzer Sie löschen oder dessen Verbindung Sie trennen, lässt sich von Flows nicht mehr schalten, oder erst wieder, wenn es sich neu verbindet. Löschen Sie nicht den Benutzer, den Attraccess selbst verwendet.

## Wer was darf

| Berechtigung                                             | Erlaubt                                                           | Standardmäßig in diesen Rollen                      |
| -------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| **RabbitMQ-Broker anzeigen** (`rabbitmq.broker.read`)    | Alle Bereiche sehen                                               | `administrator`, `resource-manager`, `system-admin` |
| **RabbitMQ-Broker verwalten** (`rabbitmq.broker.manage`) | Benutzer ändern, Verbindungen trennen, den Management-Port ändern | `administrator`, `system-admin`                     |

Die Seite des MQTT-Servers braucht außerdem **Ressourcen bearbeiten** (`resources.update`).

## Gut zu wissen

- **Die Suche nach Geräten findet mit RabbitMQ meist nichts**, weil es aufbewahrte Nachrichten bei einer Suche nicht herausgibt. Fügen Sie Geräte stattdessen mit einer Vorlage hinzu, siehe [RabbitMQ mit MQTT-Plugin](mqtt/server-setup.md#rabbitmq-mit-mqtt-plugin).
- Für den SCADA-Feed braucht RabbitMQ seinen [Sparkplug-Modus](mqtt/sparkplug-b.md#rabbitmq-als-broker).
- Das [Shelly-Plugin](plugins/shelly/overview.md#mqtt) kann für jeden Shelly selbst einen RabbitMQ-Benutzer anlegen.
- Nachrichten beobachten Sie im [Nachrichten-Explorer](mqtt/message-explorer.md). Er funktioniert mit jedem MQTT-Server.
