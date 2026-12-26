# Zähler

<!-- llms-description: Zähler einer Ressource für Strom, Wasser oder anderes: anlegen, Sitzungen mit einem Flow messen, abrechnen und an geteilten Maschinen aufteilen. -->

Ein Zähler hält fest, was eine Maschine verbraucht: Strom, Wasser, Material oder alles andere, was sich in Zahlen fassen lässt. Sie können ihn nur beobachten oder ihm einen Preis geben, sodass jede Sitzung bezahlt, was sie verbraucht hat.

```mermaid
flowchart LR
  accTitle: Ein Flow liest den Zählerstand eines Geräts, der Zähler ermittelt den Verbrauch der Sitzung, die Rechnung multipliziert ihn mit dem Preis
  A["Gerät<br/>Stand: 142,6 kWh"] --> B["Flow<br/>liest den Stand"] --> C["Zähler<br/>diese Sitzung: 1,8 kWh"] --> D["Rechnung<br/>1,8 × Preis"]
```

Zähler haben keine Einheit. Schreiben Sie sie in den Namen, etwa „Energie (kWh)“, und melden Sie Werte in dieser Einheit.

## Einen Zähler erstellen

1. Öffnen Sie die Maschine. Klicken Sie in der Karte **Zähler** auf **Zähler erstellen**.
2. Geben Sie einen Namen ein und bestätigen Sie.
3. Bauen Sie einen Flow, der dem Zähler seine Werte gibt, siehe [unten](#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen).
4. Um dafür Geld zu verlangen, tragen Sie in den Abrechnungseinstellungen der Maschine einen **Preis** für diesen Zähler ein. Bei 0 zählt er nur.

Die Karte zeigt den **Gesamtwert** und den Verbrauch der Sitzung unter **Aktuelle Sitzung**.

## Eine Sitzung nach dem Zähler eines Geräts abrechnen

Das geht mit jedem Gerät, das einen Zähler hat: eine Steckdose von Shelly, Matter oder [Zigbee](plugins/zigbee2mqtt/overview.md), ein [HTTP-Gerät](devices/http-devices.md) oder ein [MQTT-Gerät](devices/mqtt-devices.md). Der Flow hat zwei Zweige: Der eine liest den Stand zu Beginn einer Sitzung, der andere währenddessen und am Ende.

![Die beiden Zweige eines Mess-Flows](../../_media/app/de/flows-metering.webp)

1. Erstellen Sie den Zähler, etwa „Energie (kWh)“.
2. Erstellen Sie an der Maschine einen Flow, öffnen Sie ihn auf der Arbeitsfläche und klicken Sie auf **Bearbeiten**.
3. Erster Zweig: **Messung starten** → [**Gerätezustand lesen**](flows/device-nodes.md#gerätezustand-lesen) → **Messung bereit**.
4. Zweiter Zweig: **Messwert abfragen** → **Gerätezustand lesen** → **Zähler melden**.
5. Wählen Sie in allen vier Mess-Knoten Ihren Zähler.
6. Wählen Sie in beiden Knoten **Gerätezustand lesen** das Gerät und seinen **Zählerstand** („Energie“, nicht „Leistung“). Wählen Sie **Gerät, jetzt**, wo es angeboten wird.
7. Geben Sie in **Messung bereit** als **Basiswert** `{{device.value}}` ein.
8. Wählen Sie in **Zähler melden** den Modus **Kumulativer Zählerstand** und geben Sie als **Wert** `{{device.value}}` ein.
9. Klicken Sie auf **Speichern**.
10. Tragen Sie in den Abrechnungseinstellungen den Preis je Einheit ein und prüfen Sie eine kurze Sitzung.

Lassen Sie **Bei Fehler** auf **Flow abbrechen** und **Nicht verfügbar** ohne Verbindung: Aus keinem Wert darf nie 0 werden.

### Prüfen Sie vor dem Abrechnen

- **Einheit.** Der Preis gilt je Einheit des Zählers. Zählt das Gerät in Wh, geben Sie in beiden Knoten `{{divide device.value 1000}}` ein, um kWh zu erhalten.
- **Frische Werte.** Geräte, die nur von selbst melden (MQTT), können Minuten hinterher sein. Dann sind Beginn und Ende ungenau. Lassen Sie sie oft melden und stellen Sie beim MQTT-Gerät **Veraltet nach** ein.
- **Setzen Sie den Zählerstand nie zurück**, weder in der App des Geräts noch mit einem Flow. Nehmen Sie ein Gerät, das seinen Stand bei einem Stromausfall behält.

> [!WARNING]
> **Bekannte Grenze:** Ein Gerät, das während einer Sitzung seinen Zählerstand verliert, beginnt wieder bei 0. Attraccess merkt das nur, solange der neue Stand unter dem letzten liegt; dann bleiben die Kosten ausstehend. Hat der Zähler den alten Stand schon wieder überschritten, wird **zu wenig** abgerechnet, ohne Meldung. Lesen Sie oft (**Zwischenintervall**), und nehmen Sie solche Geräte nicht für große Beträge. Ein Beispiel sind ältere Shelly-Steckdosen, siehe [Shelly](plugins/shelly/overview.md).

### Wenn sich das Gerät nicht lesen lässt

| Wann          | Was geschieht                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zu Beginn** | Mit Preis beginnt die Sitzung nicht. Ohne Preis beginnt sie und wird nicht gemessen                                                                                           |
| **Am Ende**   | Die Sitzung endet, alles andere wird abgerechnet, und die Kosten des Zählers sind **ausstehend**. Sie können **Zähler erneut abfragen** oder **Zählerkosten erlassen** wählen |

Eine neue Abfrage klappt nur, solange der Flow den Wert vom genauen Ende der Sitzung liefern kann. Ein Gerät, das nur seinen aktuellen Stand kennt, kann das nicht; solche Kosten lassen sich nur erlassen. Stellen Sie **Versuche für den Endwert** hoch genug für eine kurze Unterbrechung.

Hat ein Zähler einen Preis, aber kein eingeschalteter Flow misst ihn, steht an der Maschine **Start nicht möglich**, und **Handlungsbedarf** führt zur Lösung.

## Zählen ohne Zählerstand

Manche Geräte zählen nicht, sie melden nur „eins mehr“. Dann brauchen Sie die zwei Zweige nicht: Was auch immer Ihren Flow startet, beenden Sie ihn mit **Zähler melden**, wählen Sie **Zuwachs** und geben Sie die Menge ein, zum Beispiel `1` je Tastendruck. Ohne Sitzung erhöht das nur den Gesamtwert.

- Melden Sie denselben Verbrauch nicht als Stand und als Zuwachs.
- Werte sind 0 oder größer. Ein Stand, der sinkt, wird abgelehnt.
- Ein **Kumulativer Zählerstand** ohne die zwei Zweige zählt nur für den Gesamtwert, nicht für Sitzungen.

## Wie Zähler abgerechnet werden

Verbrauch der Sitzung × Preis, einmal gerundet auf die kleinste Einheit Ihrer Währung. Name und Preis gelten vom Beginn der Sitzung; spätere Änderungen zählen ab der nächsten. Mehrere Zähler ergeben mehrere Zeilen auf einer Rechnung. Verbrauch außerhalb einer Sitzung zahlt niemand. Siehe [Abrechnung](billing/overview.md).

**Messwert abfragen** liest auch zwischen und während Sitzungen regelmäßig, normalerweise jede Minute. Das aktualisiert nur, was Sie sehen. Mit **Zwischenintervall (Minuten)** `0` wird nur am Ende gelesen.

## Einen Zähler archivieren oder löschen

Sie brauchen die Berechtigung, die Ressource zu bearbeiten. Jeder Zähler in der Karte **Zähler** hat ein Menü **⋮**:

- **Archivieren** nimmt einen Zähler außer Betrieb. Neue Sitzungen messen und berechnen ihn nicht mehr. Gesamtwert, Messwerte und Rechnungen bleiben, und unter **Archivierte Zähler** können Sie ihn jederzeit **Wiederherstellen**.
- **Löschen** entfernt einen Zähler endgültig. Das wird nur angeboten, solange er noch nie benutzt wurde.

Beides geht nicht, solange eine laufende Sitzung den Zähler nutzt. Ausstehende Kosten bleiben und lassen sich weiter abfragen oder erlassen. Knoten, die den Zähler nutzen, sind mit **Zähler archiviert oder gelöscht** markiert; wählen Sie dort einen anderen, denn **Zähler melden** schlägt bei einem archivierten fehl. Zum Wiederherstellen muss der Name des Zählers frei sein.

## Zähler bei gemeinsam genutzten Maschinen

Können mehrere Personen die Maschine gleichzeitig nutzen (**Maximale parallele Sitzungen** über 1), wählen Sie in den Abrechnungseinstellungen unter **Zuordnung**, wie ein Zähler geteilt wird:

| **Zuordnung**                         | Bedeutung                                                                                  | Geeignet, wenn                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------- |
| **Geteilt und aufgeteilt** (Standard) | Die Maschine wird einmal gemessen, und alle, die gerade arbeiten, zahlen den gleichen Teil | es einen Zähler für die Maschine gibt |
| **Pro Sitzung gemessen**              | Jede Sitzung wird für sich gemessen                                                        | jede Person einen eigenen Zähler hat  |

Eine Änderung gilt für neue Sitzungen.

### Wie geteilter Verbrauch aufgeteilt wird

Immer wenn jemand beginnt oder aufhört, liest Attraccess den Stand und beginnt einen neuen Abschnitt. Der Verbrauch jedes Abschnitts wird gleichmäßig auf alle verteilt, die darin aktiv waren.

```mermaid
flowchart LR
  accTitle: Drei Abschnitte mit einer, zwei und einer aktiven Person und wie der Verbrauch aufgeteilt wird
  A["<b>A allein</b><br/>2 kWh<br/>A zahlt 2"] --> B["<b>A und B</b><br/>2 kWh<br/>beide zahlen 1"] --> C["<b>B allein</b><br/>4 kWh<br/>B zahlt 4"]
```

A zahlt 3 kWh, B zahlt 5 kWh. Die Betriebszeit wird genauso aufgeteilt. Die Gebühr je Nutzung und die Sitzungszeit werden nie aufgeteilt. Durch Runden geht nichts verloren: Die Teile ergeben immer genau den ganzen Abschnitt.

Die Rechnung kennzeichnet einen solchen Betrag als „Ihr Anteil“ und listet die Abschnitte mit der Zahl der Personen auf. Während der Sitzung ist der Anteil vorläufig.

### Wenn sich der Stand zwischendurch nicht lesen lässt

- **Wenn jemand beginnt:** Der Start wird abgelehnt. Wer schon arbeitet, merkt davon nichts.
- **Wenn jemand aufhört:** Die Sitzung endet. Der Abschnitt läuft bis zur nächsten Messung weiter und wird dann auf alle verteilt, die darin aktiv waren. Wer schon gegangen ist, bekommt seinen Teil später als Korrektur auf die Rechnung; bis dahin steht dort **ausstehend**.

### Zähler, die sich nicht aufteilen lassen

Ein Zähler, der nur Zuwächse bekommt, lässt sich nicht zu einem bestimmten Zeitpunkt lesen und damit nicht aufteilen. Mit Preis kann ihn immer nur eine Sitzung nutzen, ein weiterer Start wird abgelehnt. Wählen Sie **Pro Sitzung gemessen**, ergänzen Sie die zwei Zweige oder setzen Sie den Preis auf 0.

Bei **Pro Sitzung gemessen** muss eine Meldung aus einem anderen Flow sagen, wessen Verbrauch es ist: Setzen Sie in **Zähler melden** die **Nutzungs-ID**, etwa auf `{{id}}` nach **Nutzung gestartet** oder auf `{{usageId}}` nach einer **Taste**. Fehlt sie, wird die Meldung abgelehnt, sobald mehr als eine Sitzung läuft.
