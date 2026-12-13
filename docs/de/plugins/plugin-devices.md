# Geräte aus Plugins

<!-- llms-description: Für Plugin-Entwickler: Geräte mit context.devices für Flows und die Geräteseite anbieten, mit Zuständen, Ereignissen, Aktionen, Beobachten, Ergebnissen, Bereitschaft und Tests. -->

Ein Plugin, das mit Hardware spricht, bietet seine Geräte Attraccess an. Sie erscheinen dann auf der [Geräteseite](devices/overview.md), in der Kachel **Geräte** einer Ressource und in den sechs [Geräteknoten](flows/device-nodes.md). Das Plugin baut dafür keine Flow-Knoten und keine Kachel.

**Verfügbar ab Attraccess 2.1.0-beta.0.** Setzen Sie `attraccessVersion.min` auf `2.1.0-beta.0` (npm: `attraccess.host` auf `^2.1.0-beta.0`) und verwenden Sie `@attraccess/plugins-backend-sdk` aus derselben Version.

## Wer macht was

| Das Plugin                                                           | Attraccess                                                                       |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Koppelt und speichert seine Geräte, hat eine eigene Verwaltungsseite | Listet die Geräte auf und lässt Administratoren sie auswählen                    |
| Beschreibt sie: Teile, Zustände, Ereignisse, Aktionen                | Baut aus der Beschreibung die Einstellungen der Flow-Knoten                      |
| Meldet Werte, Ereignisse und Unterbrechungen, sobald sie geschehen   | Grenzwerte, Hysterese, Ausgangswerte nach einer Unterbrechung, Starten von Flows |
| Fragt ein Gerät nach einem Wert, wenn es dazu aufgefordert wird      | Zeitlimits, „nicht verfügbar“, Zähler                                            |
| Führt eine Aktion einmal aus und sagt, wie es ausging                | Fehlereinstellungen, mehrere Teile auf einmal, das Ergebnis im Flow              |

Attraccess speichert nichts von dem, was ein Anbieter sagt. Gespeicherte Flow-Knoten verweisen nur über Schlüssel darauf.

## Einen Anbieter registrieren

```ts
const registration = context.devices.register(provider);
registration.setReady(true);
```

`context.devices` braucht keine Berechtigung. Ein Plugin hat **einen** Anbieter. Gespeicherte Flow-Knoten nennen ihn mit dem **Namen des Plugins** (`provider`). Ein Plugin, das seinen Namen ändert, verliert deshalb seinen Platz in Flows. Der Schlüssel ist der Name des Plugins ohne `@attraccess/plugin-`: `@attraccess/plugin-shelly` und `shelly` sind beide `shelly`. `custom` und `companion` gehören Attraccess.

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
  type: 'plug',
  model: 'Demo R1',
  health: { state: relay.connected ? 'reachable' : 'unreachable', reason: null, since: relay.connectedChangedAt },
  link: `/demo/relays/${relay.serialNumber}`,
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
- Ein Gerät ohne Teile hat einen Teil mit dem Schlüssel `MAIN_DEVICE_PART` (`main`). Die Oberfläche zeigt dann keinen Teil an.
- Schreiben Sie die Einheit in `unit` und geben Sie den Wert in dieser Einheit an. Ein Zähler, der nur wächst, hat `cumulative: true`: Ein Absinken startet dann nie einen Flow.
- `readable: true` nur, wenn sich das Gerät selbst nach dem Wert fragen lässt. Ohne die Angabe liefert Lesen den zuletzt gemeldeten Wert.
- `attention` nennt, worum sich ein Administrator kümmern sollte, zum Beispiel eine leere Batterie, mit Schweregrad und Link. Es erscheint bei der Ressource unter **Handlungsbedarf**.
- `health` ist `reachable`, `sleeping`, `stale`, `unreachable`, `faulted` oder `unknown`. Verwenden Sie nur, was zutrifft.

`list()` und `describe()` **werfen einen Fehler**, wenn gerade niemand Auskunft geben kann. Eine leere Liste heißt „es gibt keine“, und `null` heißt „dieses Gerät gibt es nicht mehr“: Attraccess zeigt Flow-Knoten dann als defekt an.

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

`read` fragt das Gerät jetzt. Es antwortet nie mit einem älteren Wert; kommt innerhalb von `timeoutMs` keine Antwort, gibt es keinen Wert.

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
- Ein abgelehntes Promise heißt: unbekannt, was passiert ist.
- `executionId` benennt genau diese eine Ausführung. Läuft ein Knoten noch einmal, etwa in einer Schleife, bekommt er eine neue. Senden Sie sie mit, wenn das Gerät eine doppelt empfangene Nachricht erkennen kann, und senden Sie selbst eine Aktion nie zweimal.
- `origin` ist `flow` oder `test` (jemand hat die Aktion auf der Geräteseite ausprobiert). `flow` nennt Durchlauf und Knoten für Ihr eigenes Protokoll.
- Attraccess prüft keine Berechtigungen Ihres Plugins: Wer Flows bearbeiten darf, darf jedes Gerät verwenden. Lehnen Sie Aktionen ab, die nie aus einem Flow laufen dürfen.

## Tests

Das Attraccess-Repository enthält zwei Testreihen für Anbieter:

- `runDeviceProviderContract(name, createHarness)` in `libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases.ts` prüft, worauf sich Attraccess bei jedem Anbieter verlässt: eindeutige Schlüssel, beide Sprachen, zuerst ein Snapshot, Unterbrechungen, Stille nach `release` und dass nichts an unbekannte Geräte gesendet wird.
- `runDeviceSemantics(name, createHarness)` in `apps/api/src/devices/testing/device-semantics.test-cases.ts` lässt die echten Flow-Knoten mit Ihrem Anbieter laufen: Grenzwerte, Neustarts, Warten, Werte für die Abrechnung.

Sie sind nicht Teil des npm-Pakets. Plugins außerhalb des Repositorys können die erste Datei kopieren; sie braucht nur die Typen des SDK und einen Test-Runner mit `describe`, `it` und `expect`.

Vollständige Anbieter zum Nachlesen: Shelly (`apps/plugins/shelly/backend/provider`, Abfrage und WebSocket), Matter (`apps/plugins/matter/backend/devices-provider`) und WAGO (`apps/plugins/wago/backend/devices`).

## Wenn ein Plugin trotzdem Flow-Knoten ergänzt

Für Geräte: nie. Eigene Knoten bleiben für alles, was kein Gerät ist, siehe [Flow-Knoten](plugins/developing-plugins.md#flow-knoten).

Hatte Ihr Plugin Flow-Knoten für Geräte, lesen Sie [Von Flow-Knoten zu Geräten](plugins/migrating-to-2.md#von-flow-knoten-zu-geräten-21).
