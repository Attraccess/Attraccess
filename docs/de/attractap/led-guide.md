# LED-Anleitung für den Attractap Lite

<!-- llms-description: So benutzen Sie den Attractap Lite ohne Bildschirm, und das bedeuten die Farben und Bewegungen seines Leuchtrings. -->

Der Attractap Lite hat keinen Bildschirm. Er antwortet mit seinem Leuchtring und mit Tönen. Hier steht, wie Sie ihn benutzen und was jedes Licht bedeutet.

## Den Reader benutzen

| Das möchten Sie                         | So geht es                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| **Die Maschine starten**                | Karte **kurz** auflegen und wegnehmen.                                                        |
| **Die Nutzung beenden**                 | Karte auflegen, bis der Reader **piept und gelb blinkt** (etwa 1,5 Sekunden). Dann wegnehmen. |
| **Eine Tür aufschließen**               | Karte kurz auflegen.                                                                          |
| **Eine Tür abschließen**                | Karte auflegen, bis der Ton und das gelbe Blinken kommen, dann wegnehmen.                     |
| **Eine Tür nur öffnen („Nur Zutritt“)** | Karte auflegen, kurz oder länger.                                                             |

Es passiert erst etwas, wenn Sie die Karte **wegnehmen**. Grün heißt: Es hat geklappt. Rot heißt: Es hat nicht geklappt.

> [!NOTE]
> An einer Maschine für eine Person kann langes Auflegen auch die Sitzung **einer anderen Person** beenden, wenn Sie Ressourcenmanager, Einweiser oder Wartungsverantwortlicher der Maschine sind oder diese Sitzung beaufsichtigen. An einer gemeinsam genutzten Maschine beenden Sie nur Ihre eigene.

## Im Alltag

| Licht                                                                                     | Bedeutung                                                                                                                                     |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Ring mit grünen Teilen, die auf- und abschwellen](../../_media/attractap/led-ready.svg) | **Grün, langsam auf und ab:** bereit. Legen Sie Ihre Karte auf.                                                                               |
| ![Hellblauer Punkt, der schnell läuft](../../_media/attractap/led-card.svg)               | **Hellblauer Punkt, schnell:** Ihre Karte wird geprüft.                                                                                       |
| ![Ganzer Ring gelb, blinkend](../../_media/attractap/led-hold.svg)                        | **Gelbes Blinken und ein Ton:** Lange genug gehalten. Nehmen Sie die Karte weg, um zu beenden oder abzuschließen.                             |
| ![Ganzer Ring grün](../../_media/attractap/led-ok.svg)                                    | **Grünes Aufleuchten und ein Ton:** erledigt.                                                                                                 |
| ![Ganzer Ring rot, blinkend](../../_media/attractap/led-error.svg)                        | **Dreimal rot und ein Fehlerton:** Das hat nicht geklappt. Die Karte ist unbekannt, Ihnen fehlt die Einweisung, oder die Maschine ist belegt. |

## Wenn ein Plugin etwas fragen möchte

Manche Plugins, zum Beispiel [Reservierungen](plugins/reservations/overview.md), möchten vor dem Start etwas fragen. Der Lite kann keine Frage anzeigen. Deshalb macht er das:

| Licht                                                                   | Bedeutung                                                                                                                                    |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Oranger Ring, der sich leert](../../_media/attractap/led-again.svg)   | **Oranger Ring, der sich leert, ein Ton:** Legen Sie **dieselbe Karte** noch einmal auf, bevor der Ring leer ist. Dann startet die Maschine. |
| ![Halber Ring orange](../../_media/attractap/led-refused.svg)           | **Halber Ring orange, dann rot:** Der Start wurde abgelehnt, zum Beispiel weil jemand reserviert hat.                                        |
| ![Ganzer Ring orange, blinkend](../../_media/attractap/led-warning.svg) | **Oranges Blinken, ein Ton:** Die Maschine ist gestartet, aber es gibt einen Hinweis. Sehen Sie in Attraccess nach.                          |

Was davon passiert, legen Administratoren unter [Reader ohne Bildschirm](attractap/reader-ui.md#reader-ohne-bildschirm) fest.

## Beim Einrichten und bei Problemen

| Licht                                                                                    | Bedeutung                                                                                                    | Das hilft                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Blauer Punkt mit Schweif, der im Kreis läuft](../../_media/attractap/led-starting.svg) | **Blauer Punkt läuft im Kreis:** startet oder verbindet sich                                                 | Warten. Dauert es Minuten, prüfen Sie Netzwerkkabel und Server.                                                                                                                                     |
| ![Drei Punkte in Rot und Orange](../../_media/attractap/led-setup.svg)                   | **Drei Punkte in Rot und Orange:** noch nicht eingerichtet                                                   | [Reader einrichten](attractap/setup.md)                                                                                                                                                             |
| ![Ganzer Ring blau, zweimal pulsierend](../../_media/attractap/led-bluetooth.svg)        | **Blau, immer wieder zwei Pulse:** Bluetooth-Einrichtung offen. Dauerhaft blau: Ein Browser ist verbunden.   | [Per Bluetooth einrichten](attractap/setup.md#per-bluetooth-einrichten)                                                                                                                             |
| ![Acht farbige Teile, einer davon blinkt](../../_media/attractap/led-pairing.svg)        | **Acht Farben, eine blinkt:** wartet auf Freigabe                                                            | [Farben vergleichen und freigeben](attractap/pairing.md#lite-reader-led-muster)                                                                                                                     |
| ![Ganzer Ring weiß, auf- und abschwellend](../../_media/attractap/led-pairing-wait.svg)  | **Weiß, langsam auf und ab:** Die Farben zum Koppeln kommen gleich                                           | Einen Moment warten.                                                                                                                                                                                |
| ![Ganzer Ring orange, blinkend](../../_media/attractap/led-no-resources.svg)             | **Orange, ganzer Ring blinkt:** keine Maschine oder Tür zugewiesen                                           | [Eine zuweisen](attractap/setup.md#schritt-3-ressourcen-dem-reader-zuweisen)                                                                                                                        |
| ![Blaue und weiße Lichter im Wechsel](../../_media/attractap/led-update.svg)             | **Blau und weiß, unbewegt:** Der Reader aktualisiert sich                                                    | **Nicht ausstecken.** Warten Sie, bis er wieder grün ist.                                                                                                                                           |
| ![Ganzer Ring rot, blinkend](../../_media/attractap/led-error.svg)                       | **Rotes Blinken ohne Karte, 1- bis 5-mal, dann Pause:** Der Reader verbindet sich nicht, oder ein Teil fehlt | Zählen Sie das Blinken und schlagen Sie es in der [Verbindungshilfe](attractap/connection-help.md#blinkzahlen-des-lite) nach. Solange die Bluetooth-Einrichtung offen ist, folgen zwei blaue Pulse. |

Zu hell? Ändern Sie die **LED Helligkeit** in den [Einstellungen des Readers](attractap/setup.md#einstellungen-später-ändern).
