# Ressourcen erstellen

<!-- llms-description: Maschinen und Türen anlegen, einrichten und löschen: gemeinsame Nutzung, Übernahme, Zeitgrenzen, Tür-Optionen, Bilder und Zustandsmeldungen. -->

Bevor jemand mit Attraccess eine Maschine starten oder eine Tür öffnen kann, muss Attraccess sie kennen, als **Ressource**. Dafür brauchen Sie nur einen Namen und einen Typ. Alles andere stellen Sie danach in den Einstellungen ein.

Welche Einstellungen zu welcher Maschine passen: [Maschinen gut einrichten](best-practices/machines.md).

## Neue Ressource anlegen

Sie benötigen die Berechtigung **Ressourcen erstellen**.

1. Öffnen Sie **Ressourcen** in der Seitenleiste.
2. Klicken Sie auf **Ressource erstellen**.
3. Geben Sie einen **Namen** ein und wählen Sie **Maschine** oder **Tür**.
4. Klicken Sie auf **Erstellen und öffnen**. Wenn Sie mehrere nacheinander anlegen möchten, öffnen Sie den Pfeil daneben und wählen Sie **Erstellen und weitere hinzufügen**.

![Der Bereich Ressource erstellen mit einem Namen und der Wahl zwischen Maschine und Tür](../../_media/app/de/resources-create.webp)

> [!TIP]
> Noch kann niemand die neue Ressource nutzen, außer Personen, die Ressourcen bearbeiten dürfen. Als Nächstes [weisen Sie Personen ein](resources/introductions.md).

## Einstellungen ändern

Sie benötigen die Berechtigung **Ressourcen bearbeiten**.

1. Öffnen Sie die Ressource und den Tab **Einstellungen**.
2. Wählen Sie eine Einstellung oder geben Sie ein Wort in **Einstellung suchen…** ein.
3. Nehmen Sie die Änderung vor und klicken Sie auf **Änderungen speichern**.

![Die Einstellungen einer Ressource mit Suchfeld und den Gruppen Allgemein sowie Zugang und Nutzung](../../_media/app/de/resources-settings.webp)

