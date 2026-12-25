# balena-Gerät einrichten

<!-- llms-description: So richten Sie Attraccess auf einem balena-Gerät ein: Variablen, Passwörter, DNS und Zertifikat, Gerät ersetzen, Hauptgeheimnis ändern und Startmeldungen beheben. -->

Auf einem balena-Gerät läuft der komplette Stack (`docker-compose.balena.yml`): Attraccess mit seiner Datenbank, Nginx Proxy Manager, Grafana, RabbitMQ, Zigbee2MQTT, Mailpit, Backups und die Einstellungsseite config-ui. Sie geben ihm eine Domain und einen Ort für seine Backups. Alles andere erzeugt das Gerät selbst: sein [Hauptgeheimnis](settings/security.md#hauptgeheimnis), die Passwörter aller Werkzeuge und die Adressen, unter denen Sie sie öffnen.

Läuft Attraccess schon auf dem Gerät? Dann lesen Sie [balena-Gerät aktualisieren](installation/balena-update.md).

## Variablen

Setzen Sie sie im balena-Dashboard unter **Device Variables** (Gerätevariablen), und zwar für **alle Dienste**. Eine Variable, die Sie nur für einen einzelnen Dienst setzen, kann diesen Dienst warten lassen. Eine Variable ohne Wert gilt als nicht gesetzt.

**Pflicht für ein neues Gerät:**

| Variable                            | Bedeutung                                                                                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ATTRACCESS_BASE_DOMAIN`            | Die Adresse von Attraccess, zum Beispiel `makerspace.example.org`: nur der Name, ohne `https://`, Port oder Pfad                                       |
| `BACKUP_REPOSITORY`                 | Wohin die Backups gehen, zum Beispiel `s3:s3.amazonaws.com/bucket/attraccess`                                                                          |
| `BACKUP_PASSWORD`                   | Verschlüsselt die Backups. Wählen Sie ein langes, zufälliges Passwort und bewahren Sie es in einem Passwortmanager auf: Ohne es ist kein Backup lesbar |
| Zugangsdaten des Backup-Ziels       | Zum Beispiel `AWS_ACCESS_KEY_ID` und `AWS_SECRET_ACCESS_KEY`, siehe [restic-Sidecar](installation/backup-restore.md#balena-restic-sidecar)             |
| oder stattdessen: `BACKUP_DISABLED` | `true`: Das Gerät läuft mit Absicht ohne Backups                                                                                                       |

> [!WARNING]
> Verwenden Sie die Domain **nur für dieses eine Gerät** und wählen Sie sie mit Bedacht. Passkeys gehören zur Adresse: Ändern Sie die Adresse später, funktionieren sie nicht mehr und müssen neu registriert werden. Setzen Sie `ATTRACCESS_BASE_DOMAIN` und `BACKUP_REPOSITORY` als Gerätevariablen, nicht als Flottenvariablen.

**Optional:**

| Variable                                       | Standard                    | Bedeutung                                                                                                  |
| ---------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `TZ`                                           | `Europe/Berlin`             | Zeitzone                                                                                                   |
| `HETZNER_API_TOKEN`                            | –                           | Token der Hetzner Console, für das Zertifikat und die DNS-Einträge (siehe [DNS und HTTPS](#dns-und-https)) |
| `HETZNER_DNS_UPDATER_ENABLED`                  | `false`                     | `true` hält die DNS-Einträge bei Hetzner aktuell                                                           |
| `HETZNER_RECORD_NAME`                          | die Basisdomain             | Anderer Name für die DNS-Einträge                                                                          |
| `HETZNER_FORCE_IP`                             | Adresse im LAN              | Feste IPv4-Adresse für die DNS-Einträge                                                                    |
| `HETZNER_TTL`, `HETZNER_INTERVAL_SECONDS`      | `60`, `900`                 | Wie lange die Einträge zwischengespeichert werden dürfen und wie oft sie geprüft werden (Sekunden)         |
| `DNS_SERVER_ENABLED`                           | `false`                     | `true` startet den DNS-Server von config-ui                                                                |
| `DNS_LOCAL_DOMAIN`                             | die Basisdomain             | Domain, für die der DNS-Server von config-ui zuständig ist                                                 |
| `GF_SERVER_ROOT_URL`                           | `https://grafana.<Domain>/` | Adresse von Grafana                                                                                        |
| `INITIAL_ADMIN_EMAIL`                          | `admin@attraccess.org`      | Benutzer des Nginx Proxy Managers                                                                          |
| `BACKUP_SCHEDULE`, `BACKUP_KEEP_*` und weitere | täglich um 03:00 Uhr        | Siehe [restic-Sidecar](installation/backup-restore.md#balena-restic-sidecar)                               |

**Eigene Passwörter.** Sie brauchen diese Variablen nicht. Jede ersetzt ein Passwort, das sonst das Gerät erzeugt:

| Variable                     | Für                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| `GF_SECURITY_ADMIN_PASSWORD` | Grafana                                                                                  |
| `INITIAL_ADMIN_PASSWORD`     | Nginx Proxy Manager, mindestens 8 Zeichen                                                |
| `RABBITMQ_DEFAULT_PASS`      | RabbitMQ, Benutzer `attraccess`                                                          |
| `CONFIG_UI_PASSWORD`         | config-ui, mindestens 12 Zeichen                                                         |
| `MATTER_SIDECAR_AUTH_TOKEN`  | Verbindung zum Matter-Sidecar, 32 bis 512 Zeichen ohne Leerzeichen                       |
| `POSTGRES_PASSWORD`          | Datenbank. Nur vor dem ersten Start: Danach muss es das bereits verwendete Passwort sein |
| `DATABASE_URL`               | Nur für eine Datenbank auf einem anderen Server                                          |

Werte, die im Repository als Beispiel stehen, etwa `password`, werden abgelehnt.

## Schritt für Schritt

1. **Wählen Sie die Domain**, zum Beispiel `makerspace.example.org`. Die Werkzeuge bekommen Namen darunter.
2. **Bereiten Sie das Backup-Ziel vor**, zum Beispiel einen S3-Bucket mit eigenem Zugangsschlüssel.
3. **Fügen Sie das Gerät Ihrer Flotte hinzu** und setzen Sie die Pflichtvariablen, am besten vor seinem ersten Start.
4. **Lassen Sie die Domain auf das Gerät zeigen**, siehe [DNS und HTTPS](#dns-und-https).
5. **Warten Sie den ersten Start ab.** Das Log des Dienstes `setup` endet mit `setup: every service has its values` und später mit `setup: done`. Fehlt eine Variable, nennt das Log sie.
6. **Notieren Sie die Passwörter**, siehe [Passwörter anzeigen](#passwörter-anzeigen).
7. Öffnen Sie `https://<Domain>` und gehen Sie durch den [Einrichtungsassistenten](setup/first-time-setup.md). Die Adresse und die **vertrauenswürdigen Proxys** (`1`, weil der Nginx Proxy Manager vor Attraccess steht) sind schon eingestellt (siehe [Reverse Proxies und die echte Client-IP](settings/security.md#reverse-proxies-und-die-echte-client-ip)).
8. **Führen Sie ein erstes Backup aus** und prüfen Sie, ob es in der Liste steht:

   ```bash
   balena-engine exec -it <backup-container> attraccess-backup backup
   balena-engine exec -it <backup-container> attraccess-backup snapshots
   ```

## Adressen

Diese Adressen legt das Gerät im Nginx Proxy Manager an. Für `makerspace.example.org`:

| Adresse                           | Öffnet                                    |
| --------------------------------- | ----------------------------------------- |
| `makerspace.example.org`          | Attraccess                                |
| `grafana.makerspace.example.org`  | Grafana                                   |
| `config.makerspace.example.org`   | config-ui: DNS, Prometheus und der Status |
| `rabbitmq.makerspace.example.org` | RabbitMQ                                  |
| `proxy.makerspace.example.org`    | Nginx Proxy Manager                       |
| `zigbee.makerspace.example.org`   | Zigbee2MQTT                               |
| `mail.makerspace.example.org`     | Mailpit                                   |

Jede Adresse wird einmal angelegt. Sie können sie im Nginx Proxy Manager ändern oder löschen; das Gerät lässt sie danach in Ruhe. Eine Adresse, die es dort schon gibt, wird nicht angetastet. Gehen die Daten des Nginx Proxy Managers verloren, löschen Sie im Dienst `config-ui` die Datei `/data/proxy.json` und starten ihn neu: Er legt die Adressen dann wieder an. Zigbee2MQTT und Mailpit haben keine eigene Anmeldung, deshalb fragt der Nginx Proxy Manager nach einer.

Der Tab **Domain** in config-ui zeigt den Zustand der Adressen, des Zertifikats und der DNS-Einträge. Solange die Domain noch nicht funktioniert, öffnen Sie config-ui unter `http://<IP-Adresse des Geräts>:5380` und den Nginx Proxy Manager unter `http://<IP-Adresse des Geräts>:81`.

## Passwörter anzeigen

Öffnen Sie im balena-Dashboard ein Terminal des Dienstes `config-ui`, oder verbinden Sie sich von Ihrem Computer:

```bash
balena ssh <uuid> config-ui
```

Führen Sie dann aus:

```bash
attraccess-passwords
```

Der Befehl zeigt Adresse, Benutzer und Passwort jedes Werkzeugs, das Hauptgeheimnis und das zuletzt verwendete Backup-Passwort. Er funktioniert nur in einem interaktiven Terminal, und die Passwörter erscheinen in keinem Log.

> [!IMPORTANT]
> Bewahren Sie das **Hauptgeheimnis** und das **Backup-Passwort** in einem Passwortmanager auf, nicht nur auf dem Gerät. Das Backup-Passwort brauchen Sie, um ein Backup auf einem neuen Gerät wiederherzustellen.

Für ein eigenes Passwort setzen Sie die passende Variable, statt das Passwort im Werkzeug zu ändern: Das Gerät braucht diese Anmeldungen selbst. RabbitMQ bekommt sein Passwort bei jedem Start neu. Haben Sie das Passwort von Grafana oder dem Nginx Proxy Manager im Werkzeug geändert, meldet das Log von `setup`, dass die Anmeldung des Geräts nicht funktioniert: Setzen Sie die Variable auf das gewünschte Passwort, dann verwendet das Gerät es ab da. Benutzer, die Sie dort selbst angelegt haben, bleiben, wie sie sind.

**MQTT:** Verwenden Sie für den [MQTT-Server](mqtt/server-setup.md) in Attraccess den Server `rabbitmq`, Port `1883`, den Benutzer `attraccess` und das RabbitMQ-Passwort aus der Liste. Geben Sie jedem anderen MQTT-Gerät besser eine eigene Anmeldung in RabbitMQ.

**Zigbee2MQTT** startet auf einem neuen Gerät mit einer Einrichtungsseite. Tragen Sie dort `mqtt://rabbitmq:1883` als MQTT-Server ein, mit dem Benutzer `attraccess` und dem RabbitMQ-Passwort. Ändert sich dieses Passwort später, trägt das Gerät das neue selbst ein.

Um die Zigbee-Geräte in Attraccess zu nutzen, installieren Sie das [Zigbee2MQTT-Plugin](plugins/zigbee2mqtt/overview.md) und verbinden es mit diesem MQTT-Server.

## DNS und HTTPS

Die Domain und alle Namen darunter müssen zum Gerät führen, und der Browser braucht dafür ein gültiges Zertifikat.

### Mit Hetzner

Liegt die DNS-Zone Ihrer Domain bei Hetzner, erledigt das Gerät beides selbst:

1. Öffnen Sie in der [Hetzner Console](https://console.hetzner.com) das Projekt mit der DNS-Zone und erstellen Sie unter **Sicherheit → API-Tokens** ein Token mit Lese- und Schreibrechten. Tokens der alten DNS Console funktionieren nicht.
2. Setzen Sie `HETZNER_API_TOKEN` und `HETZNER_DNS_UPDATER_ENABLED=true`.

Das Gerät lässt die Domain und `*.<Domain>` auf seine Adresse im lokalen Netzwerk zeigen und fordert bei Let's Encrypt ein Zertifikat für beide an. Dafür muss kein Port zum Internet offen sein. Lassen Sie `HETZNER_DNS_UPDATER_ENABLED` weg, wenn Sie die DNS-Einträge selbst pflegen möchten; für das Zertifikat genügt das Token. Die Zone findet das Gerät über ihren Namen, `HETZNER_ZONE_ID` wird nicht mehr gebraucht.

Ist eine Zertifikatsanfrage fehlgeschlagen, versucht es das Gerät mit einem neuen `HETZNER_API_TOKEN` sofort erneut. Wenn Sie das Token später ersetzen, tragen Sie das neue auch im Nginx Proxy Manager beim Zertifikat ein: Für die Verlängerung merkt er sich das Token, mit dem es angelegt wurde.

### Mit einem anderen Anbieter

1. Legen Sie bei Ihrem Anbieter zwei A-Einträge an, `<Domain>` und `*.<Domain>`, beide mit der IP-Adresse des Geräts. Geben Sie dem Gerät in Ihrem Router eine feste Adresse. Stattdessen können Sie mit `DNS_SERVER_ENABLED=true` den DNS-Server von config-ui einschalten, die Namen dort eintragen und das Gerät in Ihrem Netzwerk als DNS-Server verwenden.
2. Öffnen Sie den Nginx Proxy Manager unter `http://<IP-Adresse des Geräts>:81` und fügen Sie ein Zertifikat für `<Domain>` und `*.<Domain>` hinzu: von Let's Encrypt mit **DNS-Challenge**, wenn Ihr Anbieter in der Liste steht, oder ein vorhandenes Zertifikat.
3. Wählen Sie das Zertifikat bei jedem Proxy-Host aus und schalten Sie **Force SSL** ein.

## Ein Gerät ersetzen

Das Backup enthält die Datenbank, die Dateien und das Hauptgeheimnis. Ein neues Gerät braucht nur die Variablen des alten:

1. Schalten Sie das alte Gerät aus. Zwei Geräte dürfen nicht gleichzeitig dieselbe Domain oder dasselbe Backup-Repository verwenden.
2. Fügen Sie das neue Gerät hinzu und setzen Sie **dieselben Variablen**: `ATTRACCESS_BASE_DOMAIN`, alle `BACKUP_*`-Variablen mit den Zugangsdaten des Ziels und jede optionale Variable des alten Geräts.
3. Warten Sie, bis `setup` die Zeile `done` protokolliert hat. Stoppen Sie alle Dienste außer `postgres` und `backup`.
4. Öffnen Sie ein Terminal des Dienstes `backup`, suchen Sie den letzten Snapshot des alten Geräts und stellen Sie ihn wieder her:

   ```bash
   attraccess-backup snapshots
   attraccess-backup restore --force <snapshot-id>
   ```

   Tun Sie das vor dem ersten nächtlichen Backup des neuen Geräts.

5. **Starten Sie alle Dienste neu**, oder das ganze Gerät. Es übernimmt das wiederhergestellte Hauptgeheimnis und damit die Passwörter des alten Geräts.

[Wiederherstellen mit dem Sidecar](installation/backup-restore.md#wiederherstellen-mit-dem-sidecar) erklärt die Einzelheiten.

## Hauptgeheimnis ändern

Das ist nur nötig, wenn jemand das Hauptgeheimnis gesehen haben könnte. Dabei ändern sich auch alle Passwörter, die das Gerät erzeugt hat. Was danach alle neu einrichten müssen, steht unter [Hauptgeheimnis ändern](settings/security.md#hauptgeheimnis-ändern).

1. Führen Sie ein Backup aus: `attraccess-backup backup` in einem Terminal des Dienstes `backup`.
2. Öffnen Sie im balena-Dashboard ein Terminal des Dienstes `attraccess` und prüfen Sie zuerst, ob sich alles lesen lässt. Dabei wird nichts geändert:

   ```bash
   node /app/dist/apps/api/scripts/main-secret.mjs change --dry-run
   ```

3. Führen Sie den Befehl ohne `--dry-run` noch einmal aus. Attraccess darf dabei weiterlaufen.
4. Starten Sie direkt danach das ganze Gerät neu. Der Dienst `setup` setzt die neuen Passwörter, und Attraccess verschlüsselt seine Daten mit dem neuen Hauptgeheimnis.
5. Lassen Sie sich die [Passwörter](#passwörter-anzeigen) anzeigen, bewahren Sie die neuen auf und führen Sie ein neues Backup aus. MQTT-Geräte, die sich als `attraccess` anmelden, brauchen das neue RabbitMQ-Passwort.

## Fehlerbehebung

Sehen Sie zuerst in das Log des Dienstes `setup`. Nach `STOPPED` versucht er es von selbst erneut; steht es in der Meldung, wurde nichts geändert.

| Meldung im Log                                                                                                                                         | Was zu tun ist                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `This new device is missing …`                                                                                                                         | Setzen Sie die genannten Variablen als Gerätevariablen.                                                                                                                                                                                                                                        |
| `ATTRACCESS_BASE_DOMAIN must be a host name only`                                                                                                      | Tragen Sie nur den Namen ein, zum Beispiel `makerspace.example.org`, ohne `https://`, Port, Pfad oder `*.`.                                                                                                                                                                                    |
| `… still has the value of an example`                                                                                                                  | Löschen Sie die Variable, oder setzen Sie ein eigenes Passwort.                                                                                                                                                                                                                                |
| `… must be a single line`                                                                                                                              | Das Passwort enthält einen Zeilenumbruch. Geben Sie es neu ein.                                                                                                                                                                                                                                |
| `CONFIG_UI_PASSWORD needs at least 12 characters`, `INITIAL_ADMIN_PASSWORD needs at least 8 characters`, `MATTER_SIDECAR_AUTH_TOKEN needs 32 to 512 …` | Wählen Sie einen längeren Wert, oder löschen Sie die Variable.                                                                                                                                                                                                                                 |
| `POSTGRES_PASSWORD (or the password in DATABASE_URL) is not the password of the database on this device`                                               | Löschen Sie die Variable. Das Gerät verwendet dann sein eigenes Passwort.                                                                                                                                                                                                                      |
| `POSTGRES_PASSWORD and the password in DATABASE_URL differ`                                                                                            | Löschen Sie `DATABASE_URL`.                                                                                                                                                                                                                                                                    |
| `DATABASE_URL is not a valid connection URL`                                                                                                           | Korrigieren Sie den Wert, zum Beispiel `postgres://benutzer:passwort@host:5432/datenbank`. Sonderzeichen im Passwort müssen prozentkodiert sein.                                                                                                                                               |
| `None of the known passwords opens the database on this device`                                                                                        | Setzen Sie `POSTGRES_PASSWORD` auf das Passwort, das die Datenbank jetzt hat.                                                                                                                                                                                                                  |
| `The database cannot be reached`                                                                                                                       | Das Log des Dienstes `postgres` zeigt die Ursache, oft eine volle oder defekte SD-Karte.                                                                                                                                                                                                       |
| `The main secret of this device is missing`                                                                                                            | Stellen Sie ein Backup wieder her, es enthält das Hauptgeheimnis. Das Gerät legt kein neues an, weil sich seine Daten damit nicht lesen ließen.                                                                                                                                                |
| `The main secret file in … is damaged`, `The main secret in … cannot be read`                                                                          | Stellen Sie ein Backup wieder her, es enthält das Hauptgeheimnis. Löschen Sie die Datei nicht.                                                                                                                                                                                                 |
| `This device still keeps its data in SQLite`                                                                                                           | Siehe [balena-Gerät aktualisieren](installation/balena-update.md#bevor-sie-beginnen).                                                                                                                                                                                                          |
| `STOPPED by an unexpected error`                                                                                                                       | Das Gerät versucht es von selbst erneut. Bleibt die Meldung, melden Sie sie mit der vollständigen Zeile auf [GitHub](https://github.com/Attraccess/Attraccess/issues).                                                                                                                         |
| `WARNING: Grafana has no administrator …`, `WARNING: Nginx Proxy Manager has no user …`                                                                | Sie haben diesen Benutzer umbenannt oder gelöscht. Verwenden Sie Ihre eigene Anmeldung, oder setzen Sie `GF_SECURITY_ADMIN_USER` auf deren Namen. Für den Nginx Proxy Manager setzen Sie `INITIAL_ADMIN_EMAIL` und `INITIAL_ADMIN_PASSWORD` darauf, damit das Gerät die Adressen anlegen kann. |
| `WARNING: … the login of this device does not work`                                                                                                    | Das Passwort wurde im Werkzeug geändert oder der Benutzer umbenannt. Setzen Sie die Variable, die die Meldung nennt, auf das gewünschte Passwort oder den neuen Namen.                                                                                                                         |
| `WARNING: … no answer within 10 minutes`                                                                                                               | Der Dienst ist langsam oder startet nicht. Sein Log zeigt die Ursache. Das Passwort kann richtig sein: Starten Sie das Gerät neu, sobald der Dienst läuft.                                                                                                                                     |
| `attraccess: waiting for the setup service`                                                                                                            | Das Log von `setup` nennt die Ursache. Steht dort `done`, ist eine Variable nur für einen einzelnen Dienst gesetzt: Setzen Sie sie für alle Dienste.                                                                                                                                           |
| `attraccess: waiting for the backup service`                                                                                                           | Das Log von `backup` nennt die fehlende oder ungültige Einstellung.                                                                                                                                                                                                                            |

Meldungen des Dienstes `config-ui`:

| Meldung im Log                                                    | Was zu tun ist                                                                                                                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `waiting for the Nginx Proxy Manager login`                       | Normal in den ersten Minuten nach einem Start. Bleibt die Meldung, vergleichen Sie Benutzer und Passwort im Nginx Proxy Manager mit `attraccess-passwords`.        |
| `the Nginx Proxy Manager account uses two-factor login`           | Mit diesem Konto kann das Gerät keine Adressen anlegen. Legen Sie sie selbst an, oder schalten Sie dafür die Zwei-Faktor-Anmeldung aus.                            |
| `… is already set up in Nginx Proxy Manager; leaving it as it is` | Nichts zu tun. Das Gerät behält Ihren eigenen Proxy-Host und ändert ihn nicht.                                                                                     |
| `the proxy hosts for … are set up without HTTPS`                  | Fügen Sie ein Zertifikat hinzu, siehe [DNS und HTTPS](#dns-und-https).                                                                                             |
| `the proxy hosts are set up, but without a certificate`           | Die Ursache nennt die Meldung `could not get a certificate` darüber, diese hier den Zeitpunkt des nächsten Versuchs.                                               |
| `HETZNER_API_TOKEN is not set`                                    | Setzen Sie das Token, oder löschen Sie `HETZNER_DNS_UPDATER_ENABLED`.                                                                                              |
| `Hetzner rejected HETZNER_API_TOKEN`                              | Erstellen Sie ein neues Token mit Lese- und Schreibzugriff und setzen Sie es, siehe [DNS und HTTPS](#dns-und-https).                                               |
| `no DNS zone for … in the Hetzner project of HETZNER_API_TOKEN`   | Erstellen Sie das Token in dem Projekt, in dem die DNS-Zone liegt.                                                                                                 |
| `could not get a certificate for …`                               | Der Rest der Meldung nennt die Ursache. Das Gerät versucht es nach 1, 2, 4 und dann 8 Stunden erneut, mit einem neuen Token sofort, aber höchstens fünfmal am Tag. |
| `could not find the LAN address of this device`                   | Prüfen Sie das Netzwerk, oder setzen Sie `HETZNER_FORCE_IP`.                                                                                                       |

## Siehe auch

- [balena-Gerät aktualisieren](installation/balena-update.md)
- [Backup & Wiederherstellung](installation/backup-restore.md#balena-restic-sidecar)
- [Prometheus und Grafana](monitoring/prometheus-grafana.md)
- [Matter: Betriebshandbuch](plugins/matter/operator.md)
