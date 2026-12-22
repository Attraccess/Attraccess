# Geräteknoten

<!-- llms-description: Die sechs Flow-Knoten für Geräte (Auslöser, lesen, warten, steuern) mit Einstellungen, Ausgängen, genauen Daten, Grenzwerten, Unterbrechungen, Fehlern und Beispielen. -->

Sechs Flow-Knoten arbeiten mit jedem [Gerät](devices/overview.md), egal ob es von einem Plugin kommt (Shelly, Matter, WAGO), ein [Companion-PC](devices/companion.md) ist oder ein von Ihnen angelegtes [HTTP-Gerät](devices/http-devices.md) oder [MQTT-Gerät](devices/mqtt-devices.md) ist. Sie funktionieren in Ressourcen-Flows und in [globalen Flows](flows/global-flows.md) und stehen in der Knotenauswahl in der Gruppe **Geräte**.

| Knoten                                                          | Typ                            | Was er tut                                                                                   |
| --------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------- |
| [Gerätezustand geändert](#gerätezustand-geändert)               | `input.device.state-changed`   | Startet einen Flow, wenn sich ein Wert ändert oder eine Grenze überschreitet                 |
| [Geräteereignis](#geräteereignis)                               | `input.device.event`           | Startet einen Flow, wenn etwas passiert, etwa ein Tastendruck                                |
| [Geräteerreichbarkeit geändert](#geräteerreichbarkeit-geändert) | `input.device.health-changed`  | Startet einen Flow, wenn ein Gerät nicht mehr erreichbar, wieder erreichbar oder gestört ist |
| [Gerätezustand lesen](#gerätezustand-lesen)                     | `processing.device.read-state` | Liest einen Wert, etwa einen Energiezähler                                                   |
| [Auf Gerät warten](#auf-gerät-warten)                           | `processing.device.wait`       | Wartet auf einen Wert oder ein Ereignis                                                      |
| [Gerät steuern](#gerät-steuern)                                 | `output.device.control`        | Führt eine Aktion aus, etwa „Einschalten“                                                    |

> [!WARNING]
> **Ein Flow tut, was in ihm steht, ohne noch einmal zu fragen.** Ein „Entriegeln“ im Flow entriegelt die Tür, ohne Bestätigung und ohne eine Berechtigung des Plugins. Prüfen Sie, wer den Flow unter welchen Bedingungen auslösen kann. Flows sind **keine Sicherheitsfunktion**: Verlassen Sie sich nie darauf, dass ein Flow Menschen oder Maschinen schützt.

## Gemeinsame Einstellungen

Sie richten einen Knoten von oben nach unten ein. Jede Auswahl bestimmt, was Sie danach wählen können.

| Einstellung              | Bedeutung                                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerät**                | Ein beliebiges Gerät. Die Liste zeigt nur Geräte, die für diesen Knoten etwas anbieten                                                                                                                                                            |
| **Teil**                 | Der Teil des Geräts, etwa eine Dose einer Steckdosenleiste. Nur sichtbar, wenn es mehrere gibt                                                                                                                                                    |
| **Name des Ergebnisses** | Unter diesem Namen finden spätere Knoten das Ergebnis, normalerweise `device`. Vergeben Sie eigene Namen, wenn ein Flow mehrere Geräteknoten hat, etwa `meter` und `door`: Dann stehen `{{meter.value}}` und `{{door.value}}` beide zur Verfügung |

Der Name hat bis zu 64 Buchstaben, Ziffern, `_` oder `-` und beginnt nicht mit einer Ziffer. `resource`, `variables`, `flowError` und Wörter der Vorlagensprache wie `this` und `true` sind nicht erlaubt.

Selten benötigte Einstellungen stehen im eingeklappten Bereich **Erweitert** des [Knotendialogs](flows/flow-editor.md#knoten-konfigurieren): **Name des Ergebnisses**, **Bei Fehler**, **Hysterese**, **Mindestzeit zwischen zwei Starts**, **Auch den aktuellen Wert nach einer Unterbrechung prüfen**, **Auch bei Ereignissen starten, die während einer Trennung verpasst wurden**, **Verbindungsverlust zum MQTT-Server ignorieren** und **Auch den Zustand beim Start von Attraccess prüfen**. Der Bereich öffnet sich von selbst, wenn eine davon von ihrem Standardwert abweicht.

Ein Flow mit einem unvollständigen Knoten lässt sich speichern. Der Knoten ist aber markiert und schlägt fehl, wenn er läuft; ein unvollständiger Auslöser startet nichts. Läuft ein Plugin gerade nicht, behält der Knoten seine Einstellungen und lässt sich trotzdem speichern.

## Gerätezustand geändert

Startet einen Flow, wenn sich ein Wert ändert.

| Einstellung                                                 | Bedeutung                                                                                                                                                                                            |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zustand**                                                 | Der Wert, um den es geht                                                                                                                                                                             |
| **Starten bei**                                             | **Jede Änderung**, **Wechselt zu** (einem bestimmten Wert; nicht bei Zahlen), **Steigt über Grenze** oder **Fällt unter Grenze** (nur bei Zahlen)                                                    |
| **Zielwert**                                                | Für **Wechselt zu**                                                                                                                                                                                  |
| **Grenze**                                                  | In der Einheit des Zustands. Ein Wert genau auf der Grenze liegt weder darüber noch darunter                                                                                                         |
| **Hysterese**                                               | Wie weit der Wert zurückgehen muss, bevor der Flow erneut starten kann. Normalerweise 0                                                                                                              |
| **Mindeständerung**                                         | Für Zahlen mit **Jede Änderung**. Kleinere Änderungen starten den Flow nicht. Gemessen ab dem Wert, der ihn zuletzt gestartet hat; viele kleine Schritte zählen also zusammen. Normalerweise 0       |
| **Mindestzeit zwischen zwei Starts**                        | Normalerweise 0. Änderungen dazwischen starten den Flow nicht. Eine überschrittene Grenze geht nicht verloren: Der Flow startet nach Ablauf der Zeit, wenn der Wert dann noch auf dieser Seite liegt |
| **Auch den aktuellen Wert nach einer Unterbrechung prüfen** | Normalerweise aus. Siehe [Nach einer Unterbrechung](#nach-einer-unterbrechung)                                                                                                                       |

### Grenzen und Hysterese

Eine Grenze startet den Flow **einmal je Überschreitung**, nicht bei jedem Wert darüber. Bei **Steigt über Grenze** 100 W und einer Hysterese von 20 W startet der Flow bei 101 W. Erneut starten kann er erst, nachdem die Leistung bei 80 W oder weniger lag. Ohne Hysterese kann ein Wert, der um die Grenze schwankt, den Flow immer wieder starten.

Legen Sie Grenzen mit deutlichem Abstand zu den üblichen Werten fest. Lesen Sie die Leistung einige Male ab, während die Maschine arbeitet und während sie leerläuft, und wählen Sie die Hysterese größer als die Schwankungen.

### Was als Änderung zählt

Nur eine Änderung, die Attraccess miterlebt hat:

- Der **erste bekannte Wert** ist der Ausgangspunkt und startet nichts. Das gilt nach einem Start von Attraccess oder des Plugins, nach einer wiederhergestellten Verbindung und wenn der Knoten neu ist, geändert wurde oder sein Flow wieder eingeschaltet wird.
- Ein Wert, der **nicht verfügbar** oder veraltet ist oder von einem gestörten Gerät kommt, wird ignoriert. Er ist nie 0 und nie eine Überschreitung.
- Sinkt ein **Zähler**, weil das Gerät neu gestartet oder zurückgesetzt wurde, entsteht nur ein neuer Ausgangspunkt.

### Nach einer Unterbrechung

Was sich geändert hat, während das Gerät nicht verbunden war, startet normalerweise nichts. Schalten Sie **Auch den aktuellen Wert nach einer Unterbrechung prüfen** ein, damit der erste Wert danach geprüft wird:

- **Wechselt zu**, **Steigt über** und **Fällt unter**: Der Flow startet, wenn die Bedingung jetzt erfüllt ist und der Knoten das noch nicht wusste. Das wird auch nach jedem Start von Attraccess geprüft: **Ist die Bedingung bei einem Neustart erfüllt, startet der Flow noch einmal.**
- **Jede Änderung**: Der Flow startet, wenn der Wert vom letzten bekannten vor der Unterbrechung abweicht. Nicht nach einem Neustart von Attraccess, denn darüber hinweg wird nichts gemerkt.

Ein solcher Start hat `"observation": "current"`.

> [!WARNING]
> Ein Flow kann sich selbst immer wieder starten:
>
> - **Jede Änderung** startet einen Flow, der dasselbe Gerät schaltet. Nehmen Sie stattdessen **Wechselt zu**, und schalten Sie nicht auf den Wert zurück, der den Flow startet.
> - **Jede Änderung** einer Zahl startet einen Flow, der denselben Wert mit **Gerät, jetzt** liest: Der neue Messwert weicht ein wenig ab und zählt als nächste Änderung. Nehmen Sie den Wert, den der Auslöser schon mitliefert, oder legen Sie eine **Mindeständerung** fest.

Kommt ein Flow nicht hinterher, bleiben höchstens 1.000 unfertige Durchläufe je Knoten bestehen. Weitere Starts entfallen, mit einer Warnung im Serverprotokoll.

## Geräteereignis

Startet einen Flow, wenn am Gerät etwas passiert.

| Einstellung                                                                  | Bedeutung                                                                                                                                                                           |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ereignis**                                                                 | Was das Gerät anbietet, etwa ein Tastendruck, ein Alarm eines Schlosses oder eine Nachricht                                                                                         |
| Filter                                                                       | Manche Ereignisse lassen sich eingrenzen, etwa ein Alarm nach seiner Art oder ein USB-Gerät nach seiner Hersteller-ID. Leer oder **Beliebig** heißt: jedes                          |
| **Auch bei Ereignissen starten, die während einer Trennung verpasst wurden** | Nur bei Geräten, die nachträglich davon berichten können, etwa Matter-Türschlössern. Normalerweise aus. Der Start kann dann viel später kommen und hat `"observation": "recovered"` |

Dasselbe Ereignis startet einen Flow nur einmal, auch wenn das Gerät es zweimal sendet.

## Geräteerreichbarkeit geändert

Startet einen Flow, wenn ein Gerät erreichbar wird oder nicht mehr erreichbar ist.

**Starten bei** ist **Jede Änderung** oder **Wechselt zu einem von**. Wählen Sie dafür die Zustände: **Erreichbar**, **Im Ruhezustand**, **Veraltet**, **Nicht erreichbar**, **Störung**.

Der Flow startet nur bei einem Wechsel zwischen zwei bekannten Zuständen. „Unbekannt“, etwa nach einem Start von Attraccess, startet nichts und wird übersprungen.

| Einstellung                                           | Bedeutung                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Auch den Zustand beim Start von Attraccess prüfen** | Nur bei **Wechselt zu einem von**. Startet den Flow, wenn der erste bekannte Zustand nach einem Start von Attraccess einer der gewählten ist. Das gilt auch nach einem Neustart oder einer Unterbrechung des Plugins, der Flow kann also für denselben Zustand erneut starten. `previousHealth` ist dann `null`. Beim Speichern oder Einschalten des Flows wird nicht geprüft. Normalerweise aus |
| **Verbindungsverlust zum MQTT-Server ignorieren**     | Nur bei MQTT-Geräten. Ein Gerät gilt als nicht erreichbar, solange Attraccess keine Verbindung zu seinem MQTT-Server hat. Schalten Sie dies ein, wenn nur das den Flow starten soll, was das Gerät selbst meldet. Normalerweise aus                                                                                                                                                              |

## Gerätezustand lesen

Liest einen Wert und gibt ihn weiter.

| Einstellung    | Bedeutung                                                                                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zustand**    | Der Wert, der gelesen wird                                                                                                                                                                               |
| **Lesen von**  | **Gerät, jetzt** fragt das Gerät und wartet bis zu 5 Sekunden. **Ein älterer Wert kommt dabei nie als Ersatz.** **Letzter bekannter Wert** nimmt, was Attraccess schon weiß, außer der Wert ist veraltet |
| **Bei Fehler** | Siehe [Wenn ein Knoten fehlschlägt](#wenn-ein-knoten-fehlschlägt)                                                                                                                                        |

**Gerät, jetzt** gibt es nur, wo sich das Gerät fragen lässt: bei Matter, Shelly und Ihren HTTP-Geräten. Ein Wert über MQTT, ein WAGO-Kanal und ein PC melden sich nur von selbst. Dort nimmt der Knoten immer den zuletzt gemeldeten Wert.

| Ausgang             | Wann                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Ausgabe**         | Es gibt einen Wert                                                                                                                 |
| **Nicht verfügbar** | Es gibt keinen brauchbaren Wert: Das Gerät ist offline, hat nicht geantwortet oder der Wert ist veraltet. `reason` nennt den Grund |
| **Fehlgeschlagen**  | Der Knoten selbst schlug fehl, etwa weil das Gerät gelöscht wurde, und **Bei Fehler** steht auf **Fehlerausgang nutzen**           |

## Auf Gerät warten

Wartet, bis etwas zutrifft oder passiert, und macht dann weiter.

| Einstellung                       | Bedeutung                                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Warten auf**                    | **Einen Zustand** oder **Ein Ereignis**                                                                                               |
| **Bedingung**, **Vergleichswert** | Bei einem Zustand: **Ist gleich**, bei Zahlen auch **Über** und **Unter**. Passt der Wert schon, geht der Flow sofort weiter          |
| **Ereignis** und Filter           | Bei einem Ereignis: Das nächste zählt. Ereignisse vor dem Warten und solche, die während einer Trennung verpasst wurden, zählen nicht |
| **Zeitlimit**                     | Normalerweise 30 Sekunden, höchstens 24 Tage                                                                                          |
| **Wenn die Zeit um ist**          | **Am Ausgang für Zeitlimit weiter** (normal) oder **Als Fehler werten**                                                               |
| **Bei Fehler**                    | Siehe [Wenn ein Knoten fehlschlägt](#wenn-ein-knoten-fehlschlägt)                                                                     |

| Ausgang            | Wann                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Ausgabe**        | Der Wert passt oder das Ereignis ist passiert                                                                                       |
| **Zeit ist um**    | Es kam nicht rechtzeitig dazu, auch wenn das Gerät die ganze Zeit offline war                                                       |
| **Fehlgeschlagen** | Der Knoten selbst schlug fehl, etwa weil das Gerät inzwischen gelöscht wurde, und **Bei Fehler** steht auf **Fehlerausgang nutzen** |

> [!IMPORTANT]
> **Was den Flow ausgelöst hat, wartet mit.** In einem Flow, der eine Sitzung startet oder beendet oder eine Tür öffnet, wartet die Person. An einer [gemeinsam genutzten Maschine](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen) warten auch alle anderen. Halten Sie das Zeitlimit dort kurz.

Ein Neustart von Attraccess beendet das Warten; es geht danach nicht weiter.

Um einen Befehl zu senden und auf die Antwort eines Geräts zu warten, nehmen Sie nicht zwei Knoten. Geben Sie der Aktion [ein Antwort-Topic](devices/mqtt-devices.md#aktionen): Ein Gerät antwortet oft, bevor der zweite Knoten zuhört.

## Gerät steuern

Führt eine Aktion aus.

| Einstellung             | Bedeutung                                                                                                                                                                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Teile**               | Ein oder mehrere Teile. Alle führen die Aktion gleichzeitig aus                                                                                                                                                                                                                         |
| **Aktion**              | Eine Aktion, die jeder gewählte Teil anbietet                                                                                                                                                                                                                                           |
| Die Eingaben der Aktion | Zum Beispiel eine Helligkeit. Wählen Sie einen festen Wert oder **Wert aus dem Flow nutzen** und geben Sie eine Vorlage wie `{{meter.value}}` ein. Eine Zahl wird auf den nächsten Schritt des Geräts gerundet; ein Wert außerhalb des erlaubten Bereichs lässt den Knoten fehlschlagen |
| **Bei Fehler**          | Siehe [Wenn ein Knoten fehlschlägt](#wenn-ein-knoten-fehlschlägt)                                                                                                                                                                                                                       |

| Ausgang            | Wann                                                                                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Erledigt**       | Das Gerät hat die Aktion bestätigt. Manche Geräte können nicht bestätigen, etwa ein PC oder eine einfache MQTT-Nachricht: Dann heißt **Erledigt** nur, dass der Befehl gesendet wurde, und `outcome` ist `sent` |
| **Fehlgeschlagen** | Alles andere, wenn **Bei Fehler** auf **Fehlerausgang nutzen** steht: Das Gerät hat abgelehnt, war nicht erreichbar oder hat nicht rechtzeitig bestätigt, obwohl es das kann                                    |

| `outcome`     | Bedeutung                                                                                          | Ausgang            |
| ------------- | -------------------------------------------------------------------------------------------------- | ------------------ |
| `confirmed`   | Das Gerät hat es getan                                                                             | **Erledigt**       |
| `sent`        | Gesendet; dieses Gerät bestätigt diese Aktion nicht                                                | **Erledigt**       |
| `unconfirmed` | Gesendet, aber die Bestätigung kam nicht rechtzeitig. **Das Gerät kann es getan haben oder nicht** | **Fehlgeschlagen** |
| `rejected`    | Das Gerät hat abgelehnt                                                                            | **Fehlgeschlagen** |
| `unreachable` | Das Gerät war nicht erreichbar, nichts wurde getan                                                 | **Fehlgeschlagen** |
| `refused`     | Attraccess hat nicht gesendet, etwa weil eine Eingabe nicht erlaubt ist                            | **Fehlgeschlagen** |

Bei mehreren Teilen zählt das schlechteste Ergebnis. `parts` enthält das Ergebnis jedes Teils.

Eine Aktion wird **nie wiederholt**, weder nach einem Zeitlimit noch nach einem Fehler: Ein zweimal gesendetes „Umschalten“ würde sich selbst aufheben.

## Wenn ein Knoten fehlschlägt

**Gerätezustand lesen**, **Auf Gerät warten** und **Gerät steuern** haben die Einstellung **Bei Fehler**:

| Auswahl                       | Ergebnis                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Flow abbrechen** (normal)   | Der Flow endet mit einem Fehler. In einem Flow, der eine Sitzung startet oder beendet oder eine Tür öffnet, **schlägt auch das fehl** |
| **Fehlerausgang nutzen**      | Der Flow geht bei **Fehlgeschlagen** weiter. Verbinden Sie diesen Ausgang; ohne Verbindung endet der Zweig dort einfach               |
| **Protokollieren und weiter** | Der Flow geht am normalen Ausgang weiter, obwohl es fehlschlug. Für Dinge, auf die es nicht ankommt, etwa eine Benachrichtigung       |

Bei den letzten beiden steht unter dem Namen des Ergebnisses, was über den Fehler bekannt ist (`available: false`, ein leerer `value`, `outcome`, `reason`). So geht nie ein früherer Wert als der neue durch. Zusätzlich enthält `{{flowError.message}}` den Fehlertext und `flowError.kind` einen dieser Werte: `transport-dispatch` (nicht erreichbar), `acknowledgement-timeout` (keine Bestätigung, oder die Zeit eines Wartens ist um), `controller-rejection` (das Gerät hat abgelehnt) und `node-failure`.

Kein Wert (**Nicht verfügbar**) und das Ende eines Wartens (**Zeit ist um**) sind keine Fehler: Sie haben eigene Ausgänge. Ist dort nichts verbunden, endet der Zweig.

## Was die Knoten weitergeben

Jeder Knoten behält alle Daten, die hereinkamen, und setzt ein Objekt unter dem **Namen des Ergebnisses**. Ein älteres Objekt mit diesem Namen wird ganz ersetzt. Die Beispiele verwenden den Namen `device`.

Jedes Ergebnis hat `provider` und `deviceId` (wie Attraccess das Gerät führt), `deviceName` und `part`. `part` ist `main` bei einem Gerät mit nur einem Teil und `null` bei einer geänderten Erreichbarkeit und bei einer Aktion auf mehreren Teilen.

### Ergebnis mit einem Zustand

Von **Gerätezustand geändert**, **Gerätezustand lesen** und **Auf Gerät warten**:

```json
{
  "device": {
    "provider": "shelly",
    "deviceId": "A8032AB12345",
    "deviceName": "Steckdose Laser",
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

| Feld            | Bedeutung                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `available`     | Ob es einen brauchbaren Wert gibt                                                                                    |
| `value`         | Eine Zahl, `true` oder `false` oder ein Text. **`null`, wenn `available` falsch ist, nie 0**                         |
| `unit`          | Zum Beispiel `kWh`, `W`, `°C` oder `null`                                                                            |
| `observedAt`    | Wann der Wert beobachtet wurde                                                                                       |
| `freshness`     | `fresh`, `stale` (veraltet) oder `unknown`. `stale` sagt dasselbe als wahr oder falsch                               |
| `quality`       | `good` oder `inferred`, wenn Attraccess den Wert geschlossen hat, etwa „gesperrt“ nach einem Sperrbefehl an einen PC |
| `reason`        | Warum es keinen Wert gibt, etwa `device_unreachable`, `timeout`, `stale`, `not_reported`                             |
| `lastKnown`     | Wenn es keinen Wert gibt, aber ein älterer bekannt ist: `{ "value": …, "observedAt": … }`                            |
| `previousValue` | Nur **Gerätezustand geändert**: der Wert davor. Bei **Jede Änderung** der Wert, ab dem die Änderung gemessen wird    |
| `observation`   | Nur Auslöser: `live`, oder `current` nach einer Unterbrechung                                                        |
| `outcome`       | Nur **Auf Gerät warten**: `matched` oder `timeout`                                                                   |

### Ergebnis mit einem Ereignis

Von **Geräteereignis** und **Auf Gerät warten**:

```json
{
  "device": {
    "provider": "mqtt",
    "deviceId": "3f0c9c0e-6a1b-4c7e-9d58-2b1f0e7a4c65",
    "deviceName": "Etikettendrucker",
    "part": "main",
    "event": "printed",
    "eventId": null,
    "data": { "topic": "printer/done", "payload": { "pages": 2 } },
    "observedAt": "2026-12-12T14:00:00.000Z",
    "observation": "live"
  }
}
```

`eventId` ist `null`, außer das Gerät gibt seinen Ereignissen eine ID, wie Matter-Türschlösser, WAGO-Störungen und Nachrichten, die ein MQTT-Server aufbewahrt. Verlassen Sie sich bei gewöhnlichen MQTT-Nachrichten nicht darauf. `data` hängt vom Gerät ab: bei einer MQTT-Nachricht `topic` und `payload`, bei einem PC die Angaben des [Companion-Ereignisses](devices/companion.md#ereignisse), bei einem Schloss die Angaben des [Schlossereignisses](plugins/matter/flow-node.md#ereignisse-eines-schlosses). Endet ein Warten ohne das Ereignis, sind `eventId`, `data` und `observedAt` `null`, und `outcome` ist `timeout`.

### Ergebnis mit einer geänderten Erreichbarkeit

```json
{
  "device": {
    "provider": "matter",
    "deviceId": "12",
    "deviceName": "Steckdose Werkstatt",
    "part": null,
    "health": "unreachable",
    "previousHealth": "reachable",
    "reason": "…",
    "since": "2026-12-12T14:00:00.000Z"
  }
}
```

`health` ist `reachable`, `sleeping`, `stale`, `unreachable` oder `faulted`. `previousHealth` ist ebenfalls einer dieser Werte oder `null`, wenn der Flow für den ersten gefundenen Zustand gestartet ist (**Auch den Zustand beim Start von Attraccess prüfen**). `reason` nennt die Ursache, die das Gerät oder sein Plugin angibt, oder ist `null`.

### Ergebnis einer Aktion

```json
{
  "device": {
    "provider": "http",
    "deviceId": "3f0c9c0e-6a1b-4c7e-9d58-2b1f0e7a4c65",
    "deviceName": "Relaisbox",
    "part": "main",
    "action": "switch-on",
    "outcome": "confirmed",
    "reason": null,
    "data": { "relay": { "on": true } }
  }
}
```

`data` ist, was das Gerät geantwortet hat: bei einer HTTP-Aktion die Antwort (JSON oder Text; `null` bei einem Fehlerstatus), bei einer MQTT-Aktion mit Antwort-Topic `topic` und `payload`, sonst was das Plugin mitgibt oder `null`. Bei mehreren Teilen nennt `parts` für jeden `part`, `outcome`, `reason` und `data`.

## Beispiele

### Strom für eine Sitzung einschalten

1. **Nutzung gestartet** → **Gerät steuern**: die Steckdose, Aktion **Einschalten**. Lassen Sie **Flow abbrechen** stehen: Antwortet die Steckdose nicht, startet die Sitzung nicht.
2. **Nutzung beendet** → **Gerät steuern**: **Ausschalten**. Mit **Protokollieren und weiter** kann die Person die Sitzung auch beenden, wenn die Steckdose nicht antwortet.

An einer Maschine für mehrere Personen ergänzen Sie ein **Wenn** auf [`activeSessions`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen).

### Läuft die Maschine?

Zwei Knoten **Gerätezustand geändert** auf der Leistung der Steckdose:

- **Steigt über Grenze** 100 W, Hysterese 20 W → [**Betriebsbeginn aufzeichnen**](flows/node-types.md#betriebsbeginn-aufzeichnen)
- **Fällt unter Grenze** 20 W, Hysterese 20 W → [**Betriebsende aufzeichnen**](flows/node-types.md#betriebsende-aufzeichnen)

### Die Energie einer Sitzung abrechnen

Siehe [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen).

### Benachrichtigen, wenn ein Gerät offline ist

**Geräteerreichbarkeit geändert**, **Wechselt zu einem von**: **Nicht erreichbar** → **Gerät steuern** mit einem [Webdienst, den Sie angelegt haben](devices/http-devices.md#ein-gerät-mit-web-schnittstelle), und dem Text `{{device.deviceName}} ist seit {{device.since}} nicht erreichbar`.

### Die Tür nur öffnen, wenn die Maschine steht

**Tür entriegelt** → **Gerätezustand lesen** des Eingangs „Läuft“ der Maschine, Name `machine` → **Wenn** Pfad `machine.value` `=` `false` → **Wahr** → **Gerät steuern**: Entriegeln. Verbinden Sie **Nicht verfügbar** mit einem Knoten [**Fehler**](flows/node-types.md#fehler), damit die Tür zu bleibt, wenn es niemand weiß. Das ist ein Komfort und keine Sicherheitsfunktion.

## Siehe auch

- [Geräte](devices/overview.md) -- Was ein Gerät ist, die Geräteseite
- [HTTP-Geräte](devices/http-devices.md) -- Webdienste und Geräte mit Web-Schnittstelle
- [MQTT-Geräte](devices/mqtt-devices.md) -- Geräte an einem MQTT-Server
- [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md) -- Ergebnisse in späteren Knoten verwenden
- [Knotentypen](flows/node-types.md) -- Alle anderen Knoten