| Einstellung                     | Was Sie dort tun                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Details**                     | Name, Beschreibung und [Bild](#bilder-am-leser)                                                                                            |
| **Ressourcentyp und Verhalten** | Gemeinsame Nutzung, Übernahme und Zeitgrenzen einer [Maschine](#maschinen-optionen) oder die Optionen einer [Tür](#tür-optionen)           |
| **Metadaten**                   | Eigene Angaben als Name und Wert, zum Beispiel eine Kostenstelle. Der [CSV-Export](resources/csv-export.md) und Flows können sie verwenden |
| **Nachschulung**                | Wann [Einweisungen ablaufen](resources/introductions.md#nachschulung)                                                                      |
| **Beaufsichtigung**             | Ob Personen [unter Aufsicht](resources/introductions.md#beaufsichtigungsmodus) arbeiten dürfen oder müssen                                 |
| **Attractap-Anzeige**           | Was Plugins auf Attractap-Lesern anzeigen                                                                                                  |
| **Gruppen**                     | Die [Gruppen](resources/resource-groups.md) der Ressource                                                                                  |
| **Formulare**                   | [Formulare](forms/overview.md), die Personen ausfüllen                                                                                     |
| **Flows**                       | [Flows](flows/overview.md), zum Beispiel um den Strom zu schalten                                                                          |
| **Zustandsbenachrichtigungen**  | Wann ein Geräteproblem [gemeldet wird](#zustandsbenachrichtigungen)                                                                        |
| **Diagnose**                    | Wann die Maschine als laufend oder im Leerlauf erfasst wurde                                                                               |

## Maschinen-Optionen

Öffnen Sie **Einstellungen** → **Ressourcentyp und Verhalten**.

![Optionen einer Maschine: Frage nach dem Zustand, Übernahme, Anzahl paralleler Sitzungen, maximale Sitzungsdauer und Dauerschätzung](../../_media/app/de/resources-behavior-machine.webp)

### Übernahme erlauben

Mit **Übernahme erlauben** kann die nächste Person die Maschine übernehmen, ohne auf das Ende der laufenden Sitzung zu warten. Das hilft bei Maschinen, an denen das Abmelden oft vergessen wird. Die alte Sitzung endet, eine neue beginnt, und die vorherige Person wird benachrichtigt.

Die Übernahme funktioniert nur, solange **Maximale parallele Sitzungen** auf 1 steht.

### Maximale parallele Sitzungen

Erhöhen Sie **Maximale parallele Sitzungen**, wenn mehrere Personen gleichzeitig sicher an der Maschine arbeiten können, zum Beispiel an einer Werkbank. Der Standard ist 1, das Maximum 1000.

- Jede Person hat eine eigene Sitzung, und nur eine pro Maschine.
- Wenn alle Plätze belegt sind, sehen andere **Voll** und können nicht starten.
- Sie können die Zahl jederzeit senken. Laufende Sitzungen gehen weiter.

> [!WARNING]
> [Flows](flows/overview.md) laufen bei jeder einzelnen Sitzung. Ein Flow, der am Ende einer Sitzung den Strom abschaltet, schaltet ihn auch für alle anderen ab, wenn er nicht die [Zahl der aktiven Sitzungen](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen) prüft. Die Einstellungen warnen Sie und bieten **Flows prüfen** an.

Wie Kosten aufgeteilt werden, steht unter [Gemeinsam genutzte Maschinen](resources/usage-tracking.md#gemeinsam-genutzte-maschinen-parallele-sitzungen).

### Maximale Sitzungsdauer und Dauerschätzung

Beide Einstellungen verhindern, dass eine Maschine endlos belegt bleibt.

- **Maximale Sitzungsdauer** ist die längste erlaubte Dauer einer Sitzung, höchstens 720 Stunden (30 Tage). Leer bedeutet: keine Grenze.
- **Dauerschätzung verlangen** fragt beim Start, wie lange die Person die Maschine braucht. Nach dieser Zeit endet die Sitzung. Sie lässt sich währenddessen [verlängern](resources/usage-tracking.md#automatisches-stoppen-und-sitzung-verlängern), aber nie über die maximale Sitzungsdauer hinaus.
- **Standardschätzung für Attractaps, die nicht nachfragen können (Minuten)** gilt an Lesern ohne Display, wenn es keine maximale Sitzungsdauer gibt. Leer bedeutet 60 Minuten.

Änderungen gelten für Sitzungen, die danach beginnen.

> [!WARNING]
> Wenn die Zeit abgelaufen ist, endet die Sitzung wie jede andere. Ein Flow, der den Strom abschaltet, tut das auch mitten in einem Auftrag. Setzen Sie für lange Arbeiten wie 3D-Drucke großzügige Grenzen.

### Beim Sitzungsende „Maschine in Ordnung?“ fragen

Diese Frage ist bei jeder Maschine eingeschaltet. Siehe [„Ist die Maschine in Ordnung?“](resources/maintenance.md#ist-die-maschine-in-ordnung-beim-sitzungsende).

### Wenn ein Gerät das Beenden einer Sitzung verhindert

Wählen Sie, was geschieht, wenn sich eine Sitzung zum zweiten Mal nicht beenden lässt, weil ein Gerät nicht reagiert: eine Wartung starten, eine anfragen oder die Sitzung laufen lassen. Siehe [Wenn sich eine Sitzung nicht beenden lässt](resources/maintenance.md#wenn-sich-eine-sitzung-nicht-beenden-lässt).

## Tür-Optionen

Eine Tür hat die Schaltflächen **Aufschließen** und **Abschließen**. Das können Sie unter **Einstellungen** → **Ressourcentyp und Verhalten** ändern:

| Option                                  | Schaltflächen                                       | Geeignet für                                                    |
| --------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------- |
| Keine                                   | **Aufschließen**, **Abschließen**                   | Eine Tür, die offen bleibt, bis jemand sie abschließt           |
| **Aufsperren und Falle öffnen separat** | **Aufschließen**, **Abschließen**, **Falle öffnen** | Eine Tür, bei der Schloss und Falle in zwei Schritten öffnen    |
| **Nur Zutritt**                         | **Öffnen**                                          | Eine Tür, die kurz öffnet und danach von selbst wieder schließt |

![Die Seite einer Tür mit den Schaltflächen Abschließen, Aufschließen und Falle öffnen](../../_media/app/de/resources-door.webp)

Sie können nur eine der beiden Optionen wählen. Was die Schaltflächen bewirken, legt ein [Flow](flows/overview.md) fest. **Öffnen** startet die Flows für **Tür entriegelt** und steht in der Historie als **Geöffnet**.

## Bilder am Leser

Das Bild einer Ressource erscheint auch auf [Attractap-Touch-Lesern](attractap/using-the-reader.md#bilder-von-ressourcen). Attraccess schneidet es für das kleine Display zu und sucht dabei selbst nach dem wichtigsten Gegenstand. Das geschieht auf Ihrem eigenen Server.

- Fotografieren Sie die Maschine selbst: groß im Bild, bei gutem Licht und ohne Personen.
- Verwenden Sie ein quadratisches Foto oder ein Querformat mit mindestens 480 × 480 Pixeln (JPEG, PNG oder WebP).
- Wird eine hohe Maschine abgeschnitten, laden Sie ein Foto aus größerem Abstand hoch.

![Zwei Fotos, in denen die erkannte Maschine grün umrandet ist, daneben jeweils der Zuschnitt aus der Mitte und der bessere Zuschnitt um die Maschine](../../_media/attractap/resource-pictures-crop-example.png)

## Zustandsbenachrichtigungen

Wenn ein verbundenes Gerät [ein Problem meldet](flows/node-types.md#gesundheitsstatus-geändert), ist die Ressource sofort gesperrt. Attraccess benachrichtigt dann ihre Einweiser und Wartenden und alle mit der Berechtigung **Ressourcen-Wartung verwalten**.

Manche Geräte fallen für ein paar Sekunden aus und sind dann wieder da. Die **Karenzzeit (Sekunden)** unter **Einstellungen** → **Zustandsbenachrichtigungen** verhindert Meldungen bei solchen kurzen Aussetzern:

- Ein Problem wird erst gemeldet, wenn es länger als die Karenzzeit dauert. Der Standard ist 60 Sekunden, das Maximum 86400 (24 Stunden).
- **0** meldet jedes Problem sofort.
- Ein Gerät, das immer wieder kürzer als die Karenzzeit ausfällt, wird nie gemeldet. Verkürzen Sie die Zeit, wenn Sie davon erfahren möchten.

> [!NOTE]
> Ein Neustart des Servers verwirft Meldungen, die noch warten.

## Ressource löschen

Sie benötigen die Berechtigung **Ressourcen löschen**.

1. Öffnen Sie die Ressource.
2. Öffnen Sie das Menü **⋮** und wählen Sie **Löschen**.
3. Bestätigen Sie.

> [!WARNING]
> Das lässt sich nicht rückgängig machen. Die Ressource, ihre Historie und ihre Einstellungen verschwinden aus der App. Ihre bisherigen Stunden zählen weiterhin im Export [Ressourcen-Stundenübersicht](resources/csv-export.md#ressourcen-stundenübersicht).

## Siehe auch

- [Die Seite einer Ressource](resources/resource-details.md)
- [QR-Codes](resources/qr-codes.md)
