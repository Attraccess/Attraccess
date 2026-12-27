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
- **Einstellungen** enthält den Namen, alles, was diese Geräteart braucht, und die Karte [**Bild**](devices/overview.md#bilder-der-geräte). Ein Bild wird gespeichert, sobald Sie es auswählen.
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

Das betrifft Sie nur, wenn Sie mehrere API-Instanzen von Attraccess nebeneinander betreiben. Eine Änderung an einem Gerät startet einen Flow trotzdem nur einmal. Fällt die zuständige Instanz aus, übernimmt innerhalb weniger Sekunden eine andere; was sich dazwischen geändert hat, startet nichts.

Betreiben Sie eine **einzige** Instanz, wenn Sie [Companion-PCs](devices/companion.md) oder iPads nutzen: Jedes Gerät ist nur mit einer Instanz verbunden. [MQTT-Server](mqtt/server-setup.md) funktionieren mit mehreren Instanzen, außer mit **Gleiche ID für alle Server** als [Client-ID](mqtt/server-setup.md#client-id): Dann werfen sich die Instanzen gegenseitig hinaus.
