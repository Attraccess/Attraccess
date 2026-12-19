# Attractap RFID-Leser

<!-- llms-description: Stellt Attractap vor, den ESP32-basierten RFID-Leser für Maschinen- und Türzugang, mit Funktionen, Ablauf und Hardware-Varianten. -->

Attractap ist ein ESP32-basierter RFID-Ausweisleser für Maschinen- und Türzugang in Produktionsbetrieben, Forschungslaboren und Hochschulen. Er liest die Karte eines Benutzers und prüft die Berechtigungen mit dem Attraccess-Backend. Über Attraccess-Integrationen und Flows lässt sich der Maschinenzugang mit SPS-Steuerungen oder anderen Gerätesteuerungen verbinden.

## Was ist Attractap?

Attractap ist ein kompaktes Hardwaregeraet, das Sie neben einer Maschine oder Tuer montieren. Wenn ein Benutzer seine RFID-Karte an den Leser haelt, geschieht Folgendes:

1. Die eindeutige ID der Karte wird gelesen
2. Die ID wird ueber WebSocket an das Attraccess-Backend gesendet
3. Eine Zugangsentscheidung wird empfangen (gewaehrt oder verweigert)
4. Das Ergebnis wird auf dem integrierten Display angezeigt
5. Ein Signalton wird ueber den Buzzer ausgegeben (Erfolgs- oder Fehlerton)

<!-- TODO: Screenshot eines Attractap-Lesers neben einer Maschine montiert -->

## Hauptfunktionen

| Funktion                  | Beschreibung                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| **RFID-Kartenlesung**     | Liest Standard-RFID-Karten (MIFARE, NTAG etc.) ueber PN532-Leser                               |
| **Echtzeitkommunikation** | Verbindet sich ueber WebSocket mit dem Attraccess-Backend fuer sofortige Zugangsentscheidungen |
| **Display**               | Zeigt Statusmeldungen auf integriertem E-Ink- oder LCD-Display                                 |
| **Audio-Feedback**        | Buzzer gibt hoerbare Bestaetigung bei Zugang gewaehrt oder verweigert                          |
| **OTA-Updates**           | Firmware kann ueber das Netzwerk ohne physischen Zugang aktualisiert werden                    |
| **Mehrere Varianten**     | Verfuegbar mit Touch-Display oder Basis-Display, WiFi oder Ethernet                            |

## Funktionsweise

Attractap dient als Bruecke zwischen physischen RFID-Karten und der Attraccess-Software. Der Leser haelt eine permanente WebSocket-Verbindung zu Ihrem Attraccess-Server aufrecht. Wenn eine Karte gescannt wird, prueft das Backend, ob die Karte mit einem Benutzerkonto verknuepft ist und ob dieser Benutzer die Berechtigung hat, die zugewiesene Ressource zu nutzen.

> [!NOTE]
> Attractap benoetigt einen laufenden Attraccess-Backend-Server. Der Leser kann nicht als eigenstaendiges Geraet funktionieren.

## Hardware-Varianten

Es sind mehrere Hardwarekonfigurationen verfuegbar, um verschiedenen Umgebungen gerecht zu werden:

- **Attractap Lite Ethernet** -- Basis-Leser mit kabelgebundener Ethernet-Verbindung
- **Attractap Touch WiFi** -- Leser mit Touch-Display und drahtloser Verbindung
- **Attractap Touch Ethernet** -- Leser mit Touch-Display und kabelgebundener Verbindung

Siehe [Hardware](attractap/hardware.md) fuer detaillierte Spezifikationen jeder Variante.

### Attractap BLE Bridge

Die **Attractap BLE Bridge** läuft auf einem GL.iNet GL-S10 und hat weder NFC noch Display noch Kartenfunktionen. Sie leitet nur Bluetooth Low Energy für Plugins weiter, zum Beispiel für Bluetooth-Türschlösser, an denen kein Attractap-Leser in der Nähe hängt. Sie kann keiner Ressource zugewiesen werden. Siehe [Attractap BLE Bridge](attractap/ble-bridge.md).

> [!TIP]
> Wählen Sie die Variante passend zu den Netzwerk- und Anzeigeanforderungen Ihres Standorts: Ethernet für eine kabelgebundene Verbindung, Wi-Fi für drahtlosen Zugang und ein Touch-Display für die Bedienung direkt an der Maschine.

## Siehe auch

- [Leser benutzen](attractap/using-the-reader.md) – Mit der Karte anmelden und Maschinen oder Türen nutzen
- [Hardware](attractap/hardware.md) -- Hardware-Varianten und Komponenten
- [BLE Bridge](attractap/ble-bridge.md) -- Reine Bluetooth-Bridge für Plugins auf einem GL.iNet GL-S10
- [Einrichtung](attractap/setup.md) -- Leser registrieren und konfigurieren
- [RFID-Karten](attractap/rfid-cards.md) -- Benutzer-RFID-Karten verwalten
- [Firmware-Updates](attractap/firmware-updates.md) -- Leser-Firmware aktualisieren
- [Ressourcen](resources/overview.md) -- Maschinen und Tueren verwalten
