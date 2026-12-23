# Kartenauthentifizierung für Plugins

<!-- llms-description: Wie Backend-Plugins mit CARD_AUTHENTICATION eine NFC-Karte an ihrem Gerät über einen Kartenkanal authentifizieren lassen: Grenzwerte, Fehlergründe, BLE-Beispiel. -->

Ihr Plugin hat ein eigenes Gerät, das Karten lesen kann, etwa ein Terminal, eine Türeinheit oder ein Maschinenpanel. Jemand hält eine Karte daran. Wem gehört sie, und ist sie echt? Das beantwortet Attraccess für Sie. An einem Attractap registrierte Karten funktionieren an Ihrem Gerät genauso, und Ihr Plugin sieht nie einen Schlüssel.

```mermaid
sequenceDiagram
  accTitle: Wie eine Karte am Gerät eines Plugins geprüft wird
  participant C as Karte an Ihrem Gerät
  participant P as Ihr Plugin
  participant A as Attraccess
  C->>P: UID
  P->>A: authenticate(uid, device, channel)
  loop einige Male
    A->>P: exchange(apdu)
    P->>C: leitet sie weiter
    C-->>P: Antwort
    P-->>A: leitet sie zurück
  end
  A-->>P: Karte 5 von Benutzer 34 oder ein Grund
```

Eine Nachricht an die Karte heißt **APDU**. Ihr Teil ist der **Kartenkanal**: eine Funktion, die eine APDU an die Karte weiterleitet und die Antwort Byte für Byte zurückgibt.

## In Kürze

1. Ergänzen Sie `CARD_AUTHENTICATION` unter `permissions` in Ihrem Manifest.
2. Schreiben Sie den Kartenkanal für Ihr Gerät.
3. Rufen Sie `authenticate` auf, wenn eine Karte ankommt.

```ts
const result = await context.cards.authenticate({
  uid: '04a1b2c3d4e5f6',
  device: 'terminal-1',
  channel: { exchange: (apdu, { signal }) => myTerminal.sendToCard(apdu, signal) },
});
if (result.ok) console.log(`Das ist Benutzer ${result.card.userId}`);
else console.log(`Abgelehnt: ${result.reason}`);
```

`myTerminal` steht für Ihren eigenen Code, der mit dem Gerät spricht.

## Vertrauensgrenze

| Ihr Plugin verantwortet                                           | Der Kern verantwortet                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| Das Gerät, seine Verbindung (BLE, seriell, Netzwerk) und Framing  | Kartenschlüssel, Sitzungsschlüssel und Secure Messaging             |
| Die UID melden und APDUs und Antworten Byte für Byte weiterleiten | Kartentyp-Erkennung und die Entscheidung, ob die Karte echt ist     |
| Zugriffsentscheidungen nach der Authentifizierung                 | Grenzwerte, Timeouts und das serverweite Budget für Kartengespräche |

Kartenschlüssel und Sitzungsschlüssel verlassen die API nie. Das Plugin sieht nur die APDUs, die Attraccess sendet, und
die Antworten der Karte; beide sind durch das Secure Messaging der Karte geschützt. Das Ergebnis enthält `id`, `uid` und
`userId` der Karte, sonst nichts; für ein Plugin mit `READER_DEVICES` zusätzlich `authentication` (siehe unten).

