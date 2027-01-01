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

| Teil              | Aufgabe                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Reverse Proxy** | Nimmt Anfragen von außen an und ergänzt [HTTPS](installation/ssl-setup.md). Empfohlen.                                |
| **Attraccess**    | Die Anwendung selbst: Webseiten, Regeln, Reader, Flows.                                                               |
| **PostgreSQL**    | Die Datenbank: Benutzer, Ressourcen, Sitzungen, Buchungen, Einstellungen.                                             |
| **Speicher**      | Ein Ordner für Bilder, Dokumente, installierte Plugins und das [Hauptgeheimnis](settings/security.md#hauptgeheimnis). |

Datenbank und Speicher sind Ihre Daten. Beide gehören in jedes [Backup](installation/backup-restore.md).

## Coolify

1. Legen Sie in Coolify eine neue Ressource vom Typ **Docker Compose** an und fügen Sie [`coolify.docker-compose.yml`](https://github.com/Attraccess/Attraccess/blob/main/coolify.docker-compose.yml) ein.
2. Setzen Sie die Domain des Dienstes `attraccess`. Die Passwörter aller Dienste erzeugt Coolify selbst.
3. Stellen Sie bereit, öffnen Sie die Domain und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md). Für Zigbee-Geräte installieren Sie das [Zigbee2MQTT-Plugin](plugins/zigbee2mqtt/overview.md).
4. Stellen Sie unter **Einstellungen → Sicherheit** die **Vertrauenswürdigen Proxys** auf `1`. Sonst hält Attraccess alle Besucher für [ein und dieselbe Adresse](settings/security.md#reverse-proxies-und-die-echte-client-ip).
5. Richten Sie [Backups](installation/backup-restore.md#coolify) und [Monitoring](monitoring/prometheus-grafana.md) ein.

Was Sie ändern können, steht unter [Umgebungsvariablen](installation/environment-variables.md#coolify).

> [!WARNING]
> Der Stack öffnet den MQTT-Server auf den Ports 1883, 5672 und 15675 Ihres Servers. Sperren Sie sie in der Firewall für Netzwerke, denen Sie nicht vertrauen.

## balena

Bei balena gehören kleine Geräte zu einer Gruppe, einer **Flotte**. Wer die Flotte betreibt, baut die Releases aus `docker-compose.balena.yml`; Sie richten Ihr Gerät in balenaCloud ein.

1. Setzen Sie vor dem ersten Start diese Variablen für das **Gerät**:

   | Variable                                  | Warum                                                                                                                   |
   | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
   | `ATTRACCESS_BASE_DOMAIN`                  | Die Adresse von Attraccess, zum Beispiel `makerspace.example.org`. Die Werkzeuge des Geräts erhalten Adressen darunter. |
   | `BACKUP_REPOSITORY` und `BACKUP_PASSWORD` | Wohin die [Backups](installation/backup-restore.md#balena-restic-sidecar) gehen. **Ohne sie startet Attraccess nicht.** |

2. Alle Passwörter, die Proxy-Hosts und sein Hauptgeheimnis erzeugt das Gerät selbst. Sehen Sie die [Passwörter](installation/balena-setup.md#passwörter-anzeigen) nach und bewahren Sie sie sicher auf.
3. Öffnen Sie Attraccess und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md).

Jeder Schritt im Einzelnen, mit DNS und Zertifikat: [balena-Gerät einrichten](installation/balena-setup.md). Läuft Attraccess schon auf dem Gerät? Siehe [balena-Gerät aktualisieren](installation/balena-update.md).

Weitere Variablen für balena-Geräte stehen unter [Umgebungsvariablen](installation/environment-variables.md#balena).

### Das Gerät neu starten oder herunterfahren

Mit einem balena-API-Token in der Variable `MY_BALENA_API_TOKEN` hat die Seite **Balena** im Menü die Schaltflächen **Neu starten** und **Herunterfahren**. Die Seite braucht eine Lizenz mit dem Modul **Balena** (`balena`).

> [!WARNING]
> Nach **Herunterfahren** bleibt Attraccess aus, bis jemand das Gerät vor Ort wieder einschaltet.

## Nächste Schritte

- [Ersteinrichtung](setup/first-time-setup.md)
- [Aktualisierung](installation/updating.md)
- [Backup & Wiederherstellung](installation/backup-restore.md)
