# MQTT-Beispiele

<!-- llms-description: Praktische MQTT-Beispiele: eine Maschine mit einer Sitzung schalten, Temperaturwarnung, mehrere Geräte auf einmal, ein Gerät nach seinem Stand fragen und auf jede Nachricht reagieren. -->

Fünf Rezepte für MQTT-Geräte in [Flows](flows/overview.md). Der Weg ist immer derselbe: Sie beschreiben das Gerät einmal als [MQTT-Gerät](devices/mqtt-devices.md) und verwenden es dann in einem Flow.

Sie brauchen einen [verbundenen MQTT-Server](mqtt/server-setup.md). Die Topics hier sind Beispiele: Die Ihres Geräts sehen Sie im [Nachrichten-Explorer](mqtt/message-explorer.md).

## Beispiel 1: Eine Maschine mit einer Sitzung schalten

**Ziel:** Die Maschine bekommt Strom, wenn jemand eine Sitzung startet, und ist danach wieder aus.

```mermaid
flowchart LR
  accTitle: Nutzung gestartet schaltet die Maschine ein, Nutzung beendet schaltet sie aus
  started([Nutzung gestartet]) --> on[Gerät steuern<br/>Strom Laser: Einschalten]
  stopped([Nutzung beendet]) --> off[Gerät steuern<br/>Strom Laser: Ausschalten]
```

1. [Fügen Sie die Steckdose oder das Relais hinzu](devices/mqtt-devices.md). Bei Tasmota, Zigbee2MQTT und ESPHome tippen Sie fast nichts ein. Für jedes andere Relais legen Sie zwei Aktionen fest:

   | Aktion          | Topic                   | Nachricht |
   | --------------- | ----------------------- | --------- |
   | **Einschalten** | `werkstatt/laser/strom` | `ON`      |
   | **Ausschalten** | `werkstatt/laser/strom` | `OFF`     |

2. Meldet das Relais zurück, was es getan hat, tragen Sie dieses Topic unter **Das Gerät antwortet auf einem Topic** ein. Ohne es weiß Attraccess nur, dass die Nachricht gesendet wurde.
3. Öffnen Sie die Flows der Maschine und bauen Sie den Flow aus dem Bild.
4. Starten Sie eine Sitzung und sehen Sie nach, ob die Maschine Strom bekommt.

> [!NOTE]
> An einer Maschine für mehrere Personen gleichzeitig ergänzen Sie ein [Wenn auf `activeSessions`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen). Sonst wird die Maschine ausgeschaltet, während andere noch arbeiten.

## Beispiel 2: Temperaturwarnung

**Ziel:** Eine Nachricht bekommen, wenn ein 3D-Drucker zu heiß wird.

```mermaid
flowchart LR
  accTitle: Eine Temperatur über der Grenze sendet eine Nachricht
  sensor([Gerätezustand geändert<br/>Temperatur steigt über 250 °C]) --> notify[Gerät steuern<br/>Nachricht senden]
```

1. Legen Sie ein Gerät „3D-Drucker“ mit dem Zustand „Temperatur“ an:

   | Feld                  | Wert                                                            |
   | --------------------- | --------------------------------------------------------------- |
   | **Topic**             | `werkstatt/3ddrucker/temperatur`                                |
   | **Wo der Wert steht** | `value` bei `{"value": 42.5}`, leer bei der einfachen Zahl      |
   | **Art des Werts**     | **Zahl**, Einheit `°C`                                          |
   | **Veraltet nach**     | Etwas länger als die Zeit zwischen zwei Nachrichten des Sensors |

2. Starten Sie den Flow mit **Gerätezustand geändert**: „Temperatur“, **Steigt über Grenze**, Grenze `250`, Hysterese `10`. Er startet einmal über 250 °C und erst wieder, nachdem die Temperatur bei 240 °C oder weniger lag.
3. Senden Sie die Nachricht mit **Gerät steuern** und einem [Webdienst als Gerät](devices/http-devices.md#ein-gerät-mit-web-schnittstelle). Text: `{{device.deviceName}}: {{device.value}} {{device.unit}}`.
4. Ein stummer Sensor ist kein kühler Drucker: Ergänzen Sie einen zweiten Flow, der mit **Geräteerreichbarkeit geändert** startet und **Nicht erreichbar** und **Veraltet** meldet.

> [!WARNING]
> Das ist eine Benachrichtigung und kein Brandschutz.

## Beispiel 3: Mehrere Geräte beim Start einer Sitzung

**Ziel:** Maschine, Absaugung und Licht gemeinsam einschalten.

```mermaid
flowchart LR
  accTitle: Nutzung gestartet schaltet drei Geräte gleichzeitig ein
  started([Nutzung gestartet]) --> laser[Lasercutter<br/>Einschalten]
  started --> extraction[Absaugung<br/>Einschalten]
  started --> light[Raumlicht<br/>Einschalten]
```

1. Fügen Sie für jedes ein Gerät hinzu.
2. Verbinden Sie **Nutzung gestartet** mit drei Knoten **Gerät steuern**. Sie laufen gleichzeitig.
3. Lassen Sie **Bei Fehler** bei der Maschine auf **Flow abbrechen**, damit keine Sitzung ohne Strom startet. Beim Licht genügt **Protokollieren und weiter**.
4. Machen Sie dasselbe mit **Nutzung beendet** und **Ausschalten**.

Soll die Absaugung später anlaufen, setzen Sie einen Knoten [**Warten**](flows/node-types.md#warten) davor. Der Start der Sitzung wartet mit; halten Sie die Zeit kurz.

## Beispiel 4: Ein Gerät fragen und die Antwort verwenden

**Ziel:** Den Energiezähler einer Tasmota-Steckdose genau dann lesen, wenn eine Sitzung startet und endet.

Tasmota meldet den Zähler nur alle paar Minuten, antwortet aber sofort auf eine Frage:

```mermaid
sequenceDiagram
  accTitle: Attraccess fragt die Steckdose nach dem Zähler und bekommt die Antwort auf einem anderen Topic
  participant A as Attraccess
  participant P as Tasmota-Steckdose
  A->>P: cmnd/plug/STATUS: 10
  P-->>A: stat/plug/STATUS10: Zähler 12,71 kWh
```

1. Geben Sie dem Gerät eine Aktion „Nach dem Zähler fragen“:

   | Feld                                    | Wert                 |
   | --------------------------------------- | -------------------- |
   | **Topic**                               | `cmnd/plug/STATUS`   |
   | **Nachricht**                           | `10`                 |
   | **Das Gerät antwortet auf einem Topic** | `stat/plug/STATUS10` |

2. Rechnen Sie damit ab wie unter [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen) beschrieben, mit **Gerät steuern** anstelle von **Gerätezustand lesen** und `{{device.data.payload.StatusSNS.ENERGY.Total}}` als Wert.

## Beispiel 5: Auf jede Nachricht reagieren

**Ziel:** Bei jedem gescannten Code oder jedem fertigen Teil etwas tun.

Solche Nachrichten sind **Ereignisse**, keine Zustände: Derselbe Code zweimal bedeutet zwei Scans.

1. Fügen Sie dem Gerät ein [Ereignis](devices/mqtt-devices.md#ereignisse) mit dem Topic hinzu.
2. Starten Sie den Flow mit **Geräteereignis**.
3. Verwenden Sie die Nachricht als `{{device.data.payload}}`, bei JSON zum Beispiel als `{{device.data.payload.code}}`.
