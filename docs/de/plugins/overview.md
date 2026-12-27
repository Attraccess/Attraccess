# Plugins

<!-- llms-description: Katalog der offiziellen Attraccess-Plugins: was jedes kann, für wen es gedacht ist und ob es eine Lizenz braucht. -->

Ein Plugin ergänzt Attraccess um etwas, das nicht jede Werkstatt braucht, zum Beispiel Reservierungen oder schaltbare Steckdosen. Ein Administrator installiert die gewünschten Plugins mit wenigen Klicks.

![Die Liste der installierten Plugins mit Version, Berechtigungen und Status](../../_media/app/de/plugins-list.webp)

## Welches Plugin brauche ich?

```mermaid
flowchart TD
  accTitle: Welches Plugin zu welchem Wunsch passt
  want{Was möchten Sie?}
  want -- Maschinen vorab buchen --> reservations[Reservierungen]
  want -- Freie Maschinen auf einem Bildschirm zeigen --> wall[Statuswand]
  want -- 3D-Drucker anbinden --> printers[3D-Drucker]
  want -- Etwas schalten oder messen --> device{Welches Gerät?}
  device -- Shelly --> shelly[Shelly]
  device -- Matter-Logo --> matter[Matter]
  device -- Zigbee --> zigbee[Zigbee2MQTT]
  device -- WAGO-CC100-Controller --> wago[WAGO]
```

| Plugin                                                 | Was es kann                                                                                                              | Für wen                                                    | Bezahlte Lizenz |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | --------------- |
| [**Reservierungen**](plugins/reservations/overview.md) | Mitglieder buchen eine Maschine für eine bestimmte Zeit, im Web oder am Reader.                                          | Werkstätten, in denen mehrere auf dieselbe Maschine warten | Ja              |
| [**Statuswand**](plugins/status-wall/overview.md)      | Zeigt auf einem großen Bildschirm, welche Maschinen frei, in Benutzung oder in Wartung sind. Niemand muss sich anmelden. | Eingang, Flur, Website                                     | Nein            |
| [**Matter**](plugins/matter/overview.md)               | Bindet Steckdosen, Lampen, Schlösser, Sensoren und andere Geräte mit Matter-Logo ein, egal von welcher Marke.            | Alle, die mit handelsüblichen Geräten schalten oder messen | Nein            |
| [**Shelly**](plugins/shelly/overview.md)               | Findet und schaltet Shelly-Geräte, richtet sie ein und liest ihre Messwerte aus.                                         | Alle mit Shelly-Geräten                                    | Nein            |
| [**Zigbee2MQTT**](plugins/zigbee2mqtt/overview.md)     | Koppelt, schaltet und aktualisiert Zigbee-Geräte über Ihre Zigbee2MQTT-Installation.                                     | Alle mit Zigbee-Geräten                                    | Nein            |
| [**WAGO**](plugins/wago/overview.md)                   | Bindet WAGO-CC100-Controller mit ihren Eingängen, Ausgängen und Zählern ein.                                             | Anlagen im Schaltschrank                                   | Ja              |
| [**3D-Drucker**](plugins/printers/overview.md)         | Verbindet Drucker von Bambu Lab, Prusa, OctoPrint und Klipper: Fortschritt, Steuerung, Verlauf, Material.                | Werkstätten mit 3D-Druckern                                | Nein            |
| [**RabbitMQ**](plugins/rabbitmq/overview.md)           | Ergänzt die Seite eines MQTT-Servers um Status, Benutzer und Verbindungen eines RabbitMQ-Brokers.                        | Administratoren, die RabbitMQ betreiben                    | Nein            |

„Bezahlte Lizenz“ heißt: Das Plugin braucht ein eigenes [Lizenzmodul](plugins/installing-plugins.md#lizenz-fehlt). Die kostenlose Community-Lizenz enthält es nicht.

## Ein Plugin installieren

Nur Administratoren können Plugins installieren und entfernen: siehe [Plugins installieren](plugins/installing-plugins.md).

Neben den offiziellen gibt es Community-Plugins anderer Herausgeber. Ein Plugin läuft mit den Rechten, die Sie beim Installieren bestätigen. Installieren Sie deshalb nur, was Sie für vertrauenswürdig halten.

## Ein eigenes Plugin bauen

Entwickler beginnen mit [Ihr erstes Plugin](plugins/first-plugin.md) und [Plugins entwickeln](plugins/developing-plugins.md). Wo Plugins gespeichert werden und wie sich alle auf einmal abschalten lassen, steht bei den [Umgebungsvariablen](installation/environment-variables.md#plugins).
