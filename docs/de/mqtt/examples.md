# MQTT-Beispiele

<!-- llms-description: Praktische MQTT-Beispiele: ein Relais für eine Sitzung schalten, Temperaturwarnung, mehrere Geräte auf einmal und ein Gerät nach seinem Stand fragen. -->

Praktische Beispiele, wie Sie mit MQTT und Attraccess Maschinen steuern, Sensordaten empfangen und Geräte automatisieren.

> [!NOTE]
> Alle Beispiele setzen voraus, dass Sie [einen MQTT-Broker verbunden](mqtt/server-setup.md) haben und die Grundlagen von [Flows](flows/overview.md) kennen. Der Weg ist immer derselbe: Sie beschreiben das Gerät einmal als [eigenes Gerät](devices/self-defined-devices.md) und verwenden es dann in Flows mit den [Geräteknoten](flows/device-nodes.md).

Wie die Nachrichten aussehen, hängt von Ihrem Gerät ab. Sehen Sie sie sich zuerst im [Nachrichten-Explorer](mqtt/message-explorer.md) an.

## Beispiel 1: Maschinensteuerung über ein MQTT-Relais

**Ziel:** Eine Maschine einschalten, wenn jemand die Nutzung startet, und ausschalten, wenn sie endet.

**Sie benötigen** ein Relais oder eine Steckdose, die mit Ihrem MQTT-Broker verbunden ist und auf ein Topic wie `werkstatt/laser/strom` hört.

### Das Gerät

Legen Sie ein Gerät „Strom Laser“ mit Ihrem MQTT-Server als Verbindung und zwei Aktionen an:

| Aktion          | Topic                   | Nachricht |
| --------------- | ----------------------- | --------- |
| **Einschalten** | `werkstatt/laser/strom` | `ON`      |
| **Ausschalten** | `werkstatt/laser/strom` | `OFF`     |

Meldet das Relais zurück, was es getan hat, tragen Sie dieses Topic unter **Das Gerät antwortet auf einem Topic** ein. Ohne es weiß Attraccess nur, dass die Nachricht gesendet wurde, nicht, dass das Relais geschaltet hat.

Legen Sie auch den Zustand „Eingeschaltet“ an, wenn das Relais ihn auf einem Topic meldet, etwa `werkstatt/laser/zustand`. Flows und die Geräteseite können ihn dann nutzen.

### Der Flow

Erstellen Sie einen Flow in den Einstellungen des Lasercutters:

1. **Nutzung gestartet** → **Gerät steuern**: „Strom Laser“, **Einschalten**.
2. **Nutzung beendet** → **Gerät steuern**: „Strom Laser“, **Ausschalten**.

An einer Maschine für mehrere Personen gleichzeitig ergänzen Sie ein [Wenn auf `activeSessions`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen). Sonst wird die Maschine ausgeschaltet, während andere noch arbeiten.

<!-- TODO: Screenshot des Stromsteuerungs-Flows im Editor -->

