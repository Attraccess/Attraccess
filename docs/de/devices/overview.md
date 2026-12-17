# Geräte

<!-- llms-description: Was ein Gerät in Attraccess ist (Teile, Zustände, Ereignisse, Aktionen, Erreichbarkeit), woher Geräte kommen, die Geräteseite, die Kachel „Geräte“ einer Ressource und die Berechtigungen. -->

Ein **Gerät** ist alles außerhalb von Attraccess, das ein Flow auslesen oder schalten kann: eine Steckdose, ein Schloss, ein Licht, ein Zähler, ein PC, eine Steuerung oder Ihr eigener Kasten mit HTTP-Schnittstelle oder an einem MQTT-Server. Alle Geräte stehen in einer Liste, und alle werden in [Flows](flows/overview.md) mit denselben sechs [Geräteknoten](flows/device-nodes.md) verwendet.

> [!WARNING]
> Geräte und Flows sind für den Betrieb und den Komfort da. Sie sind **keine Sicherheitsfunktion**: Verwenden Sie sie nie als Not-Halt, als Personenschutz oder anstelle eines Sicherheitskreises.

## Woher Geräte kommen

| Herkunft       | Geräte                                                                                                                                                       | Hinzugefügt mit            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| **HTTP-Gerät** | Webdienste und Geräte mit Web-Schnittstelle. Siehe [HTTP-Geräte](devices/http-devices.md)                                                                    | **Gerät hinzufügen**       |
| **MQTT-Gerät** | Geräte an einem Ihrer MQTT-Server, zum Beispiel Tasmota-Steckdosen, Zigbee2MQTT-Sensoren oder ESPHome-Platinen. Siehe [MQTT-Geräte](devices/mqtt-devices.md) | **Gerät hinzufügen**       |
| **Companion**  | PCs mit der [Companion-App](devices/companion.md)                                                                                                            | **Geräte** → **Companion** |
| **Shelly**     | Steckdosen, Schalter, Lichter, Rollläden, Zähler und Eingänge von Shelly. Siehe [Shelly](plugins/shelly/overview.md)                                         | **Gerät hinzufügen**       |
| **Matter**     | Matter-Geräte und die Geräte hinter einer Matter-Bridge. Siehe [Matter](plugins/matter/overview.md)                                                          | **Gerät hinzufügen**       |
| **WAGO**       | WAGO-CC100-Controller. Siehe [WAGO](plugins/wago/overview.md)                                                                                                | **Gerät hinzufügen**       |
| **CESentry**   | CESentry-Schlösser                                                                                                                                           | **Gerät hinzufügen**       |
| Andere Plugins | Was das Plugin anbietet. Siehe [Geräte eines Plugins](plugins/plugin-devices.md)                                                                             | **Gerät hinzufügen**       |

Jedes Gerät eines Plugins wird auf denselben Seiten von Attraccess hinzugefügt, angezeigt, getestet und bearbeitet wie HTTP- und MQTT-Geräte. Dafür haben Plugins weder einen Eintrag in der Seitenleiste noch eine eigene Geräteseite. Was ein Plugin als Ganzes betrifft, etwa die Matter-Verbindung oder der Standard-MQTT-Server von WAGO, ist ein eigener Abschnitt unter **Einstellungen**.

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

Die Tabelle zeigt jedes Gerät mit seinem Status, einigen aktuellen Werten und den Flows, die es verwenden. Sie können suchen, sortieren und nach **Herkunft** und **Status** filtern. Ein Link wie `/devices?provider=shelly` öffnet die Liste mit dem Filter für eine Herkunft.

