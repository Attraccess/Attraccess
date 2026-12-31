# Geräteknoten

<!-- llms-description: Die sechs Flow-Knoten für Geräte (Auslöser, lesen, warten, steuern) mit Einstellungen, Ausgängen, genauen Daten, Grenzen, Unterbrechungen und Fehlern. -->

Mit sechs Knoten reagiert ein Flow auf [Geräte](devices/overview.md), liest sie und schaltet sie. Sie arbeiten mit jedem Gerät: Steckdosen, Schlössern, Sensoren, PCs und Ihren eigenen [HTTP-](devices/http-devices.md) und [MQTT-Geräten](devices/mqtt-devices.md).

![Die Einstellungen des Knotens Gerät steuern](../../_media/app/de/flows-node-settings.webp)

| Ich möchte …                                                      | Knoten                                                          | Art          |
| ----------------------------------------------------------------- | --------------------------------------------------------------- | ------------ |
| starten, wenn sich ein Wert ändert oder eine Grenze überschreitet | [Gerätezustand geändert](#gerätezustand-geändert)               | Auslöser     |
| starten, wenn etwas passiert, etwa ein Tastendruck                | [Geräteereignis](#geräteereignis)                               | Auslöser     |
| starten, wenn ein Gerät ausfällt oder wiederkommt                 | [Geräteerreichbarkeit geändert](#geräteerreichbarkeit-geändert) | Auslöser     |
| einen Wert wissen, etwa den Stand eines Energiezählers            | [Gerätezustand lesen](#gerätezustand-lesen)                     | Verarbeitung |
| warten, bis ein Wert passt oder etwas passiert                    | [Auf Gerät warten](#auf-gerät-warten)                           | Verarbeitung |
| etwas schalten, entriegeln oder senden                            | [Gerät steuern](#gerät-steuern)                                 | Aktion       |

> [!WARNING]
> **Ein Flow tut, was in ihm steht, ohne noch einmal zu fragen.** Ein „Entriegeln“ im Flow entriegelt die Tür. Prüfen Sie, wer den Flow wann auslösen kann. Flows sind **keine Sicherheitsfunktion**.

## Gemeinsame Einstellungen

Füllen Sie einen Knoten von oben nach unten aus: zuerst das **Gerät**, dann den **Teil**, wenn es mehrere hat (etwa eine Dose einer Steckdosenleiste), dann, was geschehen soll.

Selten Benötigtes steht unter **Erweitert**. Dazu gehört der **Name des Ergebnisses**: Unter ihm finden spätere Knoten das Ergebnis, normalerweise `device`. Nutzt ein Flow mehrere Geräteknoten, geben Sie jedem einen Namen, etwa `meter` und `door`, und verwenden Sie `{{meter.value}}` und `{{door.value}}`. Ein Name hat bis zu 64 Buchstaben, Ziffern, `_` oder `-`.

Auch einen unvollständigen Knoten können Sie speichern. Er ist markiert; ein Auslöser startet dann nichts, und jeder andere Knoten schlägt fehl.

## Gerätezustand geändert

Startet einen Flow, wenn sich ein Wert ändert.

| Einstellung                                                 | Bedeutung                                                                                                                                    |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zustand**                                                 | Der Wert, um den es geht, etwa die Leistung                                                                                                  |
| **Starten bei**                                             | **Jede Änderung**, **Wechselt zu** einem bestimmten Wert oder bei Zahlen **Steigt über Grenze** und **Fällt unter Grenze**                   |
| **Zielwert**                                                | Für **Wechselt zu**                                                                                                                          |
| **Grenze**                                                  | In der Einheit des Werts. Genau auf der Grenze ist weder darüber noch darunter                                                               |
| **Mindeständerung**                                         | Bei Zahlen mit **Jede Änderung**. Kleinere Änderungen starten nichts. Viele kleine Schritte zählen zusammen                                  |
| **Hysterese**                                               | Wie weit der Wert zurückgehen muss, bevor der Flow erneut starten kann. Siehe unten                                                          |
| **Mindestzeit zwischen zwei Starts**                        | Änderungen dazwischen starten nichts. Eine überschrittene Grenze geht nicht verloren: Der Flow startet danach, wenn der Wert noch dort liegt |
| **Auch den aktuellen Wert nach einer Unterbrechung prüfen** | Normalerweise aus. Siehe [unten](#nach-einer-unterbrechung)                                                                                  |

### Grenzen und Hysterese

Eine Grenze startet den Flow **einmal je Überschreitung**. Ein Wert, der um die Grenze schwankt, würde ihn immer wieder starten. Das verhindert die Hysterese:

```mermaid
flowchart LR
  accTitle: Bei einer Grenze von 100 Watt und 20 Watt Hysterese startet der Flow bei 101 Watt und erst wieder, nachdem die Leistung bei höchstens 80 Watt war
  A["Leistung 101 W<br/><b>Flow startet</b>"] --> B["95 W, 104 W, 99 W<br/>nichts"] --> C["80 W oder weniger<br/>wieder bereit"] --> D["101 W<br/><b>Flow startet</b>"]
```

Das ist **Steigt über Grenze** 100 W mit einer Hysterese von 20 W. Lesen Sie die Leistung einige Male beim Arbeiten und im Leerlauf ab. Legen Sie die Grenze deutlich dazwischen, und wählen Sie die Hysterese größer als die Schwankungen.

### Was als Änderung zählt

Nur eine Änderung, die Attraccess selbst miterlebt hat:

- Der erste bekannte Wert ist nur der Ausgangspunkt. Das gilt nach einem Neustart, nach einer verlorenen Verbindung und nachdem Sie den Flow gespeichert oder eingeschaltet haben.
- Ein Wert, der nicht verfügbar oder veraltet ist, wird ignoriert. Er zählt nie als 0.
- Sinkt ein Zähler, weil das Gerät neu gestartet ist, entsteht nur ein neuer Ausgangspunkt.

### Nach einer Unterbrechung

Was sich geändert hat, während das Gerät nicht verbunden war, startet normalerweise nichts. Mit **Auch den aktuellen Wert nach einer Unterbrechung prüfen** wird der erste Wert danach geprüft:

- **Wechselt zu**, **Steigt über** und **Fällt unter** starten den Flow, wenn die Bedingung jetzt erfüllt ist. **Ist sie bei einem Neustart von Attraccess noch erfüllt, startet der Flow noch einmal.**
- **Jede Änderung** startet ihn, wenn der Wert vom letzten vor der Unterbrechung abweicht, aber nicht nach einem Neustart von Attraccess.

> [!WARNING]
> Ein Flow kann sich immer wieder selbst starten: zum Beispiel, wenn **Jede Änderung** einer Steckdose einen Flow startet, der diese Steckdose schaltet oder dieselbe Zahl noch einmal liest. Nehmen Sie stattdessen **Wechselt zu** oder eine **Mindeständerung**, und verwenden Sie den Wert, den der Auslöser schon mitliefert.

## Geräteereignis

Startet einen Flow, wenn am Gerät etwas passiert: Eine Taste wird gedrückt, ein Schloss meldet einen Alarm, eine Nachricht kommt an.

Wählen Sie das **Ereignis**. Manche Ereignisse haben Filter, etwa die Art des Alarms; leer oder **Beliebig** heißt alle. Dasselbe Ereignis startet einen Flow nur einmal.

Geräte, die Verpasstes nachträglich melden können, etwa Matter-Türschlösser, haben unter **Erweitert** die Einstellung **Auch bei Ereignissen starten, die während einer Trennung verpasst wurden**. Der Start kann dann viel später kommen.

## Geräteerreichbarkeit geändert

Startet einen Flow, wenn ein Gerät ausfällt, wiederkommt oder eine Störung meldet.

**Starten bei** ist **Jede Änderung** oder **Wechselt zu einem von**: **Erreichbar**, **Im Ruhezustand**, **Veraltet**, **Nicht erreichbar**, **Störung**. Ein Zustand, der noch nicht bekannt ist, startet nichts.

| Unter **Erweitert**                                   | Bedeutung                                                                                                                                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Auch den Zustand beim Start von Attraccess prüfen** | Für **Wechselt zu einem von**. Auch der erste Zustand nach einem Neustart von Attraccess oder des Plugins kann den Flow starten, er kann also für dasselbe Problem zweimal starten |
| **Verbindungsverlust zum MQTT-Server ignorieren**     | Für MQTT-Geräte. Sonst gelten sie alle als nicht erreichbar, solange die Verbindung zum Server fehlt                                                                               |

## Gerätezustand lesen

Liest einen Wert und gibt ihn weiter.

| Einstellung    | Bedeutung                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zustand**    | Der Wert, der gelesen wird                                                                                                                                       |
| **Lesen von**  | **Gerät, jetzt** fragt das Gerät und wartet bis zu 5 Sekunden, oder **Letzter bekannter Wert**. Nur bei Geräten, die sich fragen lassen: Matter, Shelly und HTTP |
| **Bei Fehler** | Siehe [Wenn ein Knoten fehlschlägt](#wenn-ein-knoten-fehlschlägt)                                                                                                |

Weiter geht es bei **Ausgabe** mit dem Wert oder bei **Nicht verfügbar**, wenn es keinen gibt, etwa weil das Gerät offline ist. Ein alter Wert gilt nie als neuer.

## Auf Gerät warten

Wartet, bis ein Wert passt oder etwas passiert, und macht dann weiter.

| Einstellung                       | Bedeutung                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Warten auf**                    | **Einen Zustand** oder **Ein Ereignis**                                                           |
| **Bedingung**, **Vergleichswert** | Bei einem Zustand: **Ist gleich**, **Über** oder **Unter**. Passt er schon, geht es sofort weiter |
| **Ereignis**                      | Es zählt das nächste, kein früheres                                                               |
| **Zeitlimit**                     | Normalerweise 30 Sekunden, höchstens 24 Tage                                                      |
| **Wenn die Zeit um ist**          | **Am Ausgang für Zeitlimit weiter** (**Zeit ist um**) oder **Als Fehler werten**                  |
| **Bei Fehler**                    | Siehe [Wenn ein Knoten fehlschlägt](#wenn-ein-knoten-fehlschlägt)                                 |

> [!WARNING]
> In einem Flow, der eine Sitzung beginnt oder beendet oder eine Tür öffnet, **wartet auch die Person**, an einer [gemeinsam genutzten Maschine](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen) sogar alle anderen. Halten Sie das Zeitlimit dort kurz.

Ein Neustart von Attraccess beendet das Warten. Um einen Befehl zu senden und auf die Antwort zu warten, nehmen Sie ein einziges **Gerät steuern** mit einem [Antwort-Topic](devices/mqtt-devices.md#aktionen), nicht zwei Knoten: Die Antwort kommt oft, bevor der zweite Knoten zuhört.

## Gerät steuern

Führt eine Aktion des Geräts aus, etwa einschalten, entriegeln oder eine Nachricht senden.

| Einstellung           | Bedeutung                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Teile**             | Einer oder mehrere. Alle tun gleichzeitig dasselbe                                                                                             |
| **Aktion**            | Was geschehen soll                                                                                                                             |
| Die Felder der Aktion | Zum Beispiel eine Helligkeit. Geben Sie einen festen Wert ein oder wählen Sie **Wert aus dem Flow nutzen** und schreiben Sie `{{meter.value}}` |
| **Bei Fehler**        | Siehe [Wenn ein Knoten fehlschlägt](#wenn-ein-knoten-fehlschlägt)                                                                              |

Weiter geht es bei **Erledigt**, wenn das Gerät bestätigt hat. Manche Geräte können nicht bestätigen, etwa ein PC oder eine einfache MQTT-Nachricht; dann heißt **Erledigt** nur „gesendet“.

Ein Flow wiederholt eine Aktion **nie von selbst**. Könnte ein Gerät bestätigen und tut es nicht, weiß niemand, ob es die Aktion ausgeführt hat, und der Knoten schlägt fehl.

Was ein Flow geschaltet oder eingestellt hat, bleibt gemerkt: War das Gerät weg und kommt zurück, [stellt Attraccess es wieder her](devices/overview.md#nach-einer-unterbrechung), ohne den Flow noch einmal auszuführen. Das können Sie für jedes Gerät ändern.

## Wenn ein Knoten fehlschlägt

**Gerätezustand lesen**, **Auf Gerät warten** und **Gerät steuern** haben unter **Erweitert** die Einstellung **Bei Fehler**:

| Auswahl                       | Was geschieht                                                                                  | Gut für                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Flow abbrechen** (Standard) | Der Flow endet. Beginn oder Ende der Sitzung oder die Türaktion **schlagen auch fehl**         | Strom ein zu Beginn: ohne Strom keine Sitzung |
| **Fehlerausgang nutzen**      | Der Flow geht bei **Fehlgeschlagen** weiter. Verbinden Sie diesen Ausgang, sonst endet er dort | Stattdessen etwas anderes tun                 |
| **Protokollieren und weiter** | Der Flow geht weiter, als hätte es geklappt                                                    | Nachrichten, Strom aus am Ende                |

Mit **Flow abbrechen** am Ende einer Sitzung kann man es [erneut versuchen, und der zweite Fehlversuch beendet die Sitzung trotzdem](resources/usage-tracking.md#wenn-sich-eine-sitzung-nicht-beenden-lässt), je nach Einstellung der Maschine. Ein [iPad](devices/companion-ipad.md), das am Ende gesperrt wird, braucht immer **Flow abbrechen**.

**Nicht verfügbar** und **Zeit ist um** sind keine Fehler. Ist dort nichts verbunden, endet der Flow an dieser Stelle einfach.

## Was die Knoten weitergeben

Der Rest dieser Seite ist zum Nachschlagen für alle, die die Ergebnisse in Vorlagen oder im Knoten **Wenn** verwenden.

Ein Knoten behält alle Daten, die bei ihm ankamen, und ergänzt ein Objekt unter dem **Namen des Ergebnisses**; ein älteres mit diesem Namen wird ersetzt. Jedes Ergebnis hat `deviceName`, `provider`, `deviceId` und `part`.

### Ergebnis mit einem Zustand

Von **Gerätezustand geändert**, **Gerätezustand lesen** und **Auf Gerät warten**:

```json
{
  "device": {
    "deviceName": "Laser-Steckdose",
    "provider": "shelly",
    "deviceId": "A8032AB12345",
    "part": "switch:0",
    "state": "energy",
    "available": true,
    "value": 12.345678,
    "unit": "kWh",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "freshness": "fresh",
    "stale": false,
    "quality": "good",
    "reason": null,
    "lastKnown": null
  }
}
```

| Feld                 | Bedeutung                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `value`              | Eine Zahl, `true`, `false` oder ein Text. **`null`, wenn es keinen brauchbaren Wert gibt, nie 0** |
| `available`          | Ob es einen brauchbaren Wert gibt                                                                 |
| `unit`               | Etwa `kWh` oder `°C`, oder `null`                                                                 |
| `observedAt`         | Wann gemessen wurde                                                                               |
| `freshness`, `stale` | `fresh`, `stale` (veraltet) oder `unknown`                                                        |
| `quality`            | `good` oder `inferred`, wenn Attraccess den Wert erschlossen hat                                  |
| `reason`             | Warum es keinen Wert gibt: `device_unreachable`, `timeout`, `stale`, `not_reported` …             |
| `lastKnown`          | Ein älterer Wert, wenn es keinen brauchbaren gibt: `value` und `observedAt`                       |
| `previousValue`      | Nur **Gerätezustand geändert**: der Wert davor                                                    |
| `observation`        | Nur bei Auslösern: `live` oder nach einer Unterbrechung `current`                                 |
| `outcome`            | Nur **Auf Gerät warten**: `matched` oder `timeout`                                                |

### Ergebnis mit einem Ereignis

Von **Geräteereignis** und **Auf Gerät warten**:

```json
{
  "device": {
    "deviceName": "Ausweisdrucker",
    "provider": "mqtt",
    "deviceId": "3f0c9c0e-6a1b-4c7e-9d58-2b1f0e7a4c65",
    "part": "main",
    "event": "printed",
    "eventId": null,
    "data": { "topic": "printer/done", "payload": { "pages": 2 } },
    "observedAt": "2026-12-12T14:00:00.000Z",
    "observation": "live"
  }
}
```

`data` hängt vom Gerät ab: `topic` und `payload` bei einer MQTT-Nachricht, die Angaben des [Companion-Ereignisses](devices/companion.md) bei einem PC oder des [Schloss-Ereignisses](plugins/matter/flow-node.md) bei einem Schloss. `eventId` ist oft `null`. `observation` ist `recovered` bei einem nachträglich gemeldeten Ereignis. Endet ein Warten ohne das Ereignis, ist `data` `null` und `outcome` `timeout`.

### Ergebnis mit einer geänderten Erreichbarkeit

`health` und `previousHealth` sind `reachable`, `sleeping`, `stale`, `unreachable` oder `faulted`. `since` ist der Zeitpunkt der Änderung, `reason` die Ursache, wenn das Gerät eine nennt. `part` ist `null`. Beim ersten Zustand nach einem Start von Attraccess ist `previousHealth` `null`.

### Ergebnis einer Aktion

`action` ist die Aktion, `data` die Antwort des Geräts (bei einer HTTP-Aktion die Antwort, bei einer MQTT-Aktion mit Antwort-Topic `topic` und `payload`) und `outcome` einer dieser Werte:

| `outcome`     | Bedeutung                                                             | Ausgang            |
| ------------- | --------------------------------------------------------------------- | ------------------ |
| `confirmed`   | Das Gerät hat es getan                                                | **Erledigt**       |
| `sent`        | Gesendet. Dieses Gerät bestätigt nicht                                | **Erledigt**       |
| `unconfirmed` | Keine rechtzeitige Bestätigung. **Es kann geschehen sein oder nicht** | **Fehlgeschlagen** |
| `rejected`    | Das Gerät hat abgelehnt                                               | **Fehlgeschlagen** |
| `unreachable` | Nicht erreicht, es ist nichts geschehen                               | **Fehlgeschlagen** |
| `refused`     | Attraccess hat nicht gesendet, etwa weil ein Wert nicht erlaubt ist   | **Fehlgeschlagen** |

Bei mehreren Teilen zählt das schlechteste Ergebnis, und `parts` enthält das Ergebnis jedes Teils.

### Nach einem Fehler

Mit **Fehlerausgang nutzen** oder **Protokollieren und weiter** enthält das Ergebnis, was bekannt ist (`available`, `outcome`, `reason`), und `flowError.message` den Fehlertext. `flowError.kind` ist `transport-dispatch` (nicht erreicht), `acknowledgement-timeout` (keine Bestätigung oder Zeit um), `controller-rejection` (abgelehnt) oder `node-failure`.

## Beispiele

Siehe die [Rezepte](flows/recipes.md) und [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen). Noch zwei:

**Nachricht, wenn ein Gerät offline ist:** **Geräteerreichbarkeit geändert**, **Wechselt zu einem von** **Nicht erreichbar** → **Gerät steuern** mit Ihrem Chat und dem Text `{{device.deviceName}} ist offline seit {{device.since}}`.

**Die Tür nur öffnen, wenn die Maschine steht:** **Tür entriegelt** → **Gerätezustand lesen** des Eingangs „Läuft“, Name `machine` → **Wenn** `machine.value` ist gleich `false` → **Wahr** → **Gerät steuern**: entriegeln. Verbinden Sie **Nicht verfügbar** mit einem Knoten [**Fehler**](flows/node-types.md#fehler), damit die Tür verriegelt bleibt, wenn niemand es weiß. Das ist Komfort, keine Sicherheitsfunktion.