> [!WARNING]
> Solange ein Administrator [UID-only-Karten](attractap/rfid-cards.md#uid-only-karten-unsicher) erlaubt, wird eine UID, die
> zu einer UID-only-Karte gehört, allein anhand der UID akzeptiert: Attraccess sendet kein APDU, und `exchange` wird nie
> aufgerufen. Solche Karten lassen sich kopieren; werten Sie dieses Ergebnis daher schwächer als das einer sicheren Karte.
> Sichere Karten weisen immer ihren Schlüssel nach.

## Berechtigung

Deklarieren Sie `CARD_AUTHENTICATION` im Manifest. Administratoren sehen die Berechtigung bei der Installation auf der
Plugins-Seite. Das SDK beschreibt sie so: _„Authenticate NFC cards held to the plugin's own devices with the Attraccess
card keys (UID-only cards, while an administrator allows them, by their UID alone). The plugin receives the card and
its owner, never the keys.“_

```json
{
  "permissions": ["CARD_AUTHENTICATION", "ACCESS_RESOURCES"]
}
```

Ohne die Berechtigung wirft das Lesen von `context.cards` einen `PluginPermissionError`. `context.cards` ist im Typ
optional, weil ältere Hosts es nicht anbieten; ein solcher Host wirft einen Fehler „unavailable in this host“.

## Verwendung

```ts
import type { PluginCardChannel, PluginContext } from '@attraccess/plugins-backend-sdk';

async function onCardPresented(
  context: PluginContext,
  deviceId: string,
  uid: string,
  channel: PluginCardChannel,
  resourceId: number,
) {
  const cards = context.cards;
  if (!cards) throw new Error('This plugin needs a host with card authentication support');
  const cardLeft = new AbortController(); // abbrechen, wenn das Gerät meldet, dass die Karte das Feld verlassen hat
  const result = await cards.authenticate({ uid, device: deviceId, channel, signal: cardLeft.signal });
  if (!result.ok) return deny(result.reason);

  // Die Authentifizierung sagt nur, wem die Karte gehört. Ob diese Person etwas darf, entscheidet Ihr Plugin.
  const access = await context.resourceAccess.canStart(result.card.userId, resourceId);
  return access.allowed ? grant(result.card.userId) : deny('NO_ACCESS');
}
```

### Eine Tür mit dem Ergebnis öffnen

Die Authentifizierung sagt nur, wem die Karte gehört. Um damit eine Aktion von Attraccess auszuführen, zum Beispiel eine
Tür mit der Option „Nur Zutritt“ zu öffnen, registrieren Sie das Gerät als [Plugin-Reader](plugins/plugin-readers.md)
(Berechtigung `READER_DEVICES`). Für ein solches Plugin enthält ein erfolgreiches Ergebnis zusätzlich
`card.authentication`: einen undurchsichtigen, einmal verwendbaren Nachweis dieser Authentifizierung an diesem `device`,
30 Sekunden gültig, den `context.readers.tap` entgegennimmt. Ohne `READER_DEVICES` und bei Hosts, die älter als
Plugin-Reader sind, fehlt er; prüfen Sie ihn daher: `if (context.readers && result.card.authentication)`. Protokollieren
Sie ihn nie.

### Der Kartenkanal

```ts
interface PluginCardChannel {
  exchange(apdu: Uint8Array, options: { signal: AbortSignal }): Promise<Uint8Array>;
}
```

- Leiten Sie eine vollständige APDU an die Karte weiter und lösen Sie mit der **vollständigen** Antwort der Karte auf,
  einschließlich Statusbytes.
- Attraccess sendet immer nur eine APDU und wartet auf ihre Antwort, bevor es die nächste sendet.
- `options.signal` wird abgebrochen, wenn Attraccess nicht mehr auf die Antwort wartet (Timeout eines Austauschs,
  Timeout des Gesprächs, Abbruch, Entladen des Plugins). Hören Sie dann auf weiterzuleiten. Eine spätere Antwort wird
  ignoriert.
- Lehnen Sie ab (reject), wenn Ihr Gerät einen Fehler hat. Eine Antwort, die kein `Uint8Array` ist oder länger als
  64 Bytes, beendet das Gespräch mit `DEVICE_ERROR`.
- Protokollieren Sie APDUs und Antworten nie: Sie enthalten Kryptogramme.

### Anfrage

| Feld      | Bedeutung                                                                                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uid`     | Die UID der Karte, hexadezimal, 4 bis 32 Zeichen; alles andere ergibt `INVALID_UID`. Groß- und Kleinschreibung werden gleich behandelt.                                                 |
| `device`  | Ihre eigene Kennung des Geräts, an dem die Karte liegt (1 bis 200 Zeichen), zum Beispiel eine BLE-Endpunkt-ID.                                                                          |
| `channel` | Der Kartenkanal von oben.                                                                                                                                                               |
| `signal`  | Optional. Brechen Sie es ab, wenn die Karte das Feld verlassen hat oder Sie aufgeben; das Gespräch endet mit `CARD_REMOVED`. Ein bereits abgebrochenes Signal beendet es vor dem Start. |

`authenticate` löst für jedes Karten- oder Gesprächsergebnis auf. Es lehnt nur in zwei Fällen ab:

- Bei einem Programmierfehler (`TypeError`): fehlendes `channel.exchange`, ein `device`, das leer oder länger als
  200 Zeichen ist, oder ein `signal`, das kein `AbortSignal` ist. Eine solche Anfrage lässt das laufende Gespräch in
  Ruhe.
- Bei einem Fehler im Host, zum Beispiel wenn die Datenbank nicht erreichbar ist oder die API noch startet: ein
  allgemeiner `Error` ohne Details. Der Fehler ist vorübergehend; versuchen Sie es später erneut.

### Ein Gespräch pro Gerät

Attraccess führt ein Gespräch pro Plugin und `device`. Ein neues `authenticate` für dasselbe Gerät beendet das laufende
mit `CARD_REMOVED` und bricht das `signal` seines offenen Austauschs ab, so wie eine neue Karte an einem Attractap-Reader
die vorige ersetzt. Das geschieht, bevor UID und serverweites Limit geprüft werden: Auch eine Anfrage, die danach mit `INVALID_UID`
oder `BUSY` auflöst, beendet das alte Gespräch. Gespräche an verschiedenen Geräten und an Geräten anderer Plugins laufen
nebeneinander.

## Grenzwerte

Die Grenzwerte sind dieselben wie für Attractap-Reader (`PLUGIN_CARD_LIMITS` im SDK):

| Grenzwert                           | Wert     |
| ----------------------------------- | -------- |
| Zeit pro Austausch                  | 3 s      |
| Zeit pro Gespräch                   | 15 s     |
| Austausche pro Gespräch             | 32       |
| Längste Antwort (mit Status)        | 64 Bytes |
| Längste APDU, die Attraccess sendet | 62 Bytes |

Plugin-Gespräche zählen zum selben serverweiten Limit wie Reader-Gespräche. Ist es erreicht, löst `authenticate` mit
`BUSY` auf.

## Fehlergründe

`result.reason` ist einer dieser stabilen Werte (`PluginCardFailureReason`). Sie werden nie umbenannt oder entfernt.

| Grund                        | Bedeutung                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `BUSY`                       | Der Server ist am Limit gleichzeitiger Kartengespräche. Später erneut versuchen.                                        |
| `CARD_REMOVED`               | Ihr `signal` wurde abgebrochen, oder ein neueres `authenticate` für dasselbe Gerät hat übernommen.                      |
| `TIMEOUT`                    | Ein Austausch dauerte länger als 3 s oder das Gespräch länger als 15 s.                                                 |
| `TOO_MANY_EXCHANGES`         | Das Gespräch brauchte mehr als 32 Austausche.                                                                           |
| `DEVICE_ERROR`               | `exchange` hat abgelehnt oder geworfen, oder mit etwas geantwortet, das kein `Uint8Array` oder länger als 64 Bytes ist. |
| `CANCELLED`                  | Die API fährt herunter oder entlädt Ihr Plugin.                                                                         |
| `INVALID_UID`                | Die UID besteht nicht aus 4 bis 32 Hex-Zeichen.                                                                         |
| `CARD_NOT_FOUND`             | Für diese UID ist keine Karte registriert.                                                                              |
| `CARD_NOT_ACTIVE`            | Die Karte ist registriert, aber nicht die aktive Karte des Benutzers.                                                   |
| `CARD_NOT_SUPPORTED`         | Der Kartentyp wird nicht unterstützt, oder es ist eine UID-only-Karte, solange UID-only-Karten nicht erlaubt sind.      |
| `CARD_AUTHENTICATION_FAILED` | Die Karte hat den gespeicherten Schlüssel nicht nachgewiesen: kopierte UID, fremde Karte oder manipulierte Antwort.     |

Anders als bei Attractap-Readern werden `TIMEOUT` und `TOO_MANY_EXCHANGES` getrennt gemeldet.

Das Aktivieren, Deaktivieren, Installieren oder Deinstallieren eines Plugins startet die API neu. Laufende Gespräche
enden dann mit dem Prozess; `CANCELLED` erreicht Ihr Plugin, wenn die API geordnet herunterfährt (zum Beispiel bei
`SIGTERM`).

## Unterbrochenes Registrieren und Zurücksetzen

Wurde das Registrieren oder Zurücksetzen an einem Attractap unterbrochen, nachdem der Schlüssel geschrieben war, schließt
das nächste Auflegen der Karte es ab, an einem Reader oder an Ihrem Gerät. Ihr Plugin bekommt dasselbe Ergebnis wie ein
Reader:

- Eine abgeschlossene Registrierung löst mit der neuen Karte auf (`ok: true`), oder mit `CARD_NOT_ACTIVE`, wenn der
  Benutzer schon eine andere aktive Karte hat.
- Ein abgeschlossenes Zurücksetzen löscht die Karte und löst mit `CARD_NOT_FOUND` auf.

Audit-Einträge, die dabei entstehen, tragen die Quelle `plugin-recovery` und die ID Ihres Plugins (`details.pluginId`)
statt einer Reader-ID.

Karten über ein Plugin-Gerät zu registrieren oder zurückzusetzen ist nicht möglich: Plugins können nur authentifizieren.

## Beispiel: ein Kartenkanal über Bluetooth

Dieses Beispiel leitet APDUs über [`context.ble`](plugins/ble-transport.md) an ein Gerät weiter, an dem die Karte liegt.
Das Framing ist für das Beispiel erfunden: Das Plugin schreibt `[seq, ...apdu]` in eine Characteristic, und das Gerät
antwortet mit einer Notification `[seq, ...antwort]` auf einer anderen. Ihr Gerät legt sein eigenes Framing fest.
Deklarieren Sie `BLE_TRANSPORT` und `CARD_AUTHENTICATION`.

```ts
import type {
  PluginBleContext,
  PluginBleSession,
  PluginCardChannel,
  PluginCardsContext,
} from '@attraccess/plugins-backend-sdk';

// In register(context), nachdem geprüft ist, dass context.ble und context.cards vorhanden sind:
ble.registerProfile({
  id: 'nfc-terminal',
  services: [
    {
      uuid: 'fff0',
      characteristics: [
        { key: 'command', uuid: 'fff1', operations: ['write'], maxWriteBytes: 63 },
        { key: 'answer', uuid: 'fff2', operations: ['notify'], maxNotificationBytes: 65 },
      ],
    },
  ],
});

async function bleCardChannel(session: PluginBleSession): Promise<PluginCardChannel> {
  const answers = await session.subscribe('answer');
  let seq = 0;
  return {
    async exchange(apdu, { signal }) {
      seq = (seq + 1) & 0xff;
      await session.write('command', Uint8Array.of(seq, ...apdu), { signal });
      for (;;) {
        const { value } = await answers.next({ signal });
        if (value[0] === seq) return value.subarray(1); // veraltete Antworten abgebrochener Austausche überspringen
      }
    },
  };
}

function cardPresented(ble: PluginBleContext, cards: PluginCardsContext, endpointId: string, uid: string) {
  return ble.withSession(endpointId, async (session) =>
    cards.authenticate({ uid, device: endpointId, channel: await bleCardChannel(session) }),
  );
}
```

BLE-Fehler, mit denen Ihr `exchange` ablehnt (zum Beispiel `TIMEOUT` oder `DISCONNECTED`), beenden das Gespräch mit
`DEVICE_ERROR`.

## Testen

Für Ihre Tests brauchen Sie weder Karte noch Reader:

- Ersetzen Sie `context.cards.authenticate` durch einen Stub, um zu testen, was Ihr Plugin mit einem Ergebnis tut.
- Testen Sie Ihren Kanal gegen ein Fake-Gerät: Er muss jede Antwort vollständig mit Statusbytes zurückgeben und aufhören, wenn `signal` abgebrochen wird. Für Bluetooth gibt es `createFakeBleHost`, siehe [Testen mit dem Fake](plugins/ble-transport.md#testen-mit-dem-fake).
