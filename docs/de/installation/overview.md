# Welche Installation passt zu Ihnen?

<!-- llms-description: Welcher Weg der Installation zu Ihnen passt (Docker Compose, Portainer, Coolify oder balena), was wo läuft und die ersten Schritte für Coolify und balena. -->

Attraccess läuft in Docker, auf einem Server bei Ihnen vor Ort oder im Internet. Es gibt vier Wege, es zu installieren. Sie erhalten immer dasselbe Attraccess.

```mermaid
flowchart TD
  accTitle: Welche Installation zu Ihnen passt
  A{Was nutzen Sie schon?} -->|Noch nichts oder einen einfachen Server| B[Docker Compose]
  A -->|Portainer| C[Portainer]
  A -->|Coolify| D[Coolify]
  A -->|Ein kleines Gerät vor Ort, aus der Ferne verwaltet| E[balena]
```

| Weg                                              | Gut für                                                                     | Was enthalten ist                                                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [Docker Compose](installation/docker-compose.md) | Die meisten. Eine Datei, wenige Befehle.                                    | Attraccess, Datenbank. Den Rest ergänzen Sie bei Bedarf.                                                                             |
| [Portainer](installation/portainer.md)           | Sie klicken lieber und haben Portainer schon.                               | Attraccess, Datenbank                                                                                                                |
| [Coolify](#coolify)                              | Sie betreiben schon einen Coolify-Server.                                   | Dazu HTTPS, ein MQTT-Server, Zigbee2MQTT, Monitoring                                                                                 |
| [balena](#balena)                                | Ein Raspberry Pi oder Mini-PC in der Werkstatt, verwaltet über balenaCloud. | Dazu ein Proxy, ein MQTT-Server, Zigbee2MQTT, Monitoring, [nächtliche Backups](installation/backup-restore.md#balena-restic-sidecar) |

Neu hier? Nehmen Sie Docker Compose.

## Was wo läuft

```mermaid
flowchart LR
  accTitle: Die Teile einer Installation
  B[Browser und Reader] -->|HTTPS| P[Reverse Proxy]
  P --> A[Attraccess]
  A --> D[(PostgreSQL)]
  A --> F[(Speicher)]
```

| Teil              | Aufgabe                                                                                |
| ----------------- | -------------------------------------------------------------------------------------- |
| **Reverse Proxy** | Nimmt Anfragen von außen an und ergänzt [HTTPS](installation/ssl-setup.md). Empfohlen. |
| **Attraccess**    | Die Anwendung selbst: Webseiten, Regeln, Reader, Flows.                                |
| **PostgreSQL**    | Die Datenbank: Benutzer, Ressourcen, Sitzungen, Buchungen, Einstellungen.              |
| **Speicher**      | Ein Ordner für Bilder, Dokumente und installierte Plugins.                             |

Datenbank und Speicher sind Ihre Daten. Beide gehören in jedes [Backup](installation/backup-restore.md).

## Coolify

1. Legen Sie in Coolify eine neue Ressource vom Typ **Docker Compose** an und fügen Sie [`coolify.docker-compose.yml`](https://github.com/Attraccess/Attraccess/blob/main/coolify.docker-compose.yml) ein.
2. Ergänzen Sie unter `environment:` des Dienstes `attraccess` die Zeile `- TRUST_PROXY=1`. Ohne sie hält Attraccess alle Besucher für [ein und dieselbe Adresse](settings/security.md#reverse-proxies-und-die-echte-client-ip).
3. Setzen Sie die Domain des Dienstes `attraccess`. Alle Passwörter und Geheimnisse erzeugt Coolify selbst.
4. Stellen Sie bereit, öffnen Sie die Domain und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md).
5. Richten Sie [Backups](installation/backup-restore.md#coolify) und [Monitoring](monitoring/prometheus-grafana.md) ein.

Was Sie ändern können, steht unter [Umgebungsvariablen](installation/environment-variables.md#coolify).

> [!WARNING]
> Der Stack öffnet den MQTT-Server auf den Ports 1883, 5672 und 15675 Ihres Servers. Sperren Sie sie in der Firewall für Netzwerke, denen Sie nicht vertrauen.

## balena

Bei balena gehören kleine Geräte zu einer Gruppe, einer **Flotte**. Wer die Flotte betreibt, baut die Releases aus `docker-compose.balena.yml`; Sie richten Ihr Gerät in balenaCloud ein.

1. Setzen Sie vor dem ersten Start diese Variablen für das **Gerät**:

   | Variable                                  | Warum                                                                                                                                               |
   | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `AUTH_SESSION_SECRET`                     | Schützt Anmeldungen und gespeicherte Passwörter. Der Stack bringt nur einen Platzhalter mit. Erzeugen Sie einen Wert mit `openssl rand -base64 32`. |
   | `POSTGRES_PASSWORD` und `DATABASE_URL`    | Das [Datenbankpasswort](installation/environment-variables.md#postgresql-auf-balena), in beiden dasselbe                                            |
   | `BACKUP_REPOSITORY` und `BACKUP_PASSWORD` | Wohin die [Backups](installation/backup-restore.md#balena-restic-sidecar) gehen. **Ohne sie startet Attraccess nicht.**                             |
   | `TRUST_PROXY=1`                           | Damit sieht Attraccess die [echten Adressen der Besucher](settings/security.md#reverse-proxies-und-die-echte-client-ip)                             |

2. Öffnen Sie Port 81 des Geräts im Browser und legen Sie einen Proxy-Host für `attraccess`, Port 3000, an, wie in der [SSL-Anleitung](installation/ssl-setup.md#nginx-proxy-manager).
3. Öffnen Sie Attraccess und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md).

Weitere Variablen für balena-Geräte stehen unter [Umgebungsvariablen](installation/environment-variables.md#balena).

### Das Gerät neu starten oder herunterfahren

Mit einem balena-API-Token in der Variable `MY_BALENA_API_TOKEN` hat die Seite **Balena** im Menü die Schaltflächen **Neu starten** und **Herunterfahren**. Die Seite braucht eine Lizenz mit dem Modul `balena`.

> [!WARNING]
> Nach **Herunterfahren** bleibt Attraccess aus, bis jemand das Gerät vor Ort wieder einschaltet.

## Nächste Schritte

- [Ersteinrichtung](setup/first-time-setup.md)
- [Aktualisierung](installation/updating.md)
- [Backup & Wiederherstellung](installation/backup-restore.md)
