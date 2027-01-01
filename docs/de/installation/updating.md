# Aktualisierung

<!-- llms-description: Attraccess mit Docker, Portainer oder Coolify aktualisieren, welche Umgebungsvariablen Sie löschen und die besonderen Schritte für 2.1 (Flows) und den Umstieg von 1.x (SQLite). -->

Aktualisierungen bringen Fehlerbehebungen, geschlossene Sicherheitslücken und neue Funktionen. Kleine, häufige Schritte gehen seltener schief als ein großer im Jahr.

```mermaid
flowchart LR
  accTitle: Die Schritte einer Aktualisierung
  A[Hinweise lesen] --> B[Backup erstellen]
  B --> C[Neue Version laden]
  C --> D[Prüfen, ob alles läuft]
```

Attraccess passt seine Datenbank selbst an, wenn die neue Version startet. Zurück zu einer älteren Version kommen Sie nur mit einem Backup.

## Prüfen, ob eine neue Version verfügbar ist

Wenn Sie die Systemeinstellungen verwalten dürfen, weist Sie auf jeder Seite ein Banner auf eine neue Version hin. Sie können auch unter **Einstellungen → Über** nachsehen: Dort stehen Ihre Version, die neueste und ob ein Update verfügbar ist.

![Der Bereich Über mit der installierten und der neuesten Version](../../_media/app/de/settings-about.webp)

## Vor der Aktualisierung

