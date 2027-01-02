# Geräte aus Plugins

<!-- llms-description: Für Plugin-Entwickler: Geräte mit context.devices und getDeviceUi() für Flows und die gemeinsamen Geräteseiten anbieten, mit abgesicherten Testaktionen, Umbenennen, Löschen und Live-Updates. -->

Spricht Ihr Plugin mit einer Lampe, einem Schloss oder einem Stromzähler? Dann bieten Sie es Attraccess als **Gerät** an. Es erscheint auf der [Geräteseite](devices/overview.md), in der Kachel **Geräte** einer Ressource und in den sechs [Geräteknoten](flows/device-nodes.md) für Flows. Sie schreiben eine Klasse, den **Anbieter**. Liste, Geräteseite, Kachel und Flow-Knoten bringt Attraccess mit.

```mermaid
flowchart LR
  accTitle: Zwischen der Hardware und den Menschen
  H[Hardware<br>Lampe, Schloss, Zähler] <--> P[Ihr Anbieter<br>beschreibt, meldet, schaltet]
  P <--> A[Attraccess]
  A --> D[Geräteseiten]
  A --> R[Ressourcenseite]
  A --> F[Flows]
```

> [!WARNING]
> Geräte brauchen Attraccess 2.1.0-beta.0 oder neuer. Setzen Sie `attraccessVersion.min` auf `2.1.0-beta.0` (npm: `attraccess.host` auf `^2.1.0-beta.0`) und verwenden Sie `@attraccess/plugins-backend-sdk` aus derselben Version. Sind Plugins neu für Sie? Beginnen Sie mit [Ihr erstes Plugin](plugins/first-plugin.md).

## Der kleinste Anbieter

Eine Lampe, die sich schalten lässt:

```ts
import {
  MAIN_DEVICE_PART,
  deviceReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObserver,
  type DeviceProvider,
} from '@attraccess/plugins-backend-sdk';

export class LampProvider implements DeviceProvider {
  readonly name = 'Demo lamp';
  private on = false;
  private readonly observers = new Set<DeviceObserver>();

  private readonly lamp: DeviceDescription = {
    id: 'lamp-1',
    name: 'Desk lamp',
    health: { state: 'reachable', reason: null, since: null },
    parts: [
      {
        key: MAIN_DEVICE_PART,
        name: { en: 'Lamp', de: 'Lampe' },
        states: [{ key: 'on', name: { en: 'State', de: 'Zustand' }, type: 'boolean' }],
        events: [],
        actions: [{ key: 'toggle', name: { en: 'Toggle', de: 'Umschalten' }, timeoutSeconds: 5, confirms: true }],
      },
    ],
  };

  async list() {
    return [this.lamp];
  }

  async describe(deviceId: string) {
    return deviceId === this.lamp.id ? this.lamp : null;
  }

  observe(_deviceId: string, observer: DeviceObserver) {
    this.observers.add(observer);
    observer.snapshot(this.lamp, [this.reading()]);
    return { release: () => void this.observers.delete(observer) };
  }

  async execute({ deviceId, action }: DeviceActionRequest): Promise<DeviceActionResult> {
    if (deviceId !== this.lamp.id || action !== 'toggle') return { outcome: 'refused', reason: 'unknown_action' };
    this.on = !this.on;
    for (const observer of this.observers) observer.readings([this.reading()], { live: true });
    return { outcome: 'confirmed' };
  }

  private reading() {
    return { part: MAIN_DEVICE_PART, state: 'on', reading: deviceReading(this.on) };
  }
}
```

Registrieren Sie ihn beim Start Ihres Plugins, in `onModuleInit` eines Service (siehe [Ihr erstes Plugin](plugins/first-plugin.md)):

```ts
const registration = context.devices.register(new LampProvider());
registration.setReady(true);
```

Die Lampe steht jetzt auf der Geräteseite, lässt sich dort ausprobieren und in Flows verwenden. Der Rest dieser Seite erklärt die einzelnen Teile.

## Wer macht was

| Das Plugin                                                                     | Attraccess                                                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Koppelt und speichert seine Geräte, bietet seine Schritte und Einstellungen an | Listet die Geräte auf, lässt Administratoren sie auswählen und gibt ihnen eine Seite |
| Beschreibt sie: Teile, Zustände, Ereignisse, Aktionen                          | Baut aus der Beschreibung die Einstellungen der Flow-Knoten                          |
| Meldet Werte, Ereignisse und Unterbrechungen, sobald sie geschehen             | Grenzwerte, Hysterese, Ausgangswerte nach einer Unterbrechung, Starten von Flows     |
| Fragt ein Gerät nach einem Wert, wenn es dazu aufgefordert wird                | Zeitlimits, „nicht verfügbar“, Zähler                                                |
| Führt eine Aktion einmal aus und sagt, wie es ausging                          | Fehlereinstellungen, mehrere Teile auf einmal, das Ergebnis im Flow                  |

