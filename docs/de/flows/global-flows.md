# Globale Flows

<!-- llms-description: Globale Flows reagieren auf alle Maschinen, Türen und Geräte: anlegen, auf welche Ereignisse sie reagieren und warum ein fehlerhafter alle blockiert. -->

Ein globaler Flow gilt für **alle** Ressourcen zugleich. Nehmen Sie ihn für eine Regel, die überall gelten soll, etwa „in unseren Chat schreiben, wenn irgendeine Maschine defekt ist“, statt denselben Flow an jeder Maschine zu bauen.

![Die Liste der globalen Flows](../../_media/app/de/flows-global-list.webp)

> [!WARNING]
> Ein globaler Flow läuft bei Beginn, Ende, Übernahme, Projektwechsel und Türaktionen **jeder** Ressource mit. Schlägt er fehl oder ist er langsam, kann er sie alle verhindern oder verzögern. Stellen Sie bei Nachrichten **Bei Fehler** auf **Protokollieren und weiter** und vermeiden Sie **Warten** nach diesen Auslösern.

## Einen globalen Flow anlegen

Dieses Beispiel schreibt in Ihren Chat, sobald jemand eine Maschine startet. Der Chat muss als [HTTP-Gerät](devices/http-devices.md) angelegt sein und eine Aktion mit einem Textfeld haben.

1. Öffnen Sie im Menü **Geräte** → **Flows**. Sie brauchen die Berechtigung `resources.update`.
2. Klicken Sie auf **Neuer Flow**, geben Sie einen Namen ein und bestätigen Sie. Der [Flow-Editor](flows/flow-editor.md) öffnet sich.
3. Klicken Sie auf **Bearbeiten**.
4. Fügen Sie **Nutzung gestartet** und **Gerät steuern** hinzu und verbinden Sie beide.
5. Wählen Sie in **Gerät steuern** den Chat und seine Aktion. Wählen Sie beim Text **Wert aus dem Flow nutzen** und geben Sie `{{user.displayName}} nutzt {{resource.name}}` ein.
6. Stellen Sie **Bei Fehler** auf **Protokollieren und weiter**.
7. Klicken Sie auf **Speichern**.

Die Liste hat denselben Schalter und dasselbe Menü **⋮** wie die [Flows einer Ressource](flows/overview.md#flows-einer-ressource).

## Welche Ressource ist gemeint?

Die Ressource, an der etwas passiert ist. Sie steht in den Daten als `resource.id`, `resource.name` und `resource.type`, und Knoten wie **Aktive Sitzung beenden** wirken auf sie.

```mermaid
flowchart LR
  accTitle: Die Ressource des Ereignisses wird weitergegeben, und ein Knoten Wenn kann den Flow auf eine Maschine beschränken
  A["Nutzung gestartet<br/>an irgendeiner Maschine"] --> B{"Wenn<br/>resource.id = 7"} -- Wahr --> C["Nur für<br/>diese Maschine"]
```

| Auslöser                                                                                 | Reagiert auf                           | Ressource bekannt?                    |
| ---------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------- |
| **Nutzung gestartet**, **Nutzung beendet**, **Nutzung übernommen**, beide Projektwechsel | Jede Maschine                          | Ja                                    |
| **Inaktivitäts-Timeout erreicht**                                                        | Jede Maschine, die gerade genutzt wird | Ja                                    |
| **Tür entriegelt**, **Tür verriegelt**, **Tür-Falle geöffnet**                           | Jede Tür                               | Ja                                    |
| **Gesundheitsstatus geändert**, alle Wartungs-Auslöser                                   | Jede Ressource                         | Ja                                    |
| **Variable geändert**, Geltungsbereich **Ressource**                                     | Diese Variable an jeder Ressource      | Ja                                    |
| **Variable geändert**, Geltungsbereich **Flow**                                          | Eine Variable dieses Flows             | Die, deren Durchlauf sie geändert hat |
| **Variable geändert**, Geltungsbereich **Global**                                        | Eine globale Variable                  | **Nein**                              |
| **Gerätezustand geändert**, **Geräteereignis**, **Geräteerreichbarkeit geändert**        | Das gewählte Gerät                     | **Nein**                              |
| Auslöser von Plugins                                                                     | Was das Plugin meldet                  | **Nein**                              |

Ohne Ressource fehlt `resource` in den Daten, und Knoten, die auf eine Ressource wirken, schlagen fehl. Soll also ein Gerät die Sitzung einer bestimmten Maschine beenden, bauen Sie den Flow an dieser Maschine.

> [!WARNING]
> **Wartungsanfrage erstellt**: Alle, die sich anmelden können, können eine solche Anfrage stellen und damit diesen Flow starten. Verbinden Sie nur, was alle auslösen dürfen.

## Was anders ist als beim Flow einer Ressource

- **Tasten und Zähler** gibt es nicht: **Taste**, **Messung starten**, **Messwert abfragen**, **Messung bereit** und **Zähler melden** gehen nur im Flow einer Ressource. Eine Datei mit einem solchen Knoten wird abgelehnt.
- **Variablen:** Das Fenster zeigt die Geltungsbereiche **Flow** und **Global**. Knoten können trotzdem den Bereich **Ressource** nutzen, und zwar für die Ressource des Ereignisses.
- **An Flow senden** kann Empfänger auch **Nach Name** suchen: Ein globaler Flow geht dann in den Flows der Maschine weiter, an der etwas passiert ist. Siehe [An Flow senden](flows/node-types.md#an-flow-senden).
- **Gesundheits-Lebenszeichen senden** überwacht nur Ressourcen, die seit dem letzten Start von Attraccess schon ein Lebenszeichen gesendet haben. Solange jemand den Flow bearbeitet, meldet der Knoten nichts; danach hat jede Ressource wieder ihr volles Timeout, und eine, die still bleibt, wird dann ungesund. Schalten Sie den Flow aus oder ändern Sie den **Namen dieser Prüfung**, fängt der Knoten von vorn an: Er überwacht eine Ressource wieder ab ihrem nächsten Lebenszeichen.
- **Flow-Logs** können alle globalen Flows gemeinsam zeigen.

## Siehe auch

- [Rezepte](flows/recipes.md): Flows zum Nachbauen
- [Knotentypen](flows/node-types.md): alle Knoten
- [Gemeinsam genutzte Maschinen](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen): was Sie prüfen sollten, bevor Sie etwas ausschalten