- **Gerät hinzufügen** öffnet eine Liste mit **einem Eintrag je Geräteart**: **HTTP-Gerät**, **MQTT-Gerät**, **Matter-Gerät**, **Shelly**, **WAGO-CC100-Controller**, **CESentry-Schloss** und was weitere installierte Plugins anbieten, jeweils mit einer kurzen Beschreibung. Sie können darin suchen. Wählen Sie einen Eintrag, öffnet sich die Seite dieser Art (`/devices/new/<Art>`); sie entscheidet, wie das Gerät hinzugefügt wird. Ein **MQTT-Gerät** zeigt zuerst, was auf Ihren MQTT-Servern gefunden wurde. **Shelly** zeigt zuerst die im Netzwerk gefundenen Shellys, danach **Adresse eingeben** und **Neues Shelly über Bluetooth einrichten**. Eine Art, die Sie nicht nutzen dürfen, wird nicht gezeigt (Matter verlangt zum Beispiel eine eigene Berechtigung zum Hinzufügen). Siehe [HTTP-Geräte](devices/http-devices.md), [MQTT-Geräte](devices/mqtt-devices.md) und die Seite des Plugins.
- Das ⋮-Menü einer Zeile hat **Öffnen** (die [Seite des Geräts](#die-seite-eines-geräts)), **Bearbeiten** (ihr Tab **Einstellungen**) und, für Geräte, die sich löschen lassen, **Löschen**, das vorher nachfragt.

Erscheint der Hinweis **Nicht alle Geräte können angezeigt werden**, funktioniert mindestens eine Quelle von Geräten gerade nicht. **Einstellungen öffnen** führt zu den Einstellungen dieses Plugins:

| Hinweis                                         | Bedeutung                                                                                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| … ist nicht bereit.                             | Das Plugin ist gestartet, kann aber noch nicht arbeiten, zum Beispiel weil der Matter-Sidecar nicht verbunden ist                   |
| … antwortet nicht.                              | Das Plugin hat seine Geräteliste nicht rechtzeitig geliefert                                                                        |
| … fehlt, ist deaktiviert oder nicht lizenziert. | Flows verwenden Geräte eines Plugins, das nicht läuft. Diese Flows können die Geräte weder lesen noch schalten, bis es wieder läuft |

### Nach dem Update

HTTP- und MQTT-Geräte waren bisher eine Art. Das Update ordnet jedes Gerät seiner Art zu und teilt ein Gerät, das beides oder mehrere MQTT-Server nutzte, in `<Name> (HTTP)` und `<Name> (MQTT)` auf. Die Liste **Geräte** zeigt dann den Hinweis **Einige Geräte wurden aufgeteilt** mit den Namen und der Zahl der Flow-Knoten, die sich keiner Hälfte zuordnen ließen. Prüfen Sie die dort genannten Flows und klicken Sie dann auf **Verstanden**. Einzelheiten: [MQTT-Geräte](devices/mqtt-devices.md#nach-dem-update) und [HTTP-Geräte](devices/http-devices.md#nach-dem-update).

## Die Seite eines Geräts

Ein Gerät hat eine Seite, woher es auch kommt: `/devices/<Herkunft>/<Gerät>/<Tab>`. Die Kopfzeile zeigt Name, Herkunft, Typ, Modell und den **Status**, und **Löschen** für Geräte, die sich löschen lassen. Braucht das Gerät Aufmerksamkeit, zum Beispiel wegen einer schwachen Batterie, erscheint ein Hinweis mit **Ansehen**. Die Seite hat diese Tabs:

| Tab                | Inhalt                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Übersicht**      | **Aktuelle Werte** (mit **Live** markiert, solange sie von selbst eintreffen) mit **Jetzt lesen**, **Aktionen testen** und die **Ereignisse**, die bei geöffneter Seite eintreffen. Ein Block je Teil                                                               |
| **Einstellungen**  | Die Karten des Geräts, jede mit eigenem **Speichern**: **Allgemein** mit dem Namen bei den meisten Geräten, danach die Karten, die das Plugin hinzufügt. HTTP- und MQTT-Geräte haben keine eigene Karte Allgemein, ihr Name steht in der ersten Karte des Formulars |
| **Flows**          | Jeder Flow, der das Gerät verwendet, mit einem Link zum Knoten                                                                                                                                                                                                      |
| _Titel · Herkunft_ | Tabs des Plugins, zum Beispiel **Firmware · Shelly**. Sie erscheinen nur, solange das Plugin läuft und das Gerät existiert                                                                                                                                          |

- **Aktuelle Werte** ändern sich auf der Seite von selbst, wie das Gerät sie meldet. **Jetzt lesen** fragt das Gerät selbst und zeigt seine Antwort; ein Wert, der sich nicht lesen lässt, bleibt **Nicht verfügbar**.
- **Aktionen testen** führen eine Aktion **einmal am echten Gerät** aus. Stellen Sie sicher, dass niemand gefährdet ist. Hat die Aktion Argumente, tragen Sie sie daneben ein. Das Ergebnis sagt, ob das Gerät die Aktion bestätigt oder abgelehnt hat, nicht erreichbar war und so weiter, mit der benötigten Zeit. Eine Aktion mit Wirkung in der echten Welt, zum Beispiel eine Tür zu öffnen, fragt zuerst mit dem Namen des Geräts nach; Attraccess lehnt einen solchen Lauf auch selbst ab, wenn er nicht bestätigt wurde. Flows werden nicht gefragt: nur Ihr Test.
- **Ereignisse** listet die letzten Ereignisse, die bei geöffneter Seite eintreffen. Einen Verlauf behält die Seite nicht.
- Den **Namen** ändern Sie unter **Einstellungen** (in **Allgemein**, bei HTTP- und MQTT-Geräten in der ersten Karte des Formulars), wenn die Herkunft es erlaubt. Sonst sagt die Seite, dass der Name von der Herkunft kommt. **Löschen** entfernt das Gerät aus Attraccess und, je nach Plugin, auch aus dem Plugin. Attraccess nennt vorher die Flows, die es verwenden.
- Ist das Gerät oder sein Plugin weg, sagt die Seite das und bietet nur an, was bleibt: die Flows, die sich noch darauf beziehen.

Für all das brauchen Sie **Ressourcen verwalten** (`resources.update`). Plugins können für ihre eigenen Teile weitere Berechtigungen verlangen, zum Beispiel zum Hinzufügen eines Geräts.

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

Alles rund um Geräte braucht **Ressourcen verwalten** (`resources.update`): die Geräteseite, das Hinzufügen, Umbenennen, Löschen und Testen von Geräten und ihre Verwendung in Flows. Plugins können für ihre eigenen Teile mehr verlangen, wie Matter beim Hinzufügen, Umbenennen und Löschen eines Geräts und CESentry beim Umbenennen und Löschen. Für die Kachel auf der Ressourcenseite brauchen Sie außerdem Zugang zur Ressource.

> [!WARNING]
> Wer Flows bearbeiten darf, kann darin **jedes** Gerät verwenden, auch Türschlösser, und zwar ohne die Berechtigungen des Plugins, aus dem das Gerät kommt. Ein Flow fragt nicht noch einmal nach: Ein „Entriegeln“ in einem Flow entriegelt die Tür. Geben Sie `resources.update` nur Personen, denen Sie das anvertrauen, und prüfen Sie, wer einen Flow starten kann, der etwas öffnet.

## Mehrere API-Instanzen

Je Quelle von Geräten startet nur eine Attraccess-Instanz Flows aus Änderungen und Ereignissen. So startet eine Änderung einen Flow einmal und nicht einmal je Instanz. Fällt diese Instanz aus, übernimmt innerhalb weniger Sekunden eine andere. Sie beginnt mit den Werten dieses Moments: Was sich dazwischen geändert hat, startet nichts.

Zwei Dinge brauchen weiterhin eine einzige API-Instanz: [Companion-PCs](devices/companion.md) sind nur mit einer Instanz verbunden, und ein MQTT-Server mit fester Client-ID nimmt mit dieser ID nur eine Verbindung an. Betreiben Sie eine Instanz, wenn Sie das nutzen.

## Siehe auch

- [HTTP-Geräte](devices/http-devices.md) -- Webdienste und Geräte mit Web-Schnittstelle
- [MQTT-Geräte](devices/mqtt-devices.md) -- Geräte an Ihren MQTT-Servern
- [Geräte aus Plugins](plugins/plugin-devices.md) -- Wie Plugins ihre Geräte auf diese Seiten bringen
- [Geräteknoten](flows/device-nodes.md) -- Geräte in Flows verwenden
- [Zähler](flows/energy-metering.md) -- Verbrauch aus dem Zähler eines Geräts abrechnen
- [Companion-PCs](devices/companion.md) -- PCs sperren und beobachten
