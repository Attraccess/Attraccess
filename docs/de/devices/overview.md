# Geräte

<!-- llms-description: Was ein Gerät in Attraccess ist, welche Geräteart passt, wie Sie Geräte hinzufügen, testen und löschen, die Kachel „Geräte“ einer Ressource und die Berechtigungen. -->

Ein **Gerät** ist alles außerhalb von Attraccess, das es auslesen oder schalten kann: eine Steckdose, ein Schloss, ein Licht, ein Zähler, ein PC. Sie fügen das Gerät einmal hinzu, danach entscheidet ein [Flow](flows/overview.md), was damit passiert, zum Beispiel „Jemand startet den Laser: Steckdose einschalten“.

```mermaid
flowchart LR
  accTitle: Attraccess schaltet über einen Flow ein Gerät, und das Gerät schaltet die Maschine
  session([Jemand startet<br/>die Maschine]) --> flow[Flow in Attraccess<br/>Was soll passieren?]
  flow -->|"einschalten"| device[Gerät<br/>zum Beispiel eine Steckdose]
  device --> machine[Maschine<br/>bekommt Strom]
```

Es geht auch umgekehrt: Die Steckdose meldet ihre Leistung, und ein Flow merkt, dass die Maschine läuft.

> [!WARNING]
> Geräte und Flows sind für den Betrieb und den Komfort da. Sie sind **keine Sicherheitsfunktion**: Verwenden Sie sie nie als Not-Halt, zum Schutz von Personen oder anstelle eines Sicherheitskreises.

## Welche Art habe ich?

```mermaid
flowchart LR
  accTitle: Welche Geräteart passt
  what{{Was möchten Sie<br/>verbinden?}}
  what -->|"ein Shelly"| shelly[Shelly]
  what -->|"Matter-Logo auf der Packung"| matter[Matter-Gerät]
  what -->|"Zigbee2MQTT"| zigbee[Zigbee-Gerät]
  what -->|"Tasmota, ESPHome<br/>oder anderes MQTT"| mqtt[MQTT-Gerät]
  what -->|"einen WAGO CC100"| wago[WAGO-CC100-Controller]
  what -->|"ein 3D-Drucker"| printer[3D-Drucker]
  what -->|"einen PC mit Windows,<br/>macOS oder Linux"| pc[Companion-App]
  what -->|"ein iPad"| ipad[Companion für iPad]
  what -->|"etwas anderes mit<br/>Web-Schnittstelle"| http[HTTP-Gerät]
```

Jede Art hat ihre eigene Seite: [Shelly](plugins/shelly/overview.md), [Matter](plugins/matter/overview.md), [Zigbee2MQTT](plugins/zigbee2mqtt/overview.md), [MQTT-Geräte](devices/mqtt-devices.md), [WAGO](plugins/wago/overview.md), [3D-Drucker](plugins/printers/overview.md), [Companion-App](devices/companion.md), [Companion für iPad](devices/companion-ipad.md), [HTTP-Geräte](devices/http-devices.md). Weitere Plugins können weitere Arten mitbringen.

## Ein Gerät hinzufügen

![Das Fenster „Gerät hinzufügen“ mit den Arten HTTP-Gerät, MQTT-Gerät, Companion-PC, Matter-Gerät, Shelly, 3D-Drucker und WAGO-CC100-Controller](../../_media/app/de/devices-kinds.webp)

1. Öffnen Sie **Geräte** → **Alle Geräte** und klicken Sie auf **Gerät hinzufügen**.
2. Wählen Sie die Art. MQTT-Geräte und Shellys, die Attraccess von selbst findet, werden zuerst angeboten.
3. Klicken Sie auf der Seite des neuen Geräts bei **Aktionen testen** auf **Ausführen** und sehen Sie nach, ob das echte Gerät reagiert.

Danach verwenden Sie es: Öffnen Sie die Ressource, gehen Sie zu ihren Flows und fügen Sie einen [Geräteknoten](flows/device-nodes.md) hinzu.

Eine Art fehlt in der Liste, wenn ihr Plugin nicht läuft oder Ihnen die Berechtigung dafür fehlt. Für einen PC bietet die Seite die [Companion-App](devices/companion.md) zum Herunterladen an; der PC erscheint von selbst, sobald die App verbunden ist.

