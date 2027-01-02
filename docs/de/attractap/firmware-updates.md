# Firmware-Updates

<!-- llms-description: Attractap-Reader aktualisieren sich selbst von Ihrem Attraccess-Server: Ablauf, Version prüfen und Hilfe, wenn ein Update hängt. -->

Die Firmware ist die Software im Reader. Sie müssen sie nicht selbst aktualisieren: **Wenn Sie Attraccess aktualisieren, ziehen die Reader von allein nach.**

```mermaid
flowchart LR
  accTitle: So bekommt ein Reader sein Update
  a[Sie aktualisieren Attraccess] --> b[Reader verbindet sich mit dem Server]
  b --> c{Gleiche Version?}
  c -- Nein --> d[Reader lädt die neue und startet neu]
```

Während des Updates kann sich am Reader kurz niemand anmelden. Ein Lite zeigt dabei [blaue und weiße Lichter](attractap/led-guide.md).

> [!WARNING]
> Trennen Sie einen Reader während des Updates nicht vom Strom.

## Version prüfen

Öffnen Sie **Geräte** > **Attractap (RFID-Terminal)**. Bei jedem Reader steht seine Version:

![Die Liste der Reader; einer zeigt noch eine alte und eine neue Version](../../_media/app/de/attractap-readers.webp)

- **Eine Version:** Der Reader ist aktuell.
- **Zwei Versionen mit Pfeil, farbig hervorgehoben:** Der Reader hat noch die linke und lädt die rechte, sobald er sich das nächste Mal verbindet.

Eine Schaltfläche zum Aktualisieren einzelner Reader gibt es nicht, und Sie können keine Firmware-Datei hochladen. Server und Reader gehören immer zusammen.

> [!TIP]
> Möchten Sie eine neue Version zuerst ausprobieren, verbinden Sie einen Ersatz-Reader mit einer Testinstallation von Attraccess.

## Fehlerbehebung

| Problem                                                                                                    | Lösung                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ein Reader zeigt dauerhaft zwei Versionen                                                                  | Prüfen Sie, ob er eingeschaltet und verbunden ist. Das Update bekommt er nur, solange er online ist. Bricht die Verbindung ab, versucht er es beim nächsten Mal erneut.                            |
| Ein Reader meldet **Aktualisierung fehlgeschlagen**                                                        | Er startet von selbst neu und versucht es noch einmal. Wenn das immer wieder passiert, prüfen Sie seine Netzwerkverbindung.                                                                        |
| Ein Reader bleibt nach dem Update dunkel oder stumm                                                        | Warten Sie einige Minuten, und stecken Sie ihn dann aus und wieder ein. Hilft das nicht, [installieren Sie die Firmware per USB](attractap/setup.md#schritt-1-pin-netzwerk-und-server-einstellen). |
| Ein Reader aktualisiert sich nicht, nachdem Sie Attraccess von einer sehr alten Version aktualisiert haben | Vielleicht muss er zuerst [neu gekoppelt](attractap/pairing.md#nach-dem-upgrade-jeder-reader-koppelt-neu) werden.                                                                                  |
