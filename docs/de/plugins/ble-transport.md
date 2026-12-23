# Bluetooth-Transport für Plugins

<!-- llms-description: Der BLE-Transportvertrag für Backend-Plugins auf Attractap-Readern: Profile, Service-Daten in Advertisements, Endpunkte, Sitzungen, Beobachtungen, Fehler, Grenzwerte und Tests mit dem Fake. -->

Ihr Plugin möchte mit einem Gerät sprechen, das Bluetooth Low Energy (BLE) kann, etwa mit einem Türschloss. Der Server steht dafür meist zu weit weg. Ein Attractap-Reader nicht: Er hängt neben der Tür. Ihr Plugin fragt also den Server, und der Reader übernimmt die Funkarbeit.

```mermaid
flowchart LR
  accTitle: Der Weg vom Plugin zum Bluetooth-Gerät
  P[Ihr Plugin] -->|context.ble| A[Attraccess]
  A -->|verschlüsselt| R[Attractap-Reader<br>oder BLE Bridge]
  R -->|Bluetooth| D[Gerät]
```

Vier Wörter sollten Sie kennen:

| Wort         | Bedeutung                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| **Profil**   | Was Ihr Plugin mit einer Art von Gerät tun darf: welche Werte es liest und schreibt. Sie registrieren es einmal |
| **Scan**     | Der Reader sieht sich um und listet die Geräte auf, die zum Profil passen                                       |
| **Endpunkt** | Ein Gerät an einem Reader, für Ihr Plugin gespeichert                                                           |
| **Sitzung**  | Eine Verbindung zu einem Endpunkt, für kurze Zeit geöffnet                                                      |

Das ist bewusst **keine** rohe GATT-Schnittstelle: Jede Operation läuft über ein Profil und einen Endpunkt Ihres Plugins. Attraccess setzt die Grenzen durch, und Ihr Plugin kennt das Gerät.

## Das kleinste Beispiel

Ergänzen Sie `BLE_TRANSPORT` unter `permissions` in `plugin.json` und bitten Sie einen Administrator, für einen Reader **Bluetooth-Nutzung durch Plugins erlauben** einzuschalten. Dann, mit `const ble = context.ble`:

```ts
// In register(context): sagen, was Sie mit dieser Art von Gerät tun möchten.
ble.registerProfile({
  id: 'thermometer',
  advertisement: { namePrefix: 'Thermo' },
  services: [
    { uuid: '1809', characteristics: [{ key: 'temperature', uuid: '2a1c', operations: ['read'], maxReadBytes: 13 }] },
  ],
});

// Später, zum Beispiel aus Ihrer Verwaltungsseite: finden, merken, lesen.
const [reader] = await ble.listReaders();
const [found] = await ble.scan(reader.readerId, 'thermometer');
const endpoint = await ble.createEndpoint({
  readerId: reader.readerId,
  address: found.address,
  addressType: found.addressType,
  profileId: 'thermometer',
});
const bytes = await ble.withSession(endpoint.id, (session) => session.read('temperature'));
```

> [!NOTE]
> Für Plugin-Bluetooth brauchen Reader die Attractap-Firmware **2.5.0 oder neuer**. Mit älterer Firmware enden `scan` und `openSession` mit `READER_UNSUPPORTED`. Service-Daten (siehe unten) werden separat über `capabilities.ble.serviceData` ausgehandelt, nicht über die Version. `TRANSPORT_UNAVAILABLE` tritt nur auf Hosts ohne Reader-Transport auf (zum Beispiel auf einem Test-Host); wiederholen Sie den Fehler nicht in einer engen Schleife.

## Vertrauensgrenze

| Ihr Plugin besitzt                                           | Der Kern besitzt                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Auswerten von Advertisements und Auswahl eines Geräts        | Welche Reader Plugins nutzen dürfen (Freigabe durch Administratoren pro Reader) |
| Zugangsdaten, Schlüssel und das Befehlsprotokoll             | Geräteidentität: Die Adresse, mit der ein Plugin sprechen darf, ist gebunden    |
| Was ein Lesen, Schreiben oder eine Benachrichtigung bedeutet | Das Profil: nur registrierte Services, Characteristics und Operationen          |
| Wann verbunden wird und wann aufgegeben wird                 | Größenlimits, Fristen, Sitzungs-Leases und Abbruch                              |
| Endpunkte löschen, die nicht mehr gebraucht werden           | Eigentum (Plugins sehen die Endpunkte anderer nie) und Aufräumen                |

Die Durchsetzung läuft immer im Host. Die Prüffunktionen sind aus dem SDK exportiert, damit sich der Fake identisch verhält; ein Plugin kann sie aber nicht umgehen.

Plugin-Bluetooth funktioniert nur an [gekoppelten Readern](attractap/pairing.md), die über die verschlüsselte Reader-Verbindung mit dem Server sprechen. Die Reader-Firmware lehnt BLE-Befehle auf dem Kopplungskanal und vor der Anmeldung des Readers ab. Ein nicht gekoppelter Reader kann sich gar nicht verbinden; der Host meldet ihn als `READER_OFFLINE` ohne Detail.

> [!WARNING]
> Die Funkverbindung zwischen Reader und Gerät hat **keine Sicherheit auf Bluetooth-Ebene**. Die Reader-Firmware ist ohne BLE-Sicherheit gebaut (`CONFIG_BT_NIMBLE_SECURITY_ENABLE` ist aus): Sie koppelt sich nie mit einem Gerät (kein Pairing, kein Bonding), und die BLE-Verbindung ist nicht verschlüsselt. Jeder in Funkreichweite kann den Verkehr mitschneiden. Sind Nutzdaten sensibel (Benutzercodes, Schlüssel, Entsperrbefehle), muss Ihr Plugin sie selbst verschlüsseln und authentifizieren, zum Beispiel mit der Sicherheit des Geräteprotokolls.

Administratoren behalten die Kontrolle: Ein Reader ist für Plugins standardmäßig gesperrt (eine [Attractap BLE Bridge](attractap/ble-bridge.md) ist von Anfang an freigegeben, siehe unten). Ein Administrator aktiviert **Bluetooth-Nutzung durch Plugins erlauben** im Reader-Editor (Tab Allgemein). Beim Ausschalten enden alle BLE-Sitzungen von Plugins auf diesem Reader sofort; vorhandene Endpunkte bleiben bestehen, aber Scans, neue Endpunkte und Sitzungen scheitern mit `READER_ACCESS_DENIED`.

> [!WARNING]
> `BLE_TRANSPORT` sperrt die Hintertüren anderer Berechtigungen nicht. Ein Plugin hat keinen Datenbankzugriff und kann die Endpunkt-Tabelle daher nicht direkt lesen, aber `RESOLVE_HOST_PROVIDERS` (`context.get`) erreicht interne Host-Dienste. Installieren Sie nur Plugins, denen Sie diese Berechtigung anvertrauen. Die Zeilen von `plugin_ble_endpoint` gehören dem Host: Nutzen Sie `context.ble` und keinen anderen Weg. Nutzen Sie `context.get` auch nie, um an den BLE-Transport zu gelangen: Damit umgehen Sie alle Prüfungen dieser Seite.

## Lebenszyklus

`context.ble` steht zur Verfügung, wenn das Plugin `BLE_TRANSPORT` deklariert; ohne die Berechtigung wirft der Getter einen `PluginPermissionError`. Die Eigenschaft ist im Typ optional, damit ein Plugin auch gegen Hosts kompiliert, die sie noch nicht kennen.

