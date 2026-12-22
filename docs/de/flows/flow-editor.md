# Flow-Editor

<!-- llms-description: So nutzen Sie den visuellen Flow-Editor, um Knoten hinzuzufügen, zu verbinden, zu konfigurieren und automatisch anzuordnen. -->

Der Flow-Editor ist ein visuelles Drag-and-Drop-Werkzeug zum Erstellen von Automatisierungs-Workflows. Er bearbeitet immer einen Flow; eine Ressource kann [mehrere Flows](flows/overview.md#flows-einer-ressource) haben.

## Editor öffnen

1. Navigieren Sie zur [Detailseite](resources/resource-details.md) einer Ressource und öffnen Sie deren **Einstellungen**
2. Öffnen Sie **Flows**
3. Klicken Sie in der Liste auf einen Flow, um ihn zu bearbeiten, oder auf **Flow erstellen**, um einen neuen zu beginnen

Über der Arbeitsfläche zeigt der Editor Name, Beschreibung und Ein/Aus-Schalter des Flows. **Details bearbeiten** ändert Name und Beschreibung, der Zurück-Pfeil führt zur Liste. Speichern, Import und Export, die Logs und die Prüfungen der Knoten gelten nur für diesen Flow.

> [!TIP]
> Flows einer Maschine, die nur Geräte bei Nutzungsbeginn und -ende schalten, öffnen sich im [einfachen Modus](flows/simple-mode.md), einem kurzen Formular statt der Arbeitsfläche. Mit dem Schalter **Erweitert** in der Kopfzeile gelangen Sie zur Arbeitsfläche.

<!-- TODO: Screenshot des Flow-Editors -->

## Ansehen und Bearbeiten

Ein Flow öffnet sich **nur zum Ansehen**: Sie können die Arbeitsfläche betrachten, Knoten öffnen und ihre Einstellungen lesen, aber nichts ändern. Klicken Sie auf **Bearbeiten**, um den Flow zu ändern. Zum Bearbeiten brauchen Sie dieselbe Berechtigung wie zum Speichern.

Während Sie bearbeiten, ist der Flow **für alle pausiert**. Seine gespeicherte Fassung reagiert auf kein Ereignis, und Ereignisse in dieser Zeit werden verworfen, nicht nachgeholt: Eine Karte, die an der Maschine vorgehalten wird, oder eine Gerätenachricht während Ihrer Bearbeitung startet den Flow auch später nicht. Der Flow läuft wieder, sobald eines davon eintritt:

- Sie klicken auf **Speichern**: Ab dann läuft die gespeicherte Fassung,
- Sie klicken auf **Bearbeitung beenden**: Die zuletzt gespeicherte Fassung läuft wieder,
- Sie verlassen die Seite (oder schließen den Tab oder verlieren die Verbindung): Der Flow läuft etwa anderthalb Minuten später wieder.

> [!WARNING]
> Bearbeiten Sie einen Flow, der eine Maschine oder eine Tür steuert, nicht, während sie benutzt wird: Bis Sie fertig sind, reagiert nichts im Flow. Testen Sie Änderungen in einem ruhigen Moment.

Einen Flow kann immer nur eine Person bearbeiten. Alle anderen sehen, wer ihn bearbeitet und seit wann, und können ihn nur ansehen, bis diese Person fertig ist. Eine Bearbeitung lässt sich nicht übernehmen.

## Editorübersicht

Der Editor besteht aus:

- **Arbeitsfläche** -- Der Hauptbereich, in dem Sie Ihren Flow durch Platzieren und Verbinden von Knoten aufbauen
- **Knotenpalette** -- Ein Bereich, der alle verfügbaren Knotentypen nach Kategorie sortiert auflistet
- **Ausführungsprotokolle** -- Ein Bereich, der den Echtzeit-Ausführungsstatus anzeigt

## Knoten hinzufügen

1. Finden Sie den gewünschten Knoten in der **Knotenpalette** auf der linken Seite
2. Ziehen Sie den Knoten auf die Arbeitsfläche
3. Der Knoten erscheint mit seinen Konfigurationsoptionen

> [!TIP]
> Sie können auch auf einen Knoten in der Palette doppelklicken, um ihn automatisch zur Arbeitsfläche hinzuzufügen.

## Knoten verbinden

Knoten haben **Anschlüsse** (kleine Kreise) an ihren Kanten:

- **Ausgangsanschlüsse** befinden sich auf der rechten Seite eines Knotens
- **Eingangsanschlüsse** befinden sich auf der linken Seite eines Knotens

Um zwei Knoten zu verbinden:

1. Klicken und halten Sie auf einen **Ausgangsanschluss** des Quellknotens
2. Ziehen Sie die Verbindungslinie zu einem **Eingangsanschluss** des Zielknotens
3. Lassen Sie los, um die Verbindung zu erstellen

> [!NOTE]
> Nicht alle Knotenkombinationen sind gültig. Der Editor verhindert ungültige Verbindungen (z.B. zwei Eingabeknoten direkt verbinden).

## Knoten konfigurieren

Klicken Sie auf einen Knoten, um ihn zu öffnen. Ein großer Dialog zeigt drei Spalten. Eingabe und Ausgabe liegen an den Seiten auf einem dunkleren Hintergrund; die Einstellungen liegen in der Mitte auf einer hervorgehobenen Karte mit dem Namen des Knotens, seiner Beschreibung und den Schaltflächen:

| Spalte            | Zeigt                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Eingabe**       | Die Daten, die beim letzten Test oder mit **Eingabedaten laden** bei diesem Schritt ankamen. Auslöser haben keine Eingabe: Sie starten den Flow. |
| **Einstellungen** | Die Einstellungen des Knotens                                                                                                                    |
| **Ausgabe**       | Die Daten, die dieser Schritt beim letzten Test weitergegeben hat                                                                                |

Auf einem schmalen Bildschirm werden die Spalten zu Tabs, und der Dialog öffnet sich auf **Einstellungen**. Ein Auslöser hat keine Spalte und keinen Tab Eingabe. **Baum** und **JSON** schalten um, wie Eingabe und Ausgabe die Daten zeigen. Solange es noch keine Testdaten gibt, sagen die Spalten das.

**Eingabedaten laden** (im Bearbeitungsmodus) füllt die Spalte Eingabe, ohne den Knoten selbst auszuführen: Es wartet auf das nächste echte Ereignis des Flows, führt nur die Schritte auf dem Weg zu diesem Knoten aus und hält davor an. Diese Schritte laufen wirklich, wie bei einem [Test](#einen-flow-testen). Gibt es schon Eingabedaten, lädt die Schaltfläche zum Neuladen neben ihrer Herkunft sie erneut.

**Übernehmen** übernimmt die geänderten Einstellungen, **Abbrechen** verwirft sie. Übernommene Einstellungen gehören erst nach dem Speichern zum Flow.

Jede Einstellung zeigt ihren Namen, darunter einen kurzen Hilfetext und dann das Feld. Selten benötigte Einstellungen stehen im eingeklappten Bereich **Erweitert**. Er öffnet sich von selbst, wenn eine seiner Einstellungen von ihrem Standardwert abweicht; ein geänderter Wert ist also nie versteckt. Manche Einstellungen können aus den Daten kommen, die beim Schritt ankommen: Der Kasten **Werte aus den eingehenden Daten** nennt sie. Enthalten die Daten, die bei diesem Schritt ankommen, einen dieser Werte, wird er statt der Einstellung verwendet.

Einstellungen, die Werte aus den Daten übernehmen können (Vorlagen), haben **{ } Wert einfügen**: Wählen Sie einen Wert der eingehenden Daten, der Ressource oder eine Variable, oder ziehen Sie einen Wert aus der Spalte Eingabe in das Feld. Siehe [Werte einfügen](flows/payloads-variables-templates.md#werte-einfügen).

Jeder Knotentyp hat eigene Einstellungen -- siehe [Knotentypen](flows/node-types.md) und [Geräteknoten](flows/device-nodes.md) für Details.

Datenpfade, Vorlagensyntax und den Unterschied zwischen Payload-Feldern und gespeicherten Werten erklärt [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md). Unter **Variablen** im Editor können Sie dauerhafte Variablen ansehen oder bearbeiten: die dieses Flows, die seiner Ressource (bei Ressourcen-Flows) und die globalen.

## Auto-Layout

Klicken Sie auf den Button **Knoten anordnen** in der Werkzeugleiste, um alle Knoten automatisch in einem übersichtlichen, gut lesbaren Layout anzuordnen. Dies ist nützlich, wenn viele Knoten hinzugefügt wurden oder die Arbeitsfläche unübersichtlich geworden ist.

## Import & Export

Sie können einen Flow in einen anderen Flow oder eine andere Ressource kopieren oder sichern:

| Aktion     | Vorgehensweise                                                              |
| ---------- | --------------------------------------------------------------------------- |
| **Export** | Klicken Sie auf **Export**, um den Flow als JSON-Datei herunterzuladen      |
| **Import** | Klicken Sie auf **Import** und wählen Sie eine zuvor exportierte JSON-Datei |

> [!NOTE]
> Importierte Flows müssen möglicherweise angepasst werden, wenn die Zielressource andere Einstellungen hat als die Quellressource.

Die Exportdatei eines Ressourcen-Flows ist nach Ressource und Flow benannt. Ein Import ersetzt die Arbeitsfläche des geöffneten Flows und gibt jedem Knoten eine neue ID; dieselbe Datei lässt sich daher in mehrere Flows importieren. Die Datei enthält keine Passwörter. Geräte sind mit ihrer ID in diesem Attraccess genannt: In einer anderen Installation wählen Sie die Geräte in den markierten Knoten neu aus.

Eine Datei beginnt mit `"version": 2`. **Dateien, die vor Attraccess 2.1 exportiert wurden, werden abgelehnt**, denn ihre Knoten gibt es in dieser Form nicht mehr. Dabei wird nichts geändert: Der Editor zeigt, was nicht stimmt, und hilft, den Text zu reparieren, wie bei [einem gestoppten Flow](#ein-gestoppter-flow).

## Flows verknüpfen

Linien auf der Arbeitsfläche bleiben innerhalb eines Flows. Um einen Durchlauf in einem anderen Flow fortzusetzen, fügen Sie **An Flow senden** hinzu und wählen die **Von Flow empfangen**-Knoten, an die gesendet wird; siehe [An Flow senden](flows/node-types.md#an-flow-senden). Die Auswahl listet die Empfänger gruppiert nach **Diese Ressource** und **Globale Flows** (in einem globalen Flow: **Globale Flows** und **Ressourcen**), und Sie sehen nur Flows, die Sie bearbeiten dürfen. Der Editor warnt, wenn ein Ziel nicht mehr existiert oder in einem ausgeschalteten Flow liegt, und das Symbol **Flow „…“ in neuem Tab öffnen** neben einem Ziel öffnet diesen Flow in einem neuen Tab. Gibt es noch keinen Empfänger, fügen Sie dem Ziel-Flow zuerst einen Knoten **Von Flow empfangen** hinzu und speichern ihn; Empfangsknoten des geöffneten Flows lassen sich schon vor dem Speichern auswählen. Der Knoten **Von Flow empfangen** zeigt seinen Namen auf der Arbeitsfläche.

## Ausführungsprotokolle

Flow-Logs werden automatisch aufgezeichnet, solange jemand im Flow-Editor arbeitet; Ressourcen-Flows und globale Flows verhalten sich gleich. Die Flows einer Ressource teilen sich eine Aufzeichnung, alle globalen Flows eine weitere; ein Durchlauf, der von einem Flow in einen anderen Flow desselben Besitzers übergeht, bleibt so in einem Protokoll. Ein Durchlauf zwischen einem Ressourcen-Flow und einem globalen Flow wird geteilt: Der globale Teil wird bei den globalen Flows aufgezeichnet, und **Allen Flows** in einem Ressourcen-Flow zeigt ihn nicht. Das Öffnen des Editors startet die Aufzeichnung, und sie läuft weiter, solange jemand den Editor geöffnet hat und aktiv ist. Nach 15 Minuten ohne Maus-, Tastatur- oder Toucheingabe zeigt die Seite eine Warnung. Nach 30 Minuten ohne Eingabe hält die Seite das Logging nicht mehr aufrecht; es läuft nur weiter, wenn jemand anderes am selben Flow arbeitet. Bewegen Sie die Maus oder drücken Sie eine Taste, um fortzufahren. Nachdem alle den Editor verlassen haben, läuft das Logging noch bis zu 15 Minuten weiter, danach verwirft der Server die gesammelten Einträge. Bereits angezeigte Einträge bleiben in einer geöffneten Seite sichtbar.

Öffnen Sie **Flow-Logs**, um die Einträge zu sehen. Standardmäßig zeigt die Ansicht den geöffneten Flow. Mit dem Filter **Allen Flows** oder **Auswählen…** verfolgen Sie mehrere Flows desselben Besitzers (der Ressource oder der globalen Flows); die Auswahl wird in Ihrem Browser gemerkt. Jeder Eintrag nennt seinen Flow (bei mehreren angezeigten Flows direkt in der Zeile, sonst beim Aufklappen), und der Name eines anderen Flows öffnet dessen Editor. Ein Durchlauf über eine Verknüpfung zeigt seine Einträge unter den Flows, in denen sie liefen. Die Protokolle zeigen Eingang, Ausgang und Fehler jedes Knotens. Sie bleiben bis zum Verlassen oder Neuladen der Seite sichtbar. Um sie zu behalten, klicken Sie vor dem Verlassen der Seite auf **Herunterladen** und wählen Sie **NDJSON (.ndjson)** oder **Reiner Text (.txt)**. Die Datei enthält nur die Einträge, die gerade angezeigt werden. Die Payloads darin können personenbezogene Daten enthalten; prüfen Sie die Datei deshalb vor dem Weitergeben. Beispiele finden Sie unter [Durchläufe prüfen und Fehler finden](flows/payloads-variables-templates.md#durchläufe-prüfen-und-fehler-finden).

Die Knotenfarben zeigen den aktuellen Zustand an:

| Farbe    | Status                                       |
| -------- | -------------------------------------------- |
| **Grau** | Inaktiv -- noch nicht ausgeführt             |
| **Blau** | Verarbeitung -- wird gerade ausgeführt       |
| **Grün** | Abgeschlossen -- erfolgreich beendet         |
| **Rot**  | Fehlgeschlagen -- ein Fehler ist aufgetreten |

<!-- TODO: Screenshot der Ausführungsprotokolle mit Farbindikatoren -->

## MQTT-Nachrichten neben dem Flow

Die Schaltfläche **MQTT-Explorer** in der Werkzeugleiste öffnet ein Panel neben der Arbeitsfläche. Es zeigt Nachrichten live und lässt Sie Testnachrichten senden, während Sie den Flow bearbeiten. Mit **Topic in diesem Flow nutzen** machen Sie aus einem Topic einen Zustand oder ein Ereignis eines Geräts und setzen den passenden Knoten auf die Arbeitsfläche. Siehe [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md#im-flow-editor).

## Ein gestoppter Flow

Das Update auf Attraccess 2.1 [wandelt ältere Flows um](installation/updating.md#flows-arbeiten-jetzt-mit-geräten). Ein Flow, bei dem das nicht sicher gelang, ist **gestoppt**: Nichts darin läuft, kein Auslöser, keine Taste und keine Messung, bis Sie ihn reparieren. Andere Flows laufen weiter, aber ein Flow, der mit **An Flow senden** an ihn sendet, schlägt dort fehl. Die Flow-Listen zeigen einen solchen Flow als **Gestoppt**.

Öffnen Sie den Flow. Statt der Arbeitsfläche sehen Sie:

- **Probleme**: jeden Knoten, der sich nicht umwandeln ließ, den Grund und was zu tun ist. **Im JSON zeigen** markiert die Stelle im Text.
- **Flow als JSON**: den Flow, wie er war. Passwörter sind durch `[redacted]` ersetzt.
- **Mit KI reparieren**: schreibt eine Anfrage für einen KI-Chat wie ChatGPT oder Claude. Beschreiben Sie, was der Flow tun soll, klicken Sie auf **Anfrage erstellen** und **Anfrage kopieren**, fügen Sie sie in den Chat ein und kopieren Sie die Antwort. Attraccess selbst sendet nichts an eine KI. Die Anfrage enthält keine Passwörter oder andere Zugangsdaten, nennt aber die Knoten, Geräte und Topics dieses Flows.
- **Reparierter Flow**: Fügen Sie die Antwort der KI oder Ihr selbst korrigiertes JSON ein und klicken Sie auf **Prüfen**. Dabei wird nichts gespeichert oder ausgeführt. Gibt es keine Probleme mehr, oder nur solche, die sich auf der Arbeitsfläche lösen lassen, erscheint **Auf der Arbeitsfläche zeigen**.

Prüfen Sie jeden Knoten auf der Arbeitsfläche, besonders solche, die Maschinen schalten oder Türen entriegeln: Eine KI macht Fehler. Klicken Sie dann auf **Speichern**. Erst danach läuft der Flow wieder.

**Verwerfen und leer beginnen** löscht den gestoppten Flow endgültig und gibt Ihnen eine leere Arbeitsfläche. Kopieren Sie vorher das JSON, wenn Sie ihn aufheben möchten.

## Einen Flow testen

**Flow testen** in der Werkzeugleiste (im Bearbeitungsmodus) führt Ihren ungespeicherten Flow einmal aus, ohne ihn zu speichern. Der Editor wartet dann bis zu 10 Minuten auf das nächste echte Ereignis, auf das einer der Auslöser des Flows reagiert, zum Beispiel eine Karte am Lesegerät oder eine Nachricht eines Geräts. Dieses Ereignis führt den Flow so aus, wie Sie ihn auf der Arbeitsfläche sehen.

> [!WARNING]
> Ein Test ist echt: Jeder Schritt läuft wie in einem gespeicherten Flow. Geräte schalten, Sitzungen beginnen und enden, und Abrechnungsposten werden gebucht.

Nach dem Durchlauf zeigt jeder ausgeführte Knoten ✓ oder ✕. Öffnen Sie einen Knoten, um die Daten zu sehen, die er erhalten (Eingabe) und weitergegeben (Ausgabe) hat. Die Daten eines Tests, Eingabe und Ausgabe jedes Knotens, werden nicht gespeichert: Sie liegen wie die [Ausführungsprotokolle](#ausführungsprotokolle) nur im Arbeitsspeicher.

## Flow speichern

Klicken Sie auf **Speichern** in der Werkzeugleiste, um Ihre Änderungen zu speichern. Speichern beendet den Bearbeitungsmodus: Der Flow ist sofort aktiv und läuft, wann immer seine Auslöser reagieren.

## Siehe auch

- [Knotentypen](flows/node-types.md) -- Alle verfügbaren Knoten und ihre Einstellungen
- [Geräteknoten](flows/device-nodes.md) -- Auf Geräte reagieren, sie lesen und steuern
- [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md) -- MQTT-Nachrichten neben dem Flow beobachten und senden
- [Flows-Überblick](flows/overview.md) -- Was Flows sind und wie sie funktionieren
