# Backup & Wiederherstellung

<!-- llms-description: Was ein Backup von Attraccess enthalten muss, wie Sie es mit Docker Compose, Coolify und auf balena erstellen und wiederherstellen und was Sie zusätzlich aufbewahren. -->

Ein Backup rettet Sie, wenn eine Festplatte ausfällt, ein Update schiefgeht oder jemand zu viel löscht. Es besteht aus **drei Teilen**, und Sie brauchen alle.

```mermaid
flowchart LR
  accTitle: Was ein Backup enthalten muss
  D[(1 Datenbank)] --> B[Ein vollständiges Backup]
  S[(2 Speicher)] --> B
  E[3 Die .env-Datei] --> B
  B --> O[An einem anderen Ort]
```

| Teil             | Was darin steckt                                                                                                                                                                                         | Wie Sie ihn sichern            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| **1. Datenbank** | Fast alles: Benutzer, Ressourcen, Sitzungen, Abrechnung, Einstellungen, Audit-Protokoll und die Daten aller Plugins                                                                                      | Täglich, mit `pg_dump`         |
| **2. Speicher**  | Das [Hauptgeheimnis](settings/security.md#hauptgeheimnis), hochgeladene Bilder und Dokumente, [Fotos des Audit-Protokolls](settings/audit-log.md#nutzung-der-pin-an-pcs-und-ipads), installierte Plugins | Täglich, zusammen mit Teil 1   |
| **3. `.env`**    | Ihre Variablen mit dem Datenbankpasswort                                                                                                                                                                 | Einmal und nach jeder Änderung |

> [!WARNING]
> **Ein Backup der Datenbank allein reicht nicht.** Lizenzschlüssel, Zugangsdaten sowie Karten- und Reader-Schlüssel liegen verschlüsselt in der Datenbank. Das [Hauptgeheimnis](settings/security.md#hauptgeheimnis), das sie öffnet, ist die Datei `secrets/main-secret` im Speicher. Stellen Sie die Datenbank ohne diese Datei wieder her, startet Attraccess nicht. Das gilt auch für Backup-Funktionen, die nur die Datenbank sichern, etwa die in Coolify eingebaute.

> [!WARNING]
> Kopieren Sie nicht die Dateien eines laufenden PostgreSQL. Eine solche Kopie ist oft defekt. Verwenden Sie immer `pg_dump`, wie hier gezeigt.

| Ihre Installation             | Weiter zu                                                       |
| ----------------------------- | --------------------------------------------------------------- |
| Docker Compose oder Portainer | [Docker Compose](#docker-compose-und-andere-einfache-setups)    |
| Coolify                       | [Coolify](#coolify)                                             |
| balena                        | [balena](#balena-restic-sidecar). Backups sind schon eingebaut. |

## Docker Compose und andere einfache Setups

Führen Sie alle Befehle im Ordner mit Ihrer `docker-compose.yml` aus.

### Manuelles Backup

```bash
mkdir -p backups

# 1. Datenbank (Attraccess läuft weiter)
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" attraccess' \
  > backups/attraccess-db-$(date +%Y%m%d).dump

# 2. Speicher
docker run --rm \
  --volumes-from "$(docker compose ps -aq attraccess)" \
  -v "$(pwd)/backups:/backup" \
  alpine tar czf /backup/attraccess-storage-$(date +%Y%m%d).tar.gz -C /app/storage .

# 3. Einstellungen
cp .env backups/attraccess-env-$(date +%Y%m%d)
```

Prüfen Sie mit `ls -lh backups`, ob die beiden großen Dateien da und nicht leer sind. Die Speicher-Datei muss das Hauptgeheimnis enthalten; dieser Befehl muss `./secrets/main-secret` ausgeben:

```bash
tar tzf backups/attraccess-storage-$(date +%Y%m%d).tar.gz | grep main-secret
```

Wer beide Dateien hat, kann die gespeicherten Passwörter lesen. Bewahren Sie sie verschlüsselt oder an einem geschützten Ort auf. Machen iPads nach einer falschen PIN Fotos, enthält die Speicher-Datei auch Fotos von Menschen, und ein Backup behält sie länger als das Audit-Protokoll. Löschen Sie alte Backups deshalb rechtzeitig.

Kopieren Sie sie dann auf **ein anderes Gerät**, zum Beispiel ein Netzlaufwerk oder in einen Cloud-Speicher.

> [!NOTE]
> Installieren Sie keine Plugins und aktualisieren Sie Attraccess nicht, während ein Backup läuft. Die Datenbank ist dann gegen solche Änderungen gesperrt, und sie können fehlschlagen. Versuchen Sie es in dem Fall nach dem Backup noch einmal.

Bei **Portainer** liegt die Datei nicht auf dem Server. Nehmen Sie für einen Stack namens `attraccess` `docker exec -i attraccess-postgres-1` statt `docker compose exec -T postgres` und `attraccess-attraccess-1` statt `"$(docker compose ps -aq attraccess)"`.

### Automatisches Backup

1. Legen Sie die Datei `/etc/cron.daily/attraccess-backup` an und passen Sie die beiden Pfade an:

   ```bash
   #!/bin/bash
   set -euo pipefail
   BACKUP_DIR=/pfad/zu/backups
   DAYS_TO_KEEP=30
   cd /pfad/zu/attraccess   # der Ordner mit Ihrer docker-compose.yml

   docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" attraccess' \
     > "$BACKUP_DIR/attraccess-db-$(date +%Y%m%d).dump"

   docker run --rm \
     --volumes-from "$(docker compose ps -aq attraccess)" \
     -v "$BACKUP_DIR:/backup" \
     alpine tar czf /backup/attraccess-storage-$(date +%Y%m%d).tar.gz -C /app/storage .

   # Alte Backups löschen
   find "$BACKUP_DIR" -name "attraccess-*" -mtime +$DAYS_TO_KEEP -delete
   ```

2. Machen Sie sie ausführbar: `chmod +x /etc/cron.daily/attraccess-backup`.
3. Führen Sie sie einmal von Hand aus und sehen Sie sich das Ergebnis an.

Das Skript kopiert die Backups nicht auf ein anderes Gerät und meldet sich nicht, wenn es fehlschlägt. Sehen Sie ab und zu in den Ordner.

### Wiederherstellen

> [!WARNING]
> Eine Wiederherstellung ersetzt **alle** aktuellen Daten. Erstellen Sie zuerst ein Backup des jetzigen Stands.

```mermaid
flowchart LR
  accTitle: Die Reihenfolge beim Wiederherstellen
  A[Attraccess stoppen] --> B[Datenbank wiederherstellen]
  B --> C[Speicher wiederherstellen]
  C --> D[Attraccess starten]
```

Bevor Sie beginnen:

- Verwenden Sie die Attraccess-Version, mit der das Backup erstellt wurde, oder eine neuere. Eine ältere Version kann die Datenbank nicht öffnen.
- Stellen Sie Datenbank und Speicher **aus demselben Backup** wieder her. Das Hauptgeheimnis im Speicher gehört zu dieser Datenbank. Attraccess prüft das bei jedem Start und ändert nichts, wenn beide nicht zusammenpassen.
- **Eine Datenbank von vor der Umstellung auf das Hauptgeheimnis** wird beim nächsten Start noch einmal umgestellt. Das alte Secret dafür bewahrt Attraccess in `secrets/previous-secrets.json` auf. Fehlt dieser Ordner, etwa weil Sie auch den alten Speicher wiederhergestellt haben, setzen Sie `AUTH_SESSION_SECRET` für einen Start noch einmal auf den alten Wert. Siehe [Weniger Umgebungsvariablen](installation/updating.md#weniger-umgebungsvariablen).
- **Auf einem neuen Server:** Kopieren Sie `docker-compose.yml` und `.env` dorthin und führen Sie `docker compose up --no-start` und `docker compose start postgres` aus.

Ersetzen Sie `DATUM` durch das Datum in den Dateinamen:

```bash
# 1. Attraccess stoppen (die Datenbank läuft weiter)
docker compose stop attraccess

# 2. Datenbank ersetzen
docker compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists attraccess && createdb -U "$POSTGRES_USER" attraccess'
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d attraccess --no-owner' \
  < backups/attraccess-db-DATUM.dump

# 3. Speicher ersetzen
docker run --rm \
  --volumes-from "$(docker compose ps -aq attraccess)" \
  -v "$(pwd)/backups:/backup" \
  alpine sh -c "rm -rf /app/storage/* && tar xzf /backup/attraccess-storage-DATUM.tar.gz -C /app/storage"

# 4. Attraccess starten
docker compose start attraccess
```

Schlägt `dropdb` fehl, weil die Datenbank benutzt wird, ist noch ein anderer Dienst verbunden. Stoppen Sie ihn zuerst.

**Ein Backup aus 1.x** (`attraccess.sqlite`) stellen Sie anders wieder her: Legen Sie die Datei unter genau diesem Namen in den Speicherordner und starten Sie Attraccess mit einer leeren PostgreSQL-Datenbank. Es [kopiert die Daten](installation/updating.md#umzug-von-sqlite-auf-postgresql) dann, ohne die Daten der Plugins.

## Coolify

1. **Datenbank:** Öffnen Sie in Coolify den PostgreSQL-Dienst und gehen Sie zu **Backups**. Legen Sie einen Zeitplan und ein S3-Ziel fest. Wiederherstellen können Sie auf derselben Seite oder mit dem `pg_restore`-Befehl oben.
2. **Speicher:** Das Datenbank-Backup von Coolify enthält ihn nicht, und ohne das Hauptgeheimnis darin **reicht es nicht aus**. Sichern Sie ihn auf dem Coolify-Server mit dem Speicher-Befehl oben und dem Namen des Attraccess-Containers aus `docker ps`.
3. **Einstellungen:** Kopieren Sie die Umgebungsvariablen des Dienstes an einen sicheren Ort.

Stattdessen können Sie den [Backup-Dienst von balena](#balena-restic-sidecar) in Ihren Stack aufnehmen. Ein fertiges Image gibt es nicht: Bauen Sie es aus `docker/backup` in unserem Repository, setzen Sie dieselben Variablen und `DATABASE_URL` und binden Sie die zu sichernden Volumes unter `/external-storage` ein.

## balena: restic-Sidecar

Auf balena sichert der Dienst `backup` jede Nacht alles verschlüsselt an einen Speicherort, den Sie wählen. Er nutzt [restic](https://restic.net).

```mermaid
flowchart LR
  accTitle: Was der Backup-Dienst jede Nacht tut
  A[Datenbank sichern] --> B[Speicher und andere Volumes dazunehmen]
  B --> C[Verschlüsseln und hochladen]
  C --> D[Alte Backups löschen]
```

Das Backup enthält die Datenbank, den Speicher von Attraccess, den Proxy mit seinen Zertifikaten, RabbitMQ, zigbee2mqtt, Prometheus, Grafana, webhook-site, die Einstellungsseite und das Hauptgeheimnis des Geräts.

Es enthält **nicht** die Gerätevariablen. Kopieren Sie sie selbst an einen sicheren Ort, vor allem `BACKUP_PASSWORD`. Die ganze Einrichtung eines Geräts: [balena-Gerät einrichten](installation/balena-setup.md).

> [!WARNING]
> **Ohne Backup-Einstellungen startet Attraccess nicht.** So betreibt niemand aus Versehen ein Gerät ohne Backup. Möchten Sie wirklich keines, setzen Sie `BACKUP_DISABLED=true`.

Sie kommen von einem älteren Release mit Duplicati? Folgen Sie [dieser Anleitung](installation/updating.md#balena-von-duplicati-zum-restic-sidecar), **bevor** Sie aktualisieren.

### Einrichten

1. Setzen Sie diese Werte in balenaCloud als **Gerätevariablen**:

   | Variable                                                | Bedeutung                                                                                                                  |
   | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
   | `BACKUP_REPOSITORY`                                     | **Pflicht.** Das Ziel, z. B. `s3:s3.amazonaws.com/bucket/attraccess` oder `sftp:…`                                         |
   | `BACKUP_PASSWORD`                                       | **Pflicht.** Verschlüsselt die Backups. Bewahren Sie es auch woanders auf: **Ohne das Passwort sind die Backups wertlos.** |
   | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `B2_*`, … | Zugangsdaten des Ziels, so wie restic sie erwartet                                                                         |

2. Erstellen Sie gleich ein erstes Backup. Attraccess prüft nur, ob die Einstellungen gültig sind, nicht, ob das Ziel funktioniert:

   ```bash
   balena-engine exec -it <backup-container> attraccess-backup backup
   balena-engine exec -it <backup-container> attraccess-backup snapshots
   ```

   Der erste Befehl endet mit `backup SUCCEEDED in …s`. Der zweite listet alle Backups mit ID und Zeit auf.

3. Richten Sie die [Alarme](monitoring/prometheus-grafana.md#alarme-auf-das-handy-bekommen) ein, damit Sie merken, wenn ein Backup fehlschlägt.

> [!WARNING]
> Verwenden Sie **für jedes Gerät ein eigenes Ziel**. Eine Flottenvariable gäbe allen Geräten dasselbe. Sie würden sich dann gegenseitig Backups löschen, und eine Wiederherstellung könnte die Daten eines anderen Geräts zurückbringen. Müssen sich Geräte ein Ziel teilen, geben Sie jedem ein eigenes `BACKUP_HOST`.

### Zeit und Aufbewahrung ändern

| Variable                                                         | Standard      | Bedeutung                                                             |
| ---------------------------------------------------------------- | ------------- | --------------------------------------------------------------------- |
| `BACKUP_SCHEDULE`                                                | `0 3 * * *`   | Wann es läuft, als Cron-Ausdruck mit 5 Feldern: täglich um 3:00 Uhr   |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | `7`, `4`, `6` | Wie viele tägliche, wöchentliche und monatliche Backups bleiben       |
| `BACKUP_MAX_AGE_HOURS`                                           | `30`          | Der Alarm `BackupTooOld` kommt, wenn das letzte gute Backup älter ist |
| `BACKUP_CONNECT_TIMEOUT_SECONDS`                                 | `120`         | Wie lange auf das Ziel gewartet wird                                  |

Einige weitere stehen unter [Umgebungsvariablen](installation/environment-variables.md#backup-sidecar-balena).

### Wenn etwas nicht stimmt

| Was Sie sehen                                               | Was es bedeutet                                                                                                                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `attraccess` protokolliert `waiting for the backup service` | Eine Einstellung fehlt oder ist ungültig. Das Protokoll von `backup` nennt sie. Korrigieren Sie sie; Attraccess startet dann von selbst.                                                                                 |
| `BACKUP FAILED`                                             | Die Zeilen davor nennen die Ursache: Ziel nicht erreichbar, falsche Adresse, falsche Zugangsdaten oder falsches Passwort. Der [Alarm](monitoring/prometheus-grafana.md#backup-alarme) bleibt an, bis ein Backup gelingt. |
| Eine Warnung über Dateien, die nicht lesbar waren           | Sie fehlen im Backup, obwohl es als erfolgreich gilt. Meist sind es kurzlebige Dateien. Kommt immer dieselbe Datei, prüfen Sie sie: Der Datenträger könnte defekt sein.                                                  |

Attraccess startet auch, wenn das Internet gerade ausgefallen ist.

### Wiederherstellen mit dem Sidecar

> [!WARNING]
> Eine Wiederherstellung ersetzt die aktuellen Daten. Ohne ID wird das neueste Backup genommen, und das ist nicht immer das richtige.

1. Stoppen Sie alle Dienste außer `postgres` und `backup`.
2. Suchen Sie die ID des Backups mit `attraccess-backup snapshots` und stellen Sie es wieder her:

   ```bash
   balena-engine exec -it <backup-container> attraccess-backup restore --force <snapshot-id>
   ```

   `--force` ersetzt eine Datenbank, die schon Inhalt hat. Ohne diesen Zusatz weigert sich der Befehl.

3. Starten Sie die übrigen Dienste wieder.

Zuerst kommt die Datenbank. Lässt sie sich nicht wiederherstellen, bleiben die übrigen Daten unberührt.

**Auf einem neuen Gerät:** Starten Sie den Stack mit denselben `BACKUP_*`-Variablen (auch `BACKUP_HOST`, falls gesetzt) und derselben `ATTRACCESS_BASE_DOMAIN`. Führen Sie die Schritte oben dann **vor dem ersten nächtlichen Backup** aus, also vor 3:00 Uhr. Sonst wird die leere neue Installation zum neuesten Backup; wählen Sie in dem Fall das richtige anhand der Zeit. Das Backup enthält das Hauptgeheimnis des alten Geräts: Starten Sie nach der Wiederherstellung **alle** Dienste neu, damit sie die zugehörigen Passwörter übernehmen. Siehe [Ein Gerät ersetzen](installation/balena-setup.md#ein-gerät-ersetzen).

## Matter

Die Daten des [Matter-Plugins](plugins/matter/overview.md) liegen in der Datenbank, verschlüsselt mit einem Schlüssel aus dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis) im Speicher. Ein Backup von beidem enthält alles. Siehe [Matter: Backup und Wiederherstellung](plugins/matter/backup-restore.md).

## Mehrere API-Instanzen

Alle Instanzen einer Installation brauchen dasselbe Hauptgeheimnis. Lassen Sie sie den Speicherordner gemeinsam nutzen, oder wenigstens den Ordner aus `MAIN_SECRET_DIR`, und sichern Sie ihn einmal. Findet eine Instanz zu einer bestehenden Datenbank kein Hauptgeheimnis, hält sie mit einer Meldung an und erzeugt kein neues.

## Tipps

- Bewahren Sie Backups an einem anderen Ort auf als den Server.
- Probieren Sie ab und zu eine Wiederherstellung auf einem Ersatzrechner aus. Nur dann wissen Sie, dass sie funktioniert.
- Erstellen Sie vor jeder [Aktualisierung](installation/updating.md) ein zusätzliches Backup.

## Siehe auch

- [Aktualisierung](installation/updating.md)
- [Umgebungsvariablen](installation/environment-variables.md)
