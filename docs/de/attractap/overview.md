# Attractap RFID-Reader

<!-- llms-description: Stellt Attractap vor, den Kartenleser neben Maschine oder Tür: was er macht, welche Modelle es gibt und wie aus einem neuen Reader ein fertiger wird. -->

Ein Attractap ist ein kleiner Kartenleser neben einer Maschine oder Tür. Wer seine Karte auflegt, bekommt von Attraccess die Maschine oder die Tür freigegeben – oder eben nicht. In der Web-App heißen die Reader **Reader**.

> [!NOTE]
> Reader brauchen das Modul **attractap** in Ihrer Lizenz. Solange es fehlt oder [ausgeschaltet](settings/overview.md#module) ist, sind die Reader getrennt. Kopplung und Karten bleiben erhalten.

```mermaid
flowchart LR
  accTitle: Von der Karte zur Maschine
  card[Karte aufgelegt] --> reader[Attractap-Reader]
  reader --> server[Attraccess prüft, wer was darf]
  server --> machine[Maschine startet oder Tür öffnet]
```

Der Reader selbst entscheidet und schaltet nichts. Er fragt Ihren Attraccess-Server, und der Server schaltet die Maschine, zum Beispiel mit einem [Flow](flows/overview.md). Ohne Verbindung zum Server kann am Reader niemand etwas starten; laufende Sitzungen gehen weiter.

![Ein Reader mit einer startbaren Maschine, einer Maschine, für die eine Einweisung fehlt, und einer Tür](../../_media/attractap/de/resource-list.webp)

## Welcher Reader wofür?

| Reader                                              | Sie sehen                            | Netzwerk        | Gut für                                                                         |
| --------------------------------------------------- | ------------------------------------ | --------------- | ------------------------------------------------------------------------------- |
| **Attractap Touch** und **Touch V2**                | Touchscreen                          | WLAN            | Bis zu 10 Maschinen und Türen, mit Preisen, Reservierungen, Formularen und mehr |
| **Attractap Lite**                                  | Leuchtring, kein Bildschirm          | Netzwerkkabel   | Eine Maschine oder Tür: Karte auflegen, fertig                                  |
| **[Attractap BLE Bridge](attractap/ble-bridge.md)** | Drei kleine Lampen, kein Kartenleser | Kabel oder WLAN | Erreicht Bluetooth-Geräte wie Türschlösser für Plugins                          |

Mehr über die Modelle: [Hardware](attractap/hardware.md).

## Vom neuen zum fertigen Reader

1. [Reader einrichten](attractap/setup.md): mit Netzwerk und Server verbinden.
2. [Koppeln](attractap/pairing.md): einmal in Attraccess freigeben.
3. [Maschinen und Türen auswählen](attractap/setup.md#schritt-3-ressourcen-dem-reader-zuweisen).
4. Zeigen Sie Ihren Mitgliedern, wie sie [ihre Karte registrieren](attractap/rfid-cards.md) und [den Reader benutzen](attractap/using-the-reader.md).

Ihre Reader finden Sie in Attraccess unter **Geräte** > **Attractap (RFID-Terminal)**:

![Die Liste der Reader mit Name, Modell, Firmware-Version und letzter Verbindung](../../_media/app/de/attractap-readers.webp)

Reader gehören zum Lizenzmodul Attractap. Ohne dieses Modul steht auf den Seiten für Reader und Karten stattdessen ein Hinweis darauf. Ist das Modul ausgeschaltet, sehen ihn nur Personen, die die Einstellungen ändern dürfen; für alle anderen gibt es diese Seiten nicht (**Seite nicht gefunden**).

## Mehr über Reader

- [Reader-Anzeige](attractap/reader-ui.md): was Plugins auf dem Reader zeigen
- [Firmware-Updates](attractap/firmware-updates.md): Reader aktualisieren sich selbst
- [Reader-Sicherheit](attractap/reader-security.md): Reader gegen veränderte Software schützen
- [LED-Anleitung](attractap/led-guide.md): was die Lichter des Lite bedeuten
