# Attractap-Interna

<!-- llms-description: So arbeiten Attractap-Reader innen: Firmware-Varianten, Kopplungs- und Sitzungsprotokoll, Grenzen, Zertifikate, Secure-Boot-Umstellung, Schlüsseldateien und BLE Bridge. -->

Für Entwickler und für alle, die prüfen möchten, wie ein Reader geschützt ist. Die Anleitung für alle anderen beginnt bei [Attractap](attractap/overview.md). Das vollständige Protokoll mit allen Nachrichten steht im [README der Firmware](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/firmware/README.md) (Englisch).

## Die Teile

```mermaid
flowchart LR
  accTitle: Die Teile zwischen Karte und Server
  card[Karte] -- NFC --> reader[Reader-Firmware, ESP32]
  reader -- WebSocket mit TLS 1.3 darin --> api[API]
  api --> flows[Flows, Plugins, Abrechnung]
```

Der Reader ist ein schlanker Client. Kartenschlüssel, Berechtigungen und die Texte von Plugin-Bildschirmen bleiben auf dem Server. Bei einer Karte reicht der Reader nur die Nachrichten zwischen Chip und Server weiter („Card Relay“).

## Firmware-Varianten

| Name                 | Variante   | Gerät               | Kartenleser | Ausgabe                          |
| -------------------- | ---------- | ------------------- | ----------- | -------------------------------- |
| `attractap_touch`    | `wifi`     | Attractap Touch     | PN532       | Touchdisplay 480 × 480, Piepser  |
| `attractap_touch_v2` | `wifi`     | Attractap Touch V2  | PN532       | Wie oben, dazu Ausschalten       |
| `attractap_lite`     | `ethernet` | Attractap Lite      | PN532       | Ring aus 24 WS2812-LEDs, Piepser |
| `attractap_bridge`   | `gl_s10`   | BLE Bridge (GL-S10) | Keiner      | Drei LEDs                        |

- Die Varianten liegen in `apps/attractap/firmware/variants/`. Das API-Image enthält von jeder einen Build und bietet einem Reader nur den an, der zu seinem Namen und seiner Variante passt.
- Weicht die Version von der mitgelieferten ab, sendet der Server das Image über die eigene Verbindung des Readers.
- Beim Verbinden meldet ein Reader seine **Capabilities** (zum Beispiel `nfc`, `resourceSelection`, `sessionDuration`, `projectSwitch`). Der Server bietet nur an, was der Reader meldet.
- Die Demo-Varianten laufen mit einem lokalen Mock ohne Server.

## Kopplungsprotokoll

```mermaid
sequenceDiagram
  accTitle: Kopplungsprotokoll
  participant R as Reader
  participant S as API
  R->>S: hello (öffentlicher Schlüssel, Variante, Version)
  loop alle 30 Sekunden
    S->>R: round (CA-Schlüssel, Commitment)
    R->>S: nonce
    S->>R: reveal (Server-Nonce)
    Note over R,S: Beide berechnen denselben Code
  end
  Note over S: Admin gibt den Code frei
  S->>R: accepted (Zertifikat)
  R->>S: attractap-session.v1
```

- Beide Protokolle laufen über den WebSocket `/api/attractap/websocket` und werden per Subprotokoll gewählt: `attractap-pairing.v1` (JSON) und `attractap-session.v1` (TLS 1.3 mit gegenseitiger Authentifizierung, kein Rückfall). Ein Proxy muss `Sec-WebSocket-Protocol` durchreichen. Unbekannte `attractap-*`-Versionen bekommen HTTP 400.
- **Die Identität des Readers** ist ein P-256-Schlüssel, den er selbst erzeugt. Mit der Freigabe stellt die CA der Installation ein Zertifikat dafür aus. Der Reader merkt sich diese CA fest.
- **Der Code** wird aus Reader-Schlüssel, CA-Schlüssel und beiden Nonces abgeleitet (SHA-256) und als sechs Zeichen aus `23456789ABCDEFGHJKMNPQRSTUVWXYZ` gezeigt. Für einen Lite kommen acht Farben aus sechs möglichen aus demselben Digest. Weil sich der Server zuerst auf seine Nonce festlegt, kann jemand in der Mitte keinen passenden Code suchen; die Codes beider Seiten unterscheiden sich, und die Freigabe schlägt fehl.
- Der QR-Code öffnet `<Anwendungs-URL>/?enroll=<Code>`. Er fehlt, wenn keine Anwendungs-URL gesetzt ist.
- Ein Code gilt auch während der nächsten Runde. Lite und Bridge geben ihn auf der seriellen Konsole als `Enrollment: code=XXX-XXX` aus.
- Die CA entsteht einmal pro Installation und lässt sich nicht austauschen. Das Serverzertifikat erneuert sich selbst. CA- und Serverschlüssel sind verschlüsselt gespeichert, mit einem aus dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis) abgeleiteten Schlüssel.

### Grenzen

