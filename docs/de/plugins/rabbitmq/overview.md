# RabbitMQ

<!-- llms-description: Das Plugin RabbitMQ ergänzt die Detailseite eines MQTT-Servers um Status-, Benutzer-, Verbindungs- und Statistik-Bereiche für RabbitMQ-Broker; Voraussetzungen und Berechtigungen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **RabbitMQ** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Mit dem Plugin **RabbitMQ** verwalten Sie einen RabbitMQ-Broker aus Attraccess. Es ergänzt die Seite jedes MQTT-Servers um eine Karte **RabbitMQ**: mit zusätzlichen Bereichen, wenn Attraccess den Server als RabbitMQ-Broker erkennt, sonst mit dem Grund, warum es keinen gefunden hat. Die MQTT-Funktionen selbst (Server, Flows, Nachrichten-Explorer) gehören zu Attraccess und funktionieren ohne das Plugin; siehe [MQTT](mqtt/overview.md).

## Voraussetzungen

- Attraccess 2.0 oder neuer und das Plugin `rabbitmq`, installiert wie unter [Plugins installieren](plugins/installing-plugins.md) beschrieben. Es benötigt `PLUGIN_STORAGE` für seine eigene Tabelle (den Management-Port jedes MQTT-Servers) und `ACCESS_MQTT_SERVERS`. Eine Administratorin oder ein Administrator bestätigt diese Berechtigungen beim Installieren oder Aktualisieren des Plugins. Automatische Updates installieren nie eine Version, die mehr Berechtigungen verlangt als bestätigt: Eine Administratorin oder ein Administrator muss sie erst bestätigen.
- Ein in Attraccess eingerichteter [MQTT-Server](mqtt/server-setup.md), der auf einen RabbitMQ-Broker zeigt. Für das MQTT-Protokoll aktivieren Sie das Plugin `rabbitmq_mqtt` am Broker, siehe [RabbitMQ mit MQTT-Plugin](mqtt/server-setup.md#rabbitmq-mit-mqtt-plugin).
- Das RabbitMQ-Management-Plugin mit seiner HTTP-API, von Attraccess aus erreichbar.

## Wo es erscheint

Auf der Seite jedes MQTT-Servers (Seitenleiste **Geräte → MQTT-Server**, dann den Server auswählen), für Benutzer mit `rabbitmq.broker.read`. Erkennt Attraccess einen RabbitMQ-Broker, zeigt die Karte die Bereiche unten. Antwortet keine RabbitMQ-Management-API, zeigt die Karte die versuchte Adresse und den Grund, **Erneut erkennen** und den Management-Port.

## RabbitMQ aus Attraccess verwalten

Attraccess nutzt dafür die RabbitMQ-Management-API (Port `15672`, mit TLS `15671`, sofern kein Management-Port gesetzt ist) mit Benutzername und Passwort des MQTT-Servers.

Der Management-Port ist eine Einstellung des RabbitMQ-Plugins, nicht des MQTT-Servers: Sie setzen ihn in der Karte **RabbitMQ** auf der Seite des Servers, wo Benutzer mit `rabbitmq.broker.manage` ihn ändern können. Er wird mit seiner eigenen Schaltfläche **Port speichern** gespeichert, nicht mit **Speichern** der Seite, und Attraccess prüft den Broker danach erneut. Erreicht Attraccess die Management-API nicht, nennt die Karte den Grund, mit der versuchten Adresse und dem Fehler, und bietet **Erneut erkennen** und das Port-Feld an. Lassen Sie den Port leer, gilt der Standard.

| Bereich                        | Funktion                                                                    | RabbitMQ-Benutzer-Tag | Attraccess-Berechtigung  |
| ------------------------------ | --------------------------------------------------------------------------- | --------------------- | ------------------------ |
| **RabbitMQ** (Status)          | Erreichbarkeit, Prüfung der Zugangsdaten, Versionen                         | `monitoring`          | `rabbitmq.broker.read`   |
| **RabbitMQ-Benutzer**          | Benutzer und ihre Vhost-Berechtigungen anzeigen                             | `administrator`       | `rabbitmq.broker.read`   |
| **RabbitMQ-Benutzer** (ändern) | Benutzer anlegen, bearbeiten, löschen; Berechtigungen setzen oder entfernen | `administrator`       | `rabbitmq.broker.manage` |
| **Verbindungen**               | Aktive Client-Verbindungen (Aktualisierung alle 10 s)                       | `monitoring`          | `rabbitmq.broker.read`   |
| **Verbindungen** (schließen)   | Verbindung zwangsweise trennen, optional mit Grund                          | `administrator`       | `rabbitmq.broker.manage` |
| **Broker-Statistiken**         | Überblick, Knoten und Queues (Aktualisierung alle 15 s)                     | `monitoring`          | `rabbitmq.broker.read`   |

Hinweise:

- Der am MQTT-Server konfigurierte Benutzer benötigt das Tag aus der Tabelle (`administrator` deckt alles ab, was `monitoring` kann). Fehlt es, zeigen die Bereiche eine Fehlermeldung, die die fehlende Berechtigung nennt.
- Benutzer ohne `rabbitmq.broker.manage` sehen nur die lesenden Bereiche; Schreibaktionen sind ausgeblendet und werden auch vom Server abgelehnt.
- Live-MQTT-Nachrichten beobachten und senden gehört nicht zum RabbitMQ-Plugin. Das geht für jeden MQTT-Server und braucht nur `resources.update` -- siehe [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md).

### Attraccess-Berechtigungen

Das RabbitMQ-Plugin deklariert eigene Berechtigungsschlüssel. Sie erscheinen im Rollen-Editor und in der Auswahl für
API-Tokens in der Gruppe **RabbitMQ** (siehe [Berechtigungen](user-management/permissions.md#plugin-berechtigungen)).

| Schlüssel                | Erlaubt                                                                                                        | Standardrollen                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `rabbitmq.broker.read`   | Die lesenden Bereiche: Status, Benutzer, Verbindungen, Broker-Statistiken                                      | `administrator`, `resource-manager`, `system-admin` |
| `rabbitmq.broker.manage` | RabbitMQ-Benutzer und ihre Berechtigungen ändern, Verbindungen zwangsweise trennen, den Management-Port ändern | `administrator`, `system-admin`                     |

Die Bereiche liegen auf der Detailseite des MQTT-Servers, die selbst `resources.update` erfordert.

**Upgrade:** Vor dieser Version nutzten die Bereiche `resources.update` (anzeigen) und `system.settings.manage`
(verwalten). Die Systemrollen behalten ihren Zugriff. Eigene Rollen, die sich für RabbitMQ auf diese Kernschlüssel
verlassen haben, verlieren ihn, bis Sie ihnen `rabbitmq.broker.read` oder `rabbitmq.broker.manage` hinzufügen.

**Upgrade: Management-Port.** Der Management-Port ist aus dem Formular des MQTT-Servers in die Karte **RabbitMQ**
umgezogen. Vorher am MQTT-Server gesetzte Ports werden nicht übernommen (das Upgrade protokolliert sie als Warnungen):
Geben Sie sie in der Karte jedes Servers erneut ein.
