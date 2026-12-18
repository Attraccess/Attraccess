# Matter: Türschlösser

<!-- llms-description: Matter-Türschlösser in Attraccess: Schlosszustand, Türzustand und Alarme, Verriegeln, Entriegeln und Tür öffnen mit Rückfrage, Schlösser mit PIN, Änderungen außerhalb von Attraccess und der Verlauf. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Attraccess kann jedes Matter-Türschloss (Door-Lock-Cluster) ver- und entriegeln. Die Marke spielt keine Rolle: Jedes
Schloss, das den Cluster umsetzt, bekommt dieselben Werte und Befehle. Benutzer, PINs, Zugangsdaten und Zeitpläne des
Schlosses verwaltet Attraccess nicht.

> [!WARNING]
> Ein Türschloss ist **physische Sicherheit**. Wer Entriegeln ausführen kann, öffnet eine Tür. Geben Sie
> `matter.devices.command-direct` nur Personen, die diese Tür öffnen dürfen, und prüfen Sie, wer einen Flow mit einem
> Schlossbefehl bearbeiten oder auslösen kann.

## Was die Geräteseite zeigt

| Wert                               | Bedeutung                                                                                                                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Schloss**                        | Verriegelt, entriegelt, Falle gezogen oder nicht ganz verriegelt (gelb). Nur, was das Schloss meldet: Attraccess zeigt nie „entriegelt“, weil ein Befehl angenommen wurde.                                                                         |
| **Zustand**                        | OK, verklemmt (rot), schläft oder offline (beide gelb). Offline heißt, das Schloss kann gerade keinen Befehl annehmen, egal was es zuletzt gemeldet hat.                                                                                           |
| **Tür**                            | Offen, geschlossen, angelehnt oder aufgebrochen (beide gelb), verklemmt (rot). Nur bei einem Schloss mit Türsensor.                                                                                                                                |
| **Letzter Alarm**                  | Der letzte Alarm des Schlosses, etwa ein verklemmter Riegel, eine aufgebrochene Tür oder zu viele falsche Codes. Nur ein verklemmter Riegel ist ein Alarm (rot); eine aufgebrochene Tür und ein erzwungener Zugang brauchen Aufmerksamkeit (gelb). |
| **Letzte Änderung**                | Attraccess, wenn die Meldung zu einem Befehl passt, den Attraccess an diesen Teil des Schlosses gesendet hat; sonst **extern** (gelb): Jemand hat das Schloss in einer anderen App, am Tastenfeld oder von Hand bedient.                           |
| **PIN für Fernentriegelung nötig** | Ja heißt, Attraccess kann dieses Schloss nicht entriegeln (siehe unten).                                                                                                                                                                           |

Jedes Schloss zeigt allen, die das Gerät sehen, den Warnhinweis zur physischen Sicherheit. Ein verklemmter Riegel
erscheint außerdem als roter **Alarm**-Chip in der Geräteliste; eine aufgebrochene Tür oder ein erzwungener Zugang löst
keinen Alarm aus und wird gelb angezeigt.

## Verriegeln, Entriegeln und Tür öffnen

| Befehl                        | Was er tut                                                   | Fragt nach |
| ----------------------------- | ------------------------------------------------------------ | ---------- |
| **Verriegeln**                | Verriegelt die Tür                                           | nein       |
| **Entriegeln**                | Entriegelt die Tür                                           | ja         |
| **Tür öffnen (Falle ziehen)** | Zieht die Falle zurück, sodass sich die Tür aufdrücken lässt | ja         |

Auf der Geräteseite fragen **Entriegeln** und **Tür öffnen** bei jedem Druck in einem Dialog nach („Diese Tür
entriegeln?“, „Diese Tür öffnen?“), auch wenn die Bedienung schon entsperrt ist. Die **Aktionen testen** der **Übersicht** fragen ebenfalls nach, weil das Matter-Plugin Entriegeln und Tür öffnen als abgesichert kennzeichnet. In der API brauchen sie
`confirm: true`, in der Geräte-API `confirmed: true`. Ein Flow hat keinen Bestätigungsschritt (siehe [Matter: Geräte in Flows](plugins/matter/flow-node.md)).

