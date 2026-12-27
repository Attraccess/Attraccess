# Matter: Geräte in Flows

<!-- llms-description: Matter-Geräte in Flows verwenden: eine Maschine schalten, Werte lesen, auf ein Türschloss reagieren, Energie abrechnen und was passiert, wenn ein Gerät nicht antwortet. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

In einem [Flow](flows/overview.md) funktioniert ein Matter-Gerät wie jedes andere Gerät: Es kann den Flow starten, einen Wert liefern oder geschaltet werden. Diese Seite erklärt, was bei Matter besonders ist. Die Knoten selbst finden Sie unter [Geräteknoten](flows/device-nodes.md).

```mermaid
flowchart LR
  accTitle: Eine Maschine beim Start einer Sitzung einschalten
  start[Jemand startet die Maschine] --> control[Gerät steuern: Steckdose ein]
  control -->|Erledigt| run[Die Sitzung beginnt]
  control -->|Fehlgeschlagen| msg[Jemanden benachrichtigen]
```

## Eine Maschine mit einer Steckdose schalten

1. Öffnen Sie die Maschine und ihre **Flows**.
2. Fügen Sie nach dem Knoten für den Beginn der Sitzung **Gerät steuern** hinzu.
3. Wählen Sie die Steckdose, das Teil (die einzelne Dose) und **Ein**.
4. Machen Sie dasselbe mit **Aus** nach dem Knoten für das Ende der Sitzung.
5. Speichern Sie den Flow und starten Sie die Maschine einmal, um zu sehen, ob es klappt.

Ein Gerät mit mehreren Dosen hat für jede ein **Teil**. **Gesamtes Gerät** enthält, was zu allen gehört, zum Beispiel die Batterie.

## Ein Gerät steuern

- Der Knoten ist **Erledigt**, wenn das Gerät meldet, dass es geschaltet hat. Ein Türschloss kann bis zu 30 Sekunden brauchen.
- Ohne klare Antwort ist der Knoten **Fehlgeschlagen**, obwohl das Gerät **vielleicht geschaltet hat**. Verbinden Sie **Fehlgeschlagen**, zum Beispiel mit einer Benachrichtigung.
- Attraccess sendet einen Befehl nie von selbst ein zweites Mal. Nur [nach einer Unterbrechung](devices/overview.md#nach-einer-unterbrechung) stellt es wieder her, was Flows zuletzt eingestellt haben.

> [!WARNING]
> **Bei Fehler** steht zu Beginn auf **Flow abbrechen**. Ist das Gerät nicht erreichbar, beginnt keine Sitzung, und eine laufende Sitzung **wird nicht beendet**. Siehe [Wenn ein Knoten fehlschlägt](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt).

> [!WARNING]
> Matter-Geräte sind **keine Sicherheitsfunktion**: Die Sicherheit von Menschen und Maschinen darf nie von einem Flow abhängen. Ein Flow **entriegelt auch Türen, ohne noch einmal zu fragen**. Prüfen Sie, wer ihn starten und bearbeiten darf.

## Einen Wert lesen

Unter **Lesen von** wählen Sie, wie aktuell der Wert sein muss:

| Auswahl                    | Geeignet für                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| **Gerät, jetzt**           | Abrechnung und alles, was genau sein muss. Das Gerät wird in diesem Moment gefragt.               |
| **Letzter bekannter Wert** | Batteriegeräte, die schlafen und nicht sofort antworten können. Nie für die Abrechnung verwenden. |

**Um die Energie einer Sitzung abzurechnen**, verwenden Sie den Wert **Energie: Bezogene Energie** (in kWh) mit **Gerät, jetzt** und folgen Sie der Anleitung [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen).

## Ereignisse eines Schlosses

Türschlösser können einen Flow mit dem Knoten [**Geräteereignis**](flows/device-nodes.md#geräteereignis) starten, zum Beispiel wenn jemand die Tür am Tastenfeld entriegelt. Die Werte stehen in `device.data`:

| Ereignis                     | Werte in `device.data`                                                     |
| ---------------------------- | -------------------------------------------------------------------------- |
| **Alarm**                    | `alarm`                                                                    |
| **Türzustand geändert**      | `doorState`                                                                |
| **Ver- oder entriegelt**     | `operationType`, `operationSource`, `userIndex`, `fabricIndex`             |
| **Vorgang fehlgeschlagen**   | dieselben und `operationError`                                             |
| **Schlossbenutzer geändert** | `dataType`, `dataOperation`, `operationSource`, `userIndex`, `fabricIndex` |

`{{device.data.operationSource}}` ist zum Beispiel `keypad`, wenn jemand das Tastenfeld benutzt hat. Eine PIN gehört nie zu einem Ereignis.

Ein Schloss bewahrt seine Ereignisse eine Weile auf. Mit **Auch bei Ereignissen starten, die während einer Trennung verpasst wurden** läuft der Flow auch für das, was geschah, während Attraccess nicht verbunden war, nur eben später.

## Wenn es nicht funktioniert

- **Das Gerät wurde zurückgesetzt oder neu hinzugefügt**: Wählen Sie es in jedem Knoten neu aus. Für Attraccess ist es ein neues Gerät.
- **Der Sidecar ist nicht verbunden**: Kein Matter-Gerät lässt sich lesen oder schalten, und keines startet einen Flow. Siehe [Wenn der Sidecar nicht verbunden ist](plugins/matter/admin-ui.md#wenn-der-sidecar-nicht-verbunden-ist).
- **Ein Gerät hinter einer Bridge fehlt oder ist nicht verfügbar**: Es ist ein Teil der Bridge. Prüfen Sie die Bridge und ihre App.
- **Ein Schloss lässt sich nicht entriegeln**: Es klemmt, oder es [verlangt eine PIN](plugins/matter/door-locks.md).

Um Flows zu bearbeiten, brauchen Sie die Berechtigung **Ressourcen bearbeiten**. Sie genügt für alle Matter-Geräte, auch für Türschlösser (siehe [Berechtigungen](plugins/matter/permissions.md)).