```ts
import type { PluginBackendModule } from '@attraccess/plugins-backend-sdk';

const plugin: PluginBackendModule = {
  register(context) {
    const ble = context.ble;
    if (!ble) throw new Error('This plugin needs a host with BLE transport support');
    ble.registerProfile({/* ... */});
    return { module: MyModule };
  },
};
```

Die folgenden Beispiele nutzen dieses `ble`.

- **`registerProfile` ist synchron.** Es braucht keinen Host-Dienst und darf deshalb in `register(context)`, in einem Provider-Konstruktor oder im Modul-Scope aufgerufen werden, bei jeder Ladereihenfolge der Plugins.
- **Alle anderen Methoden sind asynchron und werfen nie synchron.** Vor Abschluss des Host-Starts enden sie mit `PluginBleError('NOT_READY')` (wiederholbar). Sie warten nie. Rufen Sie sie aus einem Lifecycle-Hook, einem Request- oder Event-Handler auf oder wiederholen Sie bei `NOT_READY`.
- **Der Host baut Ihr Plugin zweimal.** Beim Start lädt eine Wegwerf-Konfigurations-App Ihre Plugin-Module und wird wieder geschlossen; danach lädt die eigentliche Anwendung sie. Ihre Registrierungen laufen in beiden. Dieselbe Definition erneut zu registrieren ist idempotent, ohne dass Sie etwas tun müssen. Eine _andere_ Definition unter einer vorhandenen ID wirft `PROFILE_CONFLICT`, und Ihr Plugin lädt nicht.
- Profile liegen pro Plugin-ID im Speicher. Endpunkte speichert der Kern in seiner Datenbank; sie überleben Neustarts. Ein Endpunkt, dessen Profil Ihr Plugin (noch) nicht registriert hat, lässt sich auflisten, ändern und löschen; das Öffnen einer Sitzung scheitert aber mit `PROFILE_NOT_REGISTERED`.
- **Ein Profil lässt sich zur Laufzeit der API nicht ändern.** Einmal registriert, behält eine Profil-ID ihre Definition bis zum Neustart der API (das Installieren oder Aktualisieren von Plugins startet sie neu). Ein Plugin, das ein Profil aus seinen Einstellungen baut, erhält nach einer Änderung der Einstellungen bis zum nächsten Neustart `PROFILE_CONFLICT`.
- **Profile haben keine Version.** Ändert ein Plugin-Update ein Profil unter derselben ID, werden vorhandene Endpunkte mit der neuen Definition ausgelegt. Verwenden Sie für inkompatible Änderungen eine neue Profil-ID.

## Profile

Ein Profil ist unveränderlich und listet genau auf, was Ihr Plugin mit einer Geräteart tun darf.

```ts
const profile = ble.registerProfile({
  id: 'door-lock', // /^[a-z0-9][a-z0-9-]{0,63}$/, pro Plugin eindeutig
  advertisement: { serviceUuids: ['fff0'], namePrefix: 'Lock' }, // optional; nötig zum Scannen
  services: [
    {
      uuid: 'fff0',
      characteristics: [
        { key: 'command', uuid: 'fff1', operations: ['write'], maxWriteBytes: 20 },
        { key: 'status', uuid: 'fff2', operations: ['read', 'notify'], maxReadBytes: 4, maxNotificationBytes: 20 },
        { key: 'firmware', uuid: 'fff3', operations: ['writeWithoutResponse'], maxWriteBytes: 244 },
      ],
    },
  ],
  limits: { maxSessionMs: 120_000, maxNotificationQueue: 64 },
});
```

