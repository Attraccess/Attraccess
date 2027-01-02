# Attractap Hardware

<!-- llms-description: Vergleicht die Attractap-Modelle, zeigt Ausstattung und Montage und nennt die unterstützten Kartentypen und Anschlüsse. -->

Es gibt Reader mit und ohne Bildschirm und eine Bridge für Bluetooth-Geräte. Diese Seite hilft Ihnen, das passende Modell und den richtigen Platz zu finden.

```mermaid
flowchart TD
  accTitle: Welchen Attractap brauche ich
  start{Legen hier Personen Karten auf?} -- Nein, nur Bluetooth-Geräte --> bridge[BLE Bridge]
  start -- Ja --> several{Mehr als eine Maschine oder Preise, Formulare und Reservierungen am Reader?}
  several -- Ja --> touch[Attractap Touch oder Touch V2]
  several -- Nein, eine Maschine oder Tür --> lite[Attractap Lite]
```

## Hardware-Varianten

|                           | Attractap Touch / Touch V2   | Attractap Lite       | [BLE Bridge](attractap/ble-bridge.md) |
| ------------------------- | ---------------------------- | -------------------- | ------------------------------------- |
| **Zeigt an**              | Touchscreen, 480 × 480 Pixel | Ring aus 24 Lichtern | Drei kleine Lampen                    |
| **Töne**                  | Piepser                      | Piepser              | Keine                                 |
| **Liest Karten**          | Ja                           | Ja                   | Nein                                  |
| **Netzwerk**              | WLAN                         | Netzwerkkabel        | Netzwerkkabel oder WLAN               |
| **Maschinen und Türen**   | Bis zu 10                    | Eine                 | Keine                                 |
| **Bluetooth für Plugins** | Ja                           | Ja                   | Ja, das ist ihre einzige Aufgabe      |

Den **Touch V2** können Sie auch ausschalten: Ziehen Sie den Griff am oberen Bildschirmrand herunter, tippen Sie auf **Einstellungen**, geben Sie die Geräte-PIN ein und nutzen Sie die Schaltfläche im Tab **Gerät**.

Die Reader arbeiten mit üblichen 13,56-MHz-Karten; siehe [Kartentypen](attractap/rfid-cards.md#kartentypen).

## Netzwerk

### WLAN

Die Touch-Reader verbinden sich mit Ihrem WLAN. Das Netzwerk geben Sie [bei der Einrichtung](attractap/setup.md) an. Am Montageort muss der Empfang gut sein.

### Ethernet

Stecken Sie das Netzwerkkabel in den Attractap Lite. Seine Adresse bekommt er von selbst aus Ihrem Netzwerk (DHCP).

> [!NOTE]
> Je nach Hardware-Revision bekommt der Lite seinen Strom über das Netzwerkkabel (PoE) oder braucht ein eigenes USB-Netzteil.

## Montage

- Alle müssen den Reader mit ihrer Karte erreichen und Bildschirm oder Lichter sehen können.
- Montieren Sie ihn neben der Maschine oder Tür, zu der er gehört. So sieht jeder, was er schaltet.
- Prüfen Sie vor dem Bohren den WLAN-Empfang oder die Länge des Netzwerkkabels.

## Firmware-Updates

Reader [aktualisieren sich selbst](attractap/firmware-updates.md) von Ihrem Attraccess-Server.

## Siehe auch

- [Waveshare ESP32-S3-Touch-LCD-4](hardware/waveshare-esp32-s3-touch-lcd-4.md): Schaltpläne der Platine in den Touch-Readern
- [Attractap Touch P4](hardware/touch-p4/overview.md): die Reader-Platine in Entwicklung mit Design, Zeichnungen, Gehäuse und Anleitung
