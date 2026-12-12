# Shelly: Zustands-Flow-Knoten

<!-- llms-description: Die Shelly-Flow-Knoten, die einen Flow beim Schalten eines Ausgangs oder beim Überschreiten einer Leistungsgrenze starten und den Energiezähler eines Shelly zur Abrechnung einer Sitzung lesen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Shelly** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Das Shelly-Plugin ergänzt [Flows](flows/overview.md) um drei Knoten. Sie funktionieren in Ressourcen-Flows und in
[globalen Flows](flows/global-flows.md):

| Knoten                                                                    | Art      | Was er tut                                                                                      |
| ------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| [Shelly control](plugins/shelly/overview.md#flow-knoten-shelly-steuerung) | Aktion   | Schaltet einen Ausgang                                                                          |
| [Shelly state changed](#shelly-state-changed)                             | Auslöser | Startet einen Flow, wenn ein Ausgang schaltet oder sich seine Leistung oder Energie ändert      |
| [Shelly read state](#shelly-read-state)                                   | Aktion   | Liest einen Ausgang, seine Leistung oder seinen Energiezähler, etwa um eine Sitzung abzurechnen |

Diese Seite beschreibt die letzten beiden. Unter [Beispiele](#beispiele) finden Sie eine abgerechnete Sitzung und eine
Leistungsgrenze.

## Gerät, Teil und Wert

Beide Knoten arbeiten mit einem Wert eines Geräts. Von oben nach unten:

| Einstellung | Was Sie wählen                                                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Gerät**   | Ein Gerät aus dem Register. Fügen Sie es zuerst auf der Shelly-Seite hinzu                                                                                                                                                     |
| **Teil**    | **Art** (zum Beispiel **Schaltausgang**, ein Licht, ein Rollladen oder ein Zähler) und **Welches**, wie das Gerät sie meldet. Gibt es nur eines, ist es vorausgewählt. Ein Dreiphasenzähler bietet die Summe und jede Phase an |
| **Wert**    | **Ausgang** (ein oder aus), **Leistung (W)** oder **Energiezähler (kWh)**: nur, was das Teil meldet. Ein Shelly ohne Leistungsmessung bietet weder Leistung noch Energie an                                                    |

Energie ist immer in kWh und Leistung in W, egal in welcher Einheit das Gerät selbst zählt. Einige Shellys ohne
Messung, etwa der Gen1 Shelly 1, melden trotzdem eine Leistung: den festen Wert aus ihren eigenen Einstellungen, keine
Messung.

Die Einstellungen eines Knotens lassen sich nur speichern, wenn alle gesetzt und gültig sind und das Gerät das gewählte
Teil und den gewählten Wert hat. Ist das Gerät gerade nicht lesbar, bleibt die gespeicherte Wahl stehen und lässt sich
speichern.

Wird das Gerät später aus dem Register gelöscht oder verliert es das Teil, markiert das Speichern des Flows den Knoten
mit einem Fehler und nennt den Grund. Ein solcher Flow wird trotzdem gespeichert: Bis Sie den Knoten korrigieren, startet
**Shelly state changed** nichts, und **Shelly read state** liefert keinen Wert.

## Shelly state changed

Startet einen Flow, wenn sich ein Wert ändert.

| Einstellung                                                      | Bedeutung                                                                                                                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Starten bei**: **Jede Änderung**                               | Jeder neue Wert. Bei Zahlen lässt die **Mindeständerung** (Standard 0) kleinere Änderungen aus, gemessen ab dem Wert, der den Flow zuletzt gestartet hat           |
| **Starten bei**: **Wechselt zu**                                 | Für **Ausgang**: Er wechselt zu **Ein** oder **Aus**                                                                                                               |
| **Starten bei**: **Steigt über Grenze** / **Fällt unter Grenze** | Für Zahlen: Der Wert überschreitet oder unterschreitet die **Grenze**, in der angezeigten Einheit. Ein Wert genau auf der Grenze liegt weder darüber noch darunter |
| **Hysterese**                                                    | Wie weit der Wert hinter die Grenze zurückgehen muss, bevor der Flow erneut starten kann (Standard 0)                                                              |
| **Auch den aktuellen Wert nach dem (Neu-)Verbinden prüfen**      | Standardmäßig aus. Siehe [Was als Änderung zählt](#was-als-Änderung-zählt)                                                                                         |

Der Flow startet **einmal pro Überschreitung**. Bei einer Grenze von 100 W und einer Hysterese von 10 W startet
**Steigt über Grenze** bei 101 W und erst dann wieder, wenn die Leistung zwischendurch bei 90 W oder weniger lag.

- **Jede Änderung** des Energiezählers oder der Leistung einer laufenden Maschine startet den Flow sehr oft. Legen Sie
  eine **Mindeständerung** fest oder nutzen Sie eine Grenze.
- Ein Flow, der denselben Shelly schaltet, der ihn startet, kann sich immer wieder selbst starten. Nutzen Sie
  **Wechselt zu** statt **Jede Änderung** und schalten Sie nie auf den Wert zurück, der den Flow startet.

### Was als Änderung zählt

Nur eine Änderung, die Attraccess miterlebt hat:

- Der **erste bekannte Wert** ist der Ausgangswert und startet nichts: nach dem Start von Attraccess oder des Plugins
  und nach dem Hinzufügen des Knotens oder einer Änderung seiner Einstellungen. Ein neu gespeicherter Knoten wird nach
  wenigen Sekunden berücksichtigt, spätestens nach etwa 30.
- Der erste Wert nach einer Lücke setzt den Ausgangswert neu und startet nichts. Eine Lücke ist jede Zeit ohne Wert: Das
  Gerät war offline, hat eine Abfrage nicht beantwortet oder keinen brauchbaren Wert geliefert.
- Ein fehlender Wert gilt nie als 0 oder aus und nie als Überschreitung.

Schalten Sie **Auch den aktuellen Wert nach dem (Neu-)Verbinden prüfen** ein, damit der Flow auch einmal startet, wenn
der erste Wert nach einem Start oder einer Neuverbindung die Bedingung erfüllt und der Knoten das noch nicht wusste. In
der Ausgabe steht dann `"observation": "current"`. Das Gedächtnis des Knotens übersteht keinen Neustart. Deshalb
**startet ein Neustart von Attraccess den Flow noch einmal, solange die Bedingung erfüllt ist**. Bei **Jede Änderung**
gilt das nur für einen Wert, der von einem früher bekannten abweicht, also nicht nach einem Neustart.

Kommt ein Flow nicht hinterher, behält Attraccess höchstens 1.000 unfertige Läufe pro Knoten. Weitere Starts entfallen,
mit einer Warnung im Server-Log, bis die Hälfte davon beendet ist.

### Wie Attraccess das Gerät beobachtet

Attraccess beobachtet nur Geräte, die ein Knoten **Shelly state changed** nennt, auch in ausgeschalteten Flows. Am Gerät
wird nichts geändert; es braucht weder MQTT noch Cloud noch ein Skript.

- **Ab Gen2** melden Geräte Änderungen selbst, über eine Verbindung, die Attraccess zum Gerät offen hält
  (`ws://<Adresse>/rpc`), meist innerhalb von ein bis zwei Sekunden. Wie oft ein Gerät Leistung und Energie meldet,
  bestimmt das Gerät.
- **Gen1**-Geräte können das nicht. Attraccess fragt sie alle 5 Sekunden ab (`GET /status`). Eine Änderung fällt deshalb
  bis zu etwa 5 Sekunden später auf, und ein Ausgang, der dazwischen ein- und wieder ausgeschaltet wird, **bleibt
  unbemerkt**.
- Bei beiden kann eine kurze Leistungsspitze zwischen zwei Meldungen oder Abfragen unbemerkt bleiben.
- Antwortet ein Gerät nicht, versucht es Attraccess nach einer wachsenden Pause von bis zu einer Minute erneut. Fehlt
  das Admin-Passwort oder wird es abgelehnt, versucht es Attraccess erst wieder, wenn Sie
  [das aktuelle hinterlegt haben](plugins/shelly/overview.md#admin-passwörter).

## Shelly read state

Liest einen Wert und gibt ihn weiter. Der Knoten fragt das Gerät in diesem Moment und wartet höchstens 5 Sekunden. Er
gibt stattdessen **nie** einen älteren Wert aus.

| Ausgang         | Wann                                                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **output**      | Der Wert ist bekannt                                                                                                                          |
| **unavailable** | Kein brauchbarer Wert, etwa weil das Gerät offline ist; `shelly.reason` nennt den Grund                                                       |
| **failure**     | Der Knoten selbst ist gescheitert, etwa weil das Gerät aus dem Register gelöscht wurde, und **Bei Fehler** steht auf **Fehlerausgang nutzen** |

**Bei Fehler** bietet dieselbe Auswahl wie bei
[Shelly control](plugins/shelly/overview.md#flow-knoten-shelly-steuerung). Mit **Protokollieren und weiter** macht ein
Knoten, der selbst scheitert, am Ausgang **output** ohne Wert weiter: `shelly.available` ist false, `shelly.value` ist
`null`, und `flowError.message` nennt den Grund. Nutzen Sie das nicht für die Abrechnung.

## Ausgabe dieser Knoten

Jeder Knoten gibt die Payload weiter und setzt ein Objekt `shelly`, das ein früheres ersetzt. In späteren Knoten nutzen
Sie es zum Beispiel als `{{shelly.value}}`.

```json
{
  "shelly": {
    "available": true,
    "value": 12.345678,
    "unit": "kWh",
    "capability": "energy",
    "deviceId": 3,
    "component": { "kind": "switch", "id": 0 },
    "deviceName": "Steckdose Werkstatt",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "source": "device_read",
    "reason": null
  }
}
```

| Feld         | Bedeutung                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `available`  | Ob es einen brauchbaren Wert gibt                                                                               |
| `value`      | Eine Zahl in `unit` oder true oder false. **`null`, wann immer `available` false ist, nie 0**                   |
| `unit`       | `kWh`, `W` oder `null`                                                                                          |
| `capability` | `output`, `power` oder `energy`                                                                                 |
| `observedAt` | Wann Attraccess den Wert bekommen hat, nach der eigenen Uhr; `null`, wenn das Gerät keinen Status geliefert hat |
| `source`     | `device_read` (Attraccess hat das Gerät gefragt) oder `subscription` (das Gerät hat ihn gemeldet)               |
| `reason`     | Warum es keinen Wert gibt: siehe unten                                                                          |

| `reason`                                                                           | Bedeutung                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `device_unreachable`, `timeout`                                                    | Das Gerät ist offline, hat eine andere Adresse oder antwortet zu langsam. Auch nach **Protokollieren und weiter**, wenn der Knoten selbst fehlgeschlagen ist, etwa weil das Gerät gelöscht wurde: siehe `flowError.message` |
| `password_missing`, `password_rejected`                                            | Das Gerät ist geschützt; hinterlegen Sie das aktuelle Admin-Passwort                                                                                                                                                        |
| `generation_unknown`                                                               | Prüfen Sie das Gerät auf der Shelly-Seite erneut                                                                                                                                                                            |
| `device_error`                                                                     | Das Gerät hat mit einem Fehler geantwortet                                                                                                                                                                                  |
| `not_reported`, `null_from_device`, `malformed`, `out_of_range`, `invalid_reading` | Das Gerät hat geantwortet, aber ohne brauchbaren Wert für dieses Teil                                                                                                                                                       |

**Shelly state changed** ergänzt `previousValue` (bei **Jede Änderung** der Wert, ab dem die Änderung gemessen wird) und
`observation`: `live` oder `current`.

## Beispiele

### Eine Sitzung nach einem Shelly abrechnen

Ein Shelly mit Leistungsmessung kann die Quelle eines [Zählers](flows/energy-metering.md) sein. Verbinden Sie im Flow der
Ressource zwei Zweige:

```
Messung starten   → Shelly read state → Messung bereit   (Baseline-Wert: {{shelly.value}})
Messwert abfragen → Shelly read state → Zähler melden    (Kumulativer Zählerstand, Wert: {{shelly.value}})
```

1. Wählen Sie in beiden Knoten **Shelly read state** das Gerät, sein Teil und **Energiezähler (kWh)**.
2. Wählen Sie in allen vier Messknoten denselben Zähler. Die Werte sind in kWh: Legen Sie den Preis des Zählers pro kWh
   fest. Eine Umrechnung ist nicht nötig.

Antwortet das Gerät nicht, macht der Knoten am Ausgang **unavailable** weiter. Lassen Sie diesen Ausgang unverbunden: Der
Messschritt bekommt dann keine Messung und scheitert. Am Anfang beginnt die Sitzung nicht. Am Ende endet die Sitzung,
und die Kosten des Zählers bleiben **ausstehend**; sie werden nie mit 0 abgerechnet. Weil ein späterer Zählerstand auch
andere Nutzung enthalten kann, lassen sich ausstehende Kosten danach nicht mehr erheben, sondern nur noch erlassen.

**Setzen Sie den Energiezähler eines Shelly, nach dem abgerechnet wird, nie zurück**, weder in seiner App noch in seiner
Weboberfläche. Ein Zählerstand unter der letzten Messung wird abgelehnt, und auch dann bleiben die Kosten der laufenden
Sitzung ausstehend. Hat der Zähler diese Messung wieder überholt, kann Attraccess das Zurücksetzen nicht erkennen, und es
wird **zu wenig abgerechnet**.

> [!WARNING]
> Gen1-Relais, -Steckdosen und -Lichter mit Leistungsmessung (zum Beispiel Shelly 1PM, 1L und Plug S) zählen nach jedem
> Neustart und jedem Stromausfall wieder ab 0. Nach einem Neustart während einer Sitzung bleiben deren Kosten deshalb
> ausstehend, oder es wird zu wenig abgerechnet, falls der Zähler die letzte Messung bis zur nächsten wieder überholt
> hat. Nutzen Sie dort, wo Stromausfälle wahrscheinlich sind, ein Gerät, das seinen Zählerstand behält.
> Gen1-Energiezähler (EM, 3EM) behalten ihre Summen.

### Auf eine Leistungsgrenze reagieren

Zwei Knoten **Shelly state changed** auf **Leistung (W)** der Steckdose einer Maschine:

- **Steigt über Grenze** 100 W mit einer Hysterese von 20 W → zum Beispiel **Shelly control**: Absaugung ein (an einem
  anderen Shelly)
- **Fällt unter Grenze** 20 W mit einer Hysterese von 20 W → Absaugung aus

Wählen Sie die Grenzen zwischen der Leistung, die die Maschine im Leerlauf zieht, und der beim Arbeiten. Bei vielen
Maschinen schwankt die Leistung im Betrieb: Lesen Sie sie einige Male unter Last und im Leerlauf ab, halten Sie beide
Grenzen deutlich von diesen Werten entfernt, und wählen Sie eine Hysterese, die größer ist als die Schwankung. Sonst
kann ein einziger Lauf den Flow mehrmals starten.

## Sicherheit

- Die Knoten laufen als System: Wer den Flow bearbeiten darf (`resources.update`), kann damit jedes Gerät des Registers
  lesen.
- Ein **Gen1**-Gerät bekommt sein Admin-Passwort per HTTP-Basic-Authentifizierung, die jeder im lokalen Netz mitlesen
  kann. Solange ein Knoten **Shelly state changed** das Gerät nennt, wird das Passwort **bei jeder Abfrage** gesendet,
  also alle 5 Sekunden. Betreiben Sie solche Geräte in einem getrennten Netz.
- Geräte ab Gen2 bekommen das Passwort selbst nie (Digest). Die Werte, die sie melden, sind nicht verschlüsselt.
