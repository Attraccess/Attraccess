# Attractap Einrichtung

<!-- llms-description: Einen neuen Attractap-Reader Schritt für Schritt einrichten: PIN, Netzwerk und Server, Koppeln, Maschinen auswählen, dazu Einstellungen und Netzwerkstatus. -->

In vier Schritten vom neuen zum fertigen Reader. Sie brauchen einen laufenden Attraccess-Server und die Berechtigung **Ressourcen bearbeiten**.

```mermaid
flowchart LR
  accTitle: Die vier Schritte der Einrichtung
  a[1. PIN, Netzwerk, Server] --> b[2. Koppeln]
  b --> c[3. Maschinen wählen]
  c --> d[4. Karte ausprobieren]
```

## Schritt 1: PIN, Netzwerk und Server einstellen

| Weg                           | Reader                 | Sie brauchen                                                                                      |
| ----------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------- |
| **Per USB**                   | Alle mit USB-Anschluss | USB-Kabel, Chrome oder Edge am Computer. Installiert auch die Firmware.                           |
| **Am Bildschirm des Readers** | Touch                  | Sonst nichts. Ein neuer Reader zeigt seine Einstellungen von selbst.                              |
| **Per Bluetooth**             | Alle                   | Chrome oder Edge am Computer oder Chrome unter Android. Siehe [unten](#per-bluetooth-einrichten). |

**Per USB:**

1. Öffnen Sie **Geräte** > **Attractap (RFID-Terminal)**, und klicken Sie auf **Attractap einrichten**.
2. Schließen Sie den Reader an Ihren Computer an, und klicken Sie auf **Per USB verbinden**. Wählen Sie den Reader in der Liste des Browsers.
3. Wählen Sie im Tab **Firmware** Ihr Modell, und klicken Sie auf **Jetzt Installieren**. Hat der Reader schon Firmware, überspringen Sie das.
4. Legen Sie eine PIN mit 4 Ziffern fest. Sie schützt die Einstellungen des Readers. Notieren Sie sie.
5. Wählen Sie im Tab **Netzwerk** Ihr WLAN, und geben Sie das Passwort ein. Ein Lite braucht nur sein Netzwerkkabel.
6. Klicken Sie im Tab **Server** auf **Aktuellen Server anwenden**.

![Der Einrichtungsdialog mit den Schaltflächen für USB und Bluetooth](../../_media/app/de/attractap-setup.webp)

### Per Bluetooth einrichten

Ein Reader, der Firmware hat, aber **noch nicht gekoppelt** ist, lässt sich ohne Kabel einrichten. Öffnen Sie zuerst seine Bluetooth-Einrichtung:

| Reader         | So öffnen Sie sie für 10 Minuten                                                     | Sie sehen                                                                        |
| -------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| **Touch**      | Einschalten, oder auf dem Verbindungsbildschirm auf **Bluetooth-Einrichtung** tippen | „Bluetooth-Einrichtung offen“ und den Namen, zum Beispiel „Attractap Touch 71C8“ |
| **Lite**       | Einstecken                                                                           | Der Ring pulsiert immer wieder zweimal blau                                      |
| **BLE Bridge** | Taste 3 Sekunden halten                                                              | Die Bluetooth-Lampe blinkt immer wieder zweimal                                  |

1. Öffnen Sie **Geräte** > **Attractap (RFID-Terminal)**, und klicken Sie auf **Attractap einrichten** und dann auf **Per Bluetooth einrichten**.
2. Wählen Sie den Reader in der Liste des Browsers. Fragt Ihr Computer oder Handy, ob es koppeln soll, stimmen Sie innerhalb von 30 Sekunden zu.
3. Stellen Sie PIN, Netzwerk und Server ein wie per USB.

Die Verbindung ist verschlüsselt; niemand in der Nähe kann Ihr WLAN-Passwort mitlesen. Ist der Reader gekoppelt, schließt sich die Einrichtung von selbst, und Ihr Browser zeigt **Einrichtung abgeschlossen**.

> [!NOTE]
> Dafür muss Attraccess über HTTPS geöffnet sein. Firefox, Safari und iPhones können Bluetooth hier nicht nutzen. In Brave schalten Sie vorher `brave://flags/#brave-web-bluetooth-api` ein.

## Schritt 2: Reader mit Attraccess koppeln

Der Reader zeigt jetzt einen Code. Geben Sie ihn einmal in Attraccess frei:

1. Scannen Sie den QR-Code am Reader mit dem Handy. Oder öffnen Sie **Geräte** > **Attractap (RFID-Terminal)**, und klicken Sie unter **Nicht gekoppelt** neben dem Reader auf **Koppeln**.
2. Geben Sie den Code vom Reader ein. Ein Lite zeigt stattdessen Farben; vergleichen Sie diese.
3. Geben Sie dem Reader einen Namen, und klicken Sie auf **Freigeben**.

Alles über Codes, Farben und den Austausch eines Readers: [Reader koppeln](attractap/pairing.md).

## Schritt 3: Ressourcen dem Reader zuweisen

Nach dem Koppeln öffnen sich die Einstellungen des Readers von selbst. Später: **⋮** > **Bearbeiten** in der Liste der Reader.

1. Öffnen Sie den Tab **Ressourcen**.
2. Wählen Sie die Maschinen und Türen, die an diesem Reader genutzt werden. Ein Touch zeigt bis zu 10. Ein Lite hat genau eine.
3. Klicken Sie auf **Änderungen speichern**.

![Der Tab Ressourcen eines Readers mit seinen Maschinen](../../_media/app/de/attractap-reader-resources.webp)

> [!NOTE]
> Bei vielen Maschinen muss man am Touch durch die Liste blättern. Ein zweiter Reader nah an den Maschinen ist oft einfacher.

## Schritt 4: Ausprobieren

1. Legen Sie eine [registrierte Karte](attractap/rfid-cards.md) auf den Reader.
2. Starten und beenden Sie die Nutzung einer Maschine. So geht es am Reader: [Den Attractap-Reader benutzen](attractap/using-the-reader.md).

## Einstellungen später ändern

### In Attraccess

![Der Tab Allgemein eines Readers](../../_media/app/de/attractap-reader-general.webp)

| Tab                   | Das können Sie dort                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Allgemein**         | Name, Helligkeit der Lichter (Lite) und Bluetooth für Plugins ändern                                                                       |
| **Ressourcen**        | Maschinen und Türen auswählen                                                                                                              |
| **Attractap-Anzeige** | Festlegen, [welche Plugin-Hinweise dieser Reader zeigt](attractap/reader-ui.md#admin-einstellungen). Änderungen werden sofort gespeichert. |
| **Kopplung**          | [Kopplung entfernen oder erneut koppeln](attractap/pairing.md#kopplung-entfernen-erneut-koppeln). Wirkt sofort, ohne Speichern.            |

**Löschen** im Menü **⋮** entfernt einen Reader endgültig. Um ihn wieder zu nutzen, müssen Sie ihn neu koppeln. Dafür brauchen Sie die Berechtigung **Ressourcen löschen**.

### Optional: Bluetooth-Nutzung durch Plugins erlauben

Manche Plugins, zum Beispiel für Türschlösser, erreichen ihre Geräte über das Bluetooth eines Readers. Um das zuzulassen, schalten Sie im Tab **Allgemein** **Bluetooth-Nutzung durch Plugins erlauben** ein. Standardmäßig ist es aus. Beim Ausschalten enden diese Verbindungen sofort. Die Anmeldung mit Karten funktioniert weiter.

### An einem Touch-Reader

Ziehen Sie den Griff am oberen Bildschirmrand herunter:

- **Einstellungen:** Server, WLAN, neue PIN und **Beeper**. Fragt nach der Geräte-PIN.
- **Netzwerk:** [wie gut die Verbindung ist](#netzwerkstatus). Fragt nach der Geräte-PIN.
- **Neustart:** startet den Reader nach einer Rückfrage neu.

![Die Rückfrage vor einem Neustart](../../_media/attractap/de/reboot-confirm.webp)

## Fehlerbehebung

| Problem                                                          | Lösung                                                                                                                                                                                                          |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Der Reader verbindet sich nicht                                  | Prüfen Sie Netzwerk und Serveradresse in seinen Einstellungen. Der Reader muss Ihre Attraccess-Adresse erreichen können.                                                                                        |
| **Sichere Verbindung fehlgeschlagen. Server oder Proxy prüfen.** | Ihr HTTPS-Zertifikat oder Ihr [Reverse-Proxy](attractap/pairing.md#reverse-proxys) ist nicht richtig eingerichtet. Selbst signierte Zertifikate funktionieren nicht.                                            |
| **Server konnte nicht überprüft werden**                         | Der Reader wurde mit einem anderen Attraccess-Server gekoppelt. Haben Sie ihn wirklich umgezogen, entfernen Sie die Kopplung und [koppeln Sie ihn neu](attractap/pairing.md#kopplung-entfernen-erneut-koppeln). |
| Der Code wird abgelehnt                                          | Er wechselt alle 30 Sekunden. Geben Sie den ein, der gerade zu sehen ist.                                                                                                                                       |
| **Keine Ressourcen verfügbar**                                   | Weisen Sie dem Reader Maschinen oder Türen zu (Schritt 3).                                                                                                                                                      |
| **Anmeldung fehlgeschlagen** bei einer Karte                     | Prüfen Sie unter **RFID-Karten**, ob die Karte registriert und aktiv ist.                                                                                                                                       |
| Ein Reader steht unter **Veraltete Attractaps**                  | Er war mehr als 24 Stunden nicht verbunden. Prüfen Sie Strom und Netzwerk.                                                                                                                                      |
| Der Browser findet den Reader per Bluetooth nicht                | Öffnen Sie die Bluetooth-Einrichtung erneut, bleiben Sie nah am Reader, und erlauben Sie der Seite im Browser Bluetooth.                                                                                        |

### Netzwerkstatus

Am Touch zeigt oben rechts ein Zeichen ein Problem: **! NET** steht für eine schlechte, **x NET** für keine Verbindung. Für Einzelheiten ziehen Sie den Griff am oberen Bildschirmrand herunter, tippen auf **Netzwerk** und geben die Geräte-PIN ein.

| Wert                                            | Gut zu wissen                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Verbindungsqualität**                         | **Gut**, **Eingeschränkt** oder **Offline**: dasselbe wie das Zeichen                 |
| **Letzter Ping**, **Durchschnittlicher Ping**   | Wie lange der Server zum Antworten braucht. Je weniger, desto besser.                 |
| **Ping-Trend**                                  | Über null: Die Verbindung wird langsamer                                              |
| **Neuverbindungen**                             | Wie oft die Verbindung in der letzten Minute weg war. Oft liegt es an schwachem WLAN. |
| **Sendefehler**, **Timeouts**, **Ping-Verlust** | Bleiben sie länger über null, stimmt etwas mit WLAN oder Netzwerk nicht               |

**Nicht verfügbar** heißt: Es gibt noch keine Messung.

### Diagnose und serielle Konsole

Startet ein Reader immer wieder von selbst neu, helfen diese beiden unserem Support oder Ihren Entwicklern:

- **⋮** > **Diagnose** in der Liste der Reader zeigt, warum ein Reader neu gestartet ist, und bietet seine Absturzberichte zum Herunterladen an.
- **Serielle Konsole** über der Liste zeigt das Protokoll eines Readers, der per USB angeschlossen ist.
