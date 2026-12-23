# Flow-Rezepte

<!-- llms-description: Fertige Flows zum Nachbauen: Maschine schalten, Absaugung nachlaufen lassen, Nachricht bei geöffneter Tür, vergessene Sitzung beenden. -->

Flows, die viele Werkstätten brauchen. Legen Sie in den Einstellungen der Maschine oder Tür unter **Flows** einen Flow an, schalten Sie **Erweitert** ein, falls das einfache Formular erscheint, klicken Sie auf **Bearbeiten**, fügen Sie die Knoten hinzu und verbinden Sie sie wie gezeigt. [Testen Sie den Flow](flows/flow-editor.md#einen-flow-testen) dann in einem ruhigen Moment.

> [!WARNING]
> Diese Flows dienen dem Komfort und der Ordnung. Sie sind keine Sicherheitsfunktion.

## Eine Maschine ein- und ausschalten

Für eine Steckdose genügt der [einfache Modus](flows/simple-mode.md). Er baut genau das:

```mermaid
flowchart LR
  accTitle: Die Steckdose geht mit Beginn der Sitzung an und mit ihrem Ende aus
  A["Nutzung gestartet"] --> B["Gerät steuern<br/>Steckdose: ein"]
  C["Nutzung beendet"] --> D["Gerät steuern<br/>Steckdose: aus"]
```

Lassen Sie beim ersten Knoten **Bei Fehler** auf **Flow abbrechen**: Antwortet die Steckdose nicht, beginnt die Sitzung nicht, und niemand zahlt für eine Maschine ohne Strom. Beim zweiten sorgt **Protokollieren und weiter** dafür, dass die Sitzung auch dann endet, wenn die Steckdose nicht antwortet.

### Für eine Maschine, die mehrere gleichzeitig nutzen

Sonst schaltet die erste Person, die geht, allen anderen den Strom ab. Prüfen Sie die Zahl der Sitzungen:

```mermaid
flowchart LR
  accTitle: Bei einer gemeinsam genutzten Maschine geht die Steckdose mit der ersten Sitzung an und mit der letzten aus
  A["Nutzung gestartet"] --> B{"Wenn<br/>Sitzungen davor = 0"} -- Wahr --> C["Gerät steuern<br/>Steckdose: ein"]
  D["Nutzung beendet"] --> E{"Wenn<br/>Sitzungen danach = 0"} -- Wahr --> F["Gerät steuern<br/>Steckdose: aus"]
```

| Knoten            | **Wert aus den Daten**  | Operator           | **Vergleichswert** |
| ----------------- | ----------------------- | ------------------ | ------------------ |
| **Wenn** (Beginn) | `activeSessions.before` | **ist gleich (=)** | `0`                |
| **Wenn** (Ende)   | `activeSessions.after`  | **ist gleich (=)** | `0`                |

## Die Absaugung zwei Minuten nachlaufen lassen

Ein **Warten** direkt nach **Nutzung beendet** würde zwar gehen, aber die Person müsste zwei Minuten warten, bis ihre Sitzung endet. Das Ende hinterlässt deshalb nur eine Notiz in einer [Variablen](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen), und deren Änderung startet das Warten.

```mermaid
flowchart TD
  accTitle: Das Ende schreibt eine Variable, deren Änderung startet eine Wartezeit von zwei Minuten, dann geht die Absaugung aus
  A["Nutzung gestartet"] --> B["Gerät steuern<br/>Absaugung: ein"] --> C["Variablen setzen<br/>in_use = true"]
  D["Nutzung beendet"] --> E["Variablen setzen<br/>in_use = false"]
  F["Variable geändert<br/>in_use"] --> G{"Wenn<br/>neuer Wert = false"} -- Wahr --> H["Warten<br/>2 Minuten"] --> I{"Immer noch<br/>frei?"} -- Wahr --> J["Gerät steuern<br/>Absaugung: aus"]
```

![Der fertige Flow im Editor](../../_media/app/de/flows-recipe-extraction.webp)

| Knoten                     | Einstellungen                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Variablen setzen**       | Schlüssel `in_use`, Geltungsbereich **Ressource**, Wert `true` nach dem Beginn und `false` nach dem Ende                                     |
| **Variable geändert**      | Schlüssel `in_use`, Geltungsbereich **Ressource**                                                                                            |
| **Wenn**                   | `change.newValue` **ist gleich (=)** `false`                                                                                                 |
| **Warten**                 | 2 **Minuten**                                                                                                                                |
| **Variablen lesen**        | Schlüssel `in_use`, Geltungsbereich **Ressource**, **Name in den Daten** `in_use_now`. So wird nach den zwei Minuten noch einmal nachgesehen |
| **Wenn** (immer noch frei) | `in_use_now` **ist gleich (=)** `false`. Hat inzwischen wieder jemand begonnen, bleibt die Absaugung an                                      |

> [!NOTE]
> Startet Attraccess während der zwei Minuten neu, geht das Warten verloren, und die Absaugung bleibt bis zum Ende der nächsten Sitzung an.

## Eine Nachricht senden, wenn eine Tür geöffnet wird

Ihr Chat braucht dafür eine Webadresse, die Nachrichten annimmt (einen Webhook). Legen Sie dafür ein [HTTP-Gerät](devices/http-devices.md) mit einer Aktion „Nachricht senden“ an, die ein Textfeld hat.

```mermaid
flowchart LR
  accTitle: Das Entriegeln der Tür sendet eine Nachricht an den Chat
  A["Tür entriegelt"] --> B["Gerät steuern<br/>Chat: Nachricht senden"]
```

In **Gerät steuern**:

1. Wählen Sie das Gerät und die Aktion.
2. Wählen Sie beim Text **Wert aus dem Flow nutzen** und geben Sie `{{user.displayName}} hat {{resource.name}} geöffnet` ein.
3. Stellen Sie **Bei Fehler** auf **Protokollieren und weiter**. Sonst meldet die Tür einen Fehler, wenn der Chat nicht erreichbar ist.

Als [globaler Flow](flows/global-flows.md) gelten dieselben zwei Knoten für alle Türen. Mit einem anderen Auslöser erfahren Sie von anderen Dingen: **Wartungsanfrage erstellt**, **Gesundheitsstatus geändert** oder [**Geräteerreichbarkeit geändert**](flows/device-nodes.md#geräteerreichbarkeit-geändert) für ein Gerät, das offline ist.

## Eine vergessene Sitzung beenden

Jemand ist nach Hause gegangen, und die Sitzung läuft noch. Die Leistung der Maschine verrät, ob noch gearbeitet wird.

```mermaid
flowchart LR
  accTitle: Änderungen der Leistung zählen als Aktivität, eine halbe Stunde ohne Aktivität beendet die Sitzung
  A["Gerätezustand geändert<br/>Leistung der Steckdose"] --> B["Aktivität aufzeichnen"]
  C["Inaktivitäts-Timeout erreicht<br/>30 Minuten"] --> D["Aktive Sitzung beenden"]
```

| Knoten                            | Einstellungen                                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Gerätezustand geändert**        | Die Steckdose, Zustand „Leistung“, **Jede Änderung**, **Mindeständerung** größer als die Schwankungen im Leerlauf, etwa 20 W                                                               |
| **Inaktivitäts-Timeout erreicht** | **Mindestinaktivität (Minuten)**: 30                                                                                                                                                       |
| **Aktive Sitzung beenden**        | **Welche Sitzung**: **Die auslösende Sitzung** bei einer Maschine für eine Person, **Alle Sitzungen** bei einer gemeinsam genutzten. **Notizen**: `Nach 30 Minuten ohne Aktivität beendet` |

> [!NOTE]
> Eine Maschine, die stundenlang gleichmäßig läuft, ändert ihre Leistung nicht und gälte als inaktiv. Wählen Sie eine Zeit, die länger ist als Ihre längste gleichmäßige Arbeit. Bei einer so beendeten Sitzung entfällt das Formular am Ende.

Um zu begrenzen, wie lange eine Sitzung überhaupt dauern darf, brauchen Sie keinen Flow: Das geht in den [Einstellungen der Ressource](resources/creating-resources.md).

## Festhalten, wann die Maschine wirklich läuft

```mermaid
flowchart LR
  accTitle: Leistung über einer Grenze hält den Betriebsbeginn fest, Leistung unter einer Grenze das Betriebsende
  A["Gerätezustand geändert<br/>steigt über 100 W"] --> B["Betriebsbeginn aufzeichnen"]
  C["Gerätezustand geändert<br/>fällt unter 20 W"] --> D["Betriebsende aufzeichnen"]
```

Wählen Sie die Grenzen mit deutlichem Abstand zu den Werten, die Sie beim Arbeiten und im Leerlauf ablesen. Stellen Sie eine **Hysterese** ein, die größer ist als die Schwankungen; siehe [Grenzen und Hysterese](flows/device-nodes.md#grenzen-und-hysterese).

## Siehe auch

- [Den Strom einer Sitzung abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen)
- [Einen Messwert mit einer Grenze vergleichen](flows/payloads-variables-templates.md#beispiel-messwert-mit-gespeichertem-grenzwert-vergleichen)
- [Geräteknoten](flows/device-nodes.md): alle Einstellungen der Geräteknoten