- **Tür öffnen** braucht ein Schloss mit dem Feature zum Ziehen der Falle (Unbolting). Ohne es zeigt die Seite
  **Dieses Schloss kann die Tür nicht öffnen.**
- Ein Befehl gilt erst als **bestätigt**, wenn das Schloss den neuen Zustand meldet: Entriegeln, wenn es entriegelt
  (oder Falle gezogen) meldet, Tür öffnen, wenn es Falle gezogen (oder entriegelt) meldet, Verriegeln, wenn es
  verriegelt meldet.
- Schlossbefehle warten bis zu **30 Sekunden** auf eine Antwort, weil ein batteriebetriebenes Schloss langsam aufwachen
  kann. Ein Befehl ohne Antwort endet als ungewiss.
- Ein Schlossbefehl wird **nie wiederholt**: nicht nach einer Zeitüberschreitung, einem Verbindungsabbruch oder einem
  Neustart.
- Lehnt das Schloss ab oder kann es sich nicht bewegen, lautet das Ergebnis **Blockiert**.
- Solange das Schloss eine Störung meldet, etwa einen verklemmten Riegel, sind seine Befehle nicht verfügbar (Grund
  `faulted`). Die Seite zeigt **Nicht verfügbar, solange das Gerät eine Störung meldet, etwa ein verklemmtes Schloss.
  Beheben Sie sie zuerst am Gerät.** Ein trotzdem gesendeter Befehl, über die API oder einen Flow, wird abgewiesen, bevor
  etwas gesendet wird, mit dem eigenen Grund `device_faulted` (nicht `device_unreachable`).

## Schlösser mit PIN

Ein Schloss kann für jede Fernentriegelung eine PIN verlangen. Attraccess speichert und sendet nie eine PIN. Ein solches
Schloss lehnt **Entriegeln** und **Tür öffnen** ab, bevor etwas gesendet wird, mit dem Grund `pin_required`;
**Verriegeln** funktioniert weiter. Damit Attraccess es entriegeln kann, schalten Sie die PIN-Pflicht für die
Fernbedienung in der App des Schlosses ab, wenn das Schloss es erlaubt.

## Änderungen außerhalb von Attraccess

Eine Zustandsänderung gilt nur dann als Attraccess, wenn sie zu einem Befehl passt, den Attraccess an denselben Teil des
Schlosses gesendet hat: Der Befehl hat genau diesen Zustand verlangt und läuft noch, oder er wurde in den letzten 2
Minuten gesendet und dies ist seine eigene Änderung (die Meldung, die ihn bestätigt hat, oder die erste Änderung danach).
Ein Befehl erklärt nur eine Änderung: Schließt jemand die Tür nach einem Entriegeln durch Attraccess von Hand ab und
entriegelt sie dann in einer anderen App, ist dieses Entriegeln extern. Jede andere Änderung gilt als **extern**: Jemand
hat eine andere App, das Tastenfeld oder den Knauf benutzt. **Letzte Änderung** zeigt dann extern, und das Audit-Log
hält `matter.lock_state_changed` fest. Sagt das Betätigungsereignis des Schlosses selbst, wer es bedient hat (Tastenfeld,
von Hand), entscheidet dieses Ereignis, nicht die Zustandsmeldung, die ihm folgt.

## Verlauf

Jede Schlossbetätigung, jede fehlgeschlagene Betätigung, jeder Alarm, jede Änderung des Türzustands und jedes
Befehlsergebnis steht im **Verlauf** des Geräts und im [Audit-Log](settings/audit-log.md). Der Verlauf bleibt lesbar,
nachdem das Schloss aus der Fabric entfernt wurde. Siehe [Verlauf](plugins/matter/data-model.md#verlauf).
