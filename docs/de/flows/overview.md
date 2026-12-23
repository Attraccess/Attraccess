# Flows & Automatisierung

<!-- llms-description: Was Flows sind, wie Sie den ersten im einfachen Modus bauen und wie die Flows einer Ressource und globale Flows zusammenspielen. -->

Ein Flow tut etwas von selbst, wenn etwas anderes passiert: Er schaltet den Strom ein, wenn eine Sitzung beginnt, oder schreibt in Ihren Chat, wenn eine Tür geöffnet wird. Sie zeichnen ihn als Kästen, die mit Linien verbunden sind. Programmieren müssen Sie dafür nicht.

![Ein Flow im Editor: Der Beginn einer Sitzung schaltet zwei Steckdosen ein, das Ende schaltet sie aus](../../_media/app/de/flows-editor.webp)

> [!WARNING]
> Flows sind keine Sicherheitsfunktion. Verlassen Sie sich nie darauf, dass ein Flow Menschen oder Maschinen schützt. Ein Flow entriegelt auch Türen und schaltet Maschinen, ohne noch einmal zu fragen.

## Wie ein Flow funktioniert

```mermaid
flowchart LR
  accTitle: Ein Auslöser startet den Flow, Schritte dazwischen prüfen oder warten, Aktionen tun etwas
  A["Etwas passiert<br/><i>eine Sitzung beginnt</i>"] --> B["Prüfen, lesen, warten<br/><i>wenn nötig</i>"] --> C["Etwas tun<br/><i>Steckdose einschalten</i>"]
```

Jeder Kasten heißt **Knoten**. Der erste ist der **Auslöser**: Er startet den Flow. Die Linien geben Daten weiter, zum Beispiel, wer die Sitzung begonnen hat.

## Ihr erster Flow

Dieser Flow schaltet eine Steckdose ein, wenn jemand die Maschine startet, und wieder aus, wenn die Nutzung endet. Die Steckdose muss schon als [Gerät](devices/overview.md) angelegt sein.

1. Öffnen Sie die Maschine und ihre **Einstellungen**.
2. Öffnen Sie **Flows** und klicken Sie auf **Flow erstellen**.
3. Geben Sie einen Namen ein, zum Beispiel „Strom“, und bestätigen Sie. Der Flow öffnet sich im [einfachen Modus](flows/simple-mode.md).
4. Klicken Sie auf **Bearbeiten**.
5. Klicken Sie auf **Gerät hinzufügen** und wählen Sie die Steckdose.
6. Wählen Sie, was **Bei Nutzungsbeginn** und **Bei Nutzungsende** geschehen soll.
7. Klicken Sie auf **Speichern**.

Starten Sie eine Sitzung und sehen Sie nach, ob es klappt. Für alles Weitere schalten Sie **Erweitert** ein und zeichnen den Flow im [Flow-Editor](flows/flow-editor.md). Unter [Rezepte](flows/recipes.md) finden Sie Flows zum Nachbauen.

> [!NOTE]
> Um Flows zu sehen und zu ändern, brauchen Sie die Berechtigung `resources.update`.

## Flows einer Ressource

Eine Ressource kann beliebig viele Flows haben, zum Beispiel einen für den Strom und einen für Nachrichten. Sie stehen in den Einstellungen der Ressource unter **Flows**.

![Die Flows einer Maschine mit Name, Schalter und Zahl der Knoten](../../_media/app/de/flows-list.webp)

- Ein Klick auf eine Zeile öffnet den Flow. Das Menü **⋮** bietet **Im Editor öffnen**, **Details bearbeiten** und **Löschen**. Beim Löschen verschwinden auch die Knoten und die eigenen Variablen des Flows.
- **Alle eingeschalteten Flows reagieren** gleichzeitig auf jedes Ereignis der Ressource.
- **Ein ausgeschalteter Flow läuft nie.** Seine Tasten verschwinden, seine Geräte und Zeiten starten nichts. Ein Durchlauf, der schon begonnen hat, wird zu Ende geführt.
- Beginnt oder endet eine Sitzung oder wird eine Tür benutzt, wartet die Person, bis die Flows fertig sind. Schlägt ein Schritt fehl, der auf **Flow abbrechen** steht, **schlagen auch Beginn, Ende oder Türaktion fehl**. Siehe [Wenn ein Knoten fehlschlägt](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt).
- Flows können Werte über [Variablen](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen) teilen und mit [An Flow senden](flows/node-types.md#an-flow-senden) aneinander übergeben.

## Ressourcen-Flow oder globaler Flow?

|                     | Flow einer Ressource                                | [Globaler Flow](flows/global-flows.md)      |
| ------------------- | --------------------------------------------------- | ------------------------------------------- |
| Reagiert auf        | Diese eine Maschine oder Tür                        | Jede Maschine und Tür                       |
| Sie finden ihn      | In den Einstellungen der Ressource, **Flows**       | **Geräte** → **Flows**                      |
| Gut für             | Strom, Absaugung, Zähler                            | Nachrichten und Regeln, die überall gelten  |
| Wenn er fehlschlägt | Kann Beginn und Ende an dieser Ressource verhindern | Kann Beginn und Ende **überall** verhindern |

## Welche Seite brauche ich?

- [Einfacher Modus](flows/simple-mode.md): Geräte mit einem kurzen Formular schalten
- [Rezepte](flows/recipes.md): fertige Flows
- [Flow-Editor](flows/flow-editor.md): Flows zeichnen, testen und reparieren
- [Globale Flows](flows/global-flows.md): ein Flow für alle Ressourcen
- [Knotentypen](flows/node-types.md) und [Geräteknoten](flows/device-nodes.md): was jeder Knoten tut
- [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md): Daten in einem Flow verwenden
- [Zähler](flows/energy-metering.md): Strom, Wasser oder anderes messen und abrechnen
