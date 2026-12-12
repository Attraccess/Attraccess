# Matter: Flow-Knoten

<!-- llms-description: Die sechs Matter-Flow-Knoten: ein Gerät steuern, Flows durch Schlossereignisse, Werte oder den Gerätezustand starten, Werte lesen (etwa Energiezähler für die Abrechnung) und darauf warten. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Das Matter-Plugin ergänzt [Flows](flows/overview.md) um sechs Knoten. Sie funktionieren in Ressourcen-Flows und in
[globalen Flows](flows/global-flows.md):

| Knoten                                                        | Art      | Was er tut                                                                                           |
| ------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| [Matter control](#matter-control)                             | Aktion   | Sendet einen Befehl an ein oder mehrere Teile eines Geräts                                           |
| [Matter state changed](#matter-state-changed)                 | Auslöser | Startet einen Flow, wenn ein Wert sich ändert, einen Zustand erreicht oder eine Grenze überschreitet |
| [Matter event](#matter-event)                                 | Auslöser | Startet einen Flow, wenn ein Türschloss ein Ereignis sendet, etwa einen Alarm                        |
| [Matter device health changed](#matter-device-health-changed) | Auslöser | Startet einen Flow, wenn ein Gerät nicht erreichbar, wieder erreichbar, veraltet oder gestört ist    |
| [Matter read state](#matter-read-state)                       | Aktion   | Liest einen Wert, etwa einen Energiezähler für die Abrechnung                                        |
| [Matter wait for state](#matter-wait-for-state)               | Aktion   | Wartet, bis ein Wert eine Bedingung erfüllt                                                          |

Die [Beispiele](#beispiele) zeigen eine gemessene und abgerechnete Sitzung, eine laufende und eine ruhende Maschine und
einen Hinweis auf ein nicht erreichbares Gerät.

## Matter control

Der Knoten **Matter control** sendet einen Befehl an ein Matter-Gerät und macht damit weiter, was das Gerät getan hat.
Damit schalten Sie zum Beispiel beim Start einer Nutzung die Absaugung einer Maschine ein, schließen abends ein Ventil
oder entriegeln eine Tür.

### Einstellungen

Sie richten den Knoten von oben nach unten ein. Jede Wahl schränkt die nächste ein:

| Einstellung    | Was Sie wählen                                                                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerät**      | Ein Gerät der Fabric. Ist der Sidecar nicht erreichbar, bleibt die Liste leer und sagt das.                                                                          |
| **Teile**      | Ein oder mehrere Teile des Geräts, etwa die Steckdosen einer Steckdosenleiste. Jedes gewählte Teil erhält den Befehl.                                                |
| **Befehl**     | Ein Befehl, den **jedes** gewählte Teil anbietet, benannt nach Profil und Befehl (etwa „Schalter (Ein/Aus): Ein“). Gerade nicht erreichbare Teile zählen mit.        |
| Argumente      | Die Argumente des Befehls, falls er welche hat: dieselben Felder, Bereiche und Auswahlmöglichkeiten wie auf der [Geräteseite](plugins/matter/admin-ui.md#bedienung). |
| **Bei Fehler** | Was passiert, wenn der Knoten selbst scheitert: **Flow abbrechen** (Standard), **Fehlerausgang nutzen** oder **Protokollieren und weiter**.                          |

Der Knoten zeigt Gerät, Teile und Befehl auf der Arbeitsfläche. Mit dem Befehl zeigt er den Warnhinweis, den dessen
Profil nennt, denselben wie die Geräteseite: bei einem Schlossbefehl den Warnhinweis zur physischen Sicherheit (der Flow
gewährt Zutritt zu einer Tür, also prüfen Sie, wer ihn auslösen kann, und seine Bedingungen), bei einem Schalter, einer
Leuchte oder einem anderen Aktor den Hinweis, dass er keine Sicherheitsfunktion ist.

Der Flow lässt sich nicht speichern, solange Gerät, ein Teil oder der Befehl fehlen. Er meldet auch ein Gerät, das die
Fabric verlassen hat, ein Teil, das es nicht mehr gibt, und ein Teil, das den Befehl nicht mehr anbietet. Ist der
Sidecar nicht erreichbar, bleibt die gespeicherte Wahl stehen.

### Ausgänge

| Ausgang       | Wann                                                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **confirmed** | Das Gerät hat den angeforderten Zustand gemeldet                                                                                                                                                                                                                               |
| **rejected**  | Das Gerät hat den Befehl abgelehnt oder meldet einen anderen Zustand                                                                                                                                                                                                           |
| **uncertain** | Keine klare Antwort: Das Gerät hat vielleicht gehandelt, vielleicht auch nicht. Dazu gehört ein Gerät, das am Ende des Bestätigungsfensters noch unterwegs ist, etwa ein Ventil, das noch meldet, dass es sich bewegt                                                          |
| **refused**   | Der Befehl wurde nicht gesendet: Attraccess hat ihn abgewiesen, etwa weil das Gerät nicht erreichbar ist, ein Schloss verklemmt ist (Grund `device_faulted`) oder eine PIN verlangt, oder er ließ sich nicht senden (der Sidecar ist nicht verbunden, keine Sitzung zum Gerät) |
| **failure**   | Der Knoten selbst ist gescheitert und **Bei Fehler** steht auf **Fehlerausgang nutzen**                                                                                                                                                                                        |

Bei mehreren Teilen folgt der Knoten dem **schlechtesten** Ergebnis: refused, dann rejected, dann uncertain. Mit
confirmed macht er nur weiter, wenn jedes Teil bestätigt hat. Die Teile werden gleichzeitig gesteuert.

Die Ergebnisse sind die eines [direkten Befehls](plugins/matter/data-model.md#phasen-und-ergebnisse), ebenso die
Wartezeiten: Ein Schloss kann bis zu 30 Sekunden für eine Antwort brauchen.

### Nie doppelt gesendet

Ein Befehl wird **nie wiederholt**: nicht nach einer Zeitüberschreitung, einem Verbindungsabbruch, einem Neustart oder
einer Wiederholung des Flow-Durchlaufs. Die Befehls-ID ergibt sich aus Flow-Durchlauf, Knoten und Teil, sodass ein
wiederholter Durchlauf den Befehl nicht noch einmal sendet. Läuft ein Knoten im selben Flow-Durchlauf zweimal, erhält er
für jedes Teil dieselbe Befehls-ID und sendet den Befehl deshalb nur einmal. Bauen Sie den Flow so, dass ein Ergebnis **uncertain**
behandelt wird, etwa indem jemand benachrichtigt wird.

### Payload

Der Knoten fügt der Payload ein Objekt `matter` hinzu und gibt alles andere weiter:

```json
{
  "matter": {
    "outcome": "confirmed",
    "command": "onOff.on",
    "nodeId": "12",
    "endpoints": [{ "endpointId": 1, "commandId": "…", "outcome": "confirmed", "result": "confirmed", "reason": null }]
  }
}
```

`result` ist das Ergebnis des Befehls (siehe [Phasen und Ergebnisse](plugins/matter/data-model.md#phasen-und-ergebnisse)),
`reason` der Grund, aus dem ein Teil abgewiesen wurde, oder `unexpected_error`, wenn ein Teil unerwartet fehlgeschlagen
ist: Dieses Teil gilt als abgewiesen (refused), wenn sein Befehl nie gesendet wurde, und erhält sonst das Ergebnis seines
Befehls (uncertain, solange es keines gibt). Alle Teile eines Durchlaufs teilen eine Korrelations-ID, die sich
aus dem Flow-Durchlauf ergibt, und die Audit-Einträge des Befehls tragen den Flow-Durchlauf und den Knoten
(`flowRunId`, `flowNodeId`), sodass sich die Befehle eines Durchlaufs gemeinsam finden lassen.

## Gemeinsame Einstellungen der übrigen Knoten

Die folgenden Knoten arbeiten mit einem Wert, einem Ereignis oder dem Zustand eines Geräts. Von oben nach unten:

| Einstellung | Was Sie wählen                                                                                                                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerät**   | Ein Gerät der Fabric, aus derselben Liste wie bei **Matter control**                                                                                                                                                                                        |
| **Teil**    | Ein Teil des Geräts. Aufgeführt sind nur Teile, die etwas für den Knoten anbieten, mit ihrer Bezeichnung oder dem, was sie sind. Das einzige Teil mit eigenen Werten ist vorausgewählt. **Gesamtes Gerät (0)** bietet an, was das Gerät als Ganzes betrifft |
| **Wert**    | Ein Wert, den das Teil anbietet, als „Profil: Wert“ mit seiner Einheit, etwa „Energie: Bezogene Energie (kWh)“: die Werte der [Profile](plugins/matter/profiles.md)                                                                                         |

Ein überbrücktes Gerät ist ein Teil seiner Bridge, und sein Wert **Erreichbar** lässt sich einzeln beobachten. Niemand
muss je eine Cluster- oder Attribut-ID kennen.

Ein Knoten bezeichnet sein Gerät mit der Matter-Node-ID und der Endpoint-Nummer. Er wechselt nie von selbst zu einem
anderen Gerät oder Teil: Nach einem Werksreset oder einer neuen Inbetriebnahme hat das Gerät eine neue Node-ID, wählen
Sie es dann neu aus.

Der Flow lässt sich nicht speichern, solange eine Einstellung fehlt oder ungültig ist, wenn das Gerät die Fabric
verlassen hat, wenn es das Teil nicht mehr gibt oder wenn das Teil den Wert oder das Ereignis nicht mehr anbietet. Ist
der Sidecar nicht erreichbar, bleibt die gespeicherte Wahl stehen.

## Matter state changed

Startet einen Flow, wenn sich ein Wert ändert.

| Einstellung                                                      | Bedeutung                                                                                                                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Starten bei**: **Jede Änderung**                               | Jeder neue Wert. Bei Zahlen lässt die **Mindeständerung** (Standard 0) kleinere Änderungen aus, gemessen ab dem Wert, der den Flow zuletzt gestartet hat           |
| **Starten bei**: **Wechselt zu**                                 | Für Ein/Aus- und Auswahlwerte: Der Wert wechselt zum gewählten                                                                                                     |
| **Starten bei**: **Steigt über Grenze** / **Fällt unter Grenze** | Für Zahlen: Der Wert überschreitet oder unterschreitet die **Grenze**, in der angezeigten Einheit. Ein Wert genau auf der Grenze liegt weder darüber noch darunter |
| **Hysterese**                                                    | Wie weit der Wert hinter die Grenze zurückgehen muss, bevor der Flow erneut starten kann (Standard 0)                                                              |
| **Auch den aktuellen Wert nach dem (Neu-)Verbinden prüfen**      | Standardmäßig aus. Siehe [Was als Änderung zählt](#was-als-Änderung-zählt)                                                                                         |

Der Flow startet **einmal pro Überschreitung**. Bei einer Grenze von 100 W und einer Hysterese von 10 W startet
**Steigt über Grenze** bei 101 W und erst dann wieder, wenn die Leistung zwischendurch bei 90 W oder weniger lag. Ohne
Hysterese kann ein Wert, der um die Grenze pendelt, den Flow oft starten.

### Was als Änderung zählt

Nur eine Änderung, die Attraccess miterlebt hat:

- Der **erste bekannte Wert** ist der Ausgangswert und startet nichts: nach dem Start von Attraccess oder des Plugins,
  nach dem Hinzufügen des Knotens oder einer Änderung seiner Einstellungen und nach dem Wiedereinschalten des Flows. Ein
  neu gespeicherter oder eingeschalteter Knoten wird nach wenigen Sekunden berücksichtigt (höchstens etwa zehn).
- Ein Wert, der eintrifft, weil die Verbindung zum Gerät oder zum Sidecar erneuert wurde, setzt den Ausgangswert neu und
  startet nichts.
- Ein unbekannter, veralteter oder ungültiger Wert wird übergangen. Er gilt nie als 0 und nie als Überschreitung.
- Ein Teil einer Bridge, das die Bridge selbst nicht erreicht, hat keinen brauchbaren Wert. Der erste Wert, nachdem es
  wieder erreichbar ist, ist der Ausgangswert.
- Ein Wert, den Attraccess vom Gerät liest, zählt wie ein gemeldeter. Eine Änderung geht also nicht verloren, wenn ein
  Knoten **Matter read state** sie zuerst sieht.

Schalten Sie **Auch den aktuellen Wert nach dem (Neu-)Verbinden prüfen** ein, damit der Flow auch einmal startet, wenn
der erste Wert nach einem Start oder einer Neuverbindung die Bedingung erfüllt und der Knoten das noch nicht wusste. In
der Ausgabe steht dann `"observation": "current"`. Das Gedächtnis des Knotens übersteht keinen Neustart. Deshalb
**startet ein Neustart von Attraccess den Flow noch einmal, solange die Bedingung erfüllt ist**. Bei **Jede Änderung**
gilt das nur für einen Wert, der von einem früher bekannten abweicht, also nicht nach einem Neustart.

> [!WARNING]
> Lassen Sie **Jede Änderung** keinen Flow starten, der denselben Wert mit **Matter read state** und **Gerät, jetzt** liest.
> Der gelesene Wert weicht meist etwas ab, zählt als nächste Änderung und startet den Flow erneut, ohne Ende. Setzen Sie
> eine **Mindeständerung**, nutzen Sie eine Grenze oder nehmen Sie den Wert, den der Auslöser schon weitergibt.

Kommt ein Flow nicht hinterher, behält Attraccess je Knoten höchstens 1.000 nicht abgeschlossene Durchläufe. Weitere
Starts entfallen, mit einer Warnung im Server-Log, bis die Hälfte davon abgeschlossen ist.

## Matter event

Startet einen Flow, wenn ein Türschloss ein Ereignis sendet. Andere Geräte senden keine Ereignisse, die einen Flow
starten können; der Knoten sagt das.

| Einstellung                                                                  | Bedeutung                                                                                                                                                                  |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ereignis**                                                                 | **Alarm**, **Türzustand geändert**, **Ver- oder entriegelt**, **Vorgang fehlgeschlagen** oder **Schlossbenutzer geändert**                                                 |
| **Welcher Alarm** (oder Türzustand, Vorgang, Fehler)                         | Standardmäßig **Beliebig**. **Schlossbenutzer geändert** hat keinen solchen Filter                                                                                         |
| **Auch bei Ereignissen starten, die während einer Trennung verpasst wurden** | Standardmäßig aus. Ein: startet auch einmal für jedes Ereignis, das geschah, während Attraccess getrennt war, möglicherweise viel später, mit `"observation": "recovered"` |

Jedes Ereignis startet den Flow höchstens einmal, auch wenn das Schloss es noch einmal sendet. Ereignisse aus der Zeit,
bevor Attraccess das Schloss zum ersten Mal beobachtet hat, starten nie einen Flow.

## Matter device health changed

Startet einen Flow, wenn sich der Zustand eines Geräts ändert: bei **Jede Änderung** oder bei **Wechselt zu einem von**
den gewählten Zuständen (**Erreichbar**, **Schläft**, **Veraltet**, **Nicht erreichbar**, **Störung**).

Er startet bei einem Wechsel zwischen zwei bekannten Zuständen. „Unbekannt“ startet nie einen Flow und wird beim
Vergleich übersprungen. Nichts startet, wenn der Sidecar getrennt ist oder das Gerät über Attraccess entfernt wird.
Ist der Zustand ein anderer, nachdem der Sidecar wieder verbunden ist, startet der Flow einmal, mit dem Zustand von vorher
als `previousState`.

## Matter read state

Liest einen Wert und gibt ihn weiter.

| Einstellung    | Bedeutung                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Lesen von**  | **Gerät, jetzt** (Standard) oder **Zuletzt gemeldeter Wert**                                                             |
| **Bei Fehler** | Was passiert, wenn der Knoten selbst scheitert, etwa weil das Gerät die Fabric verlassen hat: wie bei **Matter control** |

- **Gerät, jetzt** fragt das Gerät nach diesem Wert und wartet höchstens 5 Sekunden. Ohne Antwort macht der Knoten am
  Ausgang **unavailable** weiter. Er gibt stattdessen **nie** einen älteren Wert aus. Nutzen Sie das für die Abrechnung.
- **Zuletzt gemeldeter Wert** nimmt, was Attraccess schon weiß. Ist das unbekannt oder veraltet, macht der Knoten am
  Ausgang **unavailable** weiter. Batteriegeräte, die schlafen, können auf **Gerät, jetzt** nicht antworten. Nutzen Sie
  für sie diese Einstellung, aber nicht für die Abrechnung.

Ein Wert, den Attraccess selbst berechnet, etwa der Zustand des Geräts oder eines Schlosses, hat die Einstellung
**Lesen von** nicht. Beliebig viele Flows können dasselbe Gerät gleichzeitig lesen. Ein Teil, das seine
Bridge nicht erreicht, hat keinen brauchbaren Wert, mit dem Grund `device_unreachable`, auch wenn die Bridge noch mit dem
letzten antwortet.

Mit **Protokollieren und weiter** macht ein Knoten **Matter read state** oder **Matter wait for state**, der selbst
scheitert, am Ausgang **output** ohne Wert weiter: `matter.available` ist false, `matter.value` ist `null` und
`flowError.message` nennt den Grund. Nutzen Sie das nicht für die Abrechnung.

| Ausgang         | Wann                                                                                    |
| --------------- | --------------------------------------------------------------------------------------- |
| **output**      | Der Wert ist bekannt                                                                    |
| **unavailable** | Kein brauchbarer Wert; `matter.reason` nennt den Grund                                  |
| **failure**     | Der Knoten selbst ist gescheitert und **Bei Fehler** steht auf **Fehlerausgang nutzen** |

## Matter wait for state

Wartet, bis ein Wert eine Bedingung erfüllt, und macht dann weiter.

| Einstellung    | Bedeutung                                                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Bedingung**  | Zahlen: über, unter oder gleich einem Wert. Andere: gleich einer Auswahl. Auf Datumsangaben und Texte lässt sich nicht warten |
| **Zeitlimit**  | Von 1 Sekunde bis 24 Stunden, standardmäßig 30 Sekunden                                                                       |
| **Bei Fehler** | Was passiert, wenn der Knoten selbst scheitert                                                                                |

| Ausgang      | Wann                                                                                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **output**   | Der Wert hat die Bedingung erfüllt: sofort, wenn er es schon tut und nicht veraltet ist, sonst mit der ersten Meldung, die es tut. Nach einem Ausfall des Sidecars wird der Wert zuerst neu gelesen |
| **timeout**  | Er hat es nicht rechtzeitig getan, auch wenn das Gerät die ganze Zeit offline war                                                                                                                   |
| **detached** | Das Gerät hat die Fabric verlassen, oder es gibt das Teil oder den Wert nicht mehr, vor oder während des Wartens                                                                                    |
| **failure**  | Der Knoten selbst ist gescheitert und **Bei Fehler** steht auf **Fehlerausgang nutzen**                                                                                                             |

> [!IMPORTANT]
> Ein Warten hält auf, was den Flow gestartet hat. In einem Flow, der eine Sitzung startet oder beendet oder eine Tür
> öffnet, wartet diese Aktion mit. In einem Messzweig zählen Lesen und Warten zum Zeitlimit des Zweigs (standardmäßig
> 30 Sekunden).

Das Warten findet im Arbeitsspeicher statt. Ein Neustart von Attraccess beendet es, ohne weiterzumachen. Wird das Plugin
angehalten oder deaktiviert, endet der Durchlauf mit dem Fehler, dass das Warten abgebrochen wurde.

## Ausgabe dieser Knoten

Jeder Knoten gibt die Payload weiter und setzt ein Objekt `matter`, das ein früheres ersetzt. In späteren Knoten nutzen
Sie es zum Beispiel als `{{matter.value}}`.

**State changed**, **read** und **wait**:

```json
{
  "matter": {
    "available": true,
    "value": 12.345678,
    "unit": "kWh",
    "capability": "electricalEnergy.importedCumulative",
    "nodeId": "12",
    "endpointId": 1,
    "deviceName": "Steckdose Werkstatt",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "freshness": "fresh",
    "stale": false,
    "quality": "good",
    "source": "device_read",
    "reason": null,
    "lastKnown": null
  }
}
```

| Feld         | Bedeutung                                                                                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `available`  | Ob es einen brauchbaren Wert gibt                                                                                                                                                      |
| `value`      | Eine Zahl in `unit`, true oder false, oder ein fester Schlüssel wie `locked`. **`null`, wann immer `available` false ist, nie 0**                                                      |
| `unit`       | Der Code der Einheit, etwa `kWh`, `W` oder `Cel`, oder `null`                                                                                                                          |
| `observedAt` | Wann der Wert beobachtet wurde, nach der Uhr des Sidecars                                                                                                                              |
| `source`     | `device_read` (vom Gerät gelesen), `subscription` (von ihm gemeldet) oder `derived` (von Attraccess berechnet)                                                                         |
| `reason`     | Warum es keinen Wert gibt: `not_reported`, `null_from_device`, `malformed`, `out_of_range`, `unsupported_feature`, `stale`, `device_unreachable`, `timeout` oder `sidecar_unavailable` |
| `lastKnown`  | Wenn es keinen Wert gibt, aber ein älterer bekannt ist: `{ "value": …, "observedAt": … }`                                                                                              |

- **Matter state changed** ergänzt `previousValue` (bei **Jede Änderung** der Wert, ab dem die Änderung gemessen wird)
  und `observation`: `live` oder `current`.
- **Matter wait for state** ergänzt `outcome`: `matched`, `timeout` oder `detached`. Bei den letzten beiden ist
  `available` false.

**Matter event**: `data` enthält die Felder des Ereignisses mit lesbaren Namen. PINs und andere Zugangsdaten gehören nie
dazu.

```json
{
  "matter": {
    "eventId": "event:1:30:4711",
    "event": "doorLock.lockOperation",
    "nodeId": "30",
    "endpointId": 1,
    "deviceName": "Haustür",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "observation": "live",
    "data": { "operationType": "unlock", "operationSource": "keypad", "userIndex": 4, "fabricIndex": null }
  }
}
```

| Ereignis                      | Felder von `data`                                                          |
| ----------------------------- | -------------------------------------------------------------------------- |
| `doorLock.alarm`              | `alarm`                                                                    |
| `doorLock.doorStateChange`    | `doorState`                                                                |
| `doorLock.lockOperation`      | `operationType`, `operationSource`, `userIndex`, `fabricIndex`             |
| `doorLock.lockOperationError` | dieselben und `operationError`                                             |
| `doorLock.lockUserChange`     | `dataType`, `dataOperation`, `operationSource`, `userIndex`, `fabricIndex` |

**Matter device health changed**:

```json
{
  "matter": {
    "nodeId": "12",
    "deviceName": "Steckdose Werkstatt",
    "state": "unreachable",
    "previousState": "reachable",
    "reason": "subscription_lost",
    "fault": null,
    "since": "2026-12-12T14:00:00.000Z",
    "lastContactAt": "2026-12-12T13:58:30.000Z"
  }
}
```

## Beispiele

### Eine Sitzung nach einem Energiezähler abrechnen

Ein Gerät mit einem Gesamtzähler („Bezogene Energie“) kann die Quelle eines [Zählers](flows/energy-metering.md) sein.
Verbinden Sie im Flow der Ressource zwei Zweige:

```
Messung starten   → Matter read state → Messung bereit   (Basiswert: {{matter.value}})
Messwert abfragen → Matter read state → Zähler melden    (Modus total, Wert: {{matter.value}})
```

1. Wählen Sie in beiden Knoten **Matter read state** das Gerät, sein Teil und „Energie: Bezogene Energie (kWh)“ und
   lassen Sie **Lesen von** auf **Gerät, jetzt**.
2. Wählen Sie in allen vier Messknoten denselben Zähler. Die Werte sind in kWh: Legen Sie den Preis des Zählers pro kWh
   fest. Eine Umrechnung ist nicht nötig.
3. Lassen Sie **Gemessen am** leer. Die Uhr des Sidecars kann von der von Attraccess abweichen, und eine Messung aus der
   Zukunft wird abgelehnt.

Antwortet das Gerät nicht, macht der Knoten am Ausgang **unavailable** weiter. Lassen Sie diesen Ausgang unverbunden: Der
Messschritt bekommt dann keine Messung und scheitert. Am Anfang beginnt die Sitzung nicht. Am Ende endet
die Sitzung, und die Kosten des Zählers bleiben **ausstehend**. Weil ein späterer Zählerstand auch andere Nutzung
enthalten kann, lassen sich ausstehende Kosten danach nicht mehr erheben, sondern nur noch erlassen.

### Eine laufende Maschine von einer ruhenden unterscheiden

Zwei Knoten **Matter state changed** auf „Wirkleistung“ der Steckdose:

- **Steigt über Grenze** 100 W mit einer Hysterese von 20 W → zum Beispiel **Matter control**: Absaugung ein
- **Fällt unter Grenze** 20 W mit einer Hysterese von 20 W → Absaugung aus

Wählen Sie die Grenzen zwischen der Leistung, die die Maschine im Leerlauf zieht, und der beim Arbeiten.

### Benachrichtigen, wenn ein Gerät nicht erreichbar ist

**Matter device health changed** mit **Wechselt zu einem von**: **Nicht erreichbar** → ein Knoten, der benachrichtigt, zum
Beispiel mit dem Text `{{matter.deviceName}} ist seit {{matter.since}} nicht erreichbar`.

## Berechtigungen

Die Matter-Knoten brauchen keine Matter-Berechtigung. Sie laufen als System: Wer den Flow bearbeiten darf, entscheidet,
was sie tun; es gelten die [Flow-Berechtigungen](flows/overview.md). Das ist `resources.update`, wie beim WAGO-Plugin: Wer
sie hat, sieht in den Einstellungen der Knoten alle Matter-Geräte der Fabric, kann ihre Werte lesen, sieht
in den Durchläufen eines Flows, wer oder was ein Schloss bedient hat (die Quelle und die Nummer des Benutzers im Schloss),
und kann jedes davon steuern, auch Türschlösser, ohne einen Matter-Schlüssel (siehe [Matter: Berechtigungen](plugins/matter/permissions.md)). Es gibt keinen Bestätigungsschritt, Entriegeln und Tür
öffnen laufen also ohne Rückfrage. Denken Sie daran bei Flows, die eine Tür ver- oder entriegeln (siehe
[Matter: Türschlösser](plugins/matter/door-locks.md)).

Die Knoten verbinden auch ein Matter-Gerät mit einer Ressource: Die [Kachel Matter-Geräte](plugins/matter/overview.md#auf-der-ressourcenseite)
der Ressource listet die Geräte, die ihre Flows in einem der sechs Knoten nennen. Das Plugin findet diese Knoten und
startet Flows mit der Host-Berechtigung `TRIGGER_FLOWS`, die eine Administratorin oder ein Administrator beim Update auf
Version 0.5.3 oder neuer bestätigt.