- **UUIDs** dürfen 16-, 32- oder 128-Bit lang sein (`"180f"`). Sie werden zu kleingeschriebenen 128-Bit-UUIDs mit Bindestrichen normalisiert. Fehlerhafte oder doppelte UUIDs werden abgelehnt.
- **Schlüssel** (`/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/`) sind profillokale Namen. **Operationen benennen eine Characteristic immer über den Schlüssel, nie über die UUID.** Ein unbekannter Schlüssel endet mit `UNKNOWN_CHARACTERISTIC`.
- **Operationen** sind eine nicht leere Liste ohne Duplikate aus `read`, `write`, `writeWithoutResponse`, `notify`, `indicate`. Eine Operation, die der Schlüssel nicht erlaubt, endet mit `OPERATION_NOT_ALLOWED`.
- **Die Reihenfolge der Listen spielt keine Rolle.** `registerProfile` sortiert `operations` und die Listen des Advertisement-Filters in eine feste Reihenfolge; dieselbe Definition mit anders sortierten Listen erneut zu registrieren ist daher idempotent.
- **Grenzen** (`maxReadBytes`, `maxWriteBytes`, `maxNotificationBytes`, 1..512) sind für jede erlaubte Operation Pflicht. Eine Grenze, die Sie für eine nicht erlaubte Operation angeben, muss trotzdem zwischen 1 und 512 liegen. Ein Schreiben über der Grenze endet mit `PAYLOAD_TOO_LARGE`, **bevor** etwas den Reader erreicht. Auch ein gelesener Wert über der Grenze endet mit `PAYLOAD_TOO_LARGE`; eine Benachrichtigung über der Grenze lässt ihren Stream fehlschlagen (siehe [Sitzungen](#sitzungen)).
- **`advertisement`** filtert Scans: Ein Scan liefert nur Advertisements, die jedes gesetzte Kriterium erfüllen (eine der genannten Service-UUIDs, eine der genannten Hersteller-IDs von 0 bis 0xffff, eine der genannten Service-Daten-UUIDs und das Namenspräfix). Ein Filter muss mindestens eines der vier Kriterien setzen, sonst `INVALID_PROFILE`. `serviceDataUuids` listet höchstens 8 UUIDs. Ein Profil ohne Advertisement-Filter kann nicht scannen (`OPERATION_NOT_ALLOWED`).
- **`limits`** legen die Obergrenze des Sitzungs-Leases fest (`maxSessionMs`, 1 ms bis 15 Minuten, Standard 30 s; das Standard-Lease beträgt 30 s oder `maxSessionMs`, falls das kleiner ist) und die Benachrichtigungswarteschlange bis auf 256 (`maxNotificationQueue`, Standard 32). Weil `maxSessionMs` standardmäßig 30 s beträgt, braucht ein `leaseMs` über 30 s `limits.maxSessionMs` im Profil. Werte über den Host-Grenzen werden mit `INVALID_PROFILE` abgelehnt.

Das zurückgegebene Profil ist tief eingefroren. Ungültige Definitionen werfen `PluginBleError('INVALID_PROFILE')` mit einer Meldung, die das Feld nennt, zum Beispiel `services[0].characteristics[1].maxReadBytes: is required for the allowed operations`.

## Reader und Scannen

```ts
const readers = await ble.listReaders();
// [{ readerId: 3, name: 'Werkstatt-Tür', available: true }]

const advertisements = await ble.scan(readers[0].readerId, 'door-lock', {
  durationMs: 5000, // Standard 5 s, maximal 15 s
  signal,
});
// [{ address: 'AA:BB:CC:DD:EE:01', addressType: 'public', rssi: -48, name: 'Lock 12',
//    serviceUuids: ['0000fff0-...'], manufacturerData: [{ companyId: 0x1234, data: Uint8Array }],
//    serviceData: [{ uuid: '0000fff6-...', data: Uint8Array }] }]
```

`listReaders` liefert nur Reader, die ein Administrator für Plugins freigegeben hat. `available` ist true, solange der Reader online ist und seine Firmware Plugin-Bluetooth unterstützt. Es ist false, wenn der Host keinen Transporttreiber hat, der Reader offline ist oder seine Firmware zu alt ist. Ein Reader, der gerade die Sitzung eines anderen Plugins bedient, bleibt `available`.

Ein Reader erledigt **eine BLE-Aufgabe zur Zeit**: einen Scan oder eine Sitzung, für alle Plugins zusammen. Ein `scan` oder `openSession`, während ein anderer Scan oder eine andere Sitzung den Reader nutzt, endet sofort mit `READER_BUSY` (wiederholbar). Es gibt keine Warteschlange. Ein Scan liefert höchstens 32 Advertisements, nach Adresse dedupliziert (auf dem Reader und noch einmal im Host).

`scan` hat eine Frist im Host: Antwortet der Transport nicht innerhalb von `durationMs` plus 5 s, endet der Scan mit `TIMEOUT`. Advertisements, die der Reader fehlerhaft meldet, werden übersprungen; sie lassen den Scan nicht scheitern.

### BLE-Bridges

Eine [Attractap BLE Bridge](attractap/ble-bridge.md) ist ein Reader ohne Display auf einem GL.iNet GL-S10, der nur Bluetooth weiterleitet, für Orte, an denen kein Attractap-Reader in der Nähe des Geräts hängt. Der Host behandelt sie als Reader mit Bluetooth-Fähigkeit: Sie erscheint in `listReaders` und überall dort, wo Reader mit **Bluetooth-Nutzung durch Plugins erlauben** aufgeführt sind, und Ihr Plugin nutzt sie genau wie einen Reader. Eine Codeänderung ist nicht nötig. Bei einer Bridge ist **Bluetooth-Nutzung durch Plugins erlauben** von Anfang an eingeschaltet; ein Administrator kann es wie bei jedem Reader ausschalten.

Wie ein Reader hält eine Bridge **eine BLE-Verbindung zur Zeit**. Sie läuft auf einem klassischen ESP32, bei dem sich WLAN und Bluetooth ein Funkmodul teilen: Über WLAN sind Datenrate und Reichweite geringer als über Ethernet, eine Übertragung in Blöcken dauert also länger. Zeigen Sie Administratoren den RSSI-Wert an, damit sie die Bridge nah genug am Gerät platzieren können.

### Service-Daten

Ein Advertisement kann Service-Daten tragen, also Nutzdaten neben einer Service-UUID. Matter etwa legt Diskriminator, Hersteller und Produkt des Geräts in die Service-Daten des Service `fff6`; ein solches Gerät erscheint gar nicht in `serviceUuids`.

Scanergebnisse und Beobachtungsereignisse enthalten sie als `serviceData: [{ uuid, data }]`:

- **Quellen.** Die Felder der AD-Typen `0x16`, `0x20` und `0x21`. Der Reader meldet höchstens 4 Einträge mit je höchstens 27 Bytes (ein klassisches 31-Byte-Advertisement hat für ein solches Feld Platz). Ein längerer Eintrag wird übersprungen, nie gekürzt.
- **UUIDs** werden wie alle UUIDs zu kleingeschriebenen 128-Bit-UUIDs normalisiert.
- **Filter** über `advertisement.serviceDataUuids` (höchstens 8 UUIDs). Ein Gerät passt, wenn mindestens einer seiner Service-Daten-Einträge eine gelistete UUID nennt. Mindestens eines von `serviceUuids`, `manufacturerIds`, `serviceDataUuids` oder `namePrefix` ist Pflicht.
- **Beobachtungen.** `changed` berücksichtigt auch Service-Daten: Ändert ein Gerät nur seine Service-Daten, meldet es `changed: true` mit den neuen Daten.
- **Fähigkeit.** Firmware, die Service-Daten melden kann, kündigt `READER_FIRMWARE_INFO.capabilities.ble.serviceData: 1` an. Der Host handelt sie aus; hängen Sie Ihre Entscheidung nicht an einer Firmware-Version auf.
- **Alte Firmware.** Ein `scan` mit `serviceDataUuids`-Filter endet mit `READER_UNSUPPORTED` und Detail `no-service-data`; eine Beobachtung meldet den Reader `unsupported` mit diesem Detail. Profile ohne Service-Daten-Filter sind nicht betroffen.
- **Aktualisieren.** Reader und BLE Bridges erhalten Service-Daten mit demselben Firmware-Release; aktualisieren Sie sie über das Netzwerk.

## Advertisement-Beobachtung

Ein Scan ist eine kurze, exklusive Aufgabe. Um Geräte fortlaufend zu verfolgen, zum Beispiel einen Zustand, den ein Gerät in seine Advertising-Daten schreibt, nutzen Sie eine **Advertisement-Beobachtung** (`watch`): Die Reader scannen passiv mit dem Advertisement-Filter Ihres Profils und melden ein Gerät, sobald sich seine Advertising-Nutzdaten ändern, ohne Sitzung und neben Scans und Sitzungen anderer Plugins.

```ts
if (ble.watch) {
  const watch = await ble.watch(
    'sensor',
    async (event) => {
      // { readerId: 3, address: 'AA:BB:CC:DD:EE:01', addressType: 'public', rssi: -61, name: 'dev-1A2B',
      //   serviceUuids: [...], manufacturerData: [{ companyId: 0xffff, data: Uint8Array }],
      //   serviceData: [{ uuid: '0000fff6-...', data: Uint8Array }],
      //   changed: true, receivedAt: Date }
      if (event.changed) await handleState(event);
    },
    {
      readerIds: [3, 4], // optional; Standard: alle für Plugins freigegebenen Reader, auch später freigegebene
      signal, // Abbrechen schließt die Beobachtung
      onReaderStatus: ({ readerId, status, detail }) => log(readerId, status, detail),
    },
  );
  // später: await watch.close();
}
```

- **Funktionserkennung.** `watch` ist in `PluginBleContext` optional: Ältere Hosts haben es nicht. Prüfen Sie `if (ble.watch)` und weichen Sie auf regelmäßige `scan`-Aufrufe aus.
- **Profil.** Das Profil braucht einen `advertisement`-Filter, sonst endet `watch` mit `INVALID_PROFILE`. Ein unbekanntes Profil (oder das eines anderen Plugins) endet mit `PROFILE_NOT_REGISTERED`.
- **Ereignisse.** Der Handler bekommt jedes Advertisement eines passenden Geräts auf den beobachteten Readern. `changed` ist `true`, wenn sich die Nutzdaten (Herstellerdaten, Name, Service-UUIDs oder Service-Daten, nicht der RSSI) von den zuletzt für die Adresse gemeldeten unterscheiden oder der Reader die Adresse zum ersten Mal meldet. Bleiben die Nutzdaten gleich, meldet der Reader das Gerät trotzdem alle 30 s (`PLUGIN_BLE_WATCH_LIMITS.keepaliveMs`) mit `changed: false`, sodass Sie sehen, dass es noch in der Nähe ist. `receivedAt` ist der Empfangszeitpunkt auf dem Server.
- **Serieller Handler.** Der Handler verarbeitet ein Ereignis nach dem anderen. Während er läuft, warten bis zu 64 Ereignisse (`maxQueuedEvents`); darüber hinaus wird das älteste wartende Ereignis verworfen. Halten Sie den Handler kurz und geben Sie längere Arbeit ab. Ein Handler, der eine Ausnahme wirft, wird protokolliert, und die Beobachtung läuft weiter.
- **Reader.** `watch.readers()` liefert den Status jedes Readers der Beobachtung, und `onReaderStatus` wird (seriell) bei jeder Änderung aufgerufen, beginnend mit dem ersten Status jedes Readers:
  - `watching`: Der Reader beobachtet.
  - `offline`: Der Reader ist nicht verbunden. Kommt er zurück, setzt die Beobachtung von selbst fort.
  - `access-denied`: Der Reader ist nicht (mehr) für Plugins freigegeben. Er beginnt zu beobachten, sobald ein Administrator ihn freigibt.
  - `unsupported`: Der Reader kann nicht beobachten, mit einem `detail`: `no-watch-capability` (seine Firmware hat keine Advertisement-Beobachtung; aktualisieren Sie sie), `no-ble-capability` und die anderen Details von `READER_UNSUPPORTED`, `too-many-filters` (der Reader beobachtet bereits so viele verschiedene Filter, wie er kann, für alle Plugins zusammen), `filter-too-large` (der Filter überschreitet die Scanfilter-Grenzen des Readers) oder `no-transport`.
- **Grenzen.** Ein Plugin kann 8 Beobachtungen halten (`PLUGIN_BLE_WATCH_LIMITS.maxWatchesPerPlugin`); eine weitere endet mit `READER_BUSY` (Detail `watch-limit`, wiederholbar, sobald Sie eine geschlossen haben). Beobachtungen mit gleichem Filter teilen sich einen Filter auf dem Reader.
- **Trennung.** Ein Plugin bekommt nur Geräte, die zum Filter seines eigenen Profils passen. Der Host prüft jedes Ereignis noch einmal gegen das Profil, egal, was der Reader als passend gemeldet hat.
- **Ende.** `close()` ist idempotent; `closed` liefert `closed`, `cancelled` (das Signal wurde abgebrochen) oder `shutdown` (Ihr Plugin-Modul wurde zerstört). Wartende Ereignisse werden verworfen.

## Endpunkte

Ein Endpunkt bindet eine Geräteadresse an einem Reader an eines Ihrer Profile. Der Kern speichert ihn, und genau ein Plugin besitzt ihn.

```ts
const endpoint = await ble.createEndpoint({
  readerId: 3,
  address: 'aa:bb:cc:dd:ee:01', // wird zu AA:BB:CC:DD:EE:01 normalisiert
  addressType: 'public',
  profileId: 'door-lock',
  label: 'Werkstatt-Tür', // optional, höchstens 100 Zeichen
});
// endpoint.id ist eine UUID ohne eigene Bedeutung: Speichern Sie sie in Ihren eigenen Datensätzen.

await ble.listEndpoints(); // nur Ihre Endpunkte
await ble.getEndpoint(endpoint.id);
await ble.updateEndpoint(endpoint.id, { label: null, readerId: 4 }); // profileId ist unveränderlich
await ble.deleteEndpoint(endpoint.id);
```

- `profileId` muss von **Ihrem** Plugin registriert sein, sonst `PROFILE_NOT_REGISTERED`.
- Der Reader muss existieren und freigegeben sein: `READER_NOT_FOUND` oder `READER_ACCESS_DENIED`.
- Eine physische Adresse gehört höchstens einem Plugin; ein anderes Plugin, das sie bindet, erhält `ENDPOINT_CONFLICT`. Ein Plugin darf dieselbe Adresse an mehreren Readern binden, aber nur einmal pro Reader.
- Die Endpunkt-ID eines anderen Plugins verhält sich genau wie eine fehlende (`ENDPOINT_NOT_FOUND`), sodass die Existenz von Endpunkten nie durchsickert.
- Endpunkte werden entfernt, wenn ihr Reader gelöscht wird und wenn die Daten Ihres Plugins gelöscht werden (beim
  Deinstallieren oder später). Das Deinstallieren mit behaltenen Daten schließt Ihre Sitzungen und behält Ihre Endpunkte.

## Sitzungen

```ts
const result = await ble.withSession(
  endpoint.id,
  async (session) => {
    const events = await session.subscribe('status');
    await session.write('command', Uint8Array.of(0x01));
    const confirmation = await events.next({ timeoutMs: 3000 });
    await session.unsubscribe('status');
    return confirmation.value;
  },
  { leaseMs: 20_000 },
);
```

```mermaid
sequenceDiagram
  accTitle: Was während einer Sitzung geschieht
  participant P as Ihr Plugin
  participant R as Reader
  participant D as Gerät
  P->>R: Sitzung öffnen
  R->>D: verbinden
  P->>R: „status“ abonnieren
  P->>R: „command“ schreiben
  R->>D: schreiben
  D-->>R: Benachrichtigung
  R-->>P: next() hat den Wert
  P->>R: Funktion ist zu Ende
  R->>D: trennen
```

`openSession(endpointId, { signal, leaseMs, connectTimeoutMs })` liefert eine Sitzung; `withSession` öffnet eine, führt Ihre Funktion aus und **schließt die Sitzung immer**, auch wenn Ihre Funktion wirft oder das Signal abbricht. Bevorzugen Sie es.

| Eigenschaft/Methode                           | Verhalten                                                                                                                                                                                                                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `endpointId`                            | Identifizieren Sitzung und Endpunkt.                                                                                                                                                                                                                                       |
| `mtu`                                         | Die ausgehandelte ATT-MTU (23..517). Ein Schreiben ohne Antwort trägt höchstens `mtu - 3` Bytes; mehr endet mit `PAYLOAD_TOO_LARGE` (Detail `exceeds-mtu`). Schreiben mit Antwort nutzt bis zur Profilgrenze das Long-Write-Verfahren.                                     |
| `read(key, { signal, timeoutMs })`            | Liest eine Characteristic; liefert eine Kopie der Bytes.                                                                                                                                                                                                                   |
| `write(key, value, { withoutResponse, ... })` | Schreibt. Ein leerer Wert endet mit `INVALID_ARGUMENT`. `withoutResponse` braucht die Operation `writeWithoutResponse`, sonst ist `write` nötig; ein Schlüssel, der nur `writeWithoutResponse` erlaubt, braucht also `{ withoutResponse: true }`. Für Massenübertragungen. |
| `subscribe(key, { signal })`                  | Startet Benachrichtigungen (`notify` oder `indicate`). Liefert einen Stream mit `next({ timeoutMs, signal })`, einem asynchronen Iterator und `unsubscribe()`.                                                                                                             |
| `unsubscribe(key)`                            | Beendet ein Abonnement. Ohne Abonnement passiert nichts.                                                                                                                                                                                                                   |
| `close()`                                     | Idempotent. Trennt die Verbindung und beendet die Sitzung.                                                                                                                                                                                                                 |
| `closed`                                      | Ein Promise, das mit `{ reason }` aufgelöst wird (nie abgelehnt), sobald die Sitzung endete und der Host die Verbindung getrennt hat.                                                                                                                                      |

Regeln:

- **Eine offene Sitzung pro Endpunkt.** Ein zweites `openSession` endet mit `ENDPOINT_BUSY` (wiederholbar). Es gibt keine Warteschlange.
- **Eine Sitzung pro Reader.** Ein Reader hält eine BLE-Verbindung zur Zeit, für alle Plugins. Solange eine Sitzung oder ein Scan ihn nutzt, enden `openSession` und `scan` über diesen Reader mit `READER_BUSY` (wiederholbar). Eine lange Sitzung, etwa ein Firmware-Update eines Geräts, blockiert den Reader für alle Plugins, bis sie endet. Halten Sie Sitzungen deshalb so kurz, wie die Aufgabe es erlaubt.
- **Schreiben ohne Antwort läuft im Pipelining.** `write(..., { withoutResponse: true })` ist erledigt, sobald die Reader-Verbindung den Schreibvorgang in Reihenfolge eingereiht hat, nicht erst nach einem Roundtrip. So bleiben große Übertragungen schnell. Scheitert einer davon später am Reader, endet das nächste `read`, `write` oder `subscribe`, das Ihr Plugin in der Sitzung startet, mit dem Code dieses Fehlers. Folgt keine solche Operation, wird der Fehler nur beim Schließen der Sitzung protokolliert; Ihr Plugin erfährt nichts davon. Beenden Sie eine Übertragung mit einer Operation, die eine Antwort hat (ein Schreiben mit Antwort, ein Lesen oder die Bestätigungs-Benachrichtigung des Geräts), um zu wissen, dass sie angekommen ist. Teilen Sie große Daten in Stücke von `session.mtu - 3` Bytes, höchstens `maxWriteBytes` der Characteristic.
- **Operationen laufen nacheinander in der Reihenfolge der Aufrufe.**
- **Benachrichtigungen** kommen pro Abonnement in Reihenfolge und nur bei der besitzenden Sitzung an, in einer begrenzten Warteschlange (Standard 32, Profilmaximum 256). Verarbeiten Sie sie zügig. Wer einen bereits abonnierten Schlüssel erneut abonniert, erhält `INVALID_ARGUMENT`.
- **Ein fehlschlagender Stream verwirft nie stillschweigend Daten.** Läuft die Warteschlange über, verwirft der Host die wartenden Benachrichtigungen und lässt den Stream sofort mit `NOTIFICATION_OVERFLOW` fehlschlagen. Eine Benachrichtigung über `maxNotificationBytes` lässt den Stream ebenso mit `PAYLOAD_TOO_LARGE` fehlschlagen. Jedes wartende und spätere `next()` endet dann mit diesem Code, die Sitzung bleibt offen. Rufen Sie `session.unsubscribe(key)` auf und abonnieren Sie erneut, um fortzufahren.
- **Wie ein Stream endet.** Der asynchrone Iterator endet ohne Fehler, wenn der Stream beendet wird oder die Sitzung regulär schließt (`close()`, Lease-Ablauf, Entzug der Freigabe, Herunterfahren). Er wirft, wenn das Gerät die Verbindung trennt (`DISCONNECTED`), bei einem Überlauf und bei einer zu großen Benachrichtigung. `stream.unsubscribe()` bewirkt wie das Verlassen einer `for await`-Schleife nichts mehr, sobald der Stream geendet hat oder die Sitzung geschlossen ist. Es beendet immer nur diesen Stream, nie ein neueres Abonnement auf demselben Schlüssel.
- **Nach `close`** enden alle weiteren Operationen mit `SESSION_CLOSED`. Operationen, die beim Schließen noch liefen, enden sofort und genau einmal: mit `DISCONNECTED`, wenn das Gerät die Verbindung trennte, mit `CANCELLED`, wenn das an `openSession` übergebene Signal abbrach, sonst mit `SESSION_CLOSED`.
- **`closed` wartet auf das Trennen.** Es wird erst aufgelöst, wenn der Host die Verbindung getrennt hat (begrenzt durch eine Frist im Host). Eine neue Sitzung direkt danach zu öffnen, scheitert deshalb nicht mit `ENDPOINT_BUSY`. Nach einer Zeitüberschreitung beim Verbinden oder einem abgebrochenen Öffnen bleibt der Endpunkt belegt (`ENDPOINT_BUSY`, wiederholbar), bis der Verbindungsversuch des Readers beendet ist, höchstens 10 s.
- **Gründe in `closed`:** `closed`, `lease-expired`, `cancelled`, `disconnected`, `reader-access-revoked`, `endpoint-deleted`, `shutdown`, `error`.
- **Abbruch.** `scan`, `openSession`, `withSession`, `read`, `write`, `subscribe` und `next` akzeptieren ein `AbortSignal`. Ein Abbruch beendet den wartenden Aufruf mit `CANCELLED`. Bricht das Signal ab, das Sie an `openSession` übergeben haben, schließt die Sitzung. Eine Operation mit Zeitüberschreitung oder Abbruch schließt die Sitzung **nicht**, es sei denn, der Transport meldet die Verbindung als verloren. An einem echten Reader erreicht der Abbruch den Reader: Ein Scan stoppt, ein laufender Verbindungsaufbau wird abgebrochen und der Reader freigegeben. Ein Lese- oder Schreibvorgang, den das Funkmodul schon begonnen hat, lässt sich nicht mittendrin abbrechen: Ihr Aufruf endet sofort, der Reader verwirft das späte Ergebnis, und die nächste Operation beginnt, sobald das Funkmodul fertig ist.

## Fehler

Jeder Fehler ist ein `PluginBleError` mit stabilem `code`, einem `retryable`-Flag, optional `operation` und optional `detail`. `detail` ist eine unbedenkliche Diagnose und enthält nie Nutzdaten-Bytes. Berechtigungsfehler bleiben `PluginPermissionError`. Validierungsfehler (`INVALID_PROFILE`, `INVALID_ARGUMENT`) nennen das betroffene Feld in der Meldung. `retryable` bedeutet, dass ein späterer Versuch gelingen kann, nicht, dass Sie sofort wiederholen sollen: Warten Sie zwischen den Versuchen.

| Code                     | Wiederholbar | Bedeutung                                                                                        |
| ------------------------ | ------------ | ------------------------------------------------------------------------------------------------ |
| `NOT_READY`              | ja           | Der Host hat den Start noch nicht abgeschlossen.                                                 |
| `TRANSPORT_UNAVAILABLE`  | ja           | Der Host läuft ohne Reader-Transport (zum Beispiel ein Test-Host).                               |
| `READER_NOT_FOUND`       | nein         | Der Reader existiert nicht.                                                                      |
| `READER_ACCESS_DENIED`   | nein         | Ein Administrator hat den Reader nicht für Plugins freigegeben.                                  |
| `READER_OFFLINE`         | ja           | Der Reader ist nicht verbunden oder unterstützt gerade kein BLE.                                 |
| `READER_UNSUPPORTED`     | nein         | Die Firmware des Readers unterstützt kein Plugin-BLE (`detail` nennt den Grund).                 |
| `READER_BUSY`            | ja           | Ein anderer Scan oder eine andere Sitzung nutzt den Reader, oder er aktualisiert seine Firmware. |
| `PROFILE_NOT_REGISTERED` | nein         | Ihr Plugin hat dieses Profil in diesem Prozess nicht registriert.                                |
| `PROFILE_CONFLICT`       | nein         | Unter dieser ID ist bereits eine andere Definition registriert.                                  |
| `INVALID_PROFILE`        | nein         | Die Profildefinition ist ungültig.                                                               |
| `INVALID_ARGUMENT`       | nein         | Ein Argument ist ungültig (die Meldung nennt das Feld).                                          |
| `ENDPOINT_NOT_FOUND`     | nein         | Der Endpunkt existiert nicht oder gehört einem anderen Plugin.                                   |
| `ENDPOINT_CONFLICT`      | nein         | Die Adresse ist bereits gebunden (an ein anderes Plugin oder an diesem Reader).                  |
| `ENDPOINT_BUSY`          | ja           | Der Endpunkt hat bereits eine offene Sitzung.                                                    |
| `UNKNOWN_CHARACTERISTIC` | nein         | Der Schlüssel ist nicht im Profil.                                                               |
| `OPERATION_NOT_ALLOWED`  | nein         | Das Profil erlaubt diese Operation für den Schlüssel (oder das Scannen) nicht.                   |
| `PAYLOAD_TOO_LARGE`      | nein         | Nutzdaten überschreiten ihre Profilgrenze.                                                       |
| `TIMEOUT`                | ja           | Eine Frist ist abgelaufen.                                                                       |
| `CANCELLED`              | nein         | Der Aufruf wurde über sein `AbortSignal` abgebrochen.                                            |
| `SESSION_CLOSED`         | nein         | Die Sitzung ist geschlossen.                                                                     |
| `DEVICE_NOT_FOUND`       | ja           | Das Gerät wurde in der Nähe des Readers nicht gefunden.                                          |
| `CONNECTION_FAILED`      | ja           | Der Verbindungsaufbau ist fehlgeschlagen.                                                        |
| `DISCONNECTED`           | ja           | Das Gerät hat die Verbindung getrennt.                                                           |
| `GATT_ERROR`             | nein         | Das Gerät antwortete mit einem GATT-Fehler.                                                      |
| `NOTIFICATION_OVERFLOW`  | nein         | Die Benachrichtigungswarteschlange ist übergelaufen.                                             |
| `INTERNAL`               | nein         | Ein unerwarteter Host-Fehler. Die Meldung enthält nie Nutzdaten.                                 |

## Grenzwerte

| Grenze                                        | Standard     | Maximum                                                      |
| --------------------------------------------- | ------------ | ------------------------------------------------------------ |
| Operations-Timeout (`timeoutMs`)              | 10 s         | 60 s                                                         |
| Verbindungs-Timeout (`connectTimeoutMs`)      | 15 s         | 60 s                                                         |
| Sitzungs-Lease (`leaseMs`)                    | 30 s         | `maxSessionMs` des Profils (Standard 30 s), höchstens 15 min |
| Scandauer (`durationMs`)                      | 5 s          | 15 s                                                         |
| Benachrichtigungswarteschlange pro Abonnement | 32           | 256 (`maxNotificationQueue` des Profils)                     |
| Nutzdaten pro Characteristic                  | -            | 1..512 Bytes, im Profil festgelegt                           |
| ATT-MTU (`session.mtu`)                       | ausgehandelt | 23..517                                                      |
| Endpunkt-Bezeichnung                          | -            | 100 Zeichen                                                  |
| Advertisement-Beobachtungen pro Plugin        | -            | 8 (`PLUGIN_BLE_WATCH_LIMITS.maxWatchesPerPlugin`)            |
| Wartende Ereignisse pro Beobachtung           | -            | 64; darüber hinaus wird das älteste verworfen                |

Werte über einer Grenze werden mit `INVALID_ARGUMENT` abgelehnt (in einem Profil mit `INVALID_PROFILE`); sie werden nie stillschweigend gekürzt. Die Konstanten sind als `PLUGIN_BLE_LIMITS` exportiert.

Echte Reader setzen zusätzlich diese Grenzen:

| Grenze                                   | Maximum                                                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Scanfilter (`advertisement` des Profils) | 8 Service-UUIDs, 8 Service-Daten-UUIDs, 8 Hersteller-IDs, Namenspräfix von 64 Bytes (UTF-8); ein größerer Filter endet mit `INVALID_ARGUMENT` |
| Characteristics pro Profil               | 16 (mehr enden mit `READER_UNSUPPORTED`, Detail `allowlist-too-large:<n>`)                                                                    |
| Wartende Anfragen pro Reader             | 16, der kleinere Wert aus der Host-Grenze (32) und der Grenze, die die Firmware meldet; mehr enden mit `READER_BUSY`, Detail `queue-full`     |
| Benachrichtigungspuffer auf dem Reader   | 128 Benachrichtigungen oder 32 KiB pro Sitzung                                                                                                |
| Filter der Advertisement-Beobachtung     | 8 verschiedene Filter pro Reader, für alle Plugins zusammen (wie die Firmware meldet); weitere melden `unsupported`, `too-many-filters`       |
| Ereignisse der Advertisement-Beobachtung | höchstens 20 pro Sekunde und Reader (wie die Firmware meldet); der Host verwirft Ereignisse weit über der gemeldeten Rate                     |

Ein beworbener Name ist höchstens 31 Bytes lang; ein längeres Namenspräfix passt deshalb nie.

## Echte Reader

Die Reader-Firmware (2.5.0 oder neuer) meldet Plugin-Bluetooth beim Verbinden an. Host und Reader setzen die Regeln beide durch:

- **Kompatibilität.** Ein Reader ohne diese Fähigkeit oder mit einer Protokollversion, die der Host nicht unterstützt, lässt `scan` und `openSession` mit `READER_UNSUPPORTED` enden. `detail` ist `no-ble-capability`, `no-service-data`, `protocol-version:<n>` oder `missing-operation:<op>`. `no-service-data` bedeutet, dass die Firmware keine Service-Daten melden kann, und nur Profile mit einem `serviceDataUuids`-Filter werden abgelehnt. Ein Profil mit mehr Characteristics, als der Reader annimmt (16), endet mit `READER_UNSUPPORTED`, Detail `allowlist-too-large:<n>`. In den ersten Fällen hilft ein Firmware-Update des Readers (OTA vom Server).
- **Durchsetzung am Reader.** Mit jeder Sitzung schickt der Host dem Reader das Profil als Allowlist: die gebundene Adresse und je Characteristic den Service, die Operationen und die Größenlimits. Der Reader lehnt alles andere ab, bevor er das Funkmodul benutzt. Das schützt vor Fehlern im Host, nicht vor einem kompromittierten Server, der jede beliebige Allowlist schicken könnte.
- **Fristen am Reader.** Der Reader hält eigene Fristen und trennt das Gerät deshalb selbst, wenn der Server schweigt:
  - Jede Operation hat am Reader eine Frist von ihrem `timeoutMs` plus 2 s. Eine Operation, die sie überschreitet, endet mit `TIMEOUT`, und die Sitzung bleibt offen, wie im Host.
  - Der Reader beendet die Sitzung selbst nur, wenn eine GATT-Operation im Funk-Stack hängt (etwa 35 s) oder wenn sein Lease abläuft (Ihr Lease plus 10 s, gezählt ab dem Aufbau der Verbindung).
  - Verliert der Reader die Verbindung zum Server, trennt er das Gerät sofort.
- **Bytes vom Reader** prüft der Host, bevor er sie dekodiert. Ein gelesener Wert über seiner Grenze endet mit `PAYLOAD_TOO_LARGE` (Detail `max-read`), ein fehlerhafter (falsche Kodierung oder kein Wert) mit `INTERNAL` (Detail `malformed-result`).
- **Benachrichtigungen** puffert der Reader (128 Benachrichtigungen oder 32 KiB pro Sitzung) und leitet sie in Reihenfolge mit einer Sequenznummer weiter. Jeder Fehler lässt den Stream scheitern:
  - ein voller Puffer am Reader: `NOTIFICATION_OVERFLOW` (Detail `reader-buffer`); eine volle Warteschlange des Hosts für das Abonnement: `NOTIFICATION_OVERFLOW`;
  - eine Benachrichtigung über `maxNotificationBytes`: `PAYLOAD_TOO_LARGE` (Detail `max-notification`);
  - eine Lücke oder ein Duplikat in der Sequenz oder eine fehlerhafte Benachrichtigung: `INTERNAL` (Detail `malformed-notification`).

  Nichts geht stillschweigend verloren.

- **Diagnose.** Funkfehler werden auf die Codes oben abgebildet; `detail` enthält den Rohgrund als sicheren Text, zum Beispiel `nimble:rc=13`, `hci:0x3e`, `att:0x0a` oder `reason:0x08`. `READER_OFFLINE` hat diese Details:
  - `firmware-info-pending`: Der Reader ist verbunden, hat seine Firmware aber noch nicht gemeldet. Versuchen Sie es kurz danach erneut.
  - `ble-init-failed`: Der Reader konnte seinen Bluetooth-Stack nicht starten. Starten Sie den Reader neu, wenn der Fehler bleibt.
  - kein Detail: Der Reader ist nicht verbunden (ein nicht gekoppelter Reader verbindet sich nie; siehe [Vertrauensgrenze](#vertrauensgrenze)).
- **Latenz.** Jede Operation, auf die Sie warten, läuft vom Server zum Reader und zurück, über WLAN typischerweise 0,2 s (Reader-Firmware 2.5.1 oder neuer; davor 0,3 s). Ein Protokoll, das nach jedem Stück auf eine Bestätigung wartet, ist durch diesen Roundtrip begrenzt: Mit 512-Byte-Stücken, die jeweils per Benachrichtigung bestätigt werden, erreicht es etwa 2,7 KiB/s (vor 2.5.1: 1,8 KiB/s). Schicken Sie große Datenmengen als Schreiben ohne Antwort in Stücken von `session.mtu - 3` Bytes (höchstens `maxWriteBytes` der Characteristic) und lassen Sie mehrere Stücke unbestätigt: mit 8 offenen Stücken erreicht dieselbe Übertragung etwa 18 KiB/s (vor 2.5.1: 12 KiB/s), rund 1 MB pro Minute.
- **Abbrechen auf dem Reader.** Ein abgebrochener `scan` oder `openSession` endet sofort, aber der Reader bleibt belegt, bis er die abgebrochene Anfrage beantwortet hat (der Abbruch selbst hat keine Antwort), meist einen Roundtrip lang (0,2 s; vor Firmware 2.5.1 0,3 s). Ein `scan` oder `openSession` in diesem Fenster endet mit `READER_BUSY` (wiederholbar); versuchen Sie es nach einer kurzen Pause erneut.
- **Firmware-Updates.** Startet ein Reader ein Firmware-Update, beendet er seine BLE-Sitzung (`disconnected`) und lehnt neue BLE-Arbeit bis zum Neustart mit `READER_BUSY` (Detail `ota`) ab.

## Pflichten beim Aufräumen

Ihr Plugin sollte:

- `withSession` nutzen oder jede geöffnete Sitzung in einem `finally`-Block schließen.
- Streams beenden, die es nicht mehr liest, und `closed` auswerten, um zu erfahren, warum eine Sitzung endete.
- Endpunkte löschen, die nicht mehr gebraucht werden (zum Beispiel wenn jemand das Schloss im Plugin entfernt).
- **Nie Nutzdaten-Bytes, Schlüssel oder Zugangsdaten protokollieren.** Protokollieren Sie Operationsnamen und Ergebnisse.
- Sitzungs-Leases kurz halten. Lange Leases sind für lange Übertragungen gedacht, etwa Firmware-Updates.

Der Host räumt für Sie auf:

| Ereignis                                                                                                                                                    | Was passiert                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Ihr Plugin-Modul wird zerstört                                                                                                                              | Seine Sitzungen und Beobachtungen schließen mit `shutdown`. Endpunkte bleiben.                                          |
| Ein Administrator schaltet **Bluetooth-Nutzung durch Plugins erlauben** am Reader aus                                                                       | Seine Sitzungen schließen mit `reader-access-revoked`. Endpunkte bleiben. Beobachtungen melden ihn als `access-denied`. |
| Ein Reader wird gelöscht                                                                                                                                    | Sitzungen schließen mit `reader-access-revoked`; seine Endpunkte werden gelöscht.                                       |
| Ein Endpunkt wird gelöscht oder sein Reader, seine Adresse oder sein Adresstyp ändert sich (eine reine Änderung der Bezeichnung lässt die Sitzung bestehen) | Seine Sitzung schließt mit `endpoint-deleted`.                                                                          |
| Ein Lease läuft ab                                                                                                                                          | Die Sitzung schließt mit `lease-expired`.                                                                               |
| Ihr Plugin wird deinstalliert                                                                                                                               | Seine Sitzungen und Beobachtungen schließen. Seine Endpunkte bleiben, außer seine Daten werden ebenfalls gelöscht.      |

Jedes Schließen bricht wartende Operationen und Abonnements ab, weist den Transport zum Trennen an und beendet jedes wartende Promise genau einmal.

## Testen mit dem Fake

`createFakeBleHost` ist ein deterministischer Fake des Hosts. Er braucht weder Nest noch Datenbank oder Netzwerk, nutzt dieselbe Validierung, dieselben Fehlercodes und dieselben Schließgründe wie der Host und bewegt die Zeit nur, wenn Sie `advance` aufrufen. Mehrere Plugins können sich einen Fake-Host teilen, sodass sich Verhalten zwischen Plugins testen lässt.

```ts
import { createFakeBleHost } from '@attraccess/plugins-backend-sdk';

it('entsperrt und wartet auf die Bestätigung', async () => {
  const host = createFakeBleHost();
  host.addReader({ readerId: 1, name: 'Tür-Reader', allowPluginBle: true });
  host.addPeripheral({
    readerId: 1,
    address: 'AA:BB:CC:00:00:01',
    addressType: 'public',
    advertisement: { name: 'Lock 1', serviceUuids: ['fff0'] },
    characteristics: {
      fff1: { onWrite: () => host.notify('AA:BB:CC:00:00:01', 'fff2', Uint8Array.of(2)) },
      fff2: { value: Uint8Array.of(1) },
    },
  });

  const ble = host.contextFor('my-plugin');
  ble.registerProfile({
    id: 'door-lock',
    advertisement: { serviceUuids: ['fff0'] },
    services: [
      {
        uuid: 'fff0',
        characteristics: [
          { key: 'command', uuid: 'fff1', operations: ['write'], maxWriteBytes: 20 },
          { key: 'status', uuid: 'fff2', operations: ['read', 'notify'], maxReadBytes: 4, maxNotificationBytes: 20 },
        ],
      },
    ],
  });
  const [found] = await ble.scan(1, 'door-lock');
  const endpoint = await ble.createEndpoint({
    readerId: 1,
    address: found.address,
    addressType: found.addressType,
    profileId: 'door-lock',
  });

  const confirmation = await ble.withSession(endpoint.id, async (session) => {
    const events = await session.subscribe('status');
    await session.write('command', Uint8Array.of(1));
    const first = (await events.next()).value[0];
    await session.unsubscribe('status');
    return first;
  });

  expect(confirmation).toBe(2);
  expect(host.transcript.map((entry) => entry.op)).toEqual([
    'scan',
    'connect',
    'subscribe',
    'write',
    'unsubscribe',
    'disconnect',
  ]);
});
```

Bedienfläche des Fake-Hosts:

| Eigenschaft/Methode                                 | Zweck                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contextFor(pluginId)`                              | Ein `PluginBleContext` für ein Plugin.                                                                                                                                                                                                                                                                                                                                |
| `addReader(reader)`, `setReaderAccess(id, allowed)` | Reader (`readerId`, `name`, `allowPluginBle?`, `available?`) und die Administrator-Freigabe (Standard aus).                                                                                                                                                                                                                                                           |
| `removeReader(id)`                                  | Löscht einen Reader: Sitzungen schließen mit `reader-access-revoked`, seine Endpunkte werden gelöscht.                                                                                                                                                                                                                                                                |
| `setReaderAvailable(id, available)`                 | `false`: Scans und Sitzungen am Reader scheitern mit `READER_OFFLINE`.                                                                                                                                                                                                                                                                                                |
| `setTransportAvailable(available)`                  | `false`: ein Host ohne Transport (`TRANSPORT_UNAVAILABLE`).                                                                                                                                                                                                                                                                                                           |
| `setReaderSupported(id, supported, detail?)`        | `false`: Reader-Firmware ohne Plugin-BLE; Scans und Sitzungen scheitern mit `READER_UNSUPPORTED` und `detail` (Standard `no-ble-capability`).                                                                                                                                                                                                                         |
| `setReaderServiceDataSupported(id, supported)`      | `false`: Reader-Firmware ohne Service-Daten; Scans mit `serviceDataUuids`-Filter und Beobachtungen darauf scheitern mit `READER_UNSUPPORTED` bzw. melden `unsupported`, Detail `no-service-data`; Advertisements tragen keine Service-Daten.                                                                                                                          |
| `setMtu(mtu)`                                       | Die ATT-MTU künftig geöffneter Verbindungen (Standard 247, auch als `createFakeBleHost({ mtu })`).                                                                                                                                                                                                                                                                    |
| `addPeripheral(peripheral)`                         | Ein Gerät: `readerId` oder `readerIds`, `address`, `addressType`, `advertisement`, `characteristics`. Characteristics werden über ihre UUID angegeben und nehmen `value`, `onRead`, `onWrite` und `delayMs`.                                                                                                                                                          |
| `notify(address, uuid, bytes)`                      | Das Gerät sendet eine Benachrichtigung.                                                                                                                                                                                                                                                                                                                               |
| `disconnect(address)`                               | Das Gerät trennt die Verbindung: Sitzungen schließen mit `disconnected`.                                                                                                                                                                                                                                                                                              |
| `failNext(op, code, { detail })`                    | Das nächste `scan`, `connect`, `read`, `write`, `subscribe`, `unsubscribe` oder `disconnect` schlägt fehl.                                                                                                                                                                                                                                                            |
| `advance(ms)`                                       | Bewegt die manuelle Uhr: löst Timeouts und Lease-Ablauf aus. Es werden keine echten Timer genutzt.                                                                                                                                                                                                                                                                    |
| `transcript`, `openSessions()`                      | Jedes validierte Primitiv, das den Transport erreichte, der Reihe nach, und die offenen Sitzungen.                                                                                                                                                                                                                                                                    |
| `createFakeBleHost({ ready })`, `setReady(ready)`   | Simuliert Aufrufe vor dem Host-Start (`NOT_READY`).                                                                                                                                                                                                                                                                                                                   |
| `createFakeBleHost({ startTime })`                  | Startzeit der Fake-Uhr in ms seit 1970 (Standard 2026-01-01T00:00:00Z).                                                                                                                                                                                                                                                                                               |
| `shutdownPlugin(pluginId)`                          | Das Plugin-Modul wird zerstört: Seine Sitzungen und Beobachtungen schließen mit `shutdown`.                                                                                                                                                                                                                                                                           |
| `uninstallPlugin(pluginId)`                         | Das Plugin wird mit gelöschten Daten deinstalliert: Seine Sitzungen und Beobachtungen schließen, seine Endpunkte werden gelöscht.                                                                                                                                                                                                                                     |
| `advertise(readerId, advertisement, { changed? })`  | Der Reader sieht ein Advertisement (`address`, `addressType?`, `name?`, `rssi?`, `serviceUuids?`, `manufacturerData?`, `serviceData?`): Beobachtungen mit passendem Profil bekommen ein Ereignis. `changed` ist standardmäßig, ob sich die Nutzdaten von den zuletzt für die Adresse gemeldeten unterscheiden; mit `false` simulieren Sie eine Lebenszeichen-Meldung. |
| `setReaderWatchSupported(id, supported, detail?)`   | `false`: Reader-Firmware ohne Advertisement-Beobachtung; Beobachtungen melden den Reader als `unsupported` mit `detail` (Standard `no-watch-capability`).                                                                                                                                                                                                             |
| `openWatches()`                                     | Die offenen Beobachtungen (`id`, `pluginId`, `profileId`).                                                                                                                                                                                                                                                                                                            |

Um einen Timeout zu testen, geben Sie einer Characteristic ein `delayMs`, das länger als der Timeout ist, starten den Aufruf und rufen dann `await host.advance(timeoutMs)` auf.

Um eine Advertisement-Beobachtung zu testen, starten Sie sie und lassen dann einen Reader ein Gerät melden. `setReaderAccess`, `setReaderAvailable` und `setReaderSupported` ändern den Reader-Status offener Beobachtungen wie auf einem echten Host:

```ts
const events: PluginBleWatchEvent[] = [];
const watch = await ble.watch!('sensor', (event) => void events.push(event));
await host.advertise(1, {
  address: 'AA:BB:CC:00:00:01',
  name: 'dev-1',
  manufacturerData: [{ companyId: 0xffff, data: Uint8Array.of(1) }],
});
await host.advertise(1, {
  address: 'AA:BB:CC:00:00:01',
  name: 'dev-1',
  manufacturerData: [{ companyId: 0xffff, data: Uint8Array.of(1) }],
});
expect(events.map((event) => event.changed)).toEqual([true, false]);
host.setReaderAvailable(1, false);
expect(watch.readers()).toEqual([{ readerId: 1, status: 'offline' }]);
```

## Der Fake und echte Reader

Der Fake nutzt dieselbe Validierung, dieselben Fehlercodes und dieselben Schließgründe wie der Host. Was Ihr Plugin am Fake lernt, gilt deshalb auch an einem echten Reader. Dafür brauchen Sie drei Dinge:

- Firmware 2.5.0 oder neuer;
- **Bluetooth-Nutzung durch Plugins erlauben**, von einem Administrator eingeschaltet;
- für Profile mit Service-Daten-Filter eine Firmware, die `capabilities.ble.serviceData` meldet.