## Die Geräteseite

![Die Seite „Geräte“: eine Tabelle mit zwei Steckdosen, ihrem Status, den aktuellen Werten und den Flows, die sie verwenden](../../_media/app/de/devices-list.webp)

**Geräte** → **Alle Geräte** zeigt jedes Gerät, egal welcher Art, mit Status, aktuellen Werten und den Flows, die es verwenden. Ein Klick auf eine Zeile öffnet das Gerät. Das ⋮-Menü hat **Bearbeiten** und **Löschen**.

| Status                 | Bedeutung                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| **Erreichbar**         | Alles in Ordnung                                                                                        |
| **Im Ruhezustand**     | Es spart Strom und meldet sich selten. Das ist in Ordnung                                               |
| **App nicht geöffnet** | Nur iPads: Die Attraccess-App ist nicht im Vordergrund. Das ist normal, solange jemand das iPad benutzt |
| **Veraltet**           | Attraccess hat zu lange nichts von ihm gehört                                                           |
| **Nicht erreichbar**   | Es antwortet nicht. Prüfen Sie Strom und Netzwerk                                                       |
| **Störung**            | Es antwortet, aber etwas stimmt nicht, zum Beispiel ist das Passwort falsch                             |
| **Unbekannt**          | Attraccess kann es noch nicht sagen                                                                     |

Der Hinweis **Nicht alle Geräte können angezeigt werden** bedeutet: Ein Plugin ist nicht bereit, antwortet nicht, fehlt, ist deaktiviert oder nicht lizenziert. **Einstellungen öffnen** führt Sie dorthin. Bis es wieder läuft, können Flows seine Geräte nicht verwenden.

## Die Seite eines Geräts

![Die Seite einer Steckdose mit Status, den aktuellen Werten Energie und Leistung und den Testaktionen zum Ein- und Ausschalten](../../_media/app/de/devices-page.webp)

