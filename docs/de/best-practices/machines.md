# Maschinen gut einrichten

<!-- llms-description: Unser Rat für Maschinen und Türen: was Sie abschalten sollten und was nicht, Einweisungen, Zeitgrenzen, Formulare, Wartung und Preise, jeweils mit den Nachteilen. -->

Eine Maschine ist in einer Minute angelegt. Ob sie gern benutzt wird, hängt von ein paar Entscheidungen ab. Das sind die wichtigsten.

## Sicherheit zuerst

> [!WARNING]
> Attraccess, seine Flows und smarte Steckdosen sind **keine Sicherheitsfunktion**. Not-Aus, Schutzhauben und Schutzschaltungen müssen für sich allein funktionieren, auch wenn Attraccess oder das Netzwerk ausfällt.

- Fest angeschlossene Maschinen und Drehstrom sind Sache einer Elektrofachkraft.
- Prüfen Sie, wie viel Leistung Ihre smarte Steckdose verträgt. Viele Werkstattmaschinen brauchen beim Anlaufen mehr.
- Sorgen Sie dafür, dass keine Maschine von selbst anläuft, wenn der Strom zurückkommt. Fehlt dieser Schutz, lassen Sie ihn nachrüsten. Während einer laufenden Sitzung schaltet Attraccess den Strom nach einem Stromausfall wieder ein. Wählen Sie für die Steckdose oder das Relais einer Maschine, die dann nicht anlaufen darf, [**Nur ausschalten**](devices/overview.md#nach-einer-unterbrechung).

## Was Sie abschalten sollten

Den Strom abzuschalten ist der einfachste Weg, eine Maschine zu sperren. Aber nicht jede Maschine verträgt das.

| Maschine                                | Unser Rat                                                                                                                                                   | Denn                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Bohrmaschine, Schleifer, Tischkreissäge | Strom mit der Sitzung schalten                                                                                                                              | Ohne Sitzung kann sie niemand benutzen                                     |
| 3D-Drucker                              | Strom anlassen, zumindest am Ende der Sitzung, oder [erst nach dem Druck ausschalten](plugins/printers/overview.md#drucker-an-einer-geschalteten-steckdose) | Er muss abkühlen, und ein langer Druck darf nicht abbrechen                |
| Lasercutter, Fräse mit PC               | Den [PC](devices/companion.md) sperren und die Maschine anlassen, oder ihren Freigabe-Eingang von einer Elektrofachkraft anschließen lassen                 | Plötzlicher Stromausfall kann Werkstück, Maschine oder Dateien beschädigen |
| Absaugung                               | Mit der Maschine schalten und [etwas nachlaufen lassen](flows/recipes.md#die-absaugung-zwei-minuten-nachlaufen-lassen)                                      | Nach dem letzten Schnitt sind noch Staub und Dämpfe in der Luft            |
| Handwerkzeug, Werkbänke                 | Nichts schalten, nur die Nutzung festhalten                                                                                                                 | Der Aufwand lohnt sich nicht                                               |

So schalten Sie: [Einfacher Modus](flows/simple-mode.md).

## Einweisungen

- Weisen Sie in eine [Gruppe](resources/resource-groups.md) ein, wenn die Maschinen gleich sind, zum Beispiel fünf 3D-Drucker. Das spart viel Klicken.
- Lassen Sie gefährliche Maschinen aus solchen Gruppen heraus. Wer bohren darf, soll nicht versehentlich auch die Drehbank starten können.
- Benennen Sie mindestens **zwei** Einweiser pro Maschine. Sonst lernt im Urlaub niemand etwas.
- Eine [Nachschulung](resources/introductions.md#nachschulung) lohnt sich bei Maschinen, deren sichere Bedienung man verlernt. Erinnern Sie zuerst nur; sperren Sie nur, wenn Vorschriften es verlangen.

## Vergessene Sitzungen

Manche vergessen, ihre Sitzung zu beenden. Die Maschine sieht dann belegt aus, und jemand bezahlt dafür.

| Weg                                                                                                 | Gut für                                             | Nachteil                                                                            |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [Übernahme erlauben](resources/creating-resources.md#Übernahme-erlauben)                            | Maschinen, an denen schon die nächste Person wartet | Beendet auch die Sitzung von jemandem, der nur Kaffee holt                          |
| [Maximale Sitzungsdauer](resources/creating-resources.md#maximale-sitzungsdauer-und-dauerschätzung) | Maschinen, die nicht über Nacht laufen dürfen       | Beendet auch eine Arbeit, die einfach länger dauert. Wählen Sie die Dauer großzügig |
| [Nach einer Zeit ohne Aktivität beenden](flows/recipes.md#eine-vergessene-sitzung-beenden)          | Maschinen an einer Steckdose, die den Strom misst   | Sie müssen einen Flow bauen und die richtigen Werte finden                          |

Beginnen Sie mit der Übernahme. Sie braucht keine Zahlen und hilft am meisten.

## Formulare

Fragen Sie nur, was wirklich jemand liest. Ab der dritten Frage hakt man alles ab, ohne hinzusehen.

- **Beim Start:** ein oder zwei Sicherheitspunkte, die sich von Tag zu Tag ändern, etwa „Absaugung angeschlossen?“
- **Am Ende:** nur, was Sie für die Rechnung brauchen, etwa die Menge an Material
- Die Frage, ob [die Maschine in Ordnung ist](resources/maintenance.md#ist-die-maschine-in-ordnung-beim-sitzungsende), ist schon eingebaut. Dafür brauchen Sie kein Formular.

## Wartung

- Beginnen Sie mit einem [Zeitplan](resources/maintenance.md#wartungspläne) pro wichtiger Maschine, aus ihrem Handbuch.
- Ein Zeitplan **sperrt die Maschine**, sobald die Grenze erreicht ist, auch am Samstagabend. Wählen Sie die Grenze deshalb etwas niedriger als im Handbuch, und schauen Sie ab und zu auf den Fortschritt.
- Sorgen Sie dafür, dass dann jemand auf **Als erledigt markieren** klicken kann.

## Preise

- Beginnen Sie mit **einem** Preis, zum Beispiel pro Minute. Das verstehen alle.
- Rechnen Sie [Betriebsminuten](billing/configuration.md#woraus-sich-der-preis-zusammensetzt) oder Strom nur ab, wenn der Unterschied den Aufwand wert ist: Sie brauchen dafür ein Gerät, das misst, und einen Flow.
- Machen Sie eine Testsitzung, und sehen Sie sich die Rechnung an, bevor Sie den Preis bekannt geben.

## Namen und Bilder

Nennen Sie die Maschine genau so, wie es auf ihrem Schild steht, und fügen Sie ein Foto hinzu. Dann findet man sie sofort, und niemand startet die falsche.

## Siehe auch

- [Ressourcen erstellen](resources/creating-resources.md)
- [Flow-Rezepte](flows/recipes.md)
