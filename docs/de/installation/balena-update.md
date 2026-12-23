# balena-Gerät aktualisieren

<!-- llms-description: So aktualisieren Sie ein bestehendes balena-Gerät, das seine Passwörter danach selbst erzeugt: Backup, zwei Starts, zu löschende Variablen und der Weg zurück. -->

Ab dieser Version erzeugt ein balena-Gerät sein [Hauptgeheimnis](settings/security.md#hauptgeheimnis) und die Passwörter aller Werkzeuge selbst. Es sind also weniger Variablen auszufüllen. Ein bestehendes Gerät wird einmal umgestellt. Danach bleibt Attraccess stehen, bis Sie die alten Variablen gelöscht haben. Planen Sie etwa eine Stunde ein, in der keine Maschine benutzt wird.

Der allgemeine Teil des Updates steht unter [Weniger Umgebungsvariablen](installation/updating.md#weniger-umgebungsvariablen), auch was danach neu eingerichtet werden muss: neu anmelden, API-Tokens anlegen, MCP-Clients verbinden und Zwei-Faktor-Wiederherstellungscodes erzeugen.

## Bevor Sie beginnen

1. **Auf dem Gerät muss Version 2.0.3 oder neuer laufen**, und diese Version muss einmal gestartet sein. Ein 1.x-Gerät speichert seine Daten noch in SQLite: Das Update bleibt dort stehen, ohne etwas zu ändern. Aktualisieren Sie es zuerst auf 2.0.3, siehe [Umzug von SQLite auf PostgreSQL](installation/updating.md#umzug-von-sqlite-auf-postgresql).
2. **Führen Sie ein frisches Backup aus**, in einem Terminal des Dienstes `backup`, und prüfen Sie, ob es in der Liste steht. Dieses Backup ist Ihr Weg zurück:

   ```bash
   attraccess-backup backup
   attraccess-backup snapshots
   ```

3. **Notieren Sie alle Geräte- und Flottenvariablen mit ihren Werten**, vor allem `AUTH_SESSION_SECRET`, `BACKUP_REPOSITORY` und `BACKUP_PASSWORD`.
4. **Prüfen Sie den freien Speicherplatz.** Das Update behält eine Kopie der Datenbank auf dem Gerät, zusätzlich zu dem Platz, den ein Backup braucht. Das erste erfolgreiche Backup nach dem Update entfernt sie. Mit `BACKUP_DISABLED=true` entfernt sie niemand: Löschen Sie sie in einem Terminal des Dienstes `backup` mit `rm -r /var/lib/backup/before-update`, sobald das Gerät funktioniert.
5. **Löschen Sie noch keine Variable.** Der erste Start braucht die alten Werte.
6. **Optional: Setzen Sie `ATTRACCESS_BASE_DOMAIN`** auf die Adresse, die das Gerät schon hat, nur den Namen ohne `https://`. Das Gerät legt dann die noch fehlenden [Adressen](installation/balena-setup.md#adressen) an. Proxy-Hosts, die Sie selbst angelegt haben, bleiben, wie sie sind. Verwenden Sie den Namen nur für dieses eine Gerät, und ändern Sie die Adresse nicht, die bereits benutzt wird: Passkeys gehören dazu. Hatte das Gerät bisher keine eigene Adresse, tragen Sie die neue nach dem Update auch unter **Einstellungen → Allgemein** ein: Unter einer Adresse, die Attraccess nicht kennt, wird die Anmeldung abgelehnt. Ohne diese Variable funktioniert das Gerät wie bisher, nur ohne diese Adressen.

> [!WARNING]
> **Mehrere Geräte in einer Flotte:** Eine Flottenvariable gilt für alle. Löschen Sie alte Flottenvariablen erst, wenn **jedes** Gerät der Flotte einmal mit der neuen Version gestartet ist. Bis dahin braucht ein noch nicht umgestelltes Gerät sie. Sie können die Geräte auf ein Release festlegen und nacheinander aktualisieren.

## Aktualisieren

1. **Aktualisieren Sie das Gerät auf das neue Release.** Zuerst läuft der Dienst `setup`. Er speichert einen Dump der Datenbank auf dem Gerät, ersetzt die Passwörter der Datenbank, von Grafana, Nginx Proxy Manager, RabbitMQ und config-ui und trägt das neue RabbitMQ-Passwort in Attraccess und Zigbee2MQTT ein. Sein Log zeigt:

   ```text
   setup: this device runs an earlier release: updating its passwords. …
   setup: saved the database before the update
   setup: every service has its values
   setup: these variables are no longer needed, delete them: …
   ```

2. **Attraccess stellt seine Daten um und bleibt dann stehen**, mit einer Meldung, die die noch gesetzten alten Variablen nennt. Der Container startet vielleicht einige Male neu. Das schadet nicht.
3. **Löschen Sie die Variablen**, die in den Logs von `setup` und `attraccess` stehen, bei den Gerätevariablen und bei den Flottenvariablen (siehe die Liste unten). Die Dienste starten neu, und Attraccess startet.
4. **Lassen Sie sich die neuen Passwörter** mit [`attraccess-passwords`](installation/balena-setup.md#passwörter-anzeigen) anzeigen und bewahren Sie sie samt Hauptgeheimnis in einem Passwortmanager auf.
5. Melden Sie sich bei Attraccess an und prüfen Sie **Einstellungen → Allgemein** und **Einstellungen → Sicherheit**. Die Werte der alten Variablen stehen jetzt dort. Wird das Gerät über den Nginx Proxy Manager aufgerufen und sind unter Sicherheit die **Vertrauenswürdigen Proxys** leer, tragen Sie `1` ein: Sonst teilen sich alle Besucher das Limit für Anmeldeversuche.
6. **Prüfen Sie Ihre MQTT-Geräte.** Geräte mit eigener Anmeldung in RabbitMQ behalten sie. Ein Gerät, das sich als `attraccess` anmeldet, braucht das neue RabbitMQ-Passwort.
7. **Führen Sie ein neues Backup aus.** Es enthält jetzt das Hauptgeheimnis. Das letzte Backup von vor dem Update bleibt mit dem Tag `before-update` im Repository, unabhängig von den Aufbewahrungsregeln.

### Variablen, die Sie löschen

- **Das alte Geheimnis:** `AUTH_SESSION_SECRET`. Haben Sie es nie gesetzt, ist nichts zu tun.
- **Einstellungen, die in den Browser umgezogen sind:** `ATTRACCESS_URL`, `ATTRACCESS_PUBLIC_INTERNET_URL`, `ATTRACCESS_FRONTEND_URL`, `ATTRACCESS_TRUSTED_ORIGINS`, `TRUST_PROXY`, `SESSION_COOKIE_MAX_AGE`, `MAX_FILE_SIZE_BYTES`, `CACHE_MAX_AGE_DAYS`, `MCP_OAUTH_CLIENTS`.
- **Passwörter, die das Gerät jetzt erzeugt:** `POSTGRES_PASSWORD`, `DATABASE_URL` (nur wenn sie auf die Datenbank des Geräts zeigt), `GF_SECURITY_ADMIN_PASSWORD`, `GRAFANA_ADMIN_PASSWORD`, `RABBITMQ_DEFAULT_PASS`, `INITIAL_ADMIN_PASSWORD`, `CONFIG_UI_PASSWORD`, `MATTER_SIDECAR_AUTH_TOKEN`.
- **Nicht mehr nötig:** `HETZNER_ZONE_ID`.

**Behalten Sie** alle `BACKUP_*`-Variablen, die Zugangsdaten des Backup-Ziels, `TZ` und Ihre übrigen Einstellungen. Behalten Sie auch `DATABASE_URL`, wenn Ihre Datenbank auf einem anderen Server läuft; sichern Sie diese Datenbank vor dem Update selbst.

Nach dem Update ist eine Passwortvariable nur noch eine Möglichkeit, ein eigenes Passwort vorzugeben. Setzen Sie sie dafür mit einem **neuen** Wert, sobald Attraccess läuft. Ausnahme ist `POSTGRES_PASSWORD`: Das Gerät lehnt einen Wert ab, der nicht das aktuelle Passwort der Datenbank ist.

### DNS-Einträge bei Hetzner

Das Gerät verwendet jetzt die neue Hetzner Console statt der alten DNS Console. Haben Sie die automatischen DNS-Einträge genutzt, ziehen Sie die Zone in die Hetzner Console um, erstellen Sie dort ein API-Token und ersetzen Sie den Wert von `HETZNER_API_TOKEN`. Siehe [Mit Hetzner](installation/balena-setup.md#mit-hetzner).

## Zurück zur alten Version

1. Setzen Sie die alten Variablen wieder, auch `AUTH_SESSION_SECRET`, und stellen Sie das Gerät auf das Release zurück, das es vorher hatte.
2. Stoppen Sie alle Dienste außer `postgres` und `backup`.
3. Die Datenbank hat noch ihr neues Passwort. Öffnen Sie ein Terminal des Dienstes `postgres`, starten Sie `psql -U attraccess attraccess`, geben Sie `\password` ein und dann das Passwort, das das alte Release verwendet: Ihr `POSTGRES_PASSWORD`, oder den Wert in der Datei `.env.docker-compose` jenes Releases, wenn Sie nie eines gesetzt haben.
4. Entfernen Sie in einem Terminal des Dienstes `backup` die Adressen, die die neue Version angelegt hat. Der frühere Nginx Proxy Manager startet mit ihnen nicht, und Ihre eigenen kommen mit dem Backup zurück:

   ```bash
   rm -f /external-storage/proxy/data/nginx/proxy_host/*.conf /external-storage/config-ui/proxy.json
   ```

5. Stellen Sie im selben Terminal das Backup von vor dem Update wieder her. In der Liste hat es das Tag `before-update`, wenn die neue Version schon ein Backup gemacht hat. Damit kommen auch die alten Anmeldungen der Werkzeuge zurück:

   ```bash
   attraccess-backup snapshots
   attraccess-backup restore --force <snapshot-id>
   ```

6. Starten Sie alle Dienste neu.

Alles, was seit dem Backup passiert ist, geht verloren. Sie können das Gerät später erneut aktualisieren: Es erkennt, dass es zurückgestellt wurde, und ersetzt die Passwörter noch einmal. Wenn das Log das meldet, starten Sie alle Dienste ein weiteres Mal neu.

## Fehlerbehebung

| Meldung im Log                                                                | Was zu tun ist                                                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `This device still keeps its data in SQLite`                                  | Gehen Sie zu Version 2.0.3 zurück, lassen Sie sie einmal starten und aktualisieren Sie erneut. Es wurde nichts geändert. |
| `None of the known passwords opens the database on this device`               | Setzen Sie `POSTGRES_PASSWORD` auf das Passwort, das die Datenbank jetzt hat. Es wird dann ersetzt.                      |
| `The database could not be saved before the update`                           | Oft ist der Speicher des Geräts voll. Schaffen Sie Platz und starten Sie neu. Es wurde nichts geändert.                  |
| `WARNING: the password of the MQTT server "…" in Attraccess cannot be read`   | Tragen Sie das RabbitMQ-Passwort für diesen MQTT-Server in Attraccess neu ein.                                           |
| `these MQTT servers in Attraccess use a user "attraccess" on another address` | Ist einer davon dieses Gerät, tragen Sie dort das neue RabbitMQ-Passwort ein.                                            |
| `WARNING: …: the earlier password still works`                                | Ändern Sie das Passwort dieses Werkzeugs von Hand.                                                                       |
| `AUTH_SESSION_SECRET is not the secret this database was written with`        | Die Variable wurde zu früh geändert oder gelöscht. Setzen Sie den notierten Wert und starten Sie neu.                    |

Weitere Meldungen stehen unter [balena-Gerät einrichten](installation/balena-setup.md#fehlerbehebung).