- **Übersicht** zeigt **Aktuelle Werte**, **Aktionen testen** und die **Ereignisse**, die bei geöffneter Seite eintreffen. **Jetzt auslesen** fragt das Gerät nach frischen Werten.
- **Einstellungen** enthält den Namen, alles, was diese Geräteart braucht, und die Karte [**Bild**](devices/overview.md#bilder-der-geräte). Ein Bild wird gespeichert, sobald Sie es auswählen. Geräte, die Flows schalten oder einstellen können, haben außerdem die Karte [**Nach einer Unterbrechung**](devices/overview.md#nach-einer-unterbrechung).
- **Flows** nennt die Flows, die das Gerät verwenden.
- Plugins können eigene Tabs hinzufügen, zum Beispiel **Firmware · Shelly**.

> [!WARNING]
> **Aktionen testen** schaltet das **echte Gerät**. Stellen Sie sicher, dass niemand gefährdet ist.

### Die Begriffe hier und in Flows

| Begriff      | Bedeutung                                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| **Zustand**  | Ein Wert, den das Gerät gerade hat: ein, 12,5 W, verriegelt. Ein **Zähler** ist eine Zahl, die nur steigt |
| **Ereignis** | Etwas, das einmal passiert: ein Tastendruck, ein Alarm eines Schlosses                                    |
| **Aktion**   | Etwas, das das Gerät tun kann: einschalten, entriegeln, auf 50 % fahren                                   |
| **Teil**     | Etwas im Gerät, das für sich arbeitet, zum Beispiel eine Dose einer Steckdosenleiste                      |

**Nicht verfügbar** heißt: Attraccess hat keinen aktuellen Wert. Er gilt nie als 0, „aus“ oder „geschlossen“ und startet nie einen Flow.

### Nach einer Unterbrechung

Eine Steckdose oder ein Relais schaltet sich vielleicht wieder ein, wenn der Strom zurückkommt, obwohl die Sitzung inzwischen beendet wurde. Deshalb merkt sich Attraccess für jedes Gerät, was Flows zuletzt eingestellt haben, und stellt es wieder her, wenn das Gerät nach einem Stromausfall oder Verbindungsabbruch wieder da ist. Unter **Einstellungen** wählen Sie für jedes Gerät und klicken auf **Speichern**:

| Auswahl                                         | Was geschieht, wenn das Gerät wieder da ist                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Letzten Zustand wiederherstellen** (Standard) | Alles, was Flows zuletzt eingestellt haben, wird wieder eingestellt: ein, aus, Helligkeit, Farbe      |
| **Nur ausschalten**                             | Was ein Flow ausgeschaltet hat, wird wieder ausgeschaltet. Eingeschaltet oder eingestellt wird nichts |
| **Nichts tun**                                  | Das Gerät bleibt so, wie es zurückkommt                                                               |

> [!WARNING]
> Mit **Letzten Zustand wiederherstellen** **kann eine Maschine** während einer laufenden Sitzung **von selbst anlaufen**, wenn der Strom zurückkommt, auch wenn ihr Relais nach einem Stromausfall ausgeschaltet bleiben soll. Das Wiederherstellen ist eine Erleichterung und **keine Sicherheitsfunktion**: Es dauert einen Moment und kann fehlschlagen. Schützen Sie Menschen mit den Sicherheitseinrichtungen der Maschine.

- **Was gemerkt wird:** Ein und Aus, Helligkeit, Farbe, Farbtemperatur und ähnliche Werte, für jeden Teil des Geräts. Nie wiederholt werden Umschalten, Impulse, Entriegeln und alles andere an Türschlössern, das Bewegen von Rollläden oder Toren, Nachrichten und Druckaufträge. Bei HTTP- und MQTT-Geräten legen Sie es mit [**Setzt Zustand**](devices/mqtt-devices.md#setzt-zustand) selbst fest.
- **Nur Flows zählen.** Testaktionen, Schalten von Hand und andere Apps ändern nichts am Gemerkten. Nach einer Unterbrechung oder einem Neustart von Attraccess ersetzt der Zustand der Flows deshalb, was jemand von Hand geschaltet hat.
- **Schalten mehrere Flows dasselbe Gerät**, zählt der letzte.
- **Entriegeln und Öffnen von Türen wird nie wiederhergestellt.** Was ein Flow bei **Tür entriegelt** oder **Tür-Falle geöffnet** einstellt, wird nicht wiederholt, und was für diesen Zustand vorher gemerkt war, wird vergessen. Was ein Flow bei **Tür verriegelt** einstellt, wird wie üblich wiederhergestellt.
- **Ein fehlgeschlagener Sitzungsbeginn** wird nicht gemerkt.
- **Endet eine Sitzung, obwohl ein Gerät einen Fehler hatte**, wird dieses Gerät ausgeschaltet, sobald es wieder da ist. Die Schritte nach dem fehlgeschlagenen wurden nicht ausgeführt, andere Geräte können also noch eingeschaltet sein. Was die Flows der Sitzung eingeschaltet hatten, wird nicht mehr wiederhergestellt; so läuft nichts ohne Sitzung an.
- **Lehnt ein Gerät das Ausschalten ab, und der Flow läuft trotzdem weiter** (**Protokollieren und weiter** oder **Fehlerausgang nutzen**), wird „aus“ gemerkt, sobald die Sitzung beendet ist. Attraccess versucht dann noch einmal, es auszuschalten, und nach der nächsten Unterbrechung wieder. Alles andere, was ein Gerät ablehnt, wird nicht gemerkt: Was vorher gemerkt war, bleibt.
- **Passt ein Schritt am Ende einer Sitzung nicht mehr zum Gerät**, zum Beispiel weil jemand die Aktion gelöscht hat, kann nichts gesendet werden, und das Gerät bleibt, wie es ist. Was die Flows der Ressource an diesem Teil des Geräts vorher eingeschaltet oder eingestellt hatten, wird dann nicht mehr wiederhergestellt, außer andere nutzen die Ressource noch.
- **Attraccess fragt das Gerät zuerst** und sendet nichts, wenn es schon wie gemerkt ist. Ist unklar, ob die Antwort aktuell ist, sendet Attraccess die Aktion sicherheitshalber. Ist das Gerät nicht erreichbar oder bestätigt es nicht, versucht Attraccess es nach etwa 30 Sekunden noch einmal, danach erst wieder nach der nächsten Unterbrechung. Lehnt es die Aktion bei einem solchen Wiederherstellen ab, gibt es keinen zweiten Versuch. Kommt die Aktion eines Flows bei einem Gerät nicht an, obwohl es als erreichbar gilt, versucht Attraccess es kurz darauf noch einmal. Hat das Gerät sie erhalten, aber nicht rechtzeitig bestätigt, hat es sie vielleicht ausgeführt: Attraccess merkt sie sich und sendet sie erst nach der nächsten Unterbrechung noch einmal.
- **Es bleibt eine Lücke**, bis das Gerät verbunden und geprüft ist. Meist sind das Sekunden, bei manchen Geräten nach einem längeren Ausfall etwa eine Minute. Ein Ausfall, der kürzer ist, als Attraccess zum Erkennen braucht, bleibt unbemerkt, ebenso der eines [MQTT-Geräts ohne **Erreichbarkeit**](devices/mqtt-devices.md#erreichbarkeit) oder eines [HTTP-Geräts ohne Zustand](devices/http-devices.md#wann-ein-gerät-als-nicht-erreichbar-gilt).
- **Vergessen wird es**, wenn kein eingeschalteter Flow den Teil mehr steuert und wenn das Gerät gelöscht oder ersetzt wird. [Ersetzen Sie ein Gerät](plugins/zigbee2mqtt/overview.md#mqtt-geräte-ersetzen), wird eine andere Auswahl als **Letzten Zustand wiederherstellen** vom neuen Gerät übernommen, wenn dort noch die Standardauswahl gilt. Was gemerkt ist, wird nicht übernommen.

> [!WARNING]
> Manche Relais schalten sich nach einer festen Zeit selbst wieder aus, zum Beispiel eines, das auf Knopfdruck eine Tür öffnet. Ist diese Zeit im Gerät eingestellt (automatisches Ausschalten oder Impulsdauer), weiß Attraccess nichts davon und würde das Relais nach einer Unterbrechung wieder einschalten. Wählen Sie für ein solches Gerät **Nur ausschalten** oder **Nichts tun**.

Nach dem Update von einer älteren Version ist nichts gemerkt, bis ein Flow das Gerät das nächste Mal schaltet. Die Karte zeigt, was gemerkt ist und was zuletzt wiederhergestellt wurde. Hat Attraccess zum Wiederherstellen etwas an ein Gerät gesendet, steht das im [Audit-Protokoll](settings/audit-log.md#geräte-aller-herkünfte). Ein Versuch, der das Gerät nicht erreicht hat, steht dort nicht.

### Wenn ein Gerät gelöscht wird

Attraccess nennt vorher die Flows, die das Gerät verwenden. Löschen Sie es trotzdem, behalten diese Flows ihre Knoten, aber die Knoten zeigen einen Fehler: Sie starten, lesen und schalten nichts mehr. Dasselbe passiert, wenn das Plugin des Geräts entfernt, deaktiviert oder ohne Lizenz ist. Ist dasselbe Gerät wieder da, funktionieren die Flows weiter.

## Bilder der Geräte

Jedes Gerät hat ein kleines Bild neben seinem Namen: in der Liste, auf seiner Seite, in der Liste hinter der Kachel **Geräte** einer Ressource, bei den Geräten, die eine Suche gefunden hat, und in der Geräteauswahl eines Flow-Knotens. Attraccess zeigt das Erste davon, das vorhanden ist:

1. **Ihr eigenes Bild**, für dieses Gerät hochgeladen.
2. Das **Produktbild**: Der WAGO-CC100-Controller bringt sein Bild mit, und Plugins können eigene mitbringen; das [Zigbee2MQTT-Plugin](plugins/zigbee2mqtt/overview.md#bilder) lädt sie von `zigbee2mqtt.io`, was Sie abschalten können. HTTP- und MQTT-Geräte haben keines; laden Sie ein eigenes hoch.
3. Das **Logo** der Marke oder des Projekts: Shelly, Tasmota, ESPHome oder Zigbee2MQTT.
4. Ein neutrales Gerätesymbol. Matter-Geräte, HTTP-Geräte, Companion-PCs, CESentry-Schlösser und Geräte, die Attraccess nicht erkennt, zeigen es.

**Eigenes Bild:** Öffnen Sie das Gerät → **Einstellungen** → Karte **Bild** → **Bild hochladen** (JPEG, PNG oder WebP). Es gilt nur für dieses Gerät. **Bild ersetzen** tauscht es aus, **Bild entfernen** führt zurück zum Produktbild, zum Logo oder zum Symbol. Beim Löschen des Geräts wird auch Ihr Bild gelöscht, spätestens etwa eine Minute später.

**Was erkannt wird:** Attraccess liest das aus der [Ankündigung](devices/mqtt-devices.md#geräte-suchen) eines Geräts, und die Vorlagen für Tasmota und ESPHome setzen das Logo. Aus Namen oder Topics wird nichts geraten. MQTT-Geräte, die Sie früher aus einer Suche hinzugefügt haben, werden erneut nachgeschlagen, sobald ihr MQTT-Server verbunden ist; ist Ihr Topic-Präfix nicht `homeassistant`, genügt eine Suche mit Ihrem Präfix.

**Keine fremden Seiten:** Für HTTP- und MQTT-Geräte lädt Attraccess nie ein Bild von einer anderen Seite. Die Logos sind in Attraccess enthalten.

Ein Bild, das noch nicht da ist, wird im Hintergrund vorbereitet und erscheint von selbst. Die Logos und Produktbilder gehören ihren Inhabern.

## Geräte auf der Ressourcenseite

![Die Kachel „Geräte“ eines Lasercutters mit seinen zwei Steckdosen](../../_media/app/de/devices-on-resource.webp)

Die Geräte in den [Flows einer Ressource](flows/overview.md#flows-einer-ressource) erscheinen auf ihrer [Detailseite](resources/resource-details.md) in der Kachel **Geräte**, auch wenn der Flow ausgeschaltet ist. Probleme, etwa ein nicht erreichbares Gerät oder eine schwache Batterie, stehen zusätzlich unter **Handlungsbedarf**. Ohne Gerät in ihren Flows hat eine Ressource diese Kachel nicht, und Geräte, die nur in [globalen Flows](flows/global-flows.md) vorkommen, werden nicht gezeigt.

## Wer was darf

Alles rund um Geräte braucht die Berechtigung **Ressourcen bearbeiten** (`resources.update`). Manche Arten verlangen mehr: Matter hat zum Beispiel eine eigene Berechtigung zum Hinzufügen. Um einen [Companion-PC](devices/companion.md) oder ein iPad hinzuzufügen, brauchen Sie außerdem **Systemeinstellungen verwalten**, zum Löschen **Ressourcen löschen**.

> [!WARNING]
> Wer Flows bearbeiten darf, kann darin **jedes** Gerät verwenden, auch Türschlösser, und zwar ohne die Berechtigungen des Plugins. Ein Flow fragt nicht noch einmal nach: „Entriegeln“ in einem Flow entriegelt die Tür. Geben Sie **Ressourcen bearbeiten** nur Personen, denen Sie das anvertrauen, und prüfen Sie, wer einen Flow starten kann, der etwas öffnet.

## Mehrere API-Instanzen

Das betrifft Sie nur, wenn Sie mehrere API-Instanzen von Attraccess nebeneinander betreiben. Eine Änderung an einem Gerät startet einen Flow trotzdem nur einmal. Fällt die zuständige Instanz aus, übernimmt innerhalb weniger Sekunden eine andere; was sich dazwischen geändert hat, startet nichts. Die neue prüft außerdem einmal die Geräte und [stellt wieder her](devices/overview.md#nach-einer-unterbrechung), was abweicht.

Betreiben Sie eine **einzige** Instanz, wenn Sie [Companion-PCs](devices/companion.md) oder iPads nutzen: Jedes Gerät ist nur mit einer Instanz verbunden. [MQTT-Server](mqtt/server-setup.md) funktionieren mit mehreren Instanzen, außer mit **Gleiche ID für alle Server** als [Client-ID](mqtt/server-setup.md#client-id): Dann werfen sich die Instanzen gegenseitig hinaus.
