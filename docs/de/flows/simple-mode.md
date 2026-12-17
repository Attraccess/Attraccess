# Einfacher Modus

<!-- llms-description: Wie der einfache Modus den Flow einer Maschine einrichtet (Geräte bei Nutzungsbeginn und -ende schalten, Zustand überwachen) und wie man zur Arbeitsfläche wechselt. -->

Die meisten Flows einer Maschine schalten nur ein Gerät ein, wenn eine Nutzung beginnt, schalten es aus, wenn sie endet, und behalten das Gerät im Blick. Der **einfache Modus** richtet das mit einem kurzen Formular statt mit der Arbeitsfläche des [Flow-Editors](flows/flow-editor.md) ein. Das Formular speichert einen ganz normalen Flow: Alles, was es baut, lässt sich auf der Arbeitsfläche sehen und ändern.

Neue Flows einer Maschine beginnen im einfachen Modus. Flows von [Türen](resources/creating-resources.md) und [globale Flows](flows/global-flows.md) haben keinen einfachen Modus und öffnen immer die Arbeitsfläche.

## Der Assistent

Öffnen Sie einen Flow in den **Einstellungen** der Ressource unter **Flows**. Im einfachen Modus zeigt der Editor ein Formular:

- **Welche Geräte schaltet diese Ressource?** Wählen Sie ein Gerät und, wenn es mehrere hat, dessen Teil. Mit **Gerät hinzufügen** schalten Sie weitere Geräte. Ein Gerät mit demselben Teil kann nur einmal in der Liste stehen.
- **Bei Nutzungsbeginn** und **Bei Nutzungsende** -- Wählen Sie für jeden Zeitpunkt die Aktion des Geräts oder **Nichts tun**. Mindestens eine der beiden braucht eine Aktion. Der Assistent wählt `on` für den Beginn und `off` für das Ende vor. Geräte, deren `set`-Aktion genau einen Ein/Aus-Schalter erhält, bekommen ihn zu Beginn eingeschaltet und am Ende ausgeschaltet. Jede andere Aktion können Sie selbst wählen. Aktionen mit Argumenten zeigen ihre Eingaben unter der Auswahl; der Assistent nimmt nur feste Werte, Templates gibt es auf der Arbeitsfläche.
- **Ressource als ungesund markieren, solange ein Gerät nicht erreichbar oder gestört ist** -- Ist es angehakt, markiert ein Gerät, das nicht erreichbar ist oder einen Fehler meldet, die Ressource als [ungesund](resources/creating-resources.md): Neue Sitzungen sind gesperrt und die Wartenden werden nach der Karenzzeit benachrichtigt. Ist das Gerät wieder erreichbar, ist die Ressource wieder gesund. Als Begründung erscheinen Name und Zustand des Geräts, zum Beispiel _Laser-Steckdose is unreachable_. Ein Gerät in mehreren Zeilen wird einmal überwacht.

Die [Flow-Logs](flows/flow-editor.md) finden Sie auf der Arbeitsfläche: Wechseln Sie dafür zu **Erweitert**.

Mit **Speichern** übernehmen Sie die Änderungen. Die Warnung vor ungespeicherten Änderungen schützt das Formular wie die Arbeitsfläche. Probleme, die die Knotenprüfung im gespeicherten Flow findet, etwa ein Gerät, das es nicht mehr gibt, stehen über dem Formular.

> [!WARNING]
> Auf einer Maschine, die mehrere Personen gleichzeitig nutzen können (mehr als eine parallele Sitzung), schaltet der Assistent die Geräte bei Beginn und Ende jeder Sitzung. Ein Gerät geht also aus, sobald die erste von mehreren Personen aufhört. Der Assistent zeigt dann eine Warnung. Damit die Geräte erst mit der letzten Sitzung ausgehen, wechseln Sie zu **Erweitert** und prüfen Sie zuerst die Zahl der aktiven Sitzungen.

## Erweitert

Der Schalter **Erweitert** in der Kopfzeile öffnet die Arbeitsfläche.

- **Einfach zu Erweitert** -- Die Arbeitsfläche zeigt genau die Knoten, die der Assistent gebaut hat, ordentlich angeordnet. Hat das Formular ungespeicherte Änderungen, werden Sie zuerst gefragt, ob Sie **Speichern und wechseln** möchten. Änderungen, die sich noch nicht speichern lassen (ein Gerät ohne Aktion oder doppelt in der Liste), können Sie nur mit **Verwerfen und wechseln** verwerfen.
- **Erweitert zu Einfach** -- Enthält der Flow nur, was der Assistent zeigen kann, wechselt der Editor sofort. Sonst listet eine Warnung alles auf, was entfernt wird: Knoten, die der Assistent nicht zeigen kann, zusätzliche Verbindungen, Einstellungen, die entfernt werden, und Einstellungen, die auf den Wert des einfachen Modus zurückgehen, zum Beispiel _Gerät steuern „Laser-Steckdose“: Die Fehlerbehandlung wird auf den Standard zurückgesetzt_. Bestätigen Sie, um alles zu entfernen und zu wechseln, oder brechen Sie ab, dann ändert sich nichts. Ungespeicherte Änderungen der Arbeitsfläche werden vorher nach einer Rückfrage gespeichert.

> [!NOTE]
> Der einfache Modus entfernt nie etwas ohne diese Warnung. Wird ein Flow im einfachen Modus über die API oder einen Import so geändert, dass der Assistent ihn nicht mehr zeigen kann, wechselt der Flow zu Erweitert und bleibt unangetastet. Öffnen Sie einen solchen Flow, erscheint die Arbeitsfläche mit einem Hinweis.

## Was der Assistent baut

Für jedes Gerät ein **Gerät steuern**-Knoten pro Aktion, unter einem Auslöser **Nutzung gestartet** oder **Nutzung beendet**. Bei eingeschalteter Überwachung bekommt jedes Gerät außerdem zwei Auslöser **Geräteerreichbarkeit geändert** (nicht erreichbar oder gestört, und erreichbar), die jeweils den Zustand der Ressource setzen. Die Kennung des Zustands ist `device:<Anbieter>:<Gerät>`, sie kollidiert also nicht mit Zustandsquellen, die Sie selbst einrichten. Ändert der Wechsel zurück in den einfachen Modus die Kennung einer Zustandsquelle, die gerade ungesund ist, entfernen Sie den alten Eintrag an der Ressource mit **Als gesund markieren**.

Ein Flow passt genau dann zum einfachen Modus, wenn er nur das enthält. Nach einem Update öffnen sich bestehende Flows von Maschinen, die passen, im einfachen Modus, alle anderen bleiben auf der Arbeitsfläche. Import und Export gibt es nur auf der Arbeitsfläche: Wird eine Datei importiert, die der Assistent nicht zeigen kann, bleibt der Flow auf Erweitert.

Siehe auch [Übersicht](flows/overview.md), [Flow-Editor](flows/flow-editor.md) und [Geräteknoten](flows/device-nodes.md).
