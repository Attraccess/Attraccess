# Attractap BLE Bridge

<!-- llms-description: Richtet die Attractap BLE Bridge auf einem GL.iNet GL-S10 ein, einer kleinen Box, die Plugins mit Bluetooth-Geräten wie Türschlössern verbindet. -->

Die Bridge ist eine kleine Box, über die Attraccess Bluetooth-Geräte erreicht, zum Beispiel ein Türschloss, in dessen Nähe kein Reader hängt. Sie hat keinen Kartenleser und keinen Bildschirm.

```mermaid
flowchart LR
  accTitle: Was die Bridge macht
  server[Attraccess mit einem Plugin] -- Netzwerkkabel oder WLAN --> bridge[BLE Bridge]
  bridge -- Bluetooth, wenige Meter --> lock[Türschloss oder anderes Gerät]
```

Welche Geräte sie erreicht, hängt vom Plugin ab. Das [Matter-Plugin](plugins/matter/commissioning.md#inbetriebnahme-über-bluetooth) zum Beispiel fügt über sie neue Geräte hinzu.

## Das brauchen Sie

- Ein Gateway **GL.iNet GL-S10**
- Für die erste Installation: einen **USB-TTL-Adapter mit 3,3 V**, einen kleinen Schraubendreher und einen Computer mit Chrome oder Edge
- Die Berechtigung **Ressourcen bearbeiten**

Sie öffnen die Box nur einmal. Alle späteren [Updates](attractap/firmware-updates.md) kommen von selbst.

> [!NOTE]
> Den GL-S10 gibt es in Version 1 und Version 2. Bei Version 2 können über das Netzwerkkabel Daten verloren gehen. Ist die Verbindung unzuverlässig, nutzen Sie WLAN oder eine Version 1.

## Schritt 1: Firmware installieren

> [!WARNING]
>
> - **Ziehen Sie das Netzwerkkabel ab**, solange der Adapter angeschlossen ist. Versorgen Sie die Box nie gleichzeitig über USB und Netzwerkkabel (PoE) mit Strom.
> - **Benutzen Sie nie einen Adapter, der auf 5 V steht.** Er zerstört den Chip.
> - **Schließen Sie den 3,3-V-Pin des Adapters nicht an.** Der Strom kommt über den Micro-USB-Anschluss der Box.

1. Öffnen Sie die Box.
2. Verbinden Sie den Adapter mit drei Kabeln mit den seriellen Kontakten der Box:

   | Adapter | Box |
   | ------- | --- |
   | TX      | RX  |
   | RX      | TX  |
   | GND     | GND |

3. Halten Sie die Download-Taste (**GPIO0**, nicht die Taste am Gehäuse) gedrückt, und stecken Sie den Micro-USB-Strom ein. Lassen Sie die Taste dann los. Die Box wartet jetzt auf ihre Firmware.
4. Öffnen Sie in Attraccess **Geräte** > **Attractap (RFID-Terminal)**, klicken Sie auf **Attractap einrichten** und dann auf **Per USB verbinden**. Wählen Sie den Adapter.
5. Wählen Sie im Tab **Firmware** **Attractap BLE Bridge**, und klicken Sie auf **Jetzt Installieren**. Lesen Sie die Warnung, und bestätigen Sie.
6. Ziehen Sie den Strom ab, und stecken Sie ihn wieder ein, **ohne** die Taste zu halten.
7. Entfernen Sie den Adapter, und schließen Sie die Box.

### Original-Firmware sichern

Möchten Sie die Original-Firmware vielleicht eines Tages zurück, erledigen Sie das zwischen Schritt 3 und 4. Sie brauchen dafür `esptool` auf der Kommandozeile:

```bash
esptool.py --chip esp32 --port <port> read_flash 0 0x400000 gl-s10-stock.bin
```

So spielen Sie sie zurück: `esptool.py --chip esp32 --port <port> write_flash 0 gl-s10-stock.bin`. Geben Sie die Datei nicht weiter.

## Schritt 2: Per Bluetooth verbinden

1. Halten Sie die **Taste am Gehäuse** 3 Sekunden, bis alle Lampen schnell blinken. Lassen Sie sie dann los.
2. Öffnen Sie in Attraccess **Geräte** > **Attractap (RFID-Terminal)**, klicken Sie auf **Attractap einrichten** und dann auf **Per Bluetooth einrichten**.
3. Wählen Sie **Attractap Bridge** in der Liste, und stimmen Sie zu, wenn Ihr Computer koppeln möchte.
4. Legen Sie eine PIN fest, und klicken Sie im Tab **Server** auf **Aktuellen Server anwenden**. Ein WLAN brauchen Sie nur ohne Kabel.

Die Einrichtung bleibt 10 Minuten offen. Welche Browser das können und was bei Problemen hilft: [Per Bluetooth einrichten](attractap/setup.md#per-bluetooth-einrichten).

## Schritt 3: Freigeben

Den Code der Bridge sehen Sie im selben Dialog im Tab **Server**. Klicken Sie dort auf **Freigeben**. Mehr dazu: [Reader koppeln](attractap/pairing.md).

Danach steht die Bridge als **Bluetooth-Bridge** in der Liste der Reader. **Bluetooth-Nutzung durch Plugins erlauben** ist schon eingeschaltet. Maschinen oder Türen können Sie ihr nicht zuweisen.

## Montage

- Höchstens wenige Meter vom Schloss entfernt, möglichst ohne Wand dazwischen.
- Nicht in oder hinter Metall.
- **Nutzen Sie möglichst ein Netzwerkkabel.** Mit WLAN wird Bluetooth langsamer und reicht weniger weit. Fällt das Kabel 30 Sekunden aus, wechselt die Bridge zum WLAN, falls eins eingerichtet ist, und später wieder zurück.
- Eine Bridge spricht immer nur mit **einem Gerät gleichzeitig**. Möchte ein zweites Plugin sie nutzen, muss es warten.
- Nicht dort, wo jemand sie einfach mitnehmen kann. Siehe [Sicherheit](#sicherheit).

## LEDs

| Lampe       | Leuchtet                                                     | Blinkt                                                                               |
| ----------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **Power**   | Die Bridge läuft                                             |                                                                                      |
| **Network** | Mit Attraccess verbunden                                     | Langsam: Netzwerk geht, aber kein Attraccess. Schnell: kein Netzwerk.                |
| **BT**      | Mit einem Gerät verbunden, beim Einrichten mit Ihrem Browser | Gleichmäßig: sucht nach Geräten. Zweimal hintereinander: wartet auf die Einrichtung. |

## Taste

| Taste am Gehäuse drücken | Was passiert                                                                                                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kurz                     | Die Bridge startet neu                                                                                                                                                                       |
| 3 Sekunden               | Öffnet Bluetooth für 10 Minuten: für die Einrichtung, oder für die [Verbindungshilfe](attractap/connection-help.md#hilfe-per-bluetooth), wenn die Bridge gekoppelt, aber nicht verbunden ist |
| 10 Sekunden              | **Löscht alles:** Netzwerk, Server, Kopplung und PIN. Danach neu einrichten und koppeln.                                                                                                     |

## Sicherheit

Wer die Box in der Hand hat, kann auslesen, was darauf gespeichert ist, auch den Schlüssel, mit dem sie sich anmeldet. Anders als ein Reader lässt sich die Bridge nicht [sichern](attractap/reader-security.md). Geht eine verloren, [entfernen Sie sofort ihre Kopplung](attractap/pairing.md#kopplung-entfernen-erneut-koppeln).

Für Entwickler: [Bluetooth für Plugins](plugins/ble-transport.md).
