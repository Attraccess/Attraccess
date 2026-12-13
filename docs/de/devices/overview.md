# Geräte

<!-- llms-description: Was ein Gerät in Attraccess ist (Teile, Zustände, Ereignisse, Aktionen, Erreichbarkeit), woher Geräte kommen, die Geräteseite, die Kachel „Geräte“ einer Ressource und die Berechtigungen. -->

Ein **Gerät** ist alles außerhalb von Attraccess, das ein Flow auslesen oder schalten kann: eine Steckdose, ein Schloss, ein Licht, ein Zähler, ein PC, eine Steuerung oder Ihr eigener Kasten mit HTTP- oder MQTT-Schnittstelle. Alle Geräte stehen in einer Liste, und alle werden in [Flows](flows/overview.md) mit denselben sechs [Geräteknoten](flows/device-nodes.md) verwendet.

> [!WARNING]
> Geräte und Flows sind für den Betrieb und den Komfort da. Sie sind **keine Sicherheitsfunktion**: Verwenden Sie sie nie als Not-Halt, als Personenschutz oder anstelle eines Sicherheitskreises.

## Woher Geräte kommen

| Herkunft       | Geräte                                                                                                                                                                                      | Eingerichtet in            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **HTTP/MQTT**  | Geräte, die Sie selbst anlegen, zum Beispiel Tasmota-Steckdosen, Zigbee2MQTT-Sensoren, ESPHome-Platinen oder jede Web-Schnittstelle. Siehe [Eigene Geräte](devices/self-defined-devices.md) | Geräteseite                |
| **Companion**  | PCs mit der [Companion-App](devices/companion.md)                                                                                                                                           | **Geräte** → **Companion** |
| **Shelly**     | Steckdosen, Schalter, Lichter, Rollläden, Zähler und Eingänge von Shelly. Siehe [Shelly](plugins/shelly/overview.md)                                                                        | Shelly-Seite des Plugins   |
| **Matter**     | Matter-Geräte und die Geräte hinter einer Matter-Bridge. Siehe [Matter](plugins/matter/overview.md)                                                                                         | Matter-Seite des Plugins   |
| **WAGO**       | WAGO-CC100-Controller. Siehe [WAGO](plugins/wago/overview.md)                                                                                                                               | WAGO-Seite des Plugins     |
| Andere Plugins | Was das Plugin anbietet. Siehe [Geräte eines Plugins](plugins/plugin-devices.md)                                                                                                            | Seite des Plugins          |

Ein MQTT-Server ist kein Gerät. Er ist der Weg zu den Geräten: Richten Sie ihn einmal unter [MQTT-Server](mqtt/server-setup.md) ein und nutzen Sie ihn für beliebig viele Geräte.

## Begriffe

| Begriff            | Bedeutung                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Teil**           | Etwas im Gerät, das für sich arbeitet, zum Beispiel eine Dose einer Steckdosenleiste oder ein Kanal einer Steuerung. Ein Gerät mit nur einem Teil zeigt ihn nicht an                                                                                                                                                                                          |
| **Zustand**        | Ein Wert, den das Gerät gerade hat: ein oder aus, 12,5 W, verriegelt, 21 °C. Ein **Zähler** ist eine Zahl, die nur steigt, zum Beispiel ein Stromzähler                                                                                                                                                                                                       |
| **Ereignis**       | Etwas, das einmal passiert: ein Tastendruck, ein Alarm eines Schlosses, eine Nachricht, ein angeschlossenes USB-Gerät                                                                                                                                                                                                                                         |
| **Aktion**         | Etwas, das das Gerät tun kann: einschalten, entriegeln, auf 50 % fahren. Eine Aktion kann nach Werten fragen, zum Beispiel einer Helligkeit                                                                                                                                                                                                                   |
| **Erreichbarkeit** | Ob das Gerät erreichbar ist und funktioniert: **Erreichbar**, **Im Ruhezustand** (es spart Strom und meldet sich selten; das ist in Ordnung), **Veraltet** (zu lange nichts gehört), **Nicht erreichbar**, **Störung** (es antwortet, aber etwas stimmt nicht), **Unbekannt** (Attraccess kann es noch nicht sagen). Die Geräteseite zeigt sie als **Status** |

### „Nicht verfügbar“ ist nie 0 oder aus

Hat Attraccess keinen aktuellen Wert eines Zustands, zeigt es **Nicht verfügbar** mit dem Grund und, falls vorhanden, den zuletzt bekannten Wert mit Uhrzeit. Ein Flow bekommt `available: false` und einen leeren Wert (`null`). Attraccess macht aus einem fehlenden Wert **nie** 0, „aus“ oder „geschlossen“ und hält den alten Wert nie für den aktuellen. Ein fehlender Wert startet auch nie einen Flow.

## Die Geräteseite

Öffnen Sie **Geräte** → **Alle Geräte** in der Seitenleiste. Sie brauchen die Berechtigung **Ressourcen verwalten** (`resources.update`).

Die Tabelle zeigt jedes Gerät mit seinem Status, einigen aktuellen Werten und den Flows, die es verwenden. Sie können suchen, sortieren und nach **Herkunft** und **Status** filtern.

