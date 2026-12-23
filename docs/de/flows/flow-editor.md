# Flow-Editor

<!-- llms-description: So zeichnen Sie einen Flow: Bearbeiten, Knoten hinzufügen und verbinden, Einstellungen, Test, Logs, Import und Export, gestoppte Flows reparieren. -->

Im Flow-Editor zeichnen Sie einen Flow: Sie setzen Knoten auf eine Arbeitsfläche und verbinden sie mit Linien. Ein Flow läuft von oben nach unten.

![Der Flow-Editor beim Bearbeiten: links der Knotenkatalog, in der Mitte die Arbeitsfläche, oben rechts die Werkzeugleiste](../../_media/app/de/flows-node-catalog.webp)

## Einen Flow zeichnen

1. Öffnen Sie die **Einstellungen** der Maschine oder Tür, dann **Flows**, und klicken Sie auf einen Flow oder auf **Flow erstellen**. Globale Flows finden Sie unter **Geräte** → **Flows**.
2. Sehen Sie ein kurzes Formular ([einfacher Modus](flows/simple-mode.md)), klicken Sie auf **Bearbeiten** und schalten Sie **Erweitert** ein.
3. Klicken Sie auf **Bearbeiten**. Links erscheint der **Knotenkatalog**.
4. Klicken Sie auf einen Knoten, um ihn hinzuzufügen, oder ziehen Sie ihn an seinen Platz. Beginnen Sie mit einem Auslöser, etwa **Nutzung gestartet**.
5. Ziehen Sie eine Linie vom Punkt **unten** an einem Knoten zum Punkt **oben** am nächsten.
6. Doppelklicken Sie auf einen Knoten, um seine [Einstellungen](#knoten-konfigurieren) zu öffnen.
7. [Testen Sie den Flow](#einen-flow-testen) und klicken Sie auf **Speichern**. Ab jetzt läuft er.

Auf dem Handy öffnet **Knoten hinzufügen** in der Werkzeugleiste den Katalog.

## Ansehen und Bearbeiten

Ein Flow öffnet sich mit **Nur ansehen**: Sie können alles betrachten, aber nichts ändern. Mit **Bearbeiten** können Sie ihn ändern.

> [!WARNING]
> **Während Sie bearbeiten, ist der Flow für alle pausiert.** Was in dieser Zeit passiert, startet nichts, auch später nicht. Bearbeiten Sie den Flow einer Maschine oder Tür nicht, während sie jemand benutzt.

| Sie …                                             | Der Flow läuft wieder                                    |
| ------------------------------------------------- | -------------------------------------------------------- |
| klicken auf **Speichern**                         | sofort, mit Ihren Änderungen                             |
| klicken auf **Bearbeitung beenden**               | sofort, so wie zuletzt gespeichert                       |
| schließen die Seite oder verlieren die Verbindung | nach etwa anderthalb Minuten, so wie zuletzt gespeichert |

Einen Flow kann immer nur eine Person bearbeiten. Alle anderen sehen, wer es ist und seit wann. Übernehmen lässt sich die Bearbeitung nicht.

## Die Werkzeugleiste

| Schaltfläche                          | Was sie tut                                                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Canvas verschieben**, **Auswählen** | Die Arbeitsfläche bewegen oder einen Rahmen um mehrere Knoten ziehen                                                       |
| **Flow testen**                       | [Den ungespeicherten Flow einmal ausführen](#einen-flow-testen)                                                            |
| **Speichern**                         | Speichern und das Bearbeiten beenden                                                                                       |
| **Importieren**, **Exportieren**      | [Einen Flow als Datei kopieren](#import-und-export)                                                                        |
| **Flow-Logs**                         | [Sehen, was der Flow getan hat](#ausführungsprotokolle)                                                                    |
| **Variablen**                         | [Gespeicherte Werte](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen) ansehen und ändern       |
| **MQTT-Explorer**                     | [MQTT-Nachrichten](mqtt/message-explorer.md) neben dem Flow mitlesen. Nur mit einem MQTT-Server und der Berechtigung dafür |
| **Knoten anordnen**                   | Die Arbeitsfläche aufräumen                                                                                                |

Tasten (mit Strg, auf dem Mac mit Cmd): **C** kopieren, **X** ausschneiden, **V** einfügen, **A** alles auswählen. **Umschalt** und Klick wählt mehrere Knoten. **Entf** oder die **Rücktaste** entfernt, was ausgewählt ist.

## Knoten konfigurieren

Doppelklicken Sie auf einen Knoten, um ihn zu öffnen, oder klicken Sie ihn einmal an und dann auf den Stift darüber. Solange Sie einen Flow nur ansehen, steht dort statt des Stifts ein Auge: Sie können alles ansehen, aber nichts ändern.

![Ein Knotendialog mit Eingabedaten, Einstellungen und Ausgabedaten](../../_media/app/de/flows-node-data.webp)

| Spalte            | Zeigt                                                                       |
| ----------------- | --------------------------------------------------------------------------- |
| **Eingabe**       | Die Daten, die beim letzten Test hier ankamen. Auslöser haben keine Eingabe |
| **Einstellungen** | Was der Knoten tut. Selten Benötigtes steht unter **Erweitert**             |
| **Ausgabe**       | Die Daten, die der Knoten beim letzten Test weitergegeben hat               |

- **Übernehmen** übernimmt Ihre Einstellungen, **Abbrechen** verwirft sie. Sie gelten erst, wenn Sie den Flow speichern.
- **Eingabedaten laden** wartet auf das nächste echte Ereignis und führt den Flow bis zu diesem Knoten aus. So sehen Sie beim Einrichten echte Daten. Die Schritte davor laufen wirklich, wie bei einem [Test](#einen-flow-testen).
- **{ } Wert einfügen** setzt Daten aus früheren Knoten in einen Text ein. Siehe [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md#einen-wert-in-einen-text-einsetzen).
- **Werte aus den eingehenden Daten** nennt Einstellungen, die ein Wert in den ankommenden Daten ersetzen kann.

Auf einem schmalen Bildschirm sind die Spalten Tabs. Was jeder Knoten tut, steht unter [Knotentypen](flows/node-types.md) und [Geräteknoten](flows/device-nodes.md).

## Einen Flow testen

> [!WARNING]
> Ein Test ist echt. Jeder Schritt läuft: Geräte schalten, Sitzungen beginnen und enden, Abrechnungsposten werden gebucht.

1. Klicken Sie auf **Bearbeiten**, dann auf **Flow testen**.
2. Lösen Sie das Ereignis innerhalb von 10 Minuten aus: Halten Sie eine Karte an das Lesegerät, starten Sie die Sitzung, drücken Sie die Taste am Gerät.
3. Der Flow läuft einmal so, wie Sie ihn auf der Arbeitsfläche sehen, auch wenn Sie ihn noch nicht gespeichert haben.

![Ein Test ist durchgelaufen: Knoten mit grünem Rand sind fertig](../../_media/app/de/flows-test.webp)

Jeder Knoten, der gelaufen ist, zeigt ✓ oder ✕. Öffnen Sie ihn, um zu sehen, welche Daten er erhalten und weitergegeben hat. **Erneut testen** wiederholt den Test, **Test beenden** bricht ihn ab.

| Rand eines Knotens | Bedeutung                                                   |
| ------------------ | ----------------------------------------------------------- |
| Pulsiert           | Läuft gerade                                                |
| Grün               | Fertig                                                      |
| Rot                | Fehlgeschlagen. Warum, sehen Sie im Knoten oder in den Logs |
| Gelb               | In den Einstellungen fehlt etwas                            |
| Grau, gestrichelt  | Dieser Knoten ist hier nicht verwendbar                     |

## Ausführungsprotokolle

**Flow-Logs** zeigt live, was der Flow getan hat: jeden Knoten, der gelaufen ist, was hineinging, was herauskam, und Fehler.

![Die Flow-Logs eines Durchlaufs, die neueste Zeile zuerst](../../_media/app/de/flows-logs.webp)

- Attraccess zeichnet nur auf, solange jemand den Editor geöffnet hat. Etwa 15 Minuten, nachdem die letzte Person gegangen ist, werden die Einträge gelöscht.
- Nach 30 Minuten ohne Maus und Tastatur hört Ihre Seite auf aufzuzeichnen. Nach 15 Minuten werden Sie gewarnt.
- **Logs anzeigen von** wählt **Diesem Flow**, **Allen Flows** der Ressource oder **Auswählen…**.
- **Herunterladen** speichert die angezeigten Einträge als **NDJSON** oder **Reiner Text**. Wenn Sie die Seite verlassen, sind sie weg.

> [!WARNING]
> Logs können personenbezogene Daten enthalten, etwa Namen. Prüfen Sie eine Datei, bevor Sie sie weitergeben.

Übergibt ein Flow einer Ressource an einen globalen Flow, steht der zweite Teil in den Logs der globalen Flows.

## Import und Export

**Exportieren** speichert den Flow als JSON-Datei. **Importieren** ersetzt die Arbeitsfläche des geöffneten Flows durch eine Datei. So kopieren Sie einen Flow auf eine andere Maschine.

- Die Datei enthält keine Passwörter.
- In einem anderen Attraccess sind die Geräte andere. Wählen Sie sie in den markierten Knoten neu.
- Dateien, die vor Attraccess 2.1 exportiert wurden, werden abgelehnt. Dabei ändert sich nichts, und der Editor hilft, den [Text zu reparieren](#ein-gestoppter-flow).

## Zwei Flows verbinden

Linien bleiben innerhalb eines Flows. Um in einem anderen weiterzumachen, fügen Sie dort **Von Flow empfangen** hinzu, geben ihm einen Namen und speichern. Fügen Sie dann hier **An Flow senden** hinzu und wählen Sie diesen Empfänger. Das Symbol daneben öffnet den anderen Flow in einem neuen Tab. Siehe [An Flow senden](flows/node-types.md#an-flow-senden).

## Ein gestoppter Flow

**Gestoppt** in der Liste heißt: Das [Update auf Attraccess 2.1](installation/updating.md) konnte diesen Flow nicht sicher umwandeln. Nichts darin läuft, bis Sie ihn reparieren: kein Auslöser, keine Taste, kein Zähler.

1. Klicken Sie auf den Flow (oder auf **Reparieren**). Unter **Probleme** steht, was sich nicht umwandeln ließ und was zu tun ist. **Im JSON zeigen** springt an die Stelle im Text.
2. Verbessern Sie den Text selbst oder lassen Sie sich von einer KI helfen: Öffnen Sie **Mit KI reparieren**, beschreiben Sie, was der Flow tun soll, klicken Sie auf **Anfrage erstellen** und **Anfrage kopieren** und fügen Sie sie in einen Chat wie ChatGPT oder Claude ein. Attraccess selbst sendet nichts. Die Anfrage enthält keine Passwörter, aber die Namen Ihrer Knoten, Geräte und Topics.
3. Fügen Sie das Ergebnis unter **Reparierter Flow** ein und klicken Sie auf **Prüfen**. Dabei wird nichts gespeichert und nichts ausgeführt.
4. Klicken Sie auf **Auf der Arbeitsfläche zeigen**. Prüfen Sie jeden Knoten, vor allem solche, die Maschinen schalten oder Türen entriegeln: Eine KI macht Fehler.
5. Klicken Sie auf **Speichern**. Erst jetzt läuft der Flow wieder.

**Verwerfen und leer beginnen** löscht den gestoppten Flow endgültig. Kopieren Sie vorher das JSON, falls Sie es noch brauchen.

## Siehe auch

- [Rezepte](flows/recipes.md): Flows zum Nachbauen
- [Knotentypen](flows/node-types.md) und [Geräteknoten](flows/device-nodes.md): alle Knoten
- [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md): mit Daten arbeiten
