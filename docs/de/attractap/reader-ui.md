# Reader-Anzeige

<!-- llms-description: Was Plugins auf den Bildschirmen der Attractap-Reader zeigen und fragen, was Reader ohne Bildschirm stattdessen tun, dazu Einstellungen, Alarme und Uhrzeit. -->

Plugins können den Bildschirm eines Readers nutzen: Sie zeigen Hinweise, stellen Fragen und ergänzen Schaltflächen. Das Plugin [Reservierungen](plugins/reservations/overview.md) zeigt zum Beispiel, wer eine Maschine gebucht hat, und lässt am Reader buchen. Diese Seite ist für alle, die Reader einrichten.

![Eine Maschine am Reader: „Dann reserviert von Anna“ auf der Karte und die Kachel Reservieren kommen von einem Plugin](../../_media/attractap/de/resource-page.webp)

## Was Mitglieder sehen

```mermaid
flowchart TD
  accTitle: Was ein Plugin beim Start einer Maschine tun kann
  tap[Jemand tippt auf Start] --> ask{Plugin prüft}
  ask -- Alles gut --> run[Maschine startet]
  ask -- Hat eine Frage --> question[Reader fragt: trotzdem starten?]
  question -- Start --> run
  question -- Abbrechen oder keine Antwort --> stay[Nichts passiert]
  ask -- Nicht erlaubt --> refuse[Reader zeigt den Grund]
```

- **Hinweise** neben einer Maschine, zum Beispiel „Reserviert 14:00–16:00“. Ist die Maschine belegt oder in Wartung, steht das dort.
- **Schaltflächen und Seiten**, zum Beispiel zum [Reservieren](attractap/using-the-reader.md#eine-maschine-reservieren), solange jemand angemeldet ist.
- **Fragen vor dem Start.** Ohne Antwort startet nichts.
- **Fragen nach dem Ende**, zum Beispiel ob die Maschine sauber ist. Die Sitzung ist dann schon beendet. Ohne Antwort innerhalb von 15 Sekunden nimmt das Plugin seine eigene Vorgabe.

Solange niemand angemeldet ist, zeigen Plugin-Hinweise nie Namen oder Persönliches. Vor einem Start stellt die Web-App dieselben Fragen.

## Reader ohne Bildschirm

Ein Lite kann keine Frage anzeigen. Für jede Maschine legen Sie fest, was stattdessen passiert:

1. Öffnen Sie die Maschine in Attraccess und dort **Einstellungen** > **Attractap-Anzeige**.
2. Wählen Sie unter **Attractaps ohne Bildschirm**:

| Einstellung                                   | Was passiert                                                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Plugin-Standard** (zu Beginn eingestellt)   | Das Plugin entscheidet. Hat es keine Vorgabe, wird der Start blockiert.                                                |
| **Start blockieren**                          | Die Maschine startet nicht.                                                                                            |
| **Mit zweitem Auflegen der Karte bestätigen** | Dieselbe Person legt die Karte zum Starten ein zweites Mal auf. Eine andere Karte bricht ab. Nur am Lite.              |
| **Mit Warnung starten**                       | Die Maschine startet ohne Frage. Der Lite [blinkt orange](attractap/led-guide.md#wenn-ein-plugin-etwas-fragen-möchte). |

3. Klicken Sie auf **Speichern**.

Reader mit Bildschirm fragen immer; für sie gilt diese Einstellung nicht.

## Admin-Einstellungen

**Für eine Maschine** (**Einstellungen** > **Attractap-Anzeige** der Maschine):

![Die Einstellungen der Reader-Anzeige einer Maschine](../../_media/app/de/attractap-resource-display.webp)

- **Widgets auf Attractaps anzeigen:** ob dieses Plugin für die Maschine Hinweise und Schaltflächen zeigen darf.
- **Wenn die Prüfung des Plugins fehlschlägt:** was passiert, wenn das Plugin nicht antwortet. **Start blockieren** ist empfohlen. Mit **Start erlauben** ist die Maschine nutzbar, aber zum Beispiel Reservierungen prüft dann niemand.

**Für einen Reader** (**⋮** > **Bearbeiten** > **Attractap-Anzeige** in der Liste der Reader):

![Der Tab Reader-Anzeige eines Readers](../../_media/app/de/attractap-reader-display.webp)

- **Plugin-Widgets auf diesem Attractap anzeigen** wirkt sofort. Hinweise erscheinen nur, wenn beide Schalter an sind, dieser und der der Maschine.
- Die Liste darunter zeigt, was Plugins hier gerade anzeigen. Bei **Nicht angezeigt** steht der Grund dabei.

## Alarme

Stimmt etwas nicht, sehen Sie das unter **Alarme der Attractap-Anzeige** ganz unten in **Einstellungen** > **Plugins** und im Tab **Attractap-Anzeige** des betroffenen Readers.

| Alarm                                      | Bedeutung                                                                                                                           | Das hilft                                                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Plugin-Prüfung schlägt wiederholt fehl** | Das Plugin antwortet nicht und wird eine Weile nicht gefragt. Es gilt die Einstellung **Wenn die Prüfung des Plugins fehlschlägt**. | Nach einer Minute wird es wieder gefragt, mit **Aufheben** sofort. Schlägt es weiter fehl, schalten Sie das Plugin ab. |
| **Plugin konnte nicht geladen werden**     | Das Plugin läuft nicht. **Maschinen starten ohne seine Prüfungen und Fragen.**                                                      | Sehen Sie auf der Plugin-Seite nach dem Fehler, und installieren Sie es neu.                                           |
| **Attractap stürzt wiederholt ab**         | Plugin-Hinweise sind auf diesem Reader pausiert. Für Fragen gilt die Einstellung **Attractaps ohne Bildschirm**.                    | Nach 30 Minuten ohne Absturz kommen sie zurück, mit **Aufheben** sofort. Hört es nicht auf, melden Sie den Absturz.    |

Einen Alarm zu einem Plugin aufheben darf, wer Plugins verwalten darf; einen zu einem Reader, wer **Ressourcen bearbeiten** darf. Das [Audit-Protokoll](settings/audit-log.md) hält Alarme, geänderte Einstellungen und Entscheidungen von Plugins fest.

## Uhrzeit und Zeitzone

Der Reader zeigt die Zeit im 24-Stunden-Format und in der Zeitzone Ihres **Servers**, genau wie E-Mails und Reservierungen. Stimmt sie nicht, setzen Sie `TZ` in den [Umgebungsvariablen](installation/environment-variables.md) des Servers. Die Sommerzeit stellt sich von selbst um. Nach einem Neustart erscheint die Uhr, sobald der Reader verbunden ist.

## Sprache

Nach der Anmeldung zeigt der Reader die Sprache der Person. Vorher zeigt er die Standardsprache Ihrer Installation.

Für Entwickler: [Reader UI und Start-Hooks](plugins/developing-plugins.md#reader-ui-und-start-hooks).