| Grenze                                      | Wert                          |
| ------------------------------------------- | ----------------------------- |
| Neuer Code                                  | Alle 30 Sekunden              |
| Lebensdauer einer Anfrage                   | 10 Minuten                    |
| Versuche pro Verbindung                     | 3 pro Minute                  |
| Anfragen pro Adresse                        | 10 in 10 Minuten              |
| Wartende Anfragen                           | 20 pro Adresse, 200 insgesamt |
| Falsche Codes pro Administrator             | 5 pro Minute                  |
| Alte Reader, die gleichzeitig aktualisieren | 50                            |

Als Adresse zählt die hinter den [vertrauenswürdigen Proxys](settings/security.md#reverse-proxies-und-die-echte-client-ip). Mehrere API-Instanzen teilen sich offene Kopplungen über `VALKEY_URL`.

### Ältere Firmware

| Firmware        | Was passiert                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Vor 1.8.0       | Meldet sich mit einem Token an. Der Server bietet nur das Update an; danach koppelt der Reader.                      |
| 1.8.0 bis 2.5.x | War er gekoppelt: koppelt neu und aktualisiert dann. Nutzte er noch ein Token: aktualisiert zuerst und koppelt dann. |
| Ab 2.6.0        | Koppelt wie hier beschrieben                                                                                         |

Steht im Log `has no newer image for it`, gibt es für diese Variante keinen Build: Flashen Sie den Reader per USB.

## Karten

- Sichere Karten (NTAG 424 DNA, DESFire EV2/EV3) authentifizieren sich mit AES gegenüber dem Server. Jede Karte hat einen eigenen zufälligen 16-Byte-Schlüssel, verschlüsselt gespeichert.
- Auf DESFire-Karten legt Attraccess die Anwendung `0xACCE55` an. Andere Anwendungen bleiben unberührt.
- Eine neue Karte hat noch den öffentlich bekannten Werksschlüssel. Darunter wird der neue geschrieben; der Reader, der das weiterreicht, kann ihn also ermitteln. Deshalb können Administratoren einschränken, [welche Reader Karten beschreiben dürfen](attractap/rfid-cards.md#welche-reader-karten-registrieren-und-zurücksetzen-dürfen).

## Bilder

Die API bereitet jedes Ressourcenbild in vier Größen auf, damit der Reader nie skalieren muss: 72 × 72 (Liste), 136 × 136 (Ergebnis), 480 × 190 (Details) und 480 × 480 (Sperrbildschirm). Der Reader hält sie nur im Arbeitsspeicher.

## Sicheres Profil

Die Sicht der Nutzer steht unter [Reader-Sicherheit](attractap/reader-security.md).

- Die sichere Firmware nutzt Secure Boot v2 mit RSA-3072-Schlüsseln, Flash-Verschlüsselung im Release-Modus und verschlüsselte Einstellungen (NVS). JTAG und ROM-Download-Modus sind geschlossen. Eine Anti-Rollback-Version verhindert ältere Firmware.
- Die Digests von Signatur- und Wiederherstellungsschlüssel sind in eFuses eingebrannt. Der dritte Schlüsselplatz ist widerrufen.
- Bei jeder Verbindung meldet der Reader seine eFuses. Der Server vergleicht sie mit dem Profil **und** mit den Digests, die er bei der Umstellung aufgezeichnet hat. Das ist eine Aussage des Readers, keine Hardware-Attestierung.
- Jedes Update wird beim Abruf für den Reader signiert.
- Ob eine Variante umgestellt werden kann, steht in ihrer Variantendatei. Wenn nicht, blendet die Web-App die Schaltfläche aus.

### Was bei der Umstellung passiert

| Schritt                    | Was passiert                                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Vorabprüfung**           | Chip, Flash-Größe, Partitionstabelle, freie Schlüsselblöcke, offene eFuses, Speicher und Variante werden geprüft. Nur lesend.                                                                                                        |
| **Übertragung**            | Der Reader lädt signierte Firmware und Bootloader, sichert Kopplung und Einstellungen und prüft beide Signaturen.                                                                                                                    |
| **Schlüssel eingebrannt**  | Der Server zeichnet die Digests **zuerst** auf, dann brennt der Reader sie ein und meldet, was er zurückliest. Bei einer Abweichung bricht der Ablauf ab. Danach macht er die alte Firmware unbrauchbar und schreibt den Bootloader. |
| **Bootloader geschrieben** | Neustart in den neuen Bootloader                                                                                                                                                                                                     |
| **Verschlüsselung**        | Der Bootloader schaltet Secure Boot ein und verschlüsselt den Flash. Der Reader ist offline.                                                                                                                                         |
| **Migration**              | Einstellungen werden verschlüsselt und zurückgespielt, die Sicherung wird gelöscht, der Leseschutz gesperrt.                                                                                                                         |
| **Gesichert**              | Der Bericht des Readers besteht die Prüfung.                                                                                                                                                                                         |

Eine unterbrochene Übertragung geht an derselben Stelle weiter. Ein Ablauf ohne Kontakt für 15 Minuten nach dem Schreiben des Bootloaders gilt als unterbrochen.

### Eine Schlüsseldatei von Hand benutzen

Die heruntergeladenen Schlüsseldateien sind verschlüsselte PKCS#8-PEM-Dateien. `espsecure` kann sie verschlüsselt nicht lesen. Erstellen Sie deshalb eine vorübergehende Kopie, zum Beispiel um ein Notfall-Image mit dem Wiederherstellungsschlüssel zu signieren (esptool 5; ältere Versionen nutzen `espsecure.py sign_data`):

```bash
umask 077                                    # nur Sie können die unverschlüsselte Kopie lesen
openssl pkey -in attraccess-recovery-key.pem -out /dev/shm/recovery-key-plain.pem   # fragt nach der Passphrase
espsecure sign-data --version 2 --keyfile /dev/shm/recovery-key-plain.pem --output app-signed.bin app.bin
rm /dev/shm/recovery-key-plain.pem           # /dev/shm liegt im Arbeitsspeicher, nichts landet auf der Platte
```

## Bluetooth

- **Einrichtung:** Bluetooth LE Secure Connections. Ein ungekoppelter Reader öffnet es von selbst; ein gekoppelter Touch oder eine gekoppelte Bridge nur über die Taste, solange keine Sitzung zum Server besteht, mit gesetzter PIN und mit einer Liste erlaubter Befehle (`bt_setup::helpCommandAllowed`): PIN-Prüfung, Netzwerkstatus, WLAN-Suche und -Zugangsdaten, API-Status und -Konfiguration. Alles andere wird mit `NOT_ALLOWED` beantwortet. Das Fenster dauert 10 Minuten. Eine Verbindung, die nach 30 Sekunden nicht verschlüsselt ist oder 5 Minuten nichts sendet, wird getrennt. Es wird keine Kopplung gespeichert. Nach 5 falschen PINs lehnt der Reader PIN-Befehle ab; auf einem gekoppelten Gerät setzen nur eine Stromunterbrechung oder eine neue Sitzung zum Server diesen Zähler zurück; eigene Neustarts des Readers behalten ihn.
- **Plugins** nutzen das Funkmodul eines Readers oder einer Bridge über `context.ble`, immer nur eine Verbindung gleichzeitig. API, Berechtigungen und Fehlercodes wie `READER_BUSY`: [Bluetooth-Transport für Plugins](plugins/ble-transport.md).
- **Die Bridge** läuft auf einem klassischen ESP32 mit 4 MB Flash, ohne das sichere Profil. Version 1 des GL-S10 hat einen Ethernet-Chip LAN8720, Version 2 einen IP101; mit dem IP101 kann ESP-IDF Pakete verlieren.

## Diagnose

- **Verbindungsdiagnose** (ab Firmware 2.35.0): `api.status.get` liefert per USB oder Bluetooth zusätzlich `firmwareVersion`, `firmwareName` und `diagnosis`. Ältere Firmware lässt sie weg. `diagnosis.cause` ist, was der Reader zeigt, `diagnosis.lastCause` sein letzter gescheiterter Versuch: `none`, `network`, `address`, `unreachable`, `proxy-websocket`, `server-down`, `ssl-mismatch`, `certificate`, `server-untrusted` oder `session-failed`. Diese Codes bleiben gleich, und jeder ist der Anker seines Abschnitts in der [Verbindungshilfe](attractap/connection-help.md). Daneben stehen `searchingCertificate`, `readerModuleMissing` und die Rohwerte `httpStatus`, `transportError` (ESP-TLS), `tlsError` und `certificateFlags` (mbedTLS) und `socketError` (errno).
- **Abgelehnter WebSocket:** 502 bis 504 und 520 bis 526 heißen, dass Attraccess nicht läuft, eine Umleitung auf https oder ein TLS-Port, dass die SSL-Einstellung falsch ist. Nach jeder anderen Antwort als 101 fragt der Reader `/api/info` unter derselben Adresse ab. Antwortet Attraccess, liegt es am Proxy, sonst an der Adresse. Nur ein echter Zertifikatsfehler lässt ihn zur nächsten seiner Zertifizierungsstellen weitergehen (`tools/trusted-cas.pem`).
- **Watchdog:** Ein Reader startet sich nur neu, solange gar nichts antwortet, nach 90 Sekunden und danach höchstens einmal pro Stunde, bis er verbunden war.
- **Test der Seite:** `POST /api/attractap/connection-help/site-test` testet vom Server aus die eingestellte Anwendungs-URL und keine andere Adresse.
- Nach einem Absturz lädt ein Reader den Grund, seinen Speicherzustand und einen Core-Dump hoch. Sie finden sie unter **⋮** > **Diagnose** in der Liste der Reader.
- Metriken der Verbindungen: [Metrik-Referenz](monitoring/metrics-reference.md).
- Messwerte und Tuning: [Firmware-Performance](developer/attractap-firmware-performance.md).