1. Lesen Sie die [Release-Notes](https://github.com/Attraccess/Attraccess/releases) aller Versionen zwischen Ihrer und der neuen.
2. Erstellen Sie ein [Backup](installation/backup-restore.md).
3. Wählen Sie eine Zeit, in der keine Maschine benutzt wird.
4. Prüfen Sie in dieser Tabelle, ob Ihr Update besondere Schritte braucht:

| Sie aktualisieren von                                               | Lesen Sie zuerst                                                                                                                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jeder Version, die `AUTH_SESSION_SECRET` setzt                      | [Weniger Umgebungsvariablen](#weniger-umgebungsvariablen). **Jede Installation** muss einmal einige Variablen löschen.                                                          |
| balena                                                              | [balena-Gerät aktualisieren](installation/balena-update.md)                                                                                                                     |
| Jeder Version, die eine Variable mit `SSL_` setzt                   | [SSL-Einstellungen wirken jetzt](#ssl-einstellungen-wirken-jetzt). Attraccess wechselt vielleicht zwischen `http` und `https` oder startet nicht.                               |
| Jeder Version mit SAML und hinterlegtem Service-Provider-Zertifikat | [SAML-Anmeldeanfragen werden nur noch auf Wunsch signiert](#saml-anmeldeanfragen-werden-nur-noch-auf-wunsch-signiert). Die Anmeldung funktioniert danach vielleicht nicht mehr. |
| Einer Version vor **2.1**                                           | [Flows arbeiten jetzt mit Geräten](#flows-arbeiten-jetzt-mit-geräten). Manche Flows werden vielleicht gestoppt, und alle Plugin-Knoten werden entfernt.                         |
| Einer Version **1.x**                                               | [Umzug von SQLite auf PostgreSQL](#umzug-von-sqlite-auf-postgresql). Sie brauchen einen Datenbankdienst, und Plugins beginnen leer.                                             |
| Einer Version vor dem Lizenzserver                                  | [Lizenzserver und Telemetrie](#lizenzserver-und-telemetrie-nach-einem-update). Er startet von selbst.                                                                           |
| Attractap-Firmware vor **2.6.0**                                    | [Jeder Reader koppelt neu](attractap/pairing.md#nach-dem-upgrade-jeder-reader-koppelt-neu). Der erste Start löscht alle Reader mit Namen, Verknüpfungen und Einstellungen.      |
| balena mit **Duplicati**                                            | [Von Duplicati zum restic-Sidecar](#balena-von-duplicati-zum-restic-sidecar). Ohne die neuen Backup-Einstellungen startet Attraccess nicht.                                     |

> [!WARNING]
> **Attraccess hält an, bis die alten Variablen gelöscht sind.** Es braucht jetzt nur noch `DATABASE_URL`. Behalten Sie `AUTH_SESSION_SECRET` für den ersten Start, und lesen Sie [Weniger Umgebungsvariablen](#weniger-umgebungsvariablen), **bevor** Sie aktualisieren.

> [!WARNING]
> **Das Update auf 2.1 kann Flows stoppen, die Maschinen schalten oder abrechnen.** Eine solche Maschine wird dann von Attraccess nicht mehr ausgeschaltet oder abgerechnet, bis Sie den Flow reparieren. Erstellen Sie zuerst ein Backup der Datenbank: Ohne Backup gibt es kein Zurück.

> [!WARNING]
> **Setzen Sie eine Variable, die mit `SSL_` beginnt?** Attraccess wechselt vielleicht zwischen `http` und `https` oder startet nicht. Lesen Sie [SSL-Einstellungen wirken jetzt](#ssl-einstellungen-wirken-jetzt), **bevor** Sie aktualisieren.

## Docker Compose

Im Ordner mit Ihrer `docker-compose.yml`:

```bash
# Neue Version laden
docker compose pull

# Starten
docker compose up -d
```

Prüfen Sie danach:

1. `docker compose logs -f attraccess` zeigt keine Fehler.
2. Melden Sie sich an, starten und beenden Sie eine Sitzung an einer Maschine.
3. Aktualisieren Sie unter **Einstellungen → Plugins** die Plugins.

**Mit dem Matter-Plugin:** Aktualisieren Sie den Sidecar vor dem Plugin. Die Befehle oben tun das. Bis beide zusammenpassen, zeigt die Matter-Seite `incompatible`, und Attraccess läuft weiter. Wenn sich [Plugins selbst aktualisieren](plugins/installing-plugins.md#automatische-updates), ist das Plugin vielleicht schneller; laden Sie zuerst den Sidecar oder stellen Sie die **Automatische Update-Regel des Plugins** für das Matter-Plugin auf **Aus** ([Einstellungen für ein einzelnes Plugin](plugins/installing-plugins.md#einstellungen-für-ein-einzelnes-plugin)). Mehr dazu: [Matter: Updates und Versionsunterschiede](plugins/matter/operator.md#updates-und-versionsunterschiede).

## Companion-PCs

Die [Companion-App](devices/companion.md#updates-der-app) auf Ihren PCs installiert die Version, die Ihr Server mitbringt, von selbst, sobald der PC entsperrt ist. Ihre Updates tragen die Signatur des Attraccess-Projekts. Updates von einem Server, den Sie selbst bauen, werden nicht automatisch installiert: Installieren Sie die App auf diesen PCs von Hand. Ein Mac, der mit einer DMG-Datei eingerichtet wurde, braucht einmal eine Installation von Hand. Prüfen Sie unter Linux nach dem Update von 1.8 auf 1.9, ob die App läuft, und starten Sie sie sonst von Hand: Bis dahin kann Attraccess diesen PC nicht sperren.

[Companion für das iPad](devices/companion-ipad.md) aktualisiert sich nie selbst: Bauen, signieren und installieren Sie neue Versionen von Hand.

## Portainer

1. Öffnen Sie **Stacks** → `attraccess` → **Editor**.
2. Klicken Sie auf **Update the stack**.
3. Schalten Sie **Re-pull image and redeploy** ein und bestätigen Sie.

## Coolify

Öffnen Sie die Ressource und stellen Sie sie mit den neuesten Images neu bereit. Hat sich die [Compose-Datei](https://github.com/Attraccess/Attraccess/blob/main/coolify.docker-compose.yml) geändert, übernehmen Sie zuerst die neue und tragen Ihre eigenen Änderungen wieder ein.

## Klassisches Docker

```bash
# Laufenden Container stoppen und entfernen (Volumes bleiben erhalten)
docker stop attraccess && docker rm attraccess

# Neue Version laden
docker pull ghcr.io/attraccess/attraccess:latest

# Container mit denselben Volumes und Variablen wie vorher neu erstellen
docker run -d --name attraccess ... ghcr.io/attraccess/attraccess:latest
```

Wenn Sie von 1.x kommen, brauchen Sie zusätzlich einen [PostgreSQL-Dienst](#umzug-von-sqlite-auf-postgresql) und `DATABASE_URL`.

## Eine feste Version festlegen

`latest` ist immer der neueste Release. Um bei einer Version zu bleiben, schreiben Sie sie in Ihre `docker-compose.yml`, zum Beispiel `v2.0.3`:

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:v2.0.3
```

Führen Sie danach `docker compose up -d` aus.

## Fehlerbehebung

1. Lesen Sie das Protokoll: `docker compose logs -f attraccess`. Die letzten Zeilen nennen die Ursache.
2. Brauchen Sie die alte Version zurück, stellen Sie das [Backup](installation/backup-restore.md) von vor dem Update wieder her **und** starten Sie die alte Version. Eine alte Version kann keine Datenbank öffnen, die eine neue geändert hat.
3. Melden Sie uns das Problem auf [GitHub](https://github.com/Attraccess/Attraccess/issues).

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

## SSL-Einstellungen wirken jetzt

Nur wenn Sie eine Variable setzen, die mit `SSL_` beginnt. Prüfen Sie sie vor der Aktualisierung, und ändern Sie nur diese. Die [alten Variablen](#weniger-umgebungsvariablen) lassen Sie für den ersten Start, wie sie sind:

| Sie haben gesetzt                                                                               | Was zu tun ist                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SSL_KEY_FILE` und `SSL_CERT_FILE`, hinter einem Proxy mit HTTPS                                | Entfernen Sie beide. Sonst erreicht der Proxy Attraccess nicht mehr.                                                                                                                                                                                                            |
| Beide, ohne Proxy, und Sie nutzen Attractap-Reader                                              | Reader akzeptieren nur Zertifikate einer öffentlichen Stelle wie Let's Encrypt. Haben Sie ein anderes, entfernen Sie beide. Folgen Sie sonst den Schritten unten.                                                                                                               |
| Beide, ohne Proxy und ohne Reader                                                               | Folgen Sie den Schritten unten. Der Port antwortet jetzt nur noch mit `https`.                                                                                                                                                                                                  |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES=false` oder ein anderes Wort für „aus“ wie `0` oder `no` | Das bedeutet jetzt „aus“, und aus `https` wird `http`. Setzen Sie `true`, um `https` zu behalten. Möchten Sie `http`, [schalten Sie es in der richtigen Reihenfolge ab](installation/ssl-setup.md#option-2-selbst-signierte-zertifikate), sonst können Sie sich nicht anmelden. |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` auf einen Text, der weder „an“ noch „aus“ bedeutet      | Attraccess startet nicht. Verwenden Sie `true` oder `false`.                                                                                                                                                                                                                    |
| Nur eine der beiden Dateien, oder Dateien und ein selbst-signiertes Zertifikat                  | Attraccess startet nicht. [Wählen Sie eine Option](installation/ssl-setup.md).                                                                                                                                                                                                  |

Wenn Attraccess jetzt Ihr eigenes Zertifikat nutzt:

1. Prüfen Sie, dass Ihre Dateien [lesbar und vollständig](installation/ssl-setup.md#option-3-ihr-eigenes-zertifikat) sind.
2. Stellen Sie nach dem Update **Einstellungen → Allgemein → Anwendungs-URL** auf die `https`-Adresse.
3. Stellen Sie Ihre Attractap-Reader auf SSL um, [wie hier beschrieben](installation/ssl-setup.md#option-3-ihr-eigenes-zertifikat).
4. Falls Sie Prometheus nutzen, [setzen Sie `scheme: https`](monitoring/prometheus-grafana.md#anpassen-der-gebündelten-konfigurationen).

## SAML-Anmeldeanfragen werden nur noch auf Wunsch signiert

Nur wenn Sie [SAML](user-management/sso-saml.md) mit hinterlegtem **Service-Provider-Zertifikat** und **Service-Provider-Privatschlüssel** nutzen. Bisher reichten diese allein, damit Attraccess seine Anmeldeanfragen signiert. Jetzt entscheidet der Schalter **AuthnRequests signieren**. Solange eine **Abmelde-URL des Identitätsanbieters** eingetragen ist, werden Anfragen immer signiert.

Nimmt Ihr Dienst nur signierte Anfragen an, schalten Sie **AuthnRequests signieren** vor dem Update ein. Sonst kann sich danach niemand mehr über diesen Dienst anmelden.

## Flows arbeiten jetzt mit Geräten

Ab Attraccess 2.1 arbeiten Flows mit [Geräten](devices/overview.md): einem Shelly, einem Matter-Schloss, einem Companion-PC oder einem Gerät, das Sie selbst anlegen, einem [HTTP-Gerät](devices/http-devices.md) oder einem [MQTT-Gerät](devices/mqtt-devices.md). Sechs [Geräteknoten](flows/device-nodes.md) ersetzen die MQTT-, HTTP- und Companion-Knoten und die Knoten von Plugins. Der erste Start von 2.1 wandelt alle Flows einmal um, auch Flows aus einer 1.x-Installation.

```mermaid
flowchart TD
  accTitle: Was mit einem Flow beim Update auf 2.1 geschieht
  A[Ihr Flow] --> B{Lässt er sich sicher umwandeln?}
  B -->|Ja| C[Er läuft mit Geräten weiter]
  B -->|Nein| D[Er ist gestoppt, bis Sie ihn reparieren]
  A -.->|Knoten von Plugins| E[Entfernt, neu aufbauen]
```

### Vor dem Update auf 2.1

1. **Sichern Sie die Datenbank**, siehe [Backup & Wiederherstellung](installation/backup-restore.md), und prüfen Sie, ob das Backup vollständig ist. Nur damit können Sie zur alten Version zurück.
2. **Notieren Sie jeden Plugin-Knoten**, oder machen Sie Bildschirmfotos: das Gerät, was der Knoten tut, Grenzwerte und womit er verbunden ist. Diese Knoten und ihre Einstellungen sind nach dem Update weg. Exportieren Sie die Flows zusätzlich, um darin nachsehen zu können.
3. **Beenden Sie alle Sitzungen und bringen Sie die Maschinen in einen sicheren Zustand.** Attraccess schaltet während des Updates nichts: Eine eingeschaltete Maschine bleibt an, und der Flow, der sie ausschalten würde, ist danach vielleicht gestoppt.
4. Aktualisieren Sie die Plugins zusammen mit Attraccess. Die Plugins Shelly, Matter und WAGO bieten in ihren Versionen für 2.0 keine Geräte an. Fragen Sie die Anbieter anderer Plugins nach einer Version, die das tut.
5. Lassen Sie `AUTH_SESSION_SECRET` für den ersten Start gesetzt, siehe [Weniger Umgebungsvariablen](#weniger-umgebungsvariablen). Fehlt es, schlägt der Start fehl, und nichts wird geändert.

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

Attraccess 1.x hatte seine Daten in der Datei `attraccess.sqlite` im Speicherordner. Ab 2.0 nutzt es PostgreSQL. Der erste Start kopiert Ihre Daten von selbst.

```mermaid
flowchart TD
  accTitle: Der erste Start beim Umstieg von 1.x
  A[Alte Version gestoppt, Backup erstellt] --> B[Leeres PostgreSQL bereit]
  B --> C[Erster Start der neuen Version]
  C --> D{Alles kopiert?}
  D -->|Ja| E[Die SQLite-Datei kommt nach sqlite-backup]
  D -->|Nein| F[Nichts ist kopiert, der Start endet mit einer Meldung]
  F -->|Ursache beheben| C
```

### Vor dem Upgrade

1. **Stoppen Sie die alte Version**, also jeden Container, der das Storage-Volume nutzt. Eine 1.x, die weiterläuft, würde in eine Datei schreiben, die schon kopiert ist.
2. **Erstellen Sie ein [Backup](installation/backup-restore.md) des Storage-Volumes.** Der erste Start verändert die SQLite-Datei; dieses Backup ist deshalb die einzige unveränderte Kopie.
3. **Fügen Sie einen PostgreSQL-Dienst hinzu** und setzen Sie `DATABASE_URL` auf eine **leere** Datenbank. Unsere Dateien für [Docker Compose](installation/docker-compose.md), [Portainer](installation/portainer.md), Coolify und balena enthalten schon einen. Bei einem einfachen `docker run` starten Sie PostgreSQL selbst, **bevor** Sie das neue Image laden.
4. **Prüfen Sie den Speicherplatz.** Die alte Datei bleibt neben der neuen Datenbank liegen.
5. **Prüfen Sie, ob Attraccess schreiben darf**, in den Speicherordner und in die SQLite-Datei. Eine schreibgeschützte Datei kann den Start verhindern (`attempt to write a readonly database`).
6. **Notieren Sie, wie Ihre Plugins eingerichtet sind.** [Ihre Daten werden nicht übernommen](#plugin-daten-werden-nicht-übernommen).
7. **Auf balena:** Richten Sie zuerst die [neuen Backups](#balena-von-duplicati-zum-restic-sidecar) ein und aktualisieren Sie dann auf **2.0.3**; diese Version kopiert die Daten. Eine neuere hält auf einem Gerät an, das noch SQLite nutzt.

Lassen Sie `AUTH_SESSION_SECRET` und die anderen Variablen der alten Version für den ersten Start gesetzt. Attraccess braucht das alte Secret, um die kopierten Daten zu lesen, und nennt Ihnen danach, [welche Variablen Sie löschen](#weniger-umgebungsvariablen). Die Datei in `sqlite-backup` nutzt weiterhin das alte Secret. Bewahren Sie den Wert so lange auf wie die Datei.

Laden Sie danach die neue Version wie oben beschrieben. Setzen Sie nicht `DATABASE_TYPE=sqlite`; Attraccess verweigert dann den Start.

### Was beim ersten Start passiert

1. Attraccess wartet auf PostgreSQL und legt die Tabellen an.
2. Es sucht `<STORAGE_ROOT>/attraccess.sqlite`, bringt die Datei auf den neuesten Stand und kopiert alles **in einem Schritt**: alles oder nichts. IDs, Zeiten, Beträge und Guthaben bleiben genau gleich.
3. Es legt die SQLite-Datei beiseite und startet wie gewohnt.

Bei vielen Daten dauert das länger als sonst.

> [!WARNING]
> Kopiert wird **nur einmal**. Findet der erste Start die Datei nicht, etwa weil das Volume fehlt oder `STORAGE_ROOT` anders ist, erhalten Sie eine leere Installation, und im Protokoll steht `No SQLite file at <file>: nothing to import.` Leeren Sie dann die PostgreSQL-Datenbank, beheben Sie die Ursache und starten Sie erneut.

### Logzeilen, auf die Sie achten sollten

Beobachten Sie den Start mit `docker compose logs -f attraccess`:

```text
Importing the SQLite database <file> into PostgreSQL...
Brought the SQLite file to the last SQLite migration (N migration(s) applied).
Copied <rows> rows into PostgreSQL (committed).
SQLite import complete: <rows> rows in <n> tables; the SQLite file is at <path>.
  <table>: <rows>
Not imported (plugin data and other tables PostgreSQL has no table for): ...
```

Danach folgt eine Zeile je Tabelle.

### Wohin die SQLite-Datei kommt

Nach dem erfolgreichen Kopieren liegt die SQLite-Datei in `<STORAGE_ROOT>/sqlite-backup/`. Gibt es dort schon eine Datei mit diesem Namen, bekommt die neue die Uhrzeit in den Namen, zum Beispiel `attraccess-20261121T093000123Z.sqlite`.

Attraccess löscht sie nie. Löschen Sie sie selbst, sobald alles läuft und Sie ein PostgreSQL-Backup haben.

> [!NOTE]
> Das Update hat diese Datei verändert. Um zu 1.x zurückzukehren, nehmen Sie das Backup, das Sie vorher erstellt haben.

### Plugin-Daten werden nicht übernommen

Kopiert werden nur die Daten von Attraccess selbst. Plugins beginnen leer: Installieren Sie ihre Versionen für 2.0 und richten Sie sie neu ein. Versionen für 1.x laden nicht; siehe [Upgrade auf Attraccess 2.0](plugins/installing-plugins.md#upgrade-auf-attraccess-20). Die alten Plugin-Daten bleiben in der SQLite-Datei und in Ihrem Backup.

### Fehler und Wiederholung

Schlägt das Kopieren fehl, ist nichts kopiert, die SQLite-Datei bleibt, wo sie ist, und Attraccess beendet sich mit einer Meldung. Beheben Sie die Ursache und starten Sie erneut; der nächste Start wiederholt das Kopieren.

| Was Sie sehen                                                       | Was zu tun ist                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eine Meldung, die eine Tabelle und eine Zeile nennt                 | Diese Zeile lässt sich nicht speichern. Korrigieren oder löschen Sie sie in `attraccess.sqlite` mit dem Werkzeug `sqlite3`, zuerst an einer Kopie. Oder schicken Sie uns die Meldung über GitHub. Andere Werte der Zeile werden nie angezeigt.                                                                                   |
| PostgreSQL enthält schon Benutzer, und die SQLite-Datei ist da      | Es wurde nichts verändert. **Enthält PostgreSQL Ihre Daten**, verschieben Sie die SQLite-Datei nach `<STORAGE_ROOT>/sqlite-backup/`. Das ist so, wenn im Protokoll eines früheren Starts `Copied <rows> rows into PostgreSQL (committed).` steht. **Wenn nicht**, leeren Sie die PostgreSQL-Datenbank (löschen und neu anlegen). |
| „Waiting for another instance to finish the database migrations...“ | Zwei Instanzen sind gleichzeitig gestartet. Warten Sie; eine davon erledigt die Arbeit.                                                                                                                                                                                                                                          |
| Eine Warnung, dass sich die Datei nicht verschieben ließ            | Ihre Daten sind schon in PostgreSQL, und Attraccess läuft. Verschieben oder löschen Sie `attraccess.sqlite` und ihre `-wal`-, `-shm`- und `-journal`-Dateien selbst.                                                                                                                                                             |

### balena: von Duplicati zum restic-Sidecar

Ältere balena-Releases haben Backups mit Duplicati erstellt. Das neue nutzt den Dienst `backup` (restic), den Sie mit Variablen einrichten. Das Update **entfernt Duplicati samt Jobs und Einstellungen**, und **Attraccess wartet, bis die neuen Backup-Einstellungen da sind**. Halten Sie deshalb diese Reihenfolge ein:

```mermaid
flowchart TD
  accTitle: Die Reihenfolge beim Wechsel von Duplicati zu restic
  A[1 Duplicati-Einstellungen auslesen] --> B[2 Neue Variablen setzen]
  B --> C[3 Letztes Duplicati-Backup]
  C --> D[4 Gerät aktualisieren]
  D --> E[5 Neues Backup prüfen]
```

**1. Duplicati-Einstellungen auslesen, noch auf dem alten Release.** Öffnen Sie Duplicati wie bisher (Port `8200` des Dienstes `duplicati`, meist über einen Proxy-Host). Wählen Sie für jeden Backup-Job **Export**, dann **Als Kommandozeile**, und setzen Sie den Haken bei **Exportiere Passwörter**. Bewahren Sie das Ergebnis in einem Passwortmanager auf. Notieren Sie auch den Zeitplan von der Zeitplan-Seite des Jobs; er steht nicht im Export.

Die erste Zeile jedes Paares stammt aus dem Duplicati-Export, die zweite ist Ihre neue Variable:

```text
S3-Speicher
  s3://<bucket>/<ordner>?s3-server-name=<server>&…
  BACKUP_REPOSITORY=s3:https://<server>/<bucket>/<neuer ordner>

S3-Speicher mit use-ssl=false
  s3://<bucket>/<ordner>?s3-server-name=<server>&use-ssl=false&…
  BACKUP_REPOSITORY=s3:http://<server>/<bucket>/<neuer ordner>

Amazon S3
  s3://<bucket>/<ordner>?…
  BACKUP_REPOSITORY=s3:s3.amazonaws.com/<bucket>/<neuer ordner>

Backblaze B2
  b2://<bucket>/<ordner>?auth-username=<key id>&auth-password=…
  BACKUP_REPOSITORY=b2:<bucket>:<neuer ordner>
```

Die übrigen Werte:

| Im Duplicati-Export                                                        | Neue Variable                                                                                                                      |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `auth-username` oder `aws-access-key-id` bei einer Adresse mit `s3://`     | `AWS_ACCESS_KEY_ID`                                                                                                                |
| `auth-password` oder `aws-secret-access-key` bei einer Adresse mit `s3://` | `AWS_SECRET_ACCESS_KEY`                                                                                                            |
| `s3-location-constraint` (Region), falls gesetzt                           | `AWS_DEFAULT_REGION`                                                                                                               |
| `auth-username` oder `b2-accountid` bei einer Adresse mit `b2://`          | `B2_ACCOUNT_ID`                                                                                                                    |
| `auth-password` oder `b2-applicationkey` bei einer Adresse mit `b2://`     | `B2_ACCOUNT_KEY`                                                                                                                   |
| `--passphrase`                                                             | Nicht übertragbar. Wählen Sie ein neues `BACKUP_PASSWORD` und **behalten Sie die alte Passphrase**, um die alten Backups zu lesen. |
| Zeitplan, z. B. täglich um 03:00 Uhr                                       | `BACKUP_SCHEDULE`, ein Cron-Ausdruck mit 5 Feldern (`0 3 * * *` ist der Standard)                                                  |
| `--retention-policy`, z. B. „intelligent“ = `1W:1D,4W:1W,12M:1M`           | `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` (für „intelligent“: `7`, `4`, `12`)                               |

Nehmen Sie für die neuen Backups einen **neuen Ordner**; die beiden Formate dürfen sich nicht mischen. Der neue Dienst sichert dieselben Volumes wie das mitgelieferte Duplicati und zusätzlich die PostgreSQL-Datenbank. Andere Ordner, die Sie selbst ergänzt hatten, sind nicht dabei. Zu anderen Zielen (SFTP, WebDAV, …) siehe die [restic-Dokumentation](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html); prüfen Sie vor dem Update, ob das Gerät sie erreicht.

**2. Neue Variablen setzen, noch auf dem alten Release.** Setzen Sie `BACKUP_REPOSITORY`, `BACKUP_PASSWORD`, die Zugangsdaten und bei Bedarf `BACKUP_SCHEDULE` und `BACKUP_KEEP_*` als **Gerätevariablen**, nicht als Flottenvariablen ([warum](installation/backup-restore.md#balena-restic-sidecar)). balena startet die Dienste danach einmal neu; das schadet nicht. Muss das Gerät vorerst ohne Backup laufen, setzen Sie stattdessen `BACKUP_DISABLED=true`.

**3. Ein letztes Duplicati-Backup erstellen.** Sobald balena die Variablen übernommen hat, stoppen Sie den Dienst `attraccess` im balena-Dashboard. Ihn vor Schritt 2 zu stoppen reicht nicht, denn das Übernehmen der Variablen kann ihn wieder starten. Starten Sie dann den Job in Duplicati mit **Start** und warten Sie, bis er erfolgreich ist. Dieses Backup enthält die unveränderte `attraccess.sqlite`. Lassen Sie `attraccess` bis zum Update gestoppt.

**4. Aktualisieren Sie das Gerät auf Version 2.0.3** und lassen Sie es einmal starten: Diese Version kopiert die SQLite-Datei. Ein neueres Release hält auf einem Gerät an, das noch SQLite nutzt. Aktualisieren Sie danach auf das neueste Release, wie unter [balena-Gerät aktualisieren](installation/balena-update.md) beschrieben.

**5. Das neue Backup prüfen.** Das Protokoll des Dienstes `backup` zeigt `backups enabled: schedule …`, und Attraccess startet. Attraccess prüft nur, ob die Einstellungen gültig sind, nicht, ob das Ziel funktioniert. Erstellen Sie deshalb gleich ein erstes Backup und listen Sie es auf:

```bash
balena-engine exec -it <backup-container> attraccess-backup backup
balena-engine exec -it <backup-container> attraccess-backup snapshots
```

- Protokolliert `attraccess` die Zeile `waiting for the backup service`, nennt das Protokoll von `backup` die fehlende oder ungültige Einstellung. Korrigieren Sie sie; der Rest geschieht von selbst.
- Endet das Backup mit `BACKUP FAILED`, nennen die Zeilen davor die Ursache: die Adresse, die Zugangsdaten oder ein falsches Passwort für ein bestehendes Repository. Der Alarm [`BackupFailed`](monitoring/prometheus-grafana.md#backup-alarme) bleibt an, bis ein Backup gelingt.

**6. Behalten Sie die alten Duplicati-Backups**, bis die neuen weit genug zurückreichen. Um ein altes wiederherzustellen, installieren Sie Duplicati an beliebiger Stelle, öffnen **Wiederherstellungen**, wählen **Direkte Wiederherstellung aus Sicherungsdateien** und geben Adresse und Passphrase aus Schritt 1 ein. Löschen Sie den Duplicati-Ordner erst danach.

Wurde das Gerät schon ohne Schritt 1 aktualisiert, sind die Duplicati-Einstellungen weg. Nehmen Sie Adresse und Zugangsdaten dann von Ihrem Speicheranbieter.

## Lizenzserver und Telemetrie nach einem Update

Ab der Version mit dem [Lizenzserver](installation/license-server.md) verbindet sich Attraccess von selbst mit `https://license.attraccess.com`. Die Verbindung dient der Lizenz, und Attraccess sendet darüber einmal am Tag einen Bericht mit Zahlen. Der Bericht wird mit der Adresse Ihrer Installation gespeichert, ist also nicht anonym; siehe [Datenschutz / DSGVO](installation/license-server.md#datenschutz-dsgvo).

Wenn Sie das nicht möchten, tragen Sie **vor** dem Update eine dieser Zeilen in Ihre Konfiguration ein:

```bash
# Gar kein Kontakt
LICENSE_SERVER_ENABLED=false
# Oder: nur kein täglicher Bericht
TELEMETRY_ENABLED=false
```

Haben Sie eine bezahlte Lizenz? Dann wenden Sie sich an uns, bevor Sie den Lizenzserver abschalten: [contact@attraccess.com](mailto:contact@attraccess.com).

## Siehe auch

- [Backup & Wiederherstellung](installation/backup-restore.md)
- [Häufige Probleme](faq/common-issues.md)
