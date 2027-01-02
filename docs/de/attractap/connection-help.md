# Verbindungshilfe

<!-- llms-description: Warum sich ein Attractap-Reader nicht verbindet: jeder Fehlertitel und jedes rote Blinken erklärt, mit Ursache und den Schritten zur Lösung. -->

Ihr Attractap verbindet sich nicht? Er sagt Ihnen, warum. Suchen Sie hier seine Meldung und gehen Sie die Schritte von oben nach unten durch. Danach müssen Sie ihn nicht neu starten: Er versucht es von selbst weiter und verbindet sich innerhalb von etwa einer Minute.

## Die Ursache finden

| Ihr Attractap                    | Wo Sie nachsehen                                                                                      |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Touch**                        | Der Titel auf seinem Fehlerbildschirm. Der QR-Code dort öffnet den passenden Abschnitt dieser Seite.  |
| **Lite**                         | Zählen Sie, wie oft der Ring **rot** blinkt, bevor er pausiert. Siehe [unten](#blinkzahlen-des-lite). |
| **BLE Bridge**                   | Sie hat keine eigene Meldung. Nutzen Sie die Verbindungshilfe in Attraccess.                          |
| **Ältere Firmware** (vor 2.35.0) | Er bleibt bei „suche Zertifikat“ stehen. Siehe [Ältere Firmware](#older-firmware).                    |

**Verbindungshilfe in Attraccess:** Öffnen Sie **Geräte** > **Attractap (RFID-Terminal)** und klicken Sie auf **Verbindungshilfe**. Sie testet zuerst Ihren Server, ganz ohne Attractap. Danach liest sie die Ursache per USB oder Bluetooth aus Ihrem Attractap aus und kann sie oft gleich beheben. In Firefox und Safari wählen Sie stattdessen aus, was der Attractap zeigt. Ein [gesicherter](attractap/reader-security.md) Attractap hat keine USB-Verbindung: Nutzen Sie Bluetooth, oder wählen Sie aus, was er zeigt.

### Blinkzahlen des Lite

| Der Ring blinkt rot | Ursache                                                                                                                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Einmal**          | [Der Server antwortet nicht](#unreachable) oder [Attraccess läuft nicht](#server-down)                                                                                                                          |
| **Zweimal**         | Eine Einstellung ist falsch: [Proxy](#proxy-websocket), [Serveradresse](#address) oder [SSL](#ssl-mismatch). Seltener: [sichere Verbindung scheitert](#session-failed) oder [anderer Server](#server-untrusted) |
| **Dreimal**         | [Das Zertifikat ist nicht vertrauenswürdig](#certificate)                                                                                                                                                       |
| **Viermal**         | [Kein Netzwerk](#network)                                                                                                                                                                                       |
| **Fünfmal**         | [Das Kartenleser-Modul fehlt](#reader-module)                                                                                                                                                                   |

## Kein Netzwerk :id=network

Der Attractap ist weder mit einem WLAN noch mit einem Netzwerkkabel verbunden.

1. Prüfen Sie Name und Passwort des WLANs. Groß- und Kleinschreibung zählt. Beim Touch stehen sie unter **Einstellungen**. Lite und BLE Bridge haben kein Display: Verbinden Sie sie in der Verbindungshilfe und wählen Sie dort das WLAN.
2. Attractaps nutzen WLAN mit **2,4 GHz**. Ihr WLAN muss das anbieten.
3. Prüfen Sie den Empfang am Ort des Attractaps. Probieren Sie ihn einmal nah am Router.
4. Mit Netzwerkkabel: Probieren Sie ein anderes Kabel und einen anderen Anschluss.

## Serveradresse falsch? :id=address

Unter der Adresse, die im Attractap eingestellt ist, antwortet kein Attraccess. Entweder gibt es den Namen in seinem Netzwerk nicht, oder ein anderer Webserver antwortet.

1. Vergleichen Sie die Adresse auf dem Attractap mit der im Browser: Name, Port und SSL.
2. `localhost` geht nie: Für den Attractap ist das er selbst. Verwenden Sie Name oder Adresse des Servers.
3. Korrigieren Sie sie am Touch unter **Einstellungen**. Oder verbinden Sie den Attractap in der Verbindungshilfe und klicken Sie auf **Aktuellen Server anwenden**.

## Server antwortet nicht :id=unreachable

Der Attractap hat ein Netzwerk, aber unter der Serveradresse antwortet nichts.

1. Prüfen Sie, ob der Server läuft.
2. Verbinden Sie ein Telefon mit **demselben WLAN wie der Attractap** und öffnen Sie dort die Adresse von Attraccess.
3. Geht auch das nicht: Gastnetze und getrennte Netze für Maschinen sperren oft den Weg. Geben Sie den Port Ihres Servers in der Firewall frei.
4. Prüfen Sie, ob der Port stimmt.

## Proxy-Einstellung fehlt :id=proxy-websocket

Attraccess antwortet, aber der [Reverse-Proxy](installation/ssl-setup.md) davor leitet keine **WebSockets** weiter. Ein Attractap braucht diese dauerhafte Verbindung. Die Website geht auch ohne sie, deshalb fällt das leicht nicht auf.

- **Nginx Proxy Manager:** Öffnen Sie den Proxy-Host und schalten Sie **Websockets Support** ein.
- **Einfaches nginx:** Ergänzen Sie die Zeilen für `Upgrade` und `Connection` aus unserem [nginx-Beispiel](installation/ssl-setup.md#nginx). Führen Sie dann `sudo nginx -t` und `sudo systemctl reload nginx` aus.
- **Apache:** Schalten Sie das Modul `proxy_wstunnel` ein und leiten Sie die WebSockets an Attraccess weiter.
- **Traefik und Caddy** leiten WebSockets ohne Einstellung weiter.

Testen Sie danach die Seite in der Verbindungshilfe erneut.

## Attraccess läuft nicht :id=server-down

Der Proxy antwortet, Attraccess dahinter aber nicht.

1. Warten Sie einige Minuten, wenn Sie Attraccess gerade aktualisiert oder neu gestartet haben.
2. Prüfen Sie, ob Attraccess läuft, zum Beispiel mit `docker compose ps` und `docker compose logs attraccess`.
3. Läuft es, prüfen Sie Adresse und Port, an die der Proxy weiterleitet. Meist ist das Port `3000`.

## SSL-Einstellung passt nicht :id=ssl-mismatch

Attractap und Server sind sich nicht einig, ob die Verbindung verschlüsselt ist.

| Die Adresse von Attraccess beginnt mit | SSL verwenden | Port                                                     |
| -------------------------------------- | ------------- | -------------------------------------------------------- |
| `https://`                             | Ein           | `443` oder die Zahl hinter dem Namen in der Adresse      |
| `http://`                              | Aus           | `80` oder die Zahl hinter dem Namen, zum Beispiel `3000` |

Ändern Sie das am Touch unter **Einstellungen** > **API**. Oder verbinden Sie den Attractap in der Verbindungshilfe und klicken Sie auf **Aktuellen Server anwenden**. Leitet Ihr Proxy von `http` auf `https` um, nehmen Sie immer `https`.

## Zertifikat nicht vertrauenswürdig :id=certificate

Der Server hat ein Zertifikat, dem der Attractap nicht vertraut. Browser sind oft großzügiger, deshalb kann die Website trotzdem gehen. Welcher dieser Fälle es ist, kann der Attractap nicht sagen. **Test starten** in der Verbindungshilfe zeigt es:

| Problem                    | Lösung                                                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Selbst signiert**        | Verwenden Sie ein Zertifikat einer öffentlichen Stelle, zum Beispiel die kostenlosen von Let's Encrypt. Siehe [SSL-Einrichtung](installation/ssl-setup.md).      |
| **Unvollständig**          | Das Zwischenzertifikat fehlt. Geben Sie Ihrem Proxy die vollständige Kette, oft `fullchain.pem` genannt, statt `cert.pem`.                                       |
| **Anderer Name**           | Verwenden Sie genau den Namen, auf den das Zertifikat ausgestellt ist, nicht die IP-Adresse des Servers.                                                         |
| **Abgelaufen**             | Erneuern Sie es. Macht Ihr Proxy das von selbst, prüfen Sie, warum es nicht geklappt hat.                                                                        |
| **Unbekannter Aussteller** | Der Attractap kennt die großen öffentlichen Stellen, zum Beispiel Let's Encrypt, DigiCert, Sectigo und GlobalSign. Die eigene Stelle einer Firma kennt er nicht. |

Tippen Sie auf **Erneut versuchen**, nachdem Sie das Zertifikat geändert haben. Lite und BLE Bridge trennen Sie stattdessen kurz vom Strom. Der Attractap geht dann bei Bedarf alle Stellen durch, die er kennt. Das dauert bis zu zwei Minuten.

## Anderer Server :id=server-untrusted

Der Attractap ist mit einem anderen Attraccess gekoppelt als dem, das antwortet. Er spricht nicht mit ihm, damit ihm niemand einen eigenen Server unterschieben kann.

1. Prüfen Sie, ob die Adresse zum richtigen Attraccess führt.
2. Sind Sie auf eine neue Installation umgezogen? Läuft die alte noch, verbinden Sie den Attractap wieder mit ihr und [entfernen Sie dort seine Kopplung](attractap/pairing.md#kopplung-entfernen-erneut-koppeln). Stellen Sie dann die neue Adresse ein und koppeln Sie ihn. Bei einer BLE Bridge können Sie stattdessen die Taste 10 Sekunden halten; das löscht alle ihre Einstellungen.
3. Gibt es die alte Installation nicht mehr? Dann muss ein Touch oder Lite per USB gelöscht werden, bevor er sich neu koppeln lässt. Fragen Sie dafür unseren Support.

## Sichere Verbindung scheitert :id=session-failed

Der Server antwortet, aber die sichere Verbindung des Attractaps scheitert darüber. Meist verändert ein Proxy oder eine Firewall unterwegs etwas.

1. Der Proxy muss den Header `Sec-WebSocket-Protocol` in beide Richtungen unverändert weitergeben.
2. Schalten Sie Inhaltsfilter und Virenscanner für diese Adresse in Proxy oder Firewall aus.
3. Aktualisieren Sie Attraccess und die [Firmware des Attractaps](attractap/firmware-updates.md).

## Kartenleser-Modul fehlt :id=reader-module

Der Attractap läuft und ist verbunden, aber das Modul, das die Karten liest, antwortet nicht. Niemand kann sich mit einer Karte anmelden.

1. Trennen Sie den Attractap kurz vom Strom.
2. Hilft das nicht, trennen Sie ihn vom Strom, öffnen Sie ihn und prüfen Sie das Kabel zwischen Platine und Kartenleser-Modul.
3. Bleibt das Modul stumm, muss es ersetzt werden.

Sobald das Modul wieder antwortet, macht der Attractap von selbst weiter.

## Ältere Firmware :id=older-firmware

Vor Version 2.35.0 zeigt ein Touch bei fast jedem Fehler „suche Zertifikat“, auch wenn das Zertifikat in Ordnung ist. Meist ist die wahre Ursache [der Proxy](#proxy-websocket). Zwei andere Meldungen stimmen:

- **„Sichere Verbindung fehlgeschlagen“:** siehe [Sichere Verbindung scheitert](#session-failed).
- **„Server konnte nicht überprüft werden“:** siehe [Anderer Server](#server-untrusted).

1. Öffnen Sie die Verbindungshilfe in Attraccess und klicken Sie auf **Test starten**. Beheben Sie, was sie findet.
2. Aktualisieren Sie die Firmware [per USB](attractap/setup.md#schritt-1-pin-netzwerk-und-server-einstellen). Verbindet sich der Attractap wieder, aktualisiert er sich von selbst.

## Er bleibt dunkel :id=dark

Der Attractap hat keinen Strom oder keine Firmware.

1. Probieren Sie ein anderes USB-Kabel und ein anderes Netzteil mit mindestens 1 A.
2. Schließen Sie ihn an einen Computer an und [installieren Sie die Firmware neu](attractap/setup.md#schritt-1-pin-netzwerk-und-server-einstellen).
3. Klappt das nicht, ist die Platine vermutlich defekt.

## Er startet immer wieder neu :id=restarting

1. Verwenden Sie ein kurzes USB-Kabel und ein Netzteil mit mindestens 1 A. Ein schwaches Netzteil ist der häufigste Grund.
2. Aktualisieren Sie die Firmware per USB. Vor Version 2.35.0 startet ein Attractap neu, wenn sein Kartenleser-Modul fehlt oder der Server nicht erreichbar ist.
3. Öffnen Sie **⋮** > **Diagnose** in der Liste der Reader. Dort steht, warum der Attractap neu gestartet ist.

## Hilfe per Bluetooth

Sie können die Ursache ohne Kabel auslesen und WLAN und Serveradresse korrigieren, auch wenn der Attractap schon gekoppelt ist:

| Attractap      | So öffnen Sie sie für 10 Minuten                                                                |
| -------------- | ----------------------------------------------------------------------------------------------- |
| **Touch**      | Tippen Sie auf dem Fehlerbildschirm auf **Hilfe per Bluetooth**                                 |
| **BLE Bridge** | Halten Sie ihre Taste 3 Sekunden. Das geht nur, solange sie nicht mit Attraccess verbunden ist. |
| **Lite**       | Nur vor dem Koppeln. Danach: Zählen Sie das Blinken oder nutzen Sie USB.                        |

Öffnen Sie dann die Verbindungshilfe in Attraccess mit Chrome oder Edge und wählen Sie **Attractap verbinden**. Sie brauchen die Geräte-PIN. Ohne PIN bietet ein gekoppelter Attractap diese Hilfe nicht an: Korrigieren Sie die Einstellungen am Display des Touch, oder nutzen Sie USB. Die Kopplung bleibt bestehen. [So ist das geschützt](attractap/reader-security.md#einrichtung-per-bluetooth).

## Den Support fragen

Klicken Sie am Ende der Verbindungshilfe auf **Ergebnis für den Support kopieren** und fügen Sie es in Ihre Nachricht ein. Es enthält Servername, Versionen und Fehlercodes, aber keine Passwörter, keine PIN, keinen WLAN-Namen und keine IP-Adressen.
