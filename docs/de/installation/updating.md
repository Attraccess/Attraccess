# Aktualisierung

<!-- llms-description: So aktualisieren Sie Attraccess mit Docker, Portainer oder Coolify, welche Umgebungsvariablen Sie löschen, was 2.1 an Flows ändert und wie SQLite auf PostgreSQL umzieht. -->

So aktualisieren Sie Attraccess auf die neueste Version.

## Prüfen, ob eine neue Version verfügbar ist

Wenn Sie die Berechtigung **Systemkonfiguration verwalten** besitzen, zeigt Attraccess oben auf jeder Seite ein Banner an, sobald eine neuere Version auf GitHub verfügbar ist. Das Banner verlinkt auf:

- Die vollständigen Release-Notes der neuen Version
- Diese Update-Anleitung

Sie können den Stand auch jederzeit manuell prüfen, indem Sie Ihre laufende Version (abrufbar unter `GET /api/version`) mit der [GitHub-Releases-Seite](https://github.com/Attraccess/Attraccess/releases) vergleichen.

## Vor der Aktualisierung

> [!TIP]
> Erstellen Sie vor jeder Aktualisierung ein [Backup](installation/backup-restore.md) Ihrer Daten.

Überprüfen Sie die [Release-Notes](https://github.com/Attraccess/Attraccess/releases) auf Breaking Changes, bevor Sie aktualisieren.

> [!WARNING]
> **Das Update auf Attraccess 2.1 verändert Ihre Flows. Erstellen Sie zuerst ein [Backup der Datenbank](installation/backup-restore.md): Ohne Backup gibt es kein Zurück.**
>
> - MQTT-, HTTP- und Companion-Knoten werden automatisch in [Geräte](devices/overview.md) umgewandelt.
> - **Ein Flow, der sich nicht sicher umwandeln lässt, wird gestoppt. Nichts darin läuft, bis Sie ihn reparieren.** Eine Maschine, die ein solcher Flow einschaltet, ausschaltet oder abrechnet, wird dann von Attraccess nicht mehr geschaltet oder abgerechnet.
> - **Alle Flow-Knoten von Plugins werden entfernt**: Shelly, Matter, WAGO und die anderer Anbieter. Sie müssen sie neu aufbauen.
> - Flow-Dateien, die vor 2.1 exportiert wurden, lassen sich nicht mehr importieren.
>
> Planen Sie dafür Zeit ein, in der keine Maschine benutzt wird. Lesen Sie [Flows arbeiten jetzt mit Geräten](#flows-arbeiten-jetzt-mit-geräten), **bevor** Sie aktualisieren.

> [!WARNING]
> **In jeder Installation müssen einmal einige Umgebungsvariablen gelöscht werden.** Attraccess braucht nur noch `DATABASE_URL` und bleibt stehen, bis die alten Variablen weg sind. Behalten Sie `AUTH_SESSION_SECRET` für den ersten Start. Lesen Sie [Weniger Umgebungsvariablen](#weniger-umgebungsvariablen), **bevor** Sie aktualisieren.

> [!WARNING]
> **Attractap-Lesegeräte koppeln nach dem Release, das die Token-Anmeldung entfernt (Attractap-Firmware 2.6.0), neu.**
> Sein erster Start löscht alle Einträge der Lesegeräte, samt Namen, Ressourcen-Verknüpfungen, Einstellungen
> pro Lesegerät und der Auswahl der Lesegeräte für das Schreiben von Karten. Jedes Lesegerät muss neu gekoppelt
> werden. Lesegeräte, die sich noch mit einem Token anmelden, aktualisieren sich zuerst per Funk und zeigen dann
> ihren Kopplungscode. Siehe
> [Nach dem Upgrade: jeder Reader koppelt neu](attractap/pairing.md#nach-dem-upgrade-jeder-reader-koppelt-neu).

## Weniger Umgebungsvariablen

Es sind jetzt weniger Einstellungen auszufüllen: Attraccess braucht nur noch `DATABASE_URL`. Sein [Hauptgeheimnis](settings/security.md#hauptgeheimnis) legt es selbst an und bewahrt es im Speicherverzeichnis auf, im Ordner `secrets`. Die Adresse, Anmelde- und Proxy-Optionen und Grenzen für Uploads sind Einstellungen im Browser. [In die Einstellungen umgezogen](installation/environment-variables.md#in-die-einstellungen-umgezogen) nennt für jeden Wert die neue Stelle.

Diese Variablen gibt es nicht mehr: `AUTH_SESSION_SECRET`, `ATTRACCESS_URL`, `ATTRACCESS_PUBLIC_INTERNET_URL`, `ATTRACCESS_FRONTEND_URL`, `ATTRACCESS_TRUSTED_ORIGINS`, `TRUST_PROXY`, `SESSION_COOKIE_MAX_AGE`, `MAX_FILE_SIZE_BYTES`, `CACHE_MAX_AGE_DAYS` und `MCP_OAUTH_CLIENTS`.

**Jede bestehende Installation muss einmal angepasst werden.** Das Update braucht zwei Starts: Der erste liest die alten Variablen noch und übernimmt ihre Werte, der zweite läuft ohne sie.

> [!WARNING]
>
> - **Löschen Sie `AUTH_SESSION_SECRET` nicht vor dem ersten Start mit der neuen Version.** Ihre gespeicherten Passwörter und Schlüssel sind damit verschlüsselt.
> - Eine Installation mit dem Tag `latest` bleibt nach dem Laden des Images stehen, bis Sie die Zeilen gelöscht haben. Werden Ihre Images automatisch aktualisiert, [legen Sie die Version fest](#eine-feste-version-festlegen), bis Sie Zeit dafür haben.
> - **Jede Coolify-Installation ist betroffen**, auch wenn Sie nie eine Variable geändert haben: Die Compose-Datei setzt einige davon.
> - Für ein balena-Gerät folgen Sie stattdessen [balena-Gerät aktualisieren](installation/balena-update.md).

### Was danach neu eingerichtet werden muss

Benutzer, Ressourcen, Buchungen, Reader, Karten und Plugins bleiben erhalten. Folgendes geht mit Absicht verloren, weil es am alten Geheimnis hing:

- Alle werden abgemeldet und müssen sich neu anmelden.
- API-Tokens und verbundene MCP-Clients: Legen Sie die Tokens neu an und verbinden Sie die Clients neu.
- Zwei-Faktor-Wiederherstellungscodes: Benutzer erzeugen in ihrem Konto neue. Die Authenticator-App selbst funktioniert weiter.
- Noch nicht geöffnete Links in E-Mails zum Zurücksetzen eines Passworts oder zum Bestätigen einer Adresse: Fordern Sie sie neu an.

### In zwei Starts aktualisieren

1. **Sichern Sie die Datenbank und das Speicherverzeichnis**, beide vom selben Zeitpunkt, siehe [Backup & Wiederherstellung](installation/backup-restore.md). Notieren Sie auch den Wert von `AUTH_SESSION_SECRET`.
2. **Lassen Sie alle Variablen, wie sie sind**, holen Sie die neue Version und starten Sie sie. Attraccess prüft das alte Geheimnis, verschlüsselt alles in einem Schritt mit dem neuen Hauptgeheimnis und übernimmt die Werte der übrigen Variablen in die Einstellungen. Stimmt etwas nicht, ändert es nichts und sagt, was zu tun ist. Eine Adresse, die schon in den Einstellungen steht, bleibt; eine abweichende aus den Variablen wird eine [zugelassene Website](settings/security.md#zugelassene-websites).
3. **Danach bleibt Attraccess mit einer einzigen Meldung stehen**, die jede noch gesetzte alte Variable nennt:

   ```text
   Attraccess does not start while these environment variables are set: AUTH_SESSION_SECRET, ATTRACCESS_URL.
   Your data is ready for this version: …
   It is safe to delete them now. Remove them from your compose file, .env file or hosting panel, then start again.
   ```

   Der Container startet immer wieder neu und wiederholt die Meldung, bis die Variablen gelöscht sind. Das schadet nicht.

4. **Löschen Sie diese Variablen** (siehe [Wo Sie die Variablen löschen](#wo-sie-die-variablen-löschen)) und starten Sie erneut. Eine Variable ohne Wert gilt als gelöscht.
5. Melden Sie sich an und prüfen Sie **Einstellungen → Allgemein** und **Einstellungen → Sicherheit**. Hat das Log des ersten Starts gemeldet, dass ein Wert ungültig war und nicht übernommen wurde, tragen Sie ihn dort ein.
6. **Erstellen Sie ein neues Backup** der Datenbank und des Speicherverzeichnisses. Ab jetzt liegt das Hauptgeheimnis im Speicherverzeichnis: Ein Backup der Datenbank allein reicht nicht.

Betreiben Sie mehrere API-Instanzen, stoppen Sie vor dem Update alle, geben Sie ihnen dasselbe Speicherverzeichnis und starten Sie zuerst eine. Siehe [Mehrere API-Instanzen](installation/backup-restore.md#mehrere-api-instanzen).

### Wo Sie die Variablen löschen

- **Docker Compose:** in `docker-compose.yml` die Zeilen unter `environment:` des Dienstes `attraccess` und dieselben Namen in `.env`. Führen Sie danach `docker compose up -d` aus.
- **Klassisches Docker:** Lassen Sie die `-e`-Optionen weg und löschen Sie die Zeilen aus der Datei, die Sie mit `--env-file` übergeben. Erstellen Sie den Container mit denselben Volumes neu.
- **Portainer:** Öffnen Sie **Stacks** → Ihren Stack → **Editor**, löschen Sie die Zeilen, löschen Sie die Namen auch unter **Environment variables** und klicken Sie auf **Update the stack**.
- **Coolify:**
  1. Öffnen Sie vor dem Deployment der neuen Version **Environment Variables** der Ressource und kopieren Sie den Wert von `SERVICE_BASE64_64_AUTHSESSION`. Das ist Ihr `AUTH_SESSION_SECRET`.
  2. Lädt Coolify die Compose-Datei aus dem Git-Repository, übergibt die neue Datei das alte Geheimnis nicht mehr. Legen Sie für den ersten Start eine Variable `AUTH_SESSION_SECRET` mit dem kopierten Wert an. Haben Sie die Compose-Datei in Coolify eingefügt, lassen Sie ihre Zeilen für den ersten Start stehen.
  3. Starten Sie das Deployment und warten Sie auf die Meldung aus Schritt 3 oben.
  4. Löschen Sie `AUTH_SESSION_SECRET`, `ATTRACCESS_URL` und `ATTRACCESS_PUBLIC_INTERNET_URL` aus einer eingefügten Compose-Datei **und** unter **Environment Variables**: Coolify übergibt alles, was dort steht, an den Container. Behalten Sie die Zeile `SERVICE_FQDN_ATTRACCESS_3000`, sie verbindet Ihre Domain. Starten Sie das Deployment erneut.
- **Eigener Server oder Installation aus dem Quellcode:** in der Datei `.env`, in der Service-Unit oder wo immer Sie die Variablen setzen.
- **balena:** siehe [balena-Gerät aktualisieren](installation/balena-update.md).

### Wenn der erste Start mit einer anderen Meldung stehen bleibt

In diesen Fällen wurde nichts geändert. Beheben Sie die Ursache und starten Sie erneut.

| Meldung                                                                                              | Was zu tun ist                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `… holds data encrypted with AUTH_SESSION_SECRET, which is not set`                                  | Setzen Sie `AUTH_SESSION_SECRET` für diesen einen Start auf den Wert, den die frühere Version verwendet hat.                                                                              |
| `AUTH_SESSION_SECRET is not the secret this database was written with, or a stored value is damaged` | Suchen Sie den Wert, den die frühere Version wirklich verwendet hat, zum Beispiel in Ihrem Backup oder im alten Container. Achten Sie auf Anführungszeichen und Leerzeichen.              |
| `AUTH_SESSION_SECRET opens the stored data, but not all of it`                                       | Die Meldung nennt die Werte, die sich nicht öffnen lassen. Siehe [Werte mit einem früheren Geheimnis](#werte-mit-einem-früheren-geheimnis).                                               |
| `These environment variables have an invalid value: …`                                               | Korrigieren Sie die Werte, oder löschen Sie diese Variablen und tragen Sie die Werte später in den Einstellungen ein.                                                                     |
| `The main secret of this installation is missing`                                                    | Das Speicherverzeichnis gehört nicht zu dieser Datenbank. Binden Sie das richtige Volume ein, oder stellen Sie Speicher und Datenbank aus demselben Backup wieder her.                    |
| `The main secret in … does not belong to this database`                                              | Stellen Sie Speicher und Datenbank aus demselben Backup wieder her.                                                                                                                       |
| `The main secret file in … is damaged`, `The main secret in … cannot be read`                        | Prüfen Sie Besitzer und Rechte der Datei `secrets/main-secret`, oder stellen Sie Speicher und Datenbank aus demselben Backup wieder her. Löschen Sie die Datei nicht.                     |
| `previous-secrets.json in … cannot be read`                                                          | Korrigieren Sie die Datei: Sie muss gültiges JSON sein, und der Benutzer, unter dem Attraccess läuft (`10001` im Docker-Image), muss sie lesen dürfen.                                    |
| `The main secret cannot be stored in …`                                                              | Machen Sie das Speicherverzeichnis oder den Ordner aus `MAIN_SECRET_DIR` für den Benutzer beschreibbar, den die Meldung nennt (`10001` im Docker-Image): `chown -R 10001:10001 <Ordner>`. |
| `This database has no main secret yet`                                                               | Diese Instanz läuft mit `SKIP_DATABASE_MIGRATIONS`. Starten Sie zuerst die Instanz, die die Migrationen ausführt.                                                                         |

Steht in der Meldung aus Schritt 3 `Some stored values cannot be read`, hat eine frühere Version nach dem Update in die Datenbank geschrieben, oder ein Wert ist beschädigt. Werte, die sich mit dem aktuellen `AUTH_SESSION_SECRET` öffnen lassen, wurden übernommen. Setzen Sie für die genannten Werte das `AUTH_SESSION_SECRET`, das diese frühere Version verwendet hat, und starten Sie noch einmal, bevor Sie die Variablen löschen. Kennen Sie es nicht, löschen Sie die Variablen und geben Sie die Zugangsdaten neu ein, sobald Attraccess läuft.

Auch eine **neue** Installation, die eine der alten Variablen setzt, bleibt mit der Meldung aus Schritt 3 stehen. Löschen Sie die Variable und starten Sie erneut.

#### Werte mit einem früheren Geheimnis

Wurde `AUTH_SESSION_SECRET` irgendwann geändert, ohne die Daten umzustellen, gehören einige gespeicherte Zugangsdaten noch zum Wert davor. Auch die frühere Version konnte sie nicht mehr verwenden. Dieselbe Meldung erscheint, wenn ein gespeicherter Wert beschädigt ist oder ein Text wie ein Name zufällig wie ein verschlüsselter Wert aussieht (`v1.` und viele Buchstaben). Wählen Sie einen Weg:

- **Neu eingeben.** Starten Sie die frühere Version, öffnen Sie die genannten Stellen, geben Sie die Zugangsdaten noch einmal ein oder löschen Sie sie, ändern Sie einen Namen, der nur verschlüsselt aussieht, und aktualisieren Sie erneut.
- **Attraccess auch das frühere Geheimnis geben**, wenn Sie es noch kennen. Speichern Sie es bei gestopptem Attraccess im Speicherverzeichnis und starten Sie danach wieder mit dem bisherigen `AUTH_SESSION_SECRET`:

  ```bash
  docker compose run --rm --no-deps -T --entrypoint sh attraccess -c \
    'umask 077 && mkdir -p /app/storage/secrets && cat > /app/storage/secrets/previous-secrets.json \
     && chown -R 10001:10001 /app/storage/secrets' <<'EOF'
  [{ "kind": "session-secret", "secret": "DAS-FRUEHERE-GEHEIMNIS" }]
  EOF
  ```

  Schreiben Sie ein `"` im Geheimnis als `\"` und ein `\` als `\\`.

### Zurück zur Version davor

Stoppen Sie Attraccess, stellen Sie die Datenbank **und** das Speicherverzeichnis aus dem Backup von vor dem Update wieder her, setzen Sie die alten Variablen wieder und starten Sie die vorherige Version. Alles, was seit dem Backup passiert ist, geht verloren.

Sie können ein Datenbank-Backup von vor dem Update auch in der neuen Version wiederherstellen. Attraccess stellt es dann noch einmal um. Das alte Geheimnis findet es im Speicherverzeichnis (`secrets/previous-secrets.json`). Fehlt dieser Ordner, zum Beispiel weil Sie auch den alten Speicher wiederhergestellt haben, setzen Sie `AUTH_SESSION_SECRET` noch einmal für einen Start und löschen es danach.

## Flows arbeiten jetzt mit Geräten

Ab Attraccess 2.1 arbeiten Flows mit [Geräten](devices/overview.md): einem Shelly, einem Matter-Schloss, einem Companion-PC oder einem Gerät, das Sie selbst anlegen, einem [HTTP-Gerät](devices/http-devices.md) oder einem [MQTT-Gerät](devices/mqtt-devices.md). Sechs [Geräteknoten](flows/device-nodes.md) ersetzen die MQTT-, HTTP- und Companion-Knoten und die Knoten von Plugins. Der erste Start von 2.1 wandelt alle Flows einmal um, auch Flows aus einer 1.x-Installation.

### Vor dem Update auf 2.1

1. **Sichern Sie die Datenbank**, siehe [Backup & Wiederherstellung](installation/backup-restore.md), und prüfen Sie, ob das Backup vollständig ist. Nur damit können Sie zur alten Version zurück.
2. **Notieren Sie jeden Plugin-Knoten**, oder machen Sie Bildschirmfotos: das Gerät, was der Knoten tut, Grenzwerte und womit er verbunden ist. Diese Knoten und ihre Einstellungen sind nach dem Update weg. Exportieren Sie die Flows zusätzlich, um darin nachsehen zu können.
3. **Beenden Sie alle Sitzungen und bringen Sie die Maschinen in einen sicheren Zustand.** Attraccess schaltet während des Updates nichts: Eine eingeschaltete Maschine bleibt an, und der Flow, der sie ausschalten würde, ist danach vielleicht gestoppt.
4. Aktualisieren Sie die Plugins zusammen mit Attraccess. Die Plugins Shelly, Matter und WAGO bieten in ihren Versionen für 2.0 keine Geräte an. Fragen Sie die Anbieter anderer Plugins nach einer Version, die das tut.
5. Lassen Sie `AUTH_SESSION_SECRET` für den ersten Start stehen, siehe [Weniger Umgebungsvariablen](#weniger-umgebungsvariablen). Fehlt es, schlägt der Start fehl, und nichts wird geändert.

### Was das Update macht

- **MQTT- und HTTP-Knoten** werden zu Aktionen und Ereignissen von HTTP- und MQTT-Geräten: ein HTTP-Gerät je Ressource oder globalem Flow mit HTTP-Knoten und ein MQTT-Gerät je MQTT-Server, den die Knoten verwenden. Die Aktionen heißen zum Beispiel „Publish ON to workshop/laser/power“. Auf der Seite **Alle Geräte** können Sie später alles umbenennen.
- **Online-Meldungen von Zigbee2MQTT, Tasmota und Shelly** (`zigbee2mqtt/<Name>/availability`, `tele/<Name>/LWT`, `<Name>/online`) werden zur **Online-Meldung** des Geräts: Das Gerät zeigt dann selbst, ob es erreichbar ist. Ein Flow, der aus einer solchen Nachricht nur den Zustand einer Ressource setzt, startet stattdessen mit **Geräteerreichbarkeit geändert**. Kennungen und Begründungen bleiben, wie sie sind. Eigene Namen erkennt das Update ebenfalls, wenn ein Flow andere Topics desselben Geräts verwendet, etwa `<Name>/command/switch:0`. Ist es nicht sicher, wird die Nachricht ein Ereignis wie jede andere.
- **Companion-Knoten** zeigen auf denselben PC wie vorher.
- **Zugangsdaten** aus HTTP-Knoten wandern verschlüsselt in die Verbindung des Geräts und werden nicht mehr angezeigt. Das betrifft die Header `Authorization`, `Proxy-Authorization` und `Cookie`, Header mit `token`, `key`, `secret` oder `auth` im Namen und `user:password@` in einer Adresse. **Passwörter in einem Query-String (`?token=…`) bleiben sichtbar.** Verschieben Sie sie in einen Header. Dasselbe gilt für das Passwort in `user:password@`, wenn der Benutzername ein Ausdruck wie `{{variables.flow.user}}` ist. Auch Zugangsdaten innerhalb eines Ausdrucks bleiben sichtbar, etwa `{{#if tag}}geheim{{/if}}` in einem Header: Sie werden zu einer Einstellung des Knotens.
- **Namen in Vorlagen** werden mit umgestellt: `{{payload.value}}` nach einer MQTT-Nachricht wird zu `{{device.data.payload.value}}`. Braucht ein Flow zwei Ergebnisse gleichzeitig, heißt das zweite `device2`.
- Positionen, Verbindungen, Namen und ob ein Flow eingeschaltet ist, bleiben, wie sie waren.
- **Plugin-Knoten** (jeder Knoten, dessen Typ mit `plugin.` beginnt) werden samt ihren Verbindungen entfernt. **Was nach ihnen kam, läuft nicht mehr.**

Alles geschieht in einem Schritt. Geht etwas schief, wird nichts geändert, und der Start schlägt mit einer Meldung fehl.

### Gestoppte Flows

Das Update wandelt einen Flow nur um, wenn er danach **genau** das tut, was er vorher getan hat. Die anderen stoppt es. Typische Gründe:

- Ein Name in einer Vorlage kann von zwei verschiedenen Knoten kommen, je nachdem, welchen Weg der Durchlauf genommen hat.
- Eine Vorlage verwendet alle Daten auf einmal, zum Beispiel `{{json this}}`, oder bildet Namen erst beim Ausführen.
- Eine Vorlage ist fehlerhaft oder verwendet eine unbekannte Funktion.
- Den MQTT-Server oder den PC eines Knotens gibt es nicht mehr, oder eine Einstellung fehlt oder ist ungültig.
- Ein Knoten, der Abrechnungsposten hinzufügt, steht hinter einer HTTP-Anfrage oder einem wartenden MQTT-Knoten. Die Antwort konnte Menge oder Referenz des Postens setzen, und das Update kann das nicht erkennen. Behalten Sie beim Reparieren die festen Werte des Knotens, oder setzen Sie sie mit **Payload setzen** aus der Antwort.

> [!WARNING]
> **Ein gestoppter Flow tut gar nichts**: kein Auslöser, keine Taste, keine Messung. Hat er eine Maschine beim Start einer Sitzung eingeschaltet, bleibt sie aus. Hat er die Maschine am Ende **ausgeschaltet**, **bleibt sie an**. Sitzungen mit einem abgerechneten Zähler starten vielleicht nicht, oder ihre Abrechnung bleibt offen. Flows, die an einen gestoppten Flow senden, schlagen dort fehl. Andere Flows laufen normal weiter.

Der alte Flow bleibt verschlüsselt erhalten. Sie sehen ihn an diesen Stellen: als **Gestoppt** in den Flow-Listen, unter **Handlungsbedarf** auf der Detailseite der Ressource und im Server-Log.

Öffnen Sie den Flow, um ihn zu [reparieren](flows/flow-editor.md#ein-gestoppter-flow). Die Seite nennt jedes Problem mit dem Grund und was zu tun ist. **Mit KI reparieren** schreibt eine Anfrage für einen KI-Chat wie ChatGPT oder Claude. Sie fügen die Antwort ein, prüfen den Flow auf der Arbeitsfläche und speichern ihn. Attraccess selbst sendet nichts an eine KI. Erst nach dem Speichern läuft der Flow wieder.

### Nach dem Update

1. Sehen Sie die Flows jeder Ressource und die [globalen Flows](flows/global-flows.md) durch. Reparieren Sie alles, was **Gestoppt** ist.
2. Bauen Sie die Plugin-Knoten mit [Geräteknoten](flows/device-nodes.md) neu auf. Nehmen Sie Ihre Notizen dazu. Die Seiten zu [Shelly](plugins/shelly/overview.md#shelly-geräte-in-flows), [Matter](plugins/matter/flow-node.md) und [WAGO](plugins/wago/cc100-runtime.md#steuerungen-in-flows) nennen, was jedes Gerät anbietet. Das gilt auch für Zähler, die über einen Plugin-Knoten gelesen wurden: siehe [Eine Sitzung nach dem Zähler eines Geräts abrechnen](flows/energy-metering.md#eine-sitzung-nach-dem-zähler-eines-geräts-abrechnen).
3. **Testen Sie jede Maschine**: Starten Sie eine Sitzung, beenden Sie sie und prüfen Sie, ob richtig geschaltet und abgerechnet wird. Testen Sie auch Türen und Schlösser.
4. Exportieren Sie die Flows neu, wenn Sie Dateien als Sicherung aufheben. Alte Dateien werden abgelehnt; der Editor öffnet dann aber dieselbe Reparaturseite für die Datei.

Das Log des ersten Starts nennt jeden geänderten Flow. Ein Flow ohne Zeile ist so wie vorher. Suchen Sie nach `DevicesInCore`:

```text
Flow "Laser power" (ID 12, resource "Laser cutter") was converted to devices
Flow "Door" (ID 15, resource "Workshop") could not be converted and is stopped until it is repaired (8c1f…: ambiguous_name)
Flow "Extraction" (ID 18, resource "Table saw") changed: 2 plugin node(s) were removed (plugin.shelly.control)
```

### Was sich leicht ändert

Umgewandelte Flows tun, was sie vorher getan haben, mit diesen Ausnahmen:

- **Nach einer fehlgeschlagenen HTTP-Anfrage mit Protokollieren und weiter** meinen die alten Namen jetzt die Antwort der fehlgeschlagenen Anfrage, und die ist leer. Vorher konnten sie noch die Werte von vor der Anfrage enthalten.
- **Sitzung des Flows:** Nach einer HTTP-Antwort oder einer empfangenen MQTT-Nachricht verwenden die Knoten für Abrechnungsposten und für das Beenden einer Sitzung die Sitzung, die den Flow gestartet hat. Vorher nahmen sie die neueste Sitzung der Ressource oder die, die ein gleichnamiges Feld der Antwort nannte. Bei einer Maschine für mehrere Personen: Ist die Sitzung, die den Flow gestartet hat, schon vorbei, schlägt **Aktive Sitzung beenden** jetzt fehl, statt eine andere zu beenden.
- **Wiederholte Online-Meldungen:** Ein Flow, der jetzt mit **Geräteerreichbarkeit geändert** startet, startet, wenn das Gerät online oder offline geht, und einmal nach einem Start von Attraccess. Dieselbe Nachricht noch einmal, etwa nachdem der MQTT-Server weg war, startet ihn nicht mehr. Der Zustand der Ressource ist derselbe, außer ein anderer Flow hat ihn inzwischen unter derselben Kennung geändert.
- **Online-Meldungen mit anderem Inhalt:** Eine Nachricht, die weder das Wort für online noch das für offline ist, etwa eine leere, ändert den Zustand der Ressource nicht mehr. Vorher galt in einem solchen Flow alles außer „online“ als offline.
- **Einen umgewandelten Online-Flow einschalten:** Der Flow setzt den Zustand beim nächsten Wechsel des Geräts oder beim nächsten Start von Attraccess. Vorher geschah das sofort, wenn der MQTT-Server die letzte Nachricht behalten hatte.
- **Gesundheit:** Enthält eine HTTP-Antwort ein Feld `health`, überschreibt es nicht mehr, was ein späterer Knoten **Gesundheitszustand setzen** setzt. Das Log nennt diese Knoten. Haben Sie das gebraucht, entscheiden Sie mit einem Knoten **Wenn** über `device.data.health.status` und verwenden zwei solche Knoten.
- `{{#each this}}` über eine Antwort läuft nicht mehr auch über `resource`.
- Eine Antwort, die ein Text oder eine Liste ist und auf die **Payload setzen** folgt, wirkt sich jetzt aus. Vorher ging sie verloren.
- Felder einer Antwort, deren Name einen Punkt enthält, etwa `ENERGY.Power` oder `1-0:1.8.0`, finden **Wenn**, **Payload setzen** und **Variablen lesen** jetzt auf jeder Ebene. Vorher nur ganz oben in der Antwort. In Vorlagen stehen solche Namen in eckigen Klammern: `{{device.data.[ENERGY.Power]}}`.
- Die Texte von Fehlermeldungen lauten anders. Ändern Sie Flows, die einen solchen Text vergleichen.

Knoten, die gespeichert wurden, bevor es die Einstellung **Bei Fehler** gab, beenden bei einem Fehler weiterhin ihren Zweig.

### Zurück zur alten Version

Die Umwandlung lässt sich nicht rückgängig machen. Um zur alten Version zurückzukehren, stoppen Sie Attraccess, stellen das **Datenbank-Backup von vor dem Update** wieder her und starten die alte Version. Alles, was seit dem Backup passiert ist, geht dabei verloren, auch Sitzungen und Buchungen.

## Umzug von SQLite auf PostgreSQL

Attraccess läuft jetzt ausschließlich auf PostgreSQL. Das ist ein Breaking Change und erscheint in einem Major-Release. Installationen früherer Versionen, die ihre Daten in `<STORAGE_ROOT>/attraccess.sqlite` gespeichert haben, übernehmen ihre Daten beim ersten Start automatisch.

### Vor dem Upgrade

1. **Stoppen Sie die alte Instanz** (jeden Container, der das Storage-Volume nutzt) und erstellen Sie ein [Backup](installation/backup-restore.md) des Storage-Volumes (es enthält `attraccess.sqlite`). Der erste Start migriert die SQLite-Datei an Ort und Stelle; dieses Backup ist deshalb die einzige unveränderte Kopie. Eine 1.x-Instanz, die weiterläuft, würde in eine Datei schreiben, die bereits kopiert wurde.
2. **Fügen Sie einen PostgreSQL-Dienst hinzu** und lassen Sie `DATABASE_URL` auf eine **leere** Datenbank zeigen. Die mitgelieferten Compose-Dateien (Docker Compose, Portainer, Coolify, balena) enthalten bereits einen (`postgres:18.7-alpine`, nicht Teil des Attraccess-Images); siehe [Docker Compose](installation/docker-compose.md) und [Portainer](installation/portainer.md). Haben Sie Attraccess mit einem einfachen `docker run` gestartet, müssen Sie einen PostgreSQL-Container starten und `DATABASE_URL` setzen, **bevor** Sie das neue Image laden, denn die neue Version startet ohne beides nicht.
3. Planen Sie Speicherplatz ein: Die alte SQLite-Datei bleibt nach dem Import auf dem Datenträger (siehe unten), neben den neuen PostgreSQL-Daten. Der Storage-Ordner und die SQLite-Datei müssen für den Attraccess-Container beschreibbar sein, denn die Datei wird an Ort und Stelle migriert und danach verschoben. Braucht die Datei noch SQLite-Migrationen, beendet eine schreibgeschützte Datei den Start, bevor etwas importiert wird (`attempt to write a readonly database`); andernfalls läuft der Import durch und nur das Verschieben schlägt fehl (siehe [Fehler und Wiederholung](#fehler-und-wiederholung)).
4. Notieren Sie, wie Ihre Plugins eingerichtet sind. Plugin-Daten werden nicht übernommen (siehe [Plugin-Daten werden nicht übernommen](#plugin-daten-werden-nicht-übernommen)).
5. **balena:** Das Update entfernt Duplicati samt seinen Backup-Jobs, und Attraccess startet erst, wenn der neue [restic-Sidecar](installation/backup-restore.md#balena-restic-sidecar) eingerichtet ist. Übernehmen Sie die Duplicati-Einstellungen und setzen Sie die neuen Variablen **vor** dem Update, wie in [balena: von Duplicati zum restic-Sidecar](#balena-von-duplicati-zum-restic-sidecar) beschrieben.

Lassen Sie `AUTH_SESSION_SECRET` und die übrigen Variablen der alten Version für den ersten Start stehen. Attraccess braucht das alte Geheimnis, um die importierten Daten zu lesen, und sagt Ihnen danach, welche Variablen Sie löschen: siehe [Weniger Umgebungsvariablen](#weniger-umgebungsvariablen). Die Datei in `sqlite-backup` verwendet weiterhin das alte Geheimnis. Bewahren Sie den Wert so lange auf wie die Datei.

Setzen Sie nicht `DATABASE_TYPE=sqlite`: Der Start schlägt dann mit einer Meldung fehl, die auf diese Seite verweist.

### balena: von Duplicati zum restic-Sidecar

Frühere balena-Releases sicherten mit Duplicati, das Sie in seiner Weboberfläche eingerichtet haben. Das neue Release enthält kein Duplicati: Das Update entfernt den Dienst, seine Backup-Jobs und die dort eingegebenen Einstellungen. An seine Stelle tritt der neue Dienst `backup` (restic), den Sie über Gerätevariablen einrichten. Er **startet nicht ohne seine Einstellungen, und Attraccess wartet auf ihn**: Ein Gerät ohne Backup bleibt nicht unbemerkt. Lesen Sie die Duplicati-Einstellungen aus, solange Duplicati noch läuft, und setzen Sie die neuen Variablen vor dem Update.

**1. Duplicati-Einstellungen auslesen (altes Release, vor dem Update).** Öffnen Sie die Duplicati-Weboberfläche wie bisher (Port `8200` des Dienstes `duplicati`, meist über einen Proxy-Host im Nginx Proxy Manager). Wählen Sie für jeden Backup-Job **Export**, dann **Als Kommandozeile**, und setzen Sie den Haken bei **Exportiere Passwörter**. Bewahren Sie das Ergebnis in einem Passwortmanager auf. Der Befehl enthält die Ziel-URL mit ihren Optionen, `--passphrase` und `--retention-policy`; der Zeitplan gehört nicht dazu, notieren Sie ihn daher zusätzlich von der Zeitplan-Seite des Jobs. Verwenden Sie die Werte so (Wert im Duplicati-Export → Einstellung des Sidecars):

- Ziel-URL `s3://<bucket>/<ordner>?s3-server-name=<server>&…` → `BACKUP_REPOSITORY=s3:https://<server>/<bucket>/<neuer ordner>` (mit `use-ssl=false`: `s3:http://…`; Amazon S3: `s3:s3.amazonaws.com/<bucket>/<neuer ordner>`)
- `auth-username` (oder `aws-access-key-id`) → `AWS_ACCESS_KEY_ID`
- `auth-password` (oder `aws-secret-access-key`) → `AWS_SECRET_ACCESS_KEY`
- `s3-location-constraint` (Region), falls gesetzt → `AWS_DEFAULT_REGION`
- Ziel-URL `b2://<bucket>/<ordner>?auth-username=<key id>&auth-password=…` (oder `b2-accountid`, `b2-applicationkey`) → `BACKUP_REPOSITORY=b2:<bucket>:<neuer ordner>`, `B2_ACCOUNT_ID=<key id>`, `B2_ACCOUNT_KEY=<application key>`
- `--passphrase` → Nicht übertragbar: restic legt ein neues Repository an. Wählen Sie ein neues `BACKUP_PASSWORD` und **behalten Sie die Duplicati-Passphrase** für die alten Backups.
- Zeitplan-Seite des Jobs (z. B. täglich um 03:00 Uhr; nicht im Export) → `BACKUP_SCHEDULE` (Cron mit 5 Feldern, `0 3 * * *` ist der Standard)
- `--retention-policy` (z. B. „intelligent" = `1W:1D,4W:1W,12M:1M`) → `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` (für „intelligent": `7`, `4`, `12`)

Nutzen Sie für das restic-Repository einen **neuen Ordner**, nicht den Ordner der Duplicati-Dateien: Die beiden Formate dürfen sich nicht mischen, und die alten Duplicati-Backups bleiben daneben lesbar. Der Sidecar sichert dieselben Volumes, die in den mitgelieferten Dienst `duplicati` eingebunden waren, und zusätzlich einen Dump der PostgreSQL-Datenbank; weitere Ordner, die Sie Ihrem Duplicati-Job hinzugefügt haben, werden nicht übernommen. Andere Duplicati-Ziele (SFTP, WebDAV, …) entsprechen [restic-Repositories](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html); prüfen Sie vor dem Update, dass der Sidecar sie erreicht.

**2. Die neuen Variablen setzen, noch auf dem alten Release.** Setzen Sie `BACKUP_REPOSITORY`, `BACKUP_PASSWORD`, die Zugangsdaten (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, …) und bei Bedarf `BACKUP_SCHEDULE` und `BACKUP_KEEP_*` als **Gerätevariablen** (nicht als Flottenvariablen, siehe [restic-Sidecar](installation/backup-restore.md#balena-restic-sidecar)). Den Dienst `backup` gibt es noch nicht, daher können es keine Dienstvariablen sein; balena startet die laufenden Dienste einmal neu, um sie zu übernehmen, was nicht schadet. Muss das Gerät vorerst ohne Backup laufen, setzen Sie stattdessen `BACKUP_DISABLED=true`: Attraccess startet dann und protokolliert eine Warnung.

**3. Ein letztes Duplicati-Backup erstellen.** Sobald balena die Variablen übernommen hat, stoppen Sie den Dienst `attraccess` im balena-Dashboard (Schritt 1 von [Vor dem Upgrade](#vor-dem-upgrade)): Ihn vor Schritt 2 zu stoppen reicht nicht, denn das Übernehmen der Variablen kann ihn wieder starten. Starten Sie den Job auf der Startseite von Duplicati mit seiner Schaltfläche **Start** und warten Sie, bis er erfolgreich ist. Dieses Backup enthält die unveränderte `attraccess.sqlite`. Lassen Sie `attraccess` bis zum Update gestoppt.

**4. Aktualisieren Sie das Gerät auf Version 2.0.3** und lassen Sie es einmal starten: Diese Version importiert die SQLite-Datei. Ein neueres Release hält auf einem Gerät an, das noch SQLite nutzt. Aktualisieren Sie danach auf das neueste Release, wie in [balena-Gerät aktualisieren](installation/balena-update.md) beschrieben.

**5. Den Sidecar prüfen.** Sein Log zeigt `backups enabled: schedule …`, und Attraccess startet. Der Start prüft nur die Einstellungen selbst (vorhanden und gültig), nicht, ob das Ziel funktioniert; führen Sie daher gleich ein erstes Backup aus und listen Sie es auf:

```bash
balena-engine exec -it <backup-container> attraccess-backup backup
balena-engine exec -it <backup-container> attraccess-backup snapshots
```

Protokolliert der Dienst `attraccess` stattdessen `waiting for the backup service`, nennt das Log des Dienstes `backup` die fehlende oder ungültige Einstellung. Korrigieren Sie die Variable; die Dienste starten neu, und Attraccess startet von selbst. Endet das Backup selbst mit `BACKUP FAILED`, nennen die Zeilen davor die Ursache (Adresse, Zugangsdaten, ein falsches Passwort für ein bestehendes Repository); bis zum nächsten erfolgreichen Lauf löst der Alarm [`BackupFailed`](monitoring/prometheus-grafana.md#backup-alarme) aus.

**6. Behalten Sie die alten Duplicati-Backups**, bis die restic-Snapshots weit genug zurückreichen. Um eines davon später wiederherzustellen, installieren Sie Duplicati an beliebiger Stelle (zum Beispiel auf einem Laptop), öffnen **Wiederherstellungen** und wählen **Direkte Wiederherstellung aus Sicherungsdateien** und geben Ziel-URL und Passphrase aus Schritt 1 ein. Löschen Sie danach den Duplicati-Ordner im Bucket.

Wurde das Gerät schon ohne Schritt 1 aktualisiert, sind die Duplicati-Einstellungen mit dem Dienst verschwunden; entnehmen Sie Adresse und Zugangsdaten des Ziels dann Ihrem Speicheranbieter.

### Was beim ersten Start passiert

Bei jedem Start wartet Attraccess auf PostgreSQL und wendet die ausstehenden Datenbankmigrationen an, **bevor** es die Lizenz prüft, Plugins startet, HTTP-Anfragen annimmt oder mit Geräten spricht. Beim ersten Start von 2.0 sind das:

1. Die Baseline-Migration legt das PostgreSQL-Schema an, das dem letzten SQLite-Schema entspricht.
2. Die Import-Migration sucht nach `<STORAGE_ROOT>/attraccess.sqlite`. Ohne die Datei tut sie nichts (eine neue Installation) und protokolliert `No SQLite file at <file>: nothing to import.` Prüfen Sie diese Zeile, wenn Sie einen Import erwartet haben: Der Import läuft nur einmal, ein erster Start ohne die Datei (Volume nicht eingebunden, anderes `STORAGE_ROOT`) hinterlässt also eine leere Installation. Mit der Datei wendet sie zuerst die veröffentlichten SQLite-Migrationen **auf die Datei selbst** an; die Datei wird also an Ort und Stelle verändert.
3. Sie kopiert jede Kerntabelle in **einer Transaktion** nach PostgreSQL. IDs und Sequenzen bleiben erhalten (neue IDs schließen an die höchste an, die SQLite je vergeben hat), Zeitpunkte werden als UTC gespeichert (eine Zeit ohne Offset gilt als UTC), Dezimalwerte bleiben exakt, JSON bleibt erhalten, und Guthaben werden unverändert übernommen und nicht doppelt verbucht. Fremdschlüssel werden vor dem Commit geprüft.
4. Nach dem Commit wird die SQLite-Datei beiseitegelegt (siehe unten). Spätere Migrationen, etwa die globalen Formulare, laufen danach wie bei jeder anderen Installation auf den importierten Daten.

Die Import-Migration läuft nur einmal. Große Installationen brauchen beim ersten Start länger.

### Wohin die SQLite-Datei kommt

Nach einem erfolgreichen Import werden die SQLite-Datei und ihre `-wal`-, `-shm`- und `-journal`-Dateien nach `<STORAGE_ROOT>/sqlite-backup/` verschoben. Eine vorhandene Datei wird nie überschrieben: Existiert `sqlite-backup/attraccess.sqlite` bereits, erhält die neue Datei einen UTC-Zeitstempel im Namen, etwa `attraccess-20261121T093000123Z.sqlite`.

Attraccess **bewahrt die Datei auf und löscht sie nie**. Löschen Sie sie selbst, sobald Sie die Installation geprüft und ein PostgreSQL-Backup haben. Die Datei in `sqlite-backup/` ist die migrierte Datei, nicht das Original: Um zu 1.x zurückzukehren, spielen Sie das Backup des Storage-Volumes ein, das Sie vor dem Upgrade erstellt haben.

### Plugin-Daten werden nicht übernommen

Der Import kopiert nur die Kerntabellen. Tabellen, für die PostgreSQL keine Tabelle hat, also die Tabellen der Plugins, ihre `plugin_migrations_*`-Tabellen und die Verwaltungsdaten des Plugin-Speichers, werden nicht kopiert. Ihre Namen werden einmal als Warnung protokolliert, die auch die Backup-Datei nennt.

Plugins starten auf PostgreSQL deshalb mit leerem Speicher. Installieren Sie ihre 2.0-Builds wie gewohnt und richten Sie sie neu ein; für 1.x gebaute Plugins laden unter 2.0 nicht (siehe [Upgrade auf Attraccess 2.0](plugins/installing-plugins.md#upgrade-auf-attraccess-20)). Die alten Plugin-Daten liegen in der Backup-Datei (und in Ihrem Backup von vor dem Upgrade).

### Fehler und Wiederholung

Schlägt der Import vor dem Commit fehl, wird nichts importiert, die SQLite-Datei bleibt, wo sie ist, und die API beendet sich mit einer Fehlermeldung. Eine Zeile, die sich nicht speichern lässt (ein ungültiger Zeitpunkt, ein gebrochener Fremdschlüssel, eine verletzte Integritätsbedingung), lässt den gesamten Import scheitern; die Meldung nennt die Tabelle, die Zeile (über ihren Schlüssel) und die Spalte oder Integritätsbedingung; ein gebrochener Fremdschlüssel nennt die Bedingung und bis zu fünf betroffene Schlüssel. Andere Werte der Zeile werden nie angezeigt. Korrigieren oder löschen Sie die Zeile in `attraccess.sqlite` (etwa mit dem Werkzeug `sqlite3`, zuerst an einer Kopie) oder melden Sie die Meldung auf GitHub, und starten Sie dann erneut: Der nächste Start wiederholt den Import. Die Datei steht dann womöglich schon auf dem letzten SQLite-Schema; das ist unschädlich. Jede Migration läuft in ihrer eigenen Transaktion, die Baseline bleibt also angewendet; der Import leert die Ausgangsdaten (Seed-Daten) der Baseline, bevor er kopiert.

- **PostgreSQL enthält bereits Benutzer und die SQLite-Datei ist vorhanden.** Der Start schlägt mit einer Fehlermeldung fehl, die die Datei nennt, und nichts wird verändert. Leeren Sie entweder die PostgreSQL-Datenbank (die Datenbank oder ihr Schema löschen und neu anlegen) und starten Sie erneut, oder verschieben Sie die SQLite-Datei aus dem Storage-Ordner, wenn PostgreSQL Ihre Daten bereits enthält. Das passiert auch, wenn ein früherer Start die Datei importiert, aber vor dem Verschieben angehalten hat (das Log zeigt dann `Copied <rows> rows into PostgreSQL (committed).`): PostgreSQL enthält Ihre Daten, verschieben Sie die Datei also nach `<STORAGE_ROOT>/sqlite-backup/`.
- **Zwei Instanzen starten gleichzeitig.** Die Migrationen laufen unter einem PostgreSQL-Advisory-Lock: Eine Instanz führt sie aus, die andere protokolliert `Waiting for another instance to finish the database migrations...`, wartet und findet danach nichts mehr zu tun.
- **Das Verschieben der Datei schlägt nach dem Commit fehl** (etwa weil eine Datei namens `sqlite-backup` im Weg ist). Attraccess protokolliert eine Warnung und startet trotzdem: Die Daten liegen bereits in PostgreSQL, und der Import gilt als erledigt, er läuft also nie wieder. Verschieben oder löschen Sie `attraccess.sqlite` (und ihre `-wal`-, `-shm`- und `-journal`-Dateien) selbst.

### Logzeilen, auf die Sie achten sollten

Verfolgen Sie den Start mit `docker compose logs -f attraccess`. Der Import protokolliert unter `SqliteImport` (englische Meldungen):

```text
Importing the SQLite database <file> into PostgreSQL...
Brought the SQLite file to the last SQLite migration (N migration(s) applied).
Copied <rows> rows into PostgreSQL (committed).
SQLite import complete: <rows> rows in <n> tables; the SQLite file is at <path>.
  <table>: <rows>
Not imported (plugin data and other tables PostgreSQL has no table for): ...
```

Auf die Abschlusszeile folgt eine Zeile je Tabelle. Davor protokolliert `DatabaseStartup` die Zeile `Database: PostgreSQL <url> (schema ...)`, ohne das Passwort in der URL.

## Lizenzserver und Telemetrie nach einem Update

Versionen mit dem [Lizenzserver](installation/license-server.md) nehmen nach dem Update von selbst Kontakt zu `https://license.attraccess.com` auf: Die Instanz registriert sich im Hintergrund und sendet täglich einen Telemetriebericht mit Zahlen, Summen und Installationsangaben, gespeichert mit der URL der Instanz (nicht anonym; siehe [Datenschutz / DSGVO](installation/license-server.md#datenschutz-dsgvo)). Dafür muss niemand etwas tun.

Um **vor** dem Update zu widersprechen, tragen Sie zuerst die Variablen in Ihre Konfiguration ein:

```bash
LICENSE_SERVER_ENABLED=false   # gar kein Kontakt
# oder nur:
TELEMETRY_ENABLED=false        # Lizenzsynchronisierung bleibt, keine Telemetrie
```

Von Hand eingefügte Schlüssel bleiben **manuell** und werden nie angetastet.

## Docker Compose

```bash
cd /pfad/zu/attraccess

# Neuestes Image herunterladen
docker compose pull

# Container mit neuem Image neustarten
docker compose up -d
```

Attraccess führt Datenbankmigrationen automatisch beim Start durch. Lesen Sie zuerst
[Vor der Aktualisierung](#vor-der-aktualisierung). Das Upgrade von 1.x braucht zusätzliche Schritte, siehe
[Umzug von SQLite auf PostgreSQL](#umzug-von-sqlite-auf-postgresql).

`docker compose pull` holt auch den Matter-Sidecar. Wenn Sie das Matter-Plugin nutzen, aktualisieren Sie den Sidecar vor
dem Plugin: Image holen und Container neu erstellen (`docker compose up -d matter-sidecar`), dann das Plugin unter
**Einstellungen → Plugins** aktualisieren. Bis beide zusammenpassen, zeigt die Matter-Seite `incompatible`; Attraccess
läuft weiter. Der Sidecar speichert keine Daten, das ist also gefahrlos. Siehe
[Matter: Updates und Versionsunterschiede](plugins/matter/operator.md#updates-und-versionsunterschiede).

Sind [automatische Plugin-Updates](plugins/installing-plugins.md#automatische-updates) eingeschaltet, kann sich das
Matter-Plugin aktualisieren, bevor das neue Sidecar-Image geholt ist. Aktualisieren Sie zuerst das Sidecar-Image, oder
stellen Sie die **Automatische Update-Regel des Plugins** für das Matter-Plugin auf **Aus**
([Einstellungen für ein einzelnes Plugin](plugins/installing-plugins.md#einstellungen-für-ein-einzelnes-plugin)).

## Klassisches Docker

```bash
# Laufenden Container stoppen und entfernen (Volumes bleiben erhalten)
docker stop attraccess && docker rm attraccess

# Neuestes Image von Docker Hub oder GHCR laden
docker pull attraccess/attraccess:latest
# oder:
docker pull ghcr.io/attraccess/attraccess:latest

# Container mit den gleichen Volumes/Umgebungsvariablen neu erstellen, plus DATABASE_URL eines
# zuvor gestarteten PostgreSQL-Dienstes (siehe "Umzug von SQLite auf PostgreSQL")
docker run -d --name attraccess ... attraccess/attraccess:latest
```

## Portainer

1. Öffnen Sie Portainer
2. Navigieren Sie zu **Stacks** → `attraccess`
3. Klicken Sie auf **Pull and redeploy**
4. Bestätigen Sie die Aktion

## Eine feste Version festlegen

Standardmäßig verweist der Tag `latest` auf den neuesten Release. Um eine feste Version zu verwenden, ersetzen Sie `latest` in Ihrer `docker-compose.yml` durch den gewünschten SemVer-Tag (z. B. `v0.1.2`):

```yaml
services:
  attraccess:
    image: attraccess/attraccess:v0.1.2
```

Anschließend mit `docker compose up -d` anwenden.

## Fehlerbehebung

Falls nach einer Aktualisierung Probleme auftreten:

1. Prüfen Sie die Logs:
   ```bash
   docker compose logs -f attraccess
   ```
2. Stellen Sie bei Bedarf ein [Backup](installation/backup-restore.md) wieder her
3. Melden Sie Probleme auf [GitHub](https://github.com/Attraccess/Attraccess/issues)

## Siehe auch

- [Backup & Wiederherstellung](installation/backup-restore.md)
- [Häufige Probleme](faq/common-issues.md)