Attraccess speichert nichts von dem, was ein Anbieter sagt, außer den [Bildern](#bilder), die er liefert. Gespeicherte Flow-Knoten verweisen nur über Schlüssel darauf.

## Einen Anbieter registrieren

```ts
const registration = context.devices.register(provider);
registration.setReady(true);
```

`context.devices` braucht keine Berechtigung. Ein Plugin hat **einen** Anbieter. Gespeicherte Flow-Knoten nennen ihn mit dem **Namen des Plugins** (`provider`). Ein Plugin, das seinen Namen ändert, verliert deshalb seinen Platz in Flows. Der Schlüssel ist der Name des Plugins ohne `@attraccess/plugin-`: `@attraccess/plugin-shelly` und `shelly` sind beide `shelly`. `http`, `mqtt` und `companion` gehören Attraccess; kein Plugin darf Geräte unter diesen Schlüsseln anbieten.

| Methode                    | Wann                                                                                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setReady(ready, reason?)` | Ob diese Instanz **jetzt** mit den Geräten sprechen kann. Ein Anbieter ist erst bereit, wenn er es sagt. Erst dann starten seine Geräte hier Flows. `reason` (`{ en, de }`) sagt Administratoren, warum er nicht bereit ist |
| `changed()`                | Geräte sind dazugekommen, weggefallen oder umbenannt                                                                                                                                                                        |
| `unregister()`             | Wenn das Plugin stoppt (`onModuleDestroy`). Geben Sie auch eigene Timer und Verbindungen frei                                                                                                                               |

Bei mehreren API-Instanzen startet je Anbieter nur eine Instanz Flows, und nur solange er dort bereit ist. Gelesen und geschaltet wird auf der Instanz, die den Flow ausführt. Der Anbieter muss also auf jeder Instanz funktionieren oder sagen, dass er nicht bereit ist.

## Ein Gerät beschreiben

```ts
const describe = (relay: Relay): DeviceDescription => ({
  id: relay.serialNumber,
  name: relay.name,
  health: { state: relay.connected ? 'reachable' : 'unreachable', reason: null, since: relay.connectedChangedAt },
  removable: true,
  renamable: true,
  parts: [
    {
      key: MAIN_DEVICE_PART,
      name: { en: 'Relay', de: 'Relais' },
      states: [
        {
          key: 'on',
          name: { en: 'State', de: 'Zustand' },
          type: 'boolean',
          options: [
            { value: 'true', name: { en: 'On', de: 'Ein' } },
            { value: 'false', name: { en: 'Off', de: 'Aus' } },
          ],
          readable: true,
        },
      ],
      events: [{ key: 'pressed', name: { en: 'Button pressed', de: 'Taste gedrückt' } }],
      actions: [
        {
          key: 'set',
          name: { en: 'Turn on or off', de: 'Ein- oder ausschalten' },
          arguments: [{ key: 'on', name: { en: 'On', de: 'Ein' }, type: 'boolean', required: true }],
          timeoutSeconds: 10,
          confirms: true,
          // Optional: ein Testlauf auf der Geräteseite fragt vorher nach, und Attraccess lehnt ihn ohne Bestätigung ab.
          guard: { text: { en: 'The relay switches the machine.', de: 'Das Relais schaltet die Maschine.' } },
        },
      ],
    },
  ],
});

const readingOf = (relay: Relay): DeviceReading => deviceReading(relay.on, { observedAt: relay.reportedAt });
```

Regeln:

- **`id` und alle Schlüssel bleiben gleich.** Gespeicherte Flows verweisen darauf. Nehmen Sie eine Seriennummer oder Hardware-ID, nie eine IP-Adresse oder die Position in einer Liste.
- Alle Namen gibt es auf Englisch und Deutsch.
- Die `description` eines Arguments einer Aktion ist der Hilfetext unter seiner Beschriftung in den Knoteneinstellungen. Jedes Argument nimmt Vorlagen an: Der Editor bietet dafür **{ } Wert einfügen**, und Attraccess setzt die Vorlage ein, bevor es `execute` aufruft.
- Ein Gerät ohne Teile hat einen Teil mit dem Schlüssel `MAIN_DEVICE_PART` (`main`). Die Oberfläche zeigt dann keinen Teil an.
- Schreiben Sie die Einheit in `unit` und geben Sie den Wert in dieser Einheit an. Ein Zähler, der nur wächst, hat `cumulative: true`: Ein Absinken startet dann nie einen Flow.
- `readable: true` nur, wenn sich das Gerät selbst nach dem Wert fragen lässt. Ohne die Angabe liefert Lesen den zuletzt gemeldeten Wert.
- `attention` nennt, worum sich ein Administrator kümmern sollte, zum Beispiel eine leere Batterie, mit Schweregrad und einem `link`. Es erscheint bei der Ressource unter **Handlungsbedarf**. Verlinken Sie eine Seite von Attraccess, auf der es sich lösen lässt: die Geräteseite (`/devices/<Anbieter>/<ID>`), einen ihrer Tabs (`/devices/<Anbieter>/<ID>/<Tab>`) oder die Einstellungen.
- `kind` sagt in ein, zwei Wörtern und in beiden Sprachen, was das Gerät ist, zum Beispiel `{ en: 'Lamp', de: 'Lampe' }`. Es steht hinter dem Namen Ihres Plugins.
- `removable: true` lässt die Geräteseite **Löschen** anbieten, `renamable: true` ein Namensfeld unter **Einstellungen**. Ohne sie bietet die Seite beides nicht an. Die zugehörigen Methoden des Anbieters werden dann aufgerufen, siehe [Umbenennen und löschen](#umbenennen-und-löschen).
- Für das Gerät selbst gibt es keinen `link`: Die Seite hat Attraccess.
- `health` ist `reachable`, `sleeping`, `stale`, `unreachable`, `faulted` oder `unknown`. Verwenden Sie nur, was zutrifft.

### Alles, was eine Beschreibung enthalten kann

| Feld                          | Wozu es dient                                                                                                                                                                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Teil: `secondary`             | Der Teil enthält nur, was zum ganzen Gerät gehört, etwa seine Batterie. Neben anderen Teilen ist er nie vorausgewählt                                                                                                                                                                                              |
| Zustand: `type`               | `boolean`, `number`, `enum`, `text` oder `datetime`                                                                                                                                                                                                                                                                |
| Zustand: `mqtt`               | Bei einem Gerät mit `mqttAddress`: `property`, das Feld seiner Nachricht mit dem Wert (`color.x` für eines in einem anderen). Dazu `factor`, wenn der Wert das Feld mal etwas ist (`null`: anders berechnet), und `onValue` und `offValue` bei einem `boolean`. Wird verglichen, bevor ein MQTT-Gerät ersetzt wird |
| `sleeps`                      | `true` für ein Gerät, das als `sleeping` und nicht als `unreachable` gilt, solange es schweigt                                                                                                                                                                                                                     |
| Zustand: `options`            | Die Werte eines `enum`. Bei `boolean` freiwillige Namen für `'true'` und `'false'`                                                                                                                                                                                                                                 |
| Zustand: `unit`, `min`, `max` | Stehen neben dem Wert und in den Knoteneinstellungen                                                                                                                                                                                                                                                               |
| Ereignis: `filters`           | Felder der Ereignisdaten, die ein Flow vergleichen kann: `choice`, `text` oder `number`                                                                                                                                                                                                                            |
| Ereignis: `recoversMissed`    | Sie können Ereignisse nachmelden, die geschahen, während Sie das Gerät nicht hörten (`missed: true`)                                                                                                                                                                                                               |
| Aktion: `arguments`           | `text` (auf Wunsch `multiline`), `number` (`min`, `max`, `step`, `unit` und `control`: `slider`, `position` oder `colorTemperature`), `boolean`, `choice`, `color` (`#rrggbb`) oder `duration` (ganze Sekunden)                                                                                                    |
| Argument: `required`          | Ohne die Angabe darf das Argument leer bleiben und wird dann nicht an `execute` übergeben                                                                                                                                                                                                                          |
| Aktion: `timeoutSeconds`      | Wie lange Attraccess auf das Ergebnis wartet. `null` wartet ohne Grenze. Antworten Sie früher, wenn Sie mehr wissen                                                                                                                                                                                                |
| Aktion: `confirms`            | Das Gerät kann die Aktion bestätigen. Bei `false` gilt `sent` als erledigt                                                                                                                                                                                                                                         |
| Aktion: `guard`               | Siehe [Testaktionen und `guard`](#testaktionen-und-guard)                                                                                                                                                                                                                                                          |
| Aktion: `sets`                | Die dauerhaften Zustände, die die Aktion setzt, siehe [Zustände, die wiederhergestellt werden](#zustände-die-wiederhergestellt-werden)                                                                                                                                                                             |
| Aktion: `mqtt`                | Bei einem Gerät mit `mqttAddress`: jedes Feld, das seine Nachricht an `<topic>/set` setzt, je mit `property` und `value` oder mit `argument` und `factor`. `implied` für das, was auch ohne Senden geschieht. Ohne die Angabe bleiben Flows mit dieser Aktion beim MQTT-Gerät                                      |
| `features`                    | Eigene Codes, die Ihre Seiten lesen, etwa um einen Einstellungsabschnitt nur bei Geräten zu zeigen, die ihn brauchen                                                                                                                                                                                               |
| `replacedBy`                  | Ein anderes Gerät steht für dieses, siehe [Ersetzte Geräte](#ersetzte-geräte)                                                                                                                                                                                                                                      |
| `mqttAddress`                 | `{ serverId, topic }` eines Geräts, das Sie über MQTT erreichen. Attraccess erkennt daran ein MQTT-Gerät mit diesen Topics. Zum Ersetzen bietet es bisher nur Geräte von Zigbee2MQTT an                                                                                                                            |

### Ersetzte Geräte

Hardware kann zu einem anderen Anbieter wechseln, zum Beispiel von WLAN zu Zigbee. Sagen Sie es in der Beschreibung: `replacedBy: { provider, deviceId, parts }`, wobei `parts` Ihre Teil-Schlüssel denen des anderen Geräts zuordnet. Solange sich das andere Gerät beschreiben lässt, lassen Listen und Auswahlfelder Ihres weg. Über seine Adresse und in Flows, die es nennen, bleibt es nutzbar.

`POST /api/devices/{provider}/{deviceId}/replacement` (Berechtigung `resources.update`) stellt diese Flows auf das andere Gerät um; `.../replacement/preview` sagt nur, was geschehen würde. Ein Flow wird ganz oder gar nicht geändert, und nur dort, wo das andere Gerät dasselbe bietet: Art, Typ, Einheit und jedes Argument und jeder Filter. Die Geräteseite listet, was bleibt. Nennt das andere Gerät etwas anders, sagen Sie mit `matches`, was was ist; `.../replacement/matching` listet, was die Flows nutzen, mit Vorschlägen.

### Wenn Sie keine Auskunft geben können

`list()` und `describe()` **werfen einen Fehler**, wenn gerade niemand Auskunft geben kann. Eine leere Liste heißt „es gibt keine“, und `null` heißt „dieses Gerät gibt es nicht mehr“: Attraccess zeigt Flow-Knoten dann als defekt an.

### Bilder

Ein Gerät kann Bilder für sich nennen, und der Anbieter liefert sie. Beides ist optional.

```ts
const description = { ...describe(relay), picture: { product: relay.model, logo: 'acme' } };

const provider: DeviceProvider = {
  // …
  async picture({ kind, key, signal }) {
    return kind === 'logo' && key === 'acme' ? ACME_LOGO : null; // PNG-, JPEG- oder WebP-Bytes
  },
};
```

- `product` und `logo` sind frei wählbare Schlüssel, eindeutig innerhalb Ihres Anbieters, höchstens 200 Zeichen lang. Geräte mit demselben Schlüssel teilen sich das Bild. Schreiben Sie kein Geheimnis in einen Schlüssel.
- `picture()` gibt höchstens 5 MB als PNG, JPEG oder WebP zurück, oder `null`, wenn es kein Bild gibt. Attraccess fragt im Hintergrund, einmal je Schlüssel, verkleinert das Bild auf 256 px, behält es und liefert es selbst aus. `signal` wird nach 30 Sekunden abgebrochen.
- Nach `null` fragt es nach einer Woche erneut, nach einem Fehler zuerst nach einer Stunde und dann seltener. Eine neue Version Ihres Plugins wird erneut gefragt; das alte Bild bleibt, bis eine Antwort da ist.
- Liefern Sie Bytes, die Teil Ihres Backends sind (zum Beispiel eine Base64-Konstante) oder die das Backend selbst lädt, keine URL einer Frontend-Datei. Lädt Ihr Plugin Bilder von einer Website, weisen Sie die Administratoren darauf hin.
- Ein eigenes Bild eines Administrators für ein Gerät hat immer Vorrang.

## Der Anbieter

```ts
import {
  MAIN_DEVICE_PART,
  deviceReading,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceProvider,
  type DeviceReading,
  type DeviceReadRequest,
} from '@attraccess/plugins-backend-sdk';

export class RelayProvider implements DeviceProvider {
  readonly name = 'Demo relays';

  constructor(private readonly relays: RelayBook) {}

  async list(): Promise<DeviceDescription[]> {
    return (await this.relays.all()).map(describe);
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const relay = await this.relays.find(deviceId);
    return relay && describe(relay);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const stop = this.relays.watch(deviceId, {
      connected: (relay) =>
        observer.snapshot(describe(relay), [{ part: MAIN_DEVICE_PART, state: 'on', reading: readingOf(relay) }]),
      switched: (relay) =>
        observer.readings([{ part: MAIN_DEVICE_PART, state: 'on', reading: readingOf(relay) }], { live: true }),
      pressed: (press) =>
        observer.event({
          part: MAIN_DEVICE_PART,
          event: 'pressed',
          id: press.id,
          data: { button: press.button },
          observedAt: press.at,
        }),
      disconnected: () => observer.interrupted('connection_lost'),
      removed: () => observer.device(null),
    });
    return { release: stop };
  }

  async read({ deviceId, timeoutMs }: DeviceReadRequest): Promise<DeviceReading> {
    const relay = await this.relays.ask(deviceId, timeoutMs);
    return relay ? readingOf(relay) : unavailableReading('timeout');
  }

  async rename(deviceId: string, name: string): Promise<void> {
    await this.relays.rename(deviceId, name);
  }

  async remove(deviceId: string): Promise<void> {
    await this.relays.forget(deviceId);
  }

  async execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    const relay = await this.relays.find(request.deviceId);
    if (!relay || request.part !== MAIN_DEVICE_PART || request.action !== 'set') {
      return { outcome: 'refused', reason: 'unknown_action' };
    }
    return this.relays.set(relay, request.arguments['on'] === true, request.executionId);
  }
}
```

`RelayBook` steht für Ihren eigenen Code, der mit den Geräten spricht.

### Beobachten

```mermaid
sequenceDiagram
  accTitle: Was ein Anbieter sagt, während ein Gerät beobachtet wird
  participant P as Ihr Anbieter
  participant A as Attraccess
  A->>P: observe("lamp-1")
  P->>A: snapshot: Sie ist aus
  P->>A: readings, live: Sie ist an
  Note over A: kann einen Flow starten
  P->>A: interrupted
  Note over A: Wert ist nur „zuletzt bekannt“
  P->>A: snapshot: Sie ist aus
  Note over A: ein Ausgangswert, startet nichts
```

Attraccess ruft `observe` auf, solange ein Flow das Gerät verwendet oder jemand es ansieht. Sagen Sie dem Beobachter:

| Aufruf                                         | Bedeutung                                                                                                                                                                                                                    |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshot(device, readings)`                   | Das Gerät, wie es jetzt ist. Das Erste, was Sie sagen, **und wieder nach jeder Unterbrechung**. Seine Werte sind Ausgangswerte und starten nichts. Mit `{ settling: true }` folgen noch verspätete Meldungen bis `settled()` |
| `readings(changes, { live })`                  | Neue Werte. `live: true` nur für Änderungen, die Sie miterlebt haben                                                                                                                                                         |
| `event({ part, event, id, data, observedAt })` | Etwas ist passiert. Dieselbe `id` startet nie zweimal einen Flow. `missed: true`, wenn Sie erst im Nachhinein davon erfahren haben                                                                                           |
| `health(health)`                               | Die Erreichbarkeit hat sich geändert. Schicken Sie `readings` hinterher, wenn Werte nicht mehr oder wieder gelten                                                                                                            |
| `device(description)`                          | Name oder Teile haben sich geändert. `device(null)`: Das Gerät gibt es nicht mehr                                                                                                                                            |
| `interrupted(reason)`                          | Sie hören das Gerät nicht mehr. Bekannte Werte gelten bis zum nächsten `snapshot` nur als „zuletzt bekannt“                                                                                                                  |

**Melden Sie jede Unterbrechung.** Ohne `interrupted` hält Attraccess den nächsten Wert für eine Änderung, die gerade passiert ist.

Die Beobachtung, die Sie zurückgeben, hat `release()`; danach sagen Sie nichts mehr. Zwei Methoden sind freiwillig: `focus(states, { health })` sagt einem Anbieter, der regelmäßig abfragt, welche Zustände jemand braucht und ob jemand auf die Erreichbarkeit achtet (dann müssen Sie herausfinden, ob das Gerät antwortet, auch wenn `states` leer ist), und `kept()` liefert Ereignisse, die Ihre Quelle noch vorhält.

### Werte

Verwenden Sie die Hilfsfunktionen `deviceReading(value, details)` und `unavailableReading(reason, known?)`. **Ein unbekannter Wert ist nie 0, aus oder ein leerer Text.** Nach diesen Werten werden Sitzungen abgerechnet.

Übliche Gründe sind `not_reported`, `stale`, `device_unreachable`, `timeout` und `provider_unavailable`; ein eigener Code oder Satz geht auch. `nothing_yet` sagt, dass es noch nichts zu melden gibt, etwa bei einem Schloss, das noch nie Alarm hatte. Der erste Wert danach gilt als Änderung.

`read` ist freiwillig. Lassen Sie es weg, wenn kein Zustand `readable` ist. `read` fragt das Gerät jetzt. Es antwortet nie mit einem älteren Wert; kommt innerhalb von `timeoutMs` keine Antwort, gibt es keinen Wert.

### Aktionen

Attraccess prüft die Angaben gegen Ihre Beschreibung, bevor es `execute` aufruft. Führen Sie die Aktion **einmal** aus und sagen Sie, wie es ausging:

| `outcome`     | Bedeutung                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------- |
| `confirmed`   | Das Gerät hat es getan                                                                      |
| `sent`        | Übergeben, und niemand kann mehr wissen. Nur richtig, wenn die Aktion `confirms: false` hat |
| `rejected`    | Das Gerät hat abgelehnt                                                                     |
| `unconfirmed` | Gesendet, aber nicht bestätigt. Das Gerät hat vielleicht geschaltet                         |
| `refused`     | Absichtlich nicht gesendet, zum Beispiel weil jemand das Gerät gesperrt hat                 |
| `unreachable` | Nicht gesendet, weil das Gerät nicht erreichbar war                                         |

- `reason` ist ein kurzer, gleichbleibender Code oder ein Satz, `data` die Antwort des Geräts. Beides landet im Flow und in seinem Protokoll. Schreiben Sie dort nie Geheimnisse hinein.
- `reasonText` (`{ en, de }`) ist der Satz aus `reason` in beiden Sprachen. Die Geräteseite zeigt ihn in der Sprache der Person. Füllen Sie `reason` trotzdem: Das Flow-Protokoll und ältere Versionen von Attraccess lesen nur dieses Feld.
- Ein abgelehntes Promise heißt: unbekannt, was passiert ist.
- `executionId` benennt genau diese eine Ausführung. Läuft ein Knoten noch einmal, etwa in einer Schleife, bekommt er eine neue. Senden Sie sie mit, wenn das Gerät eine doppelt empfangene Nachricht erkennen kann, und senden Sie selbst eine Aktion nie zweimal.
- `origin` ist `flow`, `test` (jemand hat die Aktion auf der Geräteseite ausprobiert) oder `restore` (siehe [`sets`](#zustände-die-wiederhergestellt-werden)). `flow` nennt Durchlauf und Knoten für Ihr eigenes Protokoll.
- Attraccess prüft keine Berechtigungen Ihres Plugins: Wer Flows bearbeiten darf, darf jedes Gerät verwenden. Lehnen Sie Aktionen ab, die nie aus einem Flow laufen dürfen.

### Zustände, die wiederhergestellt werden

Attraccess merkt sich, was Flows zuletzt eingestellt haben, und [stellt es nach einer Unterbrechung wieder her](devices/overview.md#nach-einer-unterbrechung). Dafür sagt eine Aktion in `sets`, welche dauerhaften Zustände sie setzt, den wichtigsten zuerst:

```ts
{ key: 'off', name: { en: 'Turn off', de: 'Ausschalten' }, ..., sets: [{ state: 'on', value: false }] },
{ key: 'dim', name: { en: 'Brightness', de: 'Helligkeit' }, ..., arguments: [level], sets: [{ state: 'level', argument: 'level' }] },
```

- `state` ist der Schlüssel eines Zustands desselben Teils oder ein eigener Name, wenn das Gerät ihn nicht meldet. `value` ist fest, `argument` nennt ein Argument mit `required`. Bei einem Ein/Aus-Zustand gilt eine Zahl als ein, außer sie ist 0. `value: null` beendet, was eine andere Aktion gesetzt hatte, so wie eine Farbtemperatur eine Farbe beendet.
- Nur für das, was sich jederzeit später wiederholen darf. **Nie** für Umschalten, einen Impuls, Entriegeln oder Öffnen, eine Bewegung, eine Nachricht oder einen Auftrag.
- Wird die `health` des Geräts wieder `reachable`, vergleicht Attraccess und ruft `execute` mit derselben Aktion und denselben Argumenten auf, mit `origin: 'restore'` und `flow: null`. Einen Zustand mit `readable` fragt es mit `read` ab. Melden Sie `health` ehrlich: Ohne Wechsel wird nichts wiederhergestellt.
- Das Feld ist freiwillig. Ohne es wird von der Aktion nichts gemerkt oder wiederhergestellt.

### Umbenennen und löschen

`rename(deviceId, name)` wird nur für ein Gerät aufgerufen, das `renamable: true` sagt, und `remove(deviceId)` nur für eines mit `removable: true`. Attraccess fragt vor **Löschen** nach, nennt die Flows, die das Gerät verwenden, und schreibt beide Aktionen ins [Audit-Protokoll](settings/audit-log.md#geräte-aller-herkünfte).

- **Es geht nicht?** Werfen Sie einen Fehler. Die Person sieht ihn, und das Gerät bleibt. Ein fehlgeschlagenes `rename` bleibt auf der Karte stehen, bis der Name geändert oder erneut gespeichert wird.
- **Eigener Fehlertext für `rename`:** Werfen Sie einen HTTP-Fehler von NestJS, dessen Antwort `text: { en, de }` enthält. Die Karte zeigt diesen Text in der Sprache der Person, sonst die Meldung des Fehlers. Ausnahme ist ein 403: Den formuliert Attraccess selbst. Ein fehlgeschlagenes `remove` zeigt immer die Meldung des Fehlers.
- **Nach `remove`:** Rufen Sie `registration.changed()` (oder `observer.device(null)`) auf, damit Flows und Seiten es bemerken.

**Weitere Berechtigungen.** Ein Anbieter kann zusätzlich zu `resources.update` weitere Berechtigungen verlangen:

```ts
readonly permissions = { rename: ['demo.devices.manage'], remove: ['demo.devices.manage'], execute: [], read: [] };
```

`execute` gilt für das Ausprobieren einer Aktion auf der Geräteseite, `read` für **Jetzt auslesen**. Attraccess antwortet mit 403, bevor es Ihre Methode aufruft, wenn der Person eine davon fehlt. Nennen Sie die Berechtigungen, die die eigenen Endpunkte Ihres Plugins für dasselbe verlangen, damit die Geräteseite kein Weg an ihnen vorbei ist. Flows sind davon nicht betroffen.

### Testaktionen und `guard`

In der **Übersicht** der Geräteseite kann ein Administrator jede Aktion einmal am echten Gerät ausführen (`origin: 'test'`). Geben Sie einer Aktion einen `guard` mit einem kurzen Text in beiden Sprachen, wenn sie eine Wirkung in der echten Welt hat, etwa eine Tür zu öffnen oder eine Maschine zu starten. Die Seite fragt dann mit dem Namen des Geräts und der Aktion nach, und die API lehnt den Lauf ab, wenn die Anfrage nicht `confirmed: true` enthält. Die Prüfung geschieht auf dem Server, nicht nur auf der Seite. Flows werden nicht gefragt: Der Guard schützt nur den manuellen Test.

Die API der Seiten liegt unter `/api/devices` und braucht `resources.update`:

| Anfrage                             | Was sie tut                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `POST /:provider/:deviceId/actions` | Führt eine Aktion aus (`part`, `action`, `arguments`, `confirmed`) und antwortet mit Ergebnis und Zeit |
| `POST /:provider/:deviceId/read`    | Fragt das Gerät selbst nach einem Zustand (**Jetzt auslesen**); ruft `read` des Anbieters auf          |
| `PATCH /:provider/:deviceId`        | Benennt das Gerät um (`name`); ruft `rename` auf                                                       |
| `DELETE /:provider/:deviceId`       | Löscht das Gerät; ruft `remove` auf                                                                    |

### Das Live-Topic

Solange eine Geräteseite offen ist, abonniert der Browser das Live-Topic `device` für dieses Gerät (siehe [Live-Updates](plugins/developing-plugins.md#live-updates)). Attraccess ruft dann Ihr `observe` auf und behält die Beobachtung, bis die Seite geschlossen wird. Jedes `readings`, `health` und `event`, das Sie melden, erreicht die Seite nach etwa einer Zehntelsekunde, die Werte ändern sich also ohne Abfragen. Wer abonniert, braucht `resources.update`. Ein Anbieter, der abfragt, fragt deshalb nur für offene Seiten oder Flows ab.

## Seiten für Ihre Geräte

Attraccess hat **einen Satz Seiten** für die Geräte aller Anbieter:

| Seite                        | Adresse                              | Inhalt                                                                      |
| ---------------------------- | ------------------------------------ | --------------------------------------------------------------------------- |
| Liste                        | `/devices` (`?provider=<Schlüssel>`) | Alle Geräte, nach Anbieter filterbar                                        |
| Auswahl **Gerät hinzufügen** | öffnet sich über der Liste           | Ein Eintrag je Geräteart jedes aktiven Plugins                              |
| Seite zum Hinzufügen         | `/devices/new/<Anbieter>`            | Die Schritte einer Geräteart, von Ihrem Plugin gezeichnet                   |
| Geräteseite                  | `/devices/<Anbieter>/<ID>`           | Tabs **Übersicht**, **Einstellungen**, **Flows** und die Tabs Ihres Plugins |

![Die Seite eines Geräts mit den Tabs Übersicht, Einstellungen und Flows, seinen aktuellen Werten und Testaktionen](../../_media/app/de/devices-page.webp)

Die **Übersicht** (aktuelle Werte mit **Jetzt auslesen**, Testaktionen, Ereignisse), das Namensfeld und **Löschen** kommen aus der Beschreibung Ihres Backends. Ihr **Frontend**-Plugin ergänzt, was nur es wissen kann, mit `getDeviceUi()` aus dem Frontend-SDK (`@attraccess/plugins-frontend-sdk`):

```tsx
import type { PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';

getDeviceUi(): PluginDeviceUi {
  return {
    provider: 'demo', // der Schlüssel des Backend-Anbieters
    providerName: 'Demo-Relais', // auf Tabs und in der Geräteliste gezeigt
    kinds: [
      {
        provider: 'demo', // die Seite zum Hinzufügen ist /devices/new/demo
        name: 'Demo-Relais',
        description: 'Im Netzwerk',
        icon: <WifiIcon className="size-5" />,
        keywords: ['ip', 'lan'], // weitere Wörter, die die Suche der Auswahl findet
        isVisible: (auth) => hasPluginAuthPermission(auth, 'resources.update'),
        render: ({ onAdded, onCancel }) => <AddRelay onAdded={onAdded} onCancel={onCancel} />,
      },
    ],
    sections: [
      {
        key: 'connection',
        title: 'Verbindung',
        render: ({ deviceId, onSaved }) => <ConnectionForm deviceId={deviceId} onSaved={onSaved} />,
      },
    ],
    tabs: [
      {
        key: 'firmware', // Teil der Adresse: /devices/demo/<ID>/firmware
        title: 'Firmware',
        render: ({ deviceId }) => <FirmwareTab deviceId={deviceId} />,
      },
    ],
  };
}
```

| Teil       | Wo es erscheint                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kinds`    | Je ein Eintrag in der Auswahl **Gerät hinzufügen**, meist genau einer, ohne Gruppen. Sein `render` erscheint auf der Seite zum Hinzufügen `/devices/new/<Anbieter>`. Rufen Sie `onAdded(deviceId)` auf, öffnet sich die Geräteseite; `onCancel()` geht zurück |
| `sections` | Karten im Tab **Einstellungen**, unter **Allgemein**. Jede hat ihr eigenes Formular und **Speichern**. Mit `layout: 'bare'` zeichnen Sie mehrere Karten selbst                                                                                                |
| `tabs`     | Weitere Tabs der Geräteseite mit dem Namen `<Titel> · <providerName>`, zum Beispiel **Firmware · Shelly**                                                                                                                                                     |

- Eine Geräteart entscheidet in ihrem eigenen `render`, wie ein Gerät hinzugefügt wird: Zeigen Sie zuerst, was sich finden lässt (im Netzwerk gefunden, auf einem Server angekündigt), und danach die anderen Wege (per Adresse, per Code, aus einer Vorlage), wie es Shelly und MQTT-Geräte tun. Bieten Sie nicht je Weg einen Auswahl-Eintrag an.
- `isVisible` blendet eine Geräteart, einen Abschnitt oder Tab aus, zum Beispiel für Personen ohne eine Berechtigung Ihres Plugins. Ein Abschnitt oder Tab bekommt dafür das `device` (`PluginDeviceDetails`: Anbieter, ID, Name, `removable`, `renamable`, Status).
- Schlüssel sind stabil und in Ihrem Plugin eindeutig. Ein Tab darf nicht `overview`, `settings` oder `flows` heißen.
- Das Host-Frontend zeichnet jedes Teil in einer Fehlergrenze: Ein Teil, das einen Fehler wirft, bringt die Seite nicht zum Absturz.
- `getDeviceUi()` ist optional. Ohne sie haben die Geräte trotzdem die gemeinsamen Seiten, nur ohne Ihre Schritte und Einstellungen.
- Ergänzen Sie keinen Seitenleisten-Eintrag und keine Seite für Ihre Geräte. Hatte Ihr Plugin welche, geben Sie eine Route zurück, die auf `/devices?provider=<Schlüssel>` weiterleitet, damit Lesezeichen weiter funktionieren.
- Was das **Plugin als Ganzes** betrifft (eine Verbindung, Standardwerte, eine Übersicht aller Geräte), gehört in die Admin-Einstellungen: Geben Sie in `getSlotContributions()` einen Beitrag für `ADMIN_SETTINGS_SLOT` zurück. Er erscheint als eigener Abschnitt unter **Einstellungen**.
- `deleteNotice` ist ein optionaler Satz für die Rückfrage beim **Löschen** Ihrer Geräte: was das Löschen sonst noch bewirkt, zum Beispiel dass das Gerät auch sein Netzwerk verlässt.

## Tests

Das Attraccess-Repository enthält zwei Testreihen für Anbieter:

- `runDeviceProviderContract(name, createHarness)` in `libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases.ts` prüft, worauf sich Attraccess bei jedem Anbieter verlässt: eindeutige Schlüssel, beide Sprachen, zuerst ein Snapshot, Unterbrechungen, Stille nach `release` und dass nichts an unbekannte Geräte gesendet wird.
- `runDeviceSemantics(name, createHarness)` in `apps/api/src/devices/testing/device-semantics.test-cases.ts` lässt die echten Flow-Knoten mit Ihrem Anbieter laufen: Grenzwerte, Neustarts, Warten, Werte für die Abrechnung.

Sie sind nicht Teil des npm-Pakets. Plugins außerhalb des Repositorys können die erste Datei kopieren; sie braucht nur die Typen des SDK und einen Test-Runner mit `describe`, `it` und `expect`.

Vollständige Anbieter zum Nachlesen: Shelly (`apps/plugins/shelly/backend/provider`, Abfrage und WebSocket), Matter (`apps/plugins/matter/backend/devices-provider`) und WAGO (`apps/plugins/wago/backend/devices`). Für `getDeviceUi()` lesen Sie `apps/plugins/shelly/frontend/src/plugin.tsx`.

## Wenn ein Plugin trotzdem Flow-Knoten ergänzt

Für Geräte: nie. Eigene Knoten bleiben für alles, was kein Gerät ist, siehe [Flow-Knoten](plugins/developing-plugins.md#flow-knoten).

Hatte Ihr Plugin Flow-Knoten für Geräte, lesen Sie [Von Flow-Knoten zu Geräten](plugins/migrating-to-2.md#von-flow-knoten-zu-geräten-21).
