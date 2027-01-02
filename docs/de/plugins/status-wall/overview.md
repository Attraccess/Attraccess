# Statuswand

<!-- llms-description: Das Statuswand-Plugin zeigt auf einem großen Bildschirm live und ohne Anmeldung, welche Maschinen frei, in Benutzung oder in Wartung sind. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Status Wall** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Eine Statuswand ist eine Seite für einen großen Bildschirm, zum Beispiel am Eingang. Alle sehen quer durch den Raum, welche Maschinen frei sind. Niemand muss sich anmelden.

![Eine Statuswand mit einer Kachel je Maschine, grün, gelb oder rot eingerahmt](../../../_media/app/de/status-wall-display.webp)

| Farbe | Bedeutung                                     |
| ----- | --------------------------------------------- |
| Grün  | **Frei**: Niemand benutzt sie                 |
| Gelb  | **In Benutzung**, mit der Zeit seit dem Start |
| Rot   | **Wartung**, mit der Zeit seit deren Beginn   |

Die Kacheln füllen den Bildschirm immer aus, ob es 4 Maschinen sind oder 60.

## Eine Wand einrichten

1. Öffnen Sie **Statuswände** in der Seitenleiste und wählen Sie **Neue Statuswand**.
2. Geben Sie einen Namen ein.
3. Wählen Sie, was sie zeigt: **Alle Ressourcen zeigen** oder nur bestimmte Gruppen und Ressourcen.
4. Wählen Sie **Erstellen**. Der Link der Wand erscheint.
5. Öffnen Sie den Link im Browser des großen Bildschirms.
6. Ein Doppelklick auf die Wand schaltet auf Vollbild.

![Der Dialog für eine neue Statuswand mit Name und Auswahl der Ressourcen](../../../_media/app/de/status-wall-create.webp)

Sie können mehrere Wände einrichten, zum Beispiel eine je Halle. Eine Wand mit einer Gruppe zeigt auch Maschinen, die Sie der Gruppe später hinzufügen.

Sie brauchen die Berechtigung **Statuswände verwalten**. Administratoren und Ressourcenmanager haben sie von Anfang an.

## Der Link

> [!WARNING]
> Wer den Link hat, kann die Wand sehen. Sie zeigt Namen, Bilder und Zustände der Maschinen, aber nie, wer sie benutzt oder warum eine in Wartung ist.

Sie finden den Link im Menü **⋮** der Wand unter **Link anzeigen** wieder. **Neuer Link** ersetzt ihn, **Löschen** entfernt die Wand samt Link. Offene Bildschirme mit dem alten Link zeigen nach zwei bis drei Minuten „Dieser Link ist nicht mehr gültig“.

## Gut zu wissen

- **Live:** Eine Änderung erscheint nach etwa einer Sekunde. Neue Namen und Bilder brauchen bis zu einer Minute.
- **Keine Verbindung:** Die Wand behält den letzten Stand und zeigt oben ein Symbol. Sobald der Server wieder da ist, läuft sie von selbst weiter.
- **Verborgene Maschinen:** Sie können nur Maschinen und Gruppen wählen, die Sie selbst sehen dürfen. Eine Gruppe zeigt aber alle ihre Maschinen, auch für Sie verborgene, und **Alle Ressourcen zeigen** geht nur, wenn Ihre eigene Liste vollständig ist (siehe [Sichtbarkeit der Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste)).
- **Eine Wand lässt sich nicht speichern**, wenn sie etwas enthält, das Sie nicht mehr sehen dürfen. Leeren Sie die Auswahl und wählen Sie neu, oder bitten Sie jemanden, der alles sehen darf.
