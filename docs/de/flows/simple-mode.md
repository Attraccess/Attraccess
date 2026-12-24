# Einfacher Modus

<!-- llms-description: Wie der einfache Modus den Flow einer Maschine mit einem kurzen Formular einrichtet (Geräte schalten, Zustand überwachen) und wie Sie zur Arbeitsfläche wechseln. -->

Der einfache Modus richtet den Flow einer Maschine mit einem kurzen Formular ein: welche Geräte angehen, wenn jemand beginnt, und ausgehen, wenn die Nutzung endet. Neue Flows von Maschinen öffnen sich darin. Türen und [globale Flows](flows/global-flows.md) nutzen immer den [Flow-Editor](flows/flow-editor.md).

![Einfacher Modus: eine Steckdose, die bei Nutzungsbeginn ein- und bei Nutzungsende ausgeschaltet wird](../../_media/app/de/flows-simple-mode.webp)

## Das Formular ausfüllen

1. Öffnen Sie die **Einstellungen** der Maschine, dann **Flows**, und klicken Sie auf den Flow (oder auf **Flow erstellen**).
2. Klicken Sie auf **Bearbeiten**. Der Flow ist für alle pausiert, bis Sie fertig sind.
3. Klicken Sie auf **Gerät hinzufügen** und wählen Sie das Gerät. Hat es mehrere Teile, wählen Sie auch den Teil.
4. Wählen Sie je eine Aktion für **Bei Nutzungsbeginn** und **Bei Nutzungsende** oder **Nichts tun**. Mindestens eine der beiden braucht eine Aktion. Bei einer Steckdose sind Ein und Aus schon gewählt.
5. Fügen Sie bei Bedarf weitere Geräte hinzu. Derselbe Teil eines Geräts kann nur einmal in der Liste stehen.
6. Klicken Sie auf **Speichern**. Ab jetzt läuft der Flow.

Manche Aktionen brauchen weitere Angaben, etwa eine Helligkeit. Die Felder dafür erscheinen unter der Aktion. Stimmt mit einem gespeicherten Gerät etwas nicht, zum Beispiel weil es gelöscht wurde, steht das über dem Formular.

> [!WARNING]
> Auf einer Maschine, die mehrere Personen gleichzeitig nutzen können, schaltet der einfache Modus bei **jedem** Beginn und Ende. Das Gerät geht also aus, sobald die erste Person geht, während die anderen noch arbeiten. Nehmen Sie dafür [dieses Rezept](flows/recipes.md#für-eine-maschine-die-mehrere-gleichzeitig-nutzen).

## Den Zustand der Geräte überwachen

Haken Sie **Ressource als ungesund markieren, solange ein Gerät nicht erreichbar oder gestört ist** an, um die Maschine zu sperren, solange eines ihrer Geräte offline oder defekt ist:

- Niemand kann eine neue Sitzung beginnen, solange die Ressource [ungesund](resources/creating-resources.md) ist.
- Wer die Maschine betreut, bekommt nach der Karenzzeit eine Nachricht.
- Ist das Gerät wieder da, ist die Maschine von selbst wieder gesund.

Die Begründung an der Maschine nennt das Gerät, zum Beispiel _Laser-Steckdose is unreachable_.

## Zur Arbeitsfläche und zurück

Der Schalter **Erweitert** oben öffnet denselben Flow auf der Arbeitsfläche, wo Sie alles andere ergänzen können. Klicken Sie zuerst auf **Bearbeiten**: Der Schalter geht nur beim Bearbeiten.

| Wechsel                  | Was geschieht                                                                                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Einfach zu Erweitert** | Es geht nichts verloren. Bei ungespeicherten Änderungen wählen Sie **Speichern und wechseln** oder **Verwerfen und wechseln**                                   |
| **Erweitert zu Einfach** | Kann das Formular nicht alles zeigen, sagt eine Liste, was entfernt oder zurückgesetzt würde. **Entfernen und wechseln** bestätigt, **Abbrechen** ändert nichts |

Import, Export, Tests, Variablen und die [Flow-Logs](flows/flow-editor.md#ausführungsprotokolle) gibt es nur auf der Arbeitsfläche.

## Was dabei entsteht

```mermaid
flowchart LR
  accTitle: Die Knoten, die der einfache Modus für ein Gerät baut
  A["Nutzung gestartet"] --> B["Gerät steuern<br/>ein"]
  C["Nutzung beendet"] --> D["Gerät steuern<br/>aus"]
  E["Geräteerreichbarkeit geändert<br/>nicht erreichbar oder gestört"] --> F["Gesundheitszustand setzen<br/>ungesund"]
  G["Geräteerreichbarkeit geändert<br/>erreichbar"] --> H["Gesundheitszustand setzen<br/>gesund"]
```

Die letzten beiden Zeilen gibt es nur, wenn Sie den Zustand überwachen. Ein Flow, der etwas anderes enthält, öffnet sich auf der Arbeitsfläche, auch nach einer Änderung durch einen Import oder die API.

> [!NOTE]
> Bleibt die Maschine nach dem Wechsel zurück in den einfachen Modus ungesund, obwohl alle Geräte gehen, entfernen Sie den alten Eintrag an der Maschine mit **Als gesund markieren**.
