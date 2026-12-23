# Backup & Wiederherstellung

<!-- llms-description: Erklärt, welche Attraccess-Daten gesichert werden (PostgreSQL-Datenbank und Storage-Volume), wie Sie mit dem balena-Sidecar, Coolify oder pg_dump sichern und wie Sie wiederherstellen. -->

Attraccess hält seine Daten an zwei Orten. Ein Backup muss beide enthalten, zu ungefähr gleicher Zeit gesichert:

| Was                                      | Wo                                                          | Inhalt                                                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PostgreSQL-Datenbank** (`attraccess`)  | Der Dienst `postgres` Ihres Stacks (Volume `postgres-data`) | Alle Einstellungen, Benutzer, Ressourcen, Nutzung, Abrechnung, Audit-Log **und die Tabellen aller Plugins**                                                                  |
| **Storage-Verzeichnis** (`/app/storage`) | Das Volume `attraccess-storage`                             | `secrets/` (das [Hauptgeheimnis](settings/security.md#hauptgeheimnis)), `cdn/` (hochgeladene Dateien), `plugins/` (installierte Plugins), `cache/` (kann regeneriert werden) |

> [!IMPORTANT]
> **Ein Backup nur der Datenbank reicht nicht.** Lizenzschlüssel, Zugangsdaten für SSO, MQTT und Zahlungen, Karten- und Reader-Schlüssel sowie Zwei-Faktor-Geheimnisse liegen verschlüsselt in der Datenbank. Das [Hauptgeheimnis](settings/security.md#hauptgeheimnis), das sie öffnet, ist die Datei `secrets/main-secret` im Storage-Verzeichnis. Stellen Sie die Datenbank ohne diese Datei wieder her, startet Attraccess nicht. Das gilt auch für Backup-Funktionen, die nur die Datenbank umfassen, etwa die eingebaute von Coolify.

> [!NOTE]
> Die Datenbank ist der wichtigste Teil. Ohne sie sind alle Konfigurationen und Daten verloren. Eine Kopie des Datenverzeichnisses eines laufenden PostgreSQL ist **kein** gültiges Backup: Verwenden Sie `pg_dump`, wie unten beschrieben.

Bewahren Sie außerdem Ihre `.env`-Datei (sie enthält das Datenbankpasswort) und die Daten weiterer Dienste Ihres Stacks (z. B. Mosquitto- oder Grafana-Volumes) sicher auf. Sie gehören nicht zum Storage-Volume.

## Inhalt und Voraussetzungen eines Backups

Die Datenbank enthält die Kerndaten **und die Tabellen aller Plugins** samt Migrationsstand (die Kern-Tabelle `migrations` und je eine Migrationstabelle pro Plugin). Ein `pg_dump` ist daher eine konsistente Einheit.

- Datenbank zusammen mit dem Ordner `plugins/` wiederherstellen und die Attraccess-Version starten, mit der das Backup erstellt wurde, oder eine neuere. Neuere Versionen aktualisieren die Datenbank beim Start; eine ältere Version kann eine von einer neueren migrierte Datenbank nicht öffnen.
- Guthaben, Preis-Snapshots und Zählerwerte liegen als exakte Werte vor und kommen unverändert zurück.
- Stellen Sie Datenbank und Storage-Verzeichnis **aus demselben Backup** wieder her: Das Hauptgeheimnis in `secrets/` gehört zu dieser Datenbank. Attraccess prüft das bei jedem Start und ändert nichts, wenn beides nicht zusammenpasst.
- Ein Datenbank-Backup von **vor der Umstellung auf das Hauptgeheimnis** können Sie in die neue Version einspielen: Attraccess stellt es beim nächsten Start erneut um. Dafür braucht es das alte Geheimnis, das es in `secrets/previous-secrets.json` aufbewahrt. Fehlt dieser Ordner, etwa weil Sie auch das Storage-Verzeichnis des alten Backups eingespielt haben, setzen Sie `AUTH_SESSION_SECRET` für einen Start noch einmal auf den alten Wert (siehe [Weniger Umgebungsvariablen](installation/updating.md#weniger-umgebungsvariablen)).
- Wer das Storage-Backup und die Datenbank hat, kann die gespeicherten Zugangsdaten lesen. Bewahren Sie Backups verschlüsselt oder an einem geschützten Ort auf.
- Ein 1.x-**SQLite**-Backup (`attraccess.sqlite`) wird nicht mit `pg_restore` eingespielt. Legen Sie die Datei als `attraccess.sqlite` in das Storage-Verzeichnis (ein Name mit Zeitstempel aus `sqlite-backup/` wird ignoriert) und starten Sie Attraccess 2.0 mit einer leeren PostgreSQL-Datenbank: Der Start importiert ihre Kerndaten (nicht die Plugin-Daten), siehe [Aktualisierung](installation/updating.md#umzug-von-sqlite-auf-postgresql).

Backups von Attraccess 2.0 sind PostgreSQL-Backups. Dieselben Anforderungen (stabile Bezeichner, Zeitstempel, exakte Werte, Plugin-Daten und Migrationsstand) bilden den [Backup- und Restore-Vertrag](developer/adding-a-database-backend.md#backup-und-restore-vertrag), den jedes Datenbank-Backend einhalten muss.

## Docker Compose und andere einfache Setups

### Manuelles Backup

Sichern Sie die Datenbank im benutzerdefinierten PostgreSQL-Format (komprimiert, mit `pg_restore` wiederherstellbar) und archivieren Sie das Storage-Volume. Passen Sie Dienstname, Benutzer und Datenbank an Ihre Compose-Datei an; die mitgelieferten Dateien verwenden die Datenbank `attraccess`.

```bash
mkdir -p backups

# Datenbank (konsistent, Attraccess läuft weiter)
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" attraccess' \
  > backups/attraccess-db-$(date +%Y%m%d).dump

# Storage-Volume (Hauptgeheimnis, Uploads, Plugins)
docker run --rm \
  --volumes-from "$(docker compose ps -aq attraccess):ro" \
  -v "$(pwd)/backups:/backup" \
  alpine tar czf /backup/attraccess-storage-$(date +%Y%m%d).tar.gz -C /app/storage .
```

Der zweite Befehl liest das Storage-Volume über den Container `attraccess`. Den Namen des Volumes brauchen Sie dafür nicht: Docker Compose stellt ihm den Projektnamen voran. Prüfen Sie einmal, ob das Archiv das Hauptgeheimnis enthält; der Befehl muss `./secrets/main-secret` ausgeben:

```bash
tar tzf backups/attraccess-storage-$(date +%Y%m%d).tar.gz | grep main-secret
```

`pg_dump` erstellt einen konsistenten Schnappschuss, ohne Attraccess anzuhalten. Für die beste Übereinstimmung von Datenbank und Dateien führen Sie beide Befehle direkt nacheinander aus oder stoppen den Dienst `attraccess` während der Sicherung.

> [!NOTE]
> Solange `pg_dump` läuft, hält es auf jeder Tabelle eine Share-Sperre, bis der Dump fertig ist. Die normale Nutzung von Attraccess läuft weiter, aber Schemaänderungen warten: Ein Plugin während eines Backups zu installieren oder zu aktualisieren oder Attraccess zu aktualisieren, kann mit einem Lock-Timeout fehlschlagen. Wiederholen Sie den Vorgang nach dem Backup, und legen Sie automatische Backups (auch den balena-Sidecar und Coolify-Backups) außerhalb der Zeiten, in denen Sie Plugins installieren oder aktualisieren.

### Automatisches Backup

Erstellen Sie ein Cronjob-Skript `/etc/cron.daily/attraccess-backup`:

```bash
#!/bin/bash
set -euo pipefail
BACKUP_DIR=/pfad/zu/backups
DAYS_TO_KEEP=30
cd /pfad/zu/attraccess   # das Verzeichnis mit Ihrer docker-compose.yml

docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" attraccess' \
  > $BACKUP_DIR/attraccess-db-$(date +%Y%m%d).dump

docker run --rm \
  --volumes-from "$(docker compose ps -aq attraccess):ro" \
  -v "$BACKUP_DIR:/backup" \
  alpine tar czf /backup/attraccess-storage-$(date +%Y%m%d).tar.gz -C /app/storage .

# Alte Backups löschen
find $BACKUP_DIR -name "attraccess-*" -mtime +$DAYS_TO_KEEP -delete
```

### Wiederherstellen

```bash
# 1. Attraccess stoppen (postgres läuft weiter)
docker compose stop attraccess

# 2. Datenbank durch den Dump ersetzen
docker compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists attraccess && createdb -U "$POSTGRES_USER" attraccess'
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d attraccess --no-owner' \
  < backups/attraccess-db-DATUM.dump

# 3. Storage-Volume einspielen
docker run --rm \
  --volumes-from "$(docker compose ps -aq attraccess)" \
  -v "$(pwd)/backups:/backup" \
  alpine sh -c 'rm -rf /app/storage/* && tar xzf /backup/attraccess-storage-DATUM.tar.gz -C /app/storage'

# 4. Attraccess starten
docker compose start attraccess
```

> [!WARNING]
> Die Wiederherstellung überschreibt alle aktuellen Daten. Erstellen Sie vorher ein Backup des aktuellen Zustands. `dropdb` schlägt fehl, solange andere Sitzungen verbunden sind; stoppen Sie vorher jeden Dienst, der die Datenbank nutzt.

## balena: restic-Sidecar

Dieser Abschnitt beschreibt das Backup eines balena-Geräts; die ganze Einrichtung zeigt [balena-Gerät einrichten](installation/balena-setup.md). Der balena-Stack (`docker-compose.balena.yml`) enthält einen Dienst `backup`. Er sichert jede Nacht die PostgreSQL-Datenbank (`pg_dump -Fc`), lädt den Dump zusammen mit den Volumes des Stacks (Proxy-Daten und Zertifikate, `attraccess-storage`, webhook-site, RabbitMQ, zigbee2mqtt, Prometheus, Grafana, config-ui) und dem Hauptgeheimnis des Geräts in ein verschlüsseltes [restic](https://restic.net)-Repository hoch und entfernt alte Snapshots.

**Attraccess startet nicht ohne Backup-Einstellungen.** Bei jedem Start prüft der Dienst, ob seine Einstellungen vorhanden und gültig sind (`BACKUP_REPOSITORY`, `BACKUP_PASSWORD`, die Datenbank-URL, der Zeitplan, `BACKUP_MAX_AGE_HOURS`, `BACKUP_CONNECT_TIMEOUT_SECONDS`). Die Datenbank-URL (`DATABASE_URL` bzw. `BACKUP_DATABASE_URL`, falls gesetzt) muss eine `postgres://`- oder `postgresql://`-URL sein; `BACKUP_MAX_AGE_HOURS` und `BACKUP_CONNECT_TIMEOUT_SECONDS` müssen, falls gesetzt, ganze Zahlen größer als 0 sein. Erst dann lässt er den Dienst `attraccess` starten; bis dahin protokolliert dieser `waiting for the backup service`. Fehlt eine Einstellung oder ist sie ungültig, beendet sich der Dienst `backup` mit einem Fehler, der sie nennt, und wird neu gestartet, und der Alarm [`BackupNotConfigured`](monitoring/prometheus-grafana.md#backup-alarme) löst aus. Ein Gerät ohne Backup erscheint so als fehlerhafter Dienst, statt unbemerkt zu bleiben. Um bewusst ohne Backup zu arbeiten, setzen Sie `BACKUP_DISABLED=true`: Der Dienst protokolliert dann eine Warnung, Attraccess startet, und die Warnung `BackupsDisabled` löst aus.

Der Start nimmt keinen Kontakt zum Backup-Ziel oder zur Datenbank auf; Attraccess startet also auch, wenn das Internet gestört ist. Probleme mit dem Ziel (nicht erreichbar, falsche Adresse, Zugangsdaten oder falsches Passwort) zeigen sich in den geplanten Läufen: Das Log meldet `BACKUP FAILED` mit der Ursache, und der Alarm `BackupFailed` löst aus. Ein Lauf gibt ein Ziel, das nicht antwortet, nach `BACKUP_CONNECT_TIMEOUT_SECONDS` (Standard 120) auf. Jeder fehlgeschlagene Lauf löst diesen Alarm aus, auch einer, der an seinen Einstellungen scheitert; ein Lauf, der ausgelassen wird, weil gerade ein anderes Backup oder eine Wiederherstellung läuft, nicht, ebenso wenig ein Lauf, der abbricht, weil der Container stoppt oder neu startet. Führen Sie nach dem Einrichten oder Ändern der Variablen ein Backup von Hand aus (siehe unten), um sie sofort zu prüfen.

> [!IMPORTANT]
> Der Sidecar ersetzt Duplicati, das frühere balena-Releases enthielten. Das Update entfernt Duplicati und seine Backup-Jobs. Übernehmen Sie die Duplicati-Einstellungen und setzen Sie die Variablen unten **vor** dem Update: siehe [balena: von Duplicati zum restic-Sidecar](installation/updating.md#balena-von-duplicati-zum-restic-sidecar).

Nutzen Sie **ein Repository pro Installation**. Setzen Sie `BACKUP_REPOSITORY` als **Gerätevariable** (oder geben Sie jedem Gerät einen eigenen Pfad), nicht als Flottenvariable: Eine Flottenvariable gibt allen Geräten der Flotte dasselbe Repository. Müssen sich Geräte ein Repository teilen, geben Sie jedem ein eigenes `BACKUP_HOST`. Sonst löscht die Aufbewahrung eines Geräts Snapshots der anderen, und `restore` ohne Snapshot-ID kann die Daten eines anderen Geräts wiederherstellen.

Setzen Sie diese Werte als balena-Gerätevariablen:

| Variable                                                         | Standard      | Bedeutung                                                                                       |
| ---------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------- |
| `BACKUP_REPOSITORY`                                              | – (Pflicht)   | restic-Repository, z. B. `s3:s3.amazonaws.com/bucket/attraccess` oder `sftp:…`                  |
| `BACKUP_PASSWORD`                                                | –             | Verschlüsselt das Repository. **Pflicht**; geht mit den Backups verloren, wenn Sie es vergessen |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `B2_*`, …          | –             | Zugangsdaten des Ziels, unverändert an restic weitergereicht                                    |
| `BACKUP_SCHEDULE`                                                | `0 3 * * *`   | Cron-Ausdruck mit 5 Feldern in der Zeitzone des Containers (`TZ`): täglich um 03:00 Uhr         |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | `7`, `4`, `6` | Aufbewahrung: Wie viele tägliche, wöchentliche und monatliche Snapshots bleiben                 |
| `BACKUP_HOST`                                                    | `attraccess`  | Name dieser Installation im Repository; nur nötig, wenn sich Geräte eines teilen                |
| `BACKUP_DISABLED`                                                | –             | `true`: bewusst kein Backup. Attraccess startet trotzdem und protokolliert eine Warnung         |
| `BACKUP_MAX_AGE_HOURS`                                           | `30`          | `BackupTooOld` löst aus, wenn das letzte erfolgreiche Backup älter ist                          |
| `BACKUP_CONNECT_TIMEOUT_SECONDS`                                 | `120`         | Wie lange ein Lauf auf das Backup-Ziel wartet, bevor er fehlschlägt                             |

Ein Lauf protokolliert `backup started` und danach entweder `backup SUCCEEDED in …s` oder `BACKUP FAILED`. Dateien, die restic nicht lesen kann, werden mit einer Warnung übersprungen, die sie nennt, und der Lauf gilt trotzdem als erfolgreich. Meist sind das Journale laufender Dienste, die beim Lesen verschwinden; eine Datei, die sich nie lesen lässt (Berechtigungen, eine defekte SD-Karte), wird aber genauso übersprungen, und kein Alarm meldet das: Achten Sie daher ab und zu im Log auf diese Warnung. Das Ergebnis landet in `backup.prom` im Volume `backup-status`, das node-exporter für die [Backup-Alarme](monitoring/prometheus-grafana.md#backup-alarme) veröffentlicht (`BackupNotConfigured`, `BackupFailed`, `BackupTooOld`, `BackupsDisabled`). Sie benachrichtigen über den Grafana-Kontaktpunkt des Stacks (Pushover, wenn `PUSHOVER_API_TOKEN` und `PUSHOVER_USER_KEY` gesetzt sind).

Der Datenbank-Dump liegt nur während eines laufenden Backups im Volume `backup-state`; am Ende des Laufs wird er gelöscht. Das Datenbankpasswort steht nicht in der Befehlszeile der PostgreSQL-Werkzeuge.

Ein Backup sofort ausführen oder die Snapshots im Repository auflisten (ID, Zeitpunkt, Pfade):

```bash
balena-engine exec -it <backup-container> attraccess-backup backup
balena-engine exec -it <backup-container> attraccess-backup snapshots
```

### Wiederherstellen mit dem Sidecar

1. Stoppen Sie alle Dienste außer `postgres` und `backup`.
2. Suchen Sie den gewünschten Snapshot mit `attraccess-backup snapshots` heraus und stellen Sie ihn über seine ID wieder her:

   ```bash
   balena-engine exec -it <backup-container> attraccess-backup restore <snapshot-id>
   # anderswo: docker compose run --rm backup restore <snapshot-id>
   ```

   Der Befehl lädt zuerst den Dump mit `pg_restore` in die Datenbank aus `DATABASE_URL` und schreibt danach die Volumes an ihren ursprünglichen Ort zurück. Lässt sich die Datenbank nicht wiederherstellen, bleiben die Volumes unverändert. Er lehnt eine Datenbank ab, die schon Tabellen enthält; mit `--force` ersetzen Sie deren Inhalt. Ohne ID stellt er `latest` wieder her, den neuesten Snapshot, der nicht immer der gewünschte ist (siehe unten).

3. Starten Sie die übrigen Dienste wieder.

Für eine Wiederherstellung auf einem neuen Gerät starten Sie den Stack, setzen dieselben Variablen wie auf dem alten Gerät (`BACKUP_*`, auch `BACKUP_HOST`, falls Sie es gesetzt haben, und `ATTRACCESS_BASE_DOMAIN`), stoppen die übrigen Dienste und führen die Wiederherstellung mit `--force` und der Snapshot-ID aus: Der erste Start von Attraccess hat die (leeren) Tabellen bereits angelegt, `--force` ersetzt sie. Tun Sie das, **bevor** das erste geplante Backup des neuen Geräts läuft (standardmäßig um 03:00 Uhr): Dieses Backup sichert die leere neue Installation und wird zu `latest`. Ist es schon gelaufen, wählen Sie den Snapshot des alten Geräts anhand seines Zeitpunkts in der Liste von `snapshots`. Der Snapshot enthält das Hauptgeheimnis des alten Geräts. Starten Sie nach der Wiederherstellung **alle** Dienste neu, damit sie die dazugehörigen Passwörter übernehmen.

## Coolify

Das Coolify-Template enthält einen PostgreSQL-Dienst. Nutzen Sie dafür die eigenen Datenbank-Backups von Coolify: Öffnen Sie die PostgreSQL-Ressource, wechseln Sie zu **Backups** und aktivieren Sie einen Zeitplan und ein S3-Ziel. Coolify legt `pg_dump`-Dateien ab, die Sie über dieselbe Seite oder mit dem oben gezeigten `pg_restore`-Befehl wiederherstellen.

**Das Coolify-Backup umfasst nur die Datenbank und reicht allein nicht aus.** Sichern Sie zusätzlich das Storage-Volume (`/app/storage`: Hauptgeheimnis, Uploads und Plugins), etwa mit dem `tar`-Befehl von oben auf dem Coolify-Host oder mit den Volume-Backup-Funktionen von Coolify.

Alternativ betreiben Sie denselben restic-Sidecar als zusätzlichen Dienst in Ihrem Coolify-Stack. Ein fertiges Image davon wird nicht veröffentlicht: Bauen Sie es aus dem Repository (`docker build -t attraccess-backup docker/backup` oder ein `build:`-Eintrag, der wie beim Dienst `backup` in `docker-compose.balena.yml` auf `docker/backup` zeigt), setzen Sie die oben genannten `BACKUP_*`-Variablen und `DATABASE_URL` und binden Sie die Volumes, die enthalten sein sollen, unterhalb von `/external-storage` ein. Andernfalls bleiben Sie bei den eigenen PostgreSQL-Backups von Coolify plus einer Sicherung des Storage-Volumes.

## Matter

Ist das Matter-Plugin installiert, liegt die Matter-Fabric in der PostgreSQL-Datenbank. Die Datenbanksicherung deckt Matter also ab. Der Matter-Sidecar speichert nichts auf der Festplatte. Die Werte sind mit einem Schlüssel aus dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis) im Storage-Volume verschlüsselt: Ohne dieses lässt sich die Fabric nicht wiederherstellen. Siehe [Matter: Backup und Wiederherstellung](plugins/matter/backup-restore.md).

## Mehrere API-Instanzen

Alle API-Instanzen einer Installation brauchen dasselbe Hauptgeheimnis. Lassen Sie sie das Storage-Verzeichnis (`/app/storage`) gemeinsam nutzen oder mindestens den Ordner aus `MAIN_SECRET_DIR`, zum Beispiel auf einer Netzwerkfreigabe, und sichern Sie es einmal. Findet eine Instanz zu einer bestehenden Datenbank kein Hauptgeheimnis, hält sie mit einer Meldung an, statt ein neues anzulegen.

## Tipps

- Sichern Sie Backups auf einem separaten Server oder Cloud-Speicher
- Testen Sie die Wiederherstellung regelmäßig, auf einem Ersatzrechner
- Bewahren Sie die `.env`-Datei separat auf – sie ist nicht im Storage-Volume enthalten

## Siehe auch

- [Matter: Backup und Wiederherstellung](plugins/matter/backup-restore.md)
- [Aktualisierung](installation/updating.md)
- [Docker Compose Installation](installation/docker-compose.md)