> [!TIP]
> Bei vielen Relais (Tasmota, Zigbee2MQTT, ESPHome) müssen Sie nichts eintippen: [Geräte suchen](devices/self-defined-devices.md#geräte-suchen) liest ihre Topics vom Broker. Shelly-Geräte haben [ein eigenes Plugin](plugins/shelly/overview.md).

## Beispiel 2: Temperaturwarnung

**Ziel:** Eine Nachricht bekommen, wenn ein 3D-Drucker zu heiß wird.

**Sie benötigen** einen Sensor, der an ein Topic wie `werkstatt/3ddrucker/temperatur` sendet. Übliche Nachrichten sind eine einfache Zahl (`42.5`) oder JSON (`{"value": 42.5}`).

### Das Gerät

Legen Sie ein Gerät „3D-Drucker“ mit dem Zustand „Temperatur“ an:

| Feld                  | Wert                                                            |
| --------------------- | --------------------------------------------------------------- |
| **Topic**             | `werkstatt/3ddrucker/temperatur`                                |
| **Wo der Wert steht** | `value` bei der JSON-Nachricht, leer bei der einfachen Zahl     |
| **Art des Werts**     | **Zahl**                                                        |
| **Einheit**           | `°C`                                                            |
| **Veraltet nach**     | Etwas länger als die Zeit zwischen zwei Nachrichten des Sensors |

### Der Flow

1. **Gerätezustand geändert**: „3D-Drucker“, „Temperatur“, **Steigt über Grenze**, Grenze `250`, Hysterese `10`. Der Flow startet einmal, wenn die Temperatur über 250 °C steigt, und erst wieder, nachdem sie bei 240 °C oder weniger lag.
2. **Gerät steuern** mit Ihrem Benachrichtigungsdienst, einem [Gerät mit Web-Schnittstelle](devices/self-defined-devices.md#ein-gerät-mit-web-schnittstelle), und dem Text `{{device.deviceName}}: {{device.value}} {{device.unit}}`.

Ein stummer Sensor ist kein kühler Drucker: Ergänzen Sie einen zweiten Flow mit **Geräteerreichbarkeit geändert**, der meldet, wenn das Gerät **Nicht erreichbar** oder **Zu lange nicht gemeldet** ist.

> [!WARNING]
> Das ist eine Benachrichtigung und kein Brandschutz.

<!-- TODO: Screenshot des Sensorüberwachungs-Flows -->

## Beispiel 3: Mehrere Geräte beim Start einer Sitzung

**Ziel:** Beim Start einer Sitzung die Maschine, die Absaugung und das Licht einschalten.

Legen Sie für jedes ein Gerät mit Aktionen wie in Beispiel 1 an. Verbinden Sie dann **Nutzung gestartet** mit drei Knoten **Gerät steuern**. Sie laufen gleichzeitig.

| Gerät           | Topic                       | Nachricht |
| --------------- | --------------------------- | --------- |
| **Lasercutter** | `werkstatt/laser/strom`     | `ON`      |
| **Absaugung**   | `werkstatt/absaugung/strom` | `ON`      |
| **Raumlicht**   | `werkstatt/licht/zone3`     | `ON`      |

Lassen Sie **Bei Fehler** bei der Maschine auf **Flow abbrechen**, damit keine Sitzung ohne Strom startet. Beim Licht genügt **Protokollieren und weiter**.

Machen Sie dasselbe mit **Nutzung beendet** und der Aktion **Ausschalten**.

> [!TIP]
> Soll die Absaugung später anlaufen, setzen Sie einen Knoten [**Warten**](flows/node-types.md#warten) davor. Der Start der Sitzung wartet dann mit; halten Sie die Zeit kurz.

## Beispiel 4: Ein Gerät fragen und die Antwort verwenden

**Ziel:** Den Energiezähler einer Tasmota-Steckdose genau dann lesen, wenn eine Sitzung startet und endet.

Tasmota meldet den Zähler nur alle paar Minuten, antwortet aber sofort auf eine Frage. Geben Sie dem Gerät „Steckdose Laser“ eine Aktion:

| Feld                                    | Wert                      |
| --------------------------------------- | ------------------------- |
| **Name**                                | „Nach dem Zähler fragen“  |
| **Topic**                               | `shop/plug/cmnd/Status`   |
| **Nachricht**                           | `10`                      |
| **Das Gerät antwortet auf einem Topic** | `shop/plug/stat/STATUS10` |

Rechnen Sie damit ab wie unter [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen) beschrieben, mit **Gerät steuern** anstelle von **Gerätezustand lesen** und `{{device.data.payload.StatusSNS.ENERGY.Total}}` als Wert in **Messung bereit** und **Zähler melden**.

## Beispiel 5: Auf jede Nachricht reagieren

**Ziel:** Bei jedem gescannten Code oder jedem fertigen Teil etwas tun.

Solche Nachrichten sind **Ereignisse**, keine Zustände: Derselbe Code zweimal bedeutet zwei Scans. Legen Sie am Gerät ein Ereignis mit dem Topic an und starten Sie den Flow mit **Geräteereignis**. Die Nachricht steht in `{{device.data.payload}}`, bei JSON zum Beispiel in `{{device.data.payload.code}}`.

## Siehe auch

- [Überblick](mqtt/overview.md) -- Was ist MQTT?
- [Server einrichten](mqtt/server-setup.md) -- Attraccess mit einem MQTT-Broker verbinden
- [Eigene Geräte](devices/self-defined-devices.md) -- Alle Einstellungen, mit Tasmota, Zigbee2MQTT und ESPHome
- [Geräteknoten](flows/device-nodes.md) -- Die hier verwendeten Knoten
- [Flow-Editor](flows/flow-editor.md) -- Den visuellen Editor verwenden