- **Neues Gerät** legt ein eigenes Gerät an. **Geräte suchen** sucht auf einem MQTT-Server nach Geräten, die sich ankündigen. Siehe [Eigene Geräte](devices/self-defined-devices.md).
- **Öffnen** zeigt ein Gerät: alle Zustände mit ihren aktuellen Werten, seine Ereignisse, seine Aktionen und jeden Flow, der es verwendet (mit einem Link zum Knoten).
- **Bearbeiten** und **Löschen** gibt es für Geräte, die Sie selbst angelegt haben. Jedes andere Gerät hat **Zu …**: Das öffnet die Seite, auf der es eingerichtet wird. Hier sehen Sie nur, was es Flows bietet.

Erscheint der Hinweis **Nicht alle Geräte können angezeigt werden**, funktioniert mindestens eine Quelle von Geräten gerade nicht:

| Hinweis                                         | Bedeutung                                                                                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| … ist nicht bereit.                             | Das Plugin ist gestartet, kann aber noch nicht arbeiten, zum Beispiel weil der Matter-Sidecar nicht verbunden ist                   |
| … antwortet nicht.                              | Das Plugin hat seine Geräteliste nicht rechtzeitig geliefert                                                                        |
| … fehlt, ist deaktiviert oder nicht lizenziert. | Flows verwenden Geräte eines Plugins, das nicht läuft. Diese Flows können die Geräte weder lesen noch schalten, bis es wieder läuft |

### Wenn ein Gerät gelöscht wird

Bevor Sie ein Gerät löschen, das in Flows verwendet wird, nennt Attraccess diese Flows. Sie können es trotzdem löschen. Die Knoten behalten dann ihre Einstellungen und zeigen einen Fehler, ein Auslöser des gelöschten Geräts startet nichts mehr, und ein Knoten, der es liest oder schaltet, schlägt fehl. Dasselbe passiert, wenn ein Plugin das Gerät verliert oder wenn das Plugin entfernt, deaktiviert oder ohne Lizenz ist. Ist dasselbe Gerät wieder da, funktionieren die Knoten ohne Änderung weiter.

## Geräte auf der Ressourcenseite

Eine Ressource hat keine eigene Geräteliste: Die Geräte in ihren [Flows](flows/overview.md#flows-einer-ressource) sind ihre Geräte. Personen mit **Ressourcen verwalten** sehen sie in der Kachel **Geräte** im Bereich **Betrieb dieser Maschine** der [Detailseite](resources/resource-details.md).

- Die Kachel sagt **Alle erreichbar**, wie viele Geräte nicht erreichbar sind oder wie viele Probleme es gibt.
- Geöffnet nennt sie jedes Gerät mit Status, den Werten, die die Flows verwenden, dem, was Aufmerksamkeit braucht, und den Flows, die es verwenden.
- Geräte, die nicht erreichbar sind, eine Störung melden, Aufmerksamkeit brauchen (zum Beispiel eine schwache Batterie oder ein abgelehntes Passwort) oder nicht mehr existieren, stehen auch unter **Handlungsbedarf**, mit einer Schaltfläche zum Gerät oder zum Flow.
- Ausgeschaltete Flows zählen mit. Geräte, die nur in [globalen Flows](flows/global-flows.md) vorkommen, werden nicht gezeigt.
- Ohne Gerät in ihren Flows hat die Ressource diese Kachel nicht.

## Wer was darf

Alles rund um Geräte braucht **Ressourcen verwalten** (`resources.update`): die Geräteseite, das Anlegen und Testen von Geräten und ihre Verwendung in Flows. Für die Kachel auf der Ressourcenseite brauchen Sie außerdem Zugang zur Ressource.

> [!WARNING]
> Wer Flows bearbeiten darf, kann darin **jedes** Gerät verwenden, auch Türschlösser, und zwar ohne die Berechtigungen des Plugins, aus dem das Gerät kommt. Ein Flow fragt nicht noch einmal nach: Ein „Entriegeln“ in einem Flow entriegelt die Tür. Geben Sie `resources.update` nur Personen, denen Sie das anvertrauen, und prüfen Sie, wer einen Flow starten kann, der etwas öffnet.

## Mehrere API-Instanzen

Je Quelle von Geräten startet nur eine Attraccess-Instanz Flows aus Änderungen und Ereignissen. So startet eine Änderung einen Flow einmal und nicht einmal je Instanz. Fällt diese Instanz aus, übernimmt innerhalb weniger Sekunden eine andere. Sie beginnt mit den Werten dieses Moments: Was sich dazwischen geändert hat, startet nichts.

Zwei Dinge brauchen weiterhin eine einzige API-Instanz: [Companion-PCs](devices/companion.md) sind nur mit einer Instanz verbunden, und ein MQTT-Server mit fester Client-ID nimmt mit dieser ID nur eine Verbindung an. Betreiben Sie eine Instanz, wenn Sie das nutzen.

## Siehe auch

- [Eigene Geräte](devices/self-defined-devices.md) -- Ihre eigenen HTTP- und MQTT-Geräte
- [Geräteknoten](flows/device-nodes.md) -- Geräte in Flows verwenden
- [Zähler](flows/energy-metering.md) -- Verbrauch aus dem Zähler eines Geräts abrechnen
- [Companion-PCs](devices/companion.md) -- PCs sperren und beobachten
