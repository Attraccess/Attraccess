# Matter: Betriebsanleitung

<!-- llms-description: Den Matter-Sidecar neben Attraccess betreiben: Token, Firewall, Updates, Verbindung von Hand, Einstellungen, Tokenwechsel und Hilfe bei Fehlern. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Diese Seite ist für die Person, die den Server betreibt. Der **Sidecar** ist ein kleiner Dienst, der für Attraccess Matter spricht. Er muss im selben Netzwerk laufen wie die Matter-Geräte, auf einem **Linux**-Rechner. Er speichert nichts: Alle Daten liegen in der Datenbank von Attraccess.

```mermaid
flowchart LR
  accTitle: Wo der Sidecar läuft
  app[Container von Attraccess] -->|HTTPS| sidecar[Sidecar im Netzwerk des Rechners]
  sidecar <-->|LAN| devices[Matter-Geräte im LAN]
```

## Als Container betreiben

Die [Docker-Compose-Dateien](installation/docker-compose.md#matter-sidecar), die Coolify-Datei und die balena-Datei enthalten den Sidecar schon. Sie geben ihm nur ein Token:

1. Erzeugen Sie ein zufälliges Token. Denken Sie sich nie selbst eines aus.

   ```bash
   openssl rand -base64 48
   ```

2. Tragen Sie es als `MATTER_SIDECAR_AUTH_TOKEN` ein:
   - **Docker Compose**: in `.env`
   - **balena**: nichts zu tun, das Gerät erzeugt das Token selbst
   - **Coolify**: nichts zu tun, Coolify erzeugt das Token selbst
3. Starten Sie beide Dienste neu, zum Beispiel mit `docker compose up -d`.
4. Öffnen Sie die [Firewall](#firewall).
5. Installieren Sie das Matter-Plugin. **Einstellungen → Matter → Infrastruktur** zeigt **Verbunden**.

Ohne Token wartet der Sidecar und tut nichts. Attraccess läuft auch ohne ihn.

Die Images heißen `ghcr.io/attraccess/matter-sidecar` und auf Docker Hub `attraccess/matter-sidecar`. Verwenden Sie `latest` mit einem Release von Attraccess und `next` mit einem Nightly. Planen Sie etwa 512 MB Arbeitsspeicher ein.

> [!NOTE]
> Der Container braucht das Netzwerk des Rechners (`network_mode: host`), weil Matter Geräte über mDNS und IPv6 findet. Docker Desktop auf macOS und Windows kann das nicht.

### Firewall

| Port                   | Erlauben für                      | Wozu                               |
| ---------------------- | --------------------------------- | ---------------------------------- |
| TCP 8581               | Die Docker-Netzwerke des Rechners | Attraccess spricht mit dem Sidecar |
| UDP 5353               | Das lokale Netzwerk               | Geräte finden (mDNS)               |
| UDP, zum Beispiel 5540 | Das lokale Netzwerk               | Mit Geräten sprechen               |

Zum Beispiel mit ufw:

```bash
ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp
```

Der letzte Port ist nach jedem Start ein anderer. Um ihn festzulegen, ergänzen Sie `MATTER_SIDECAR_MATTER_PORT: 5540` unter `environment` des Dienstes `matter-sidecar` (in der Coolify-Datei: `- MATTER_SIDECAR_MATTER_PORT=5540`; bei balena: eine Gerätevariable).

> [!WARNING]
> Der Sidecar lauscht auf **allen** Netzwerkschnittstellen des Rechners. Sperren Sie Port 8581 aus dem Internet.

### Updates und Versionsunterschiede

Sidecar und Plugin müssen zusammenpassen. Aktualisieren Sie immer in dieser Reihenfolge:

1. Den Sidecar: Laden Sie das neue Image und starten Sie den Container neu.
2. Das Matter-Plugin.

Dazwischen pausiert Matter und zeigt **Inkompatibel**. Attraccess selbst läuft weiter. Aktualisieren Sie das Plugin von Hand, verwenden Sie statt `latest` eine feste Version des Images.

## Wenn etwas nicht funktioniert

**Einstellungen → Matter → Infrastruktur** zeigt den Zustand der Verbindung.

| Zustand                                 | Was tun                                                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nicht konfiguriert**                  | Setzen Sie das Token (siehe oben), oder [tragen Sie Adresse und Token ein](#von-hand-verbinden).                                                          |
| **Eingeschränkt – Nicht erreichbar**    | Läuft der Sidecar? Lässt die Firewall TCP 8581 aus den Docker-Netzwerken durch? Attraccess verbindet sich von selbst wieder.                              |
| **Eingeschränkt – Nicht autorisiert**   | Attraccess und der Sidecar haben verschiedene Token. Verwenden Sie dasselbe.                                                                              |
| **Eingeschränkt – Inkompatibel**        | Siehe [Eine inkompatible Kombination](#eine-inkompatible-kombination).                                                                                    |
| **Eingeschränkt – Falsch konfiguriert** | Prüfen Sie Adresse und Zertifikat. Wird der Hostname abgelehnt, ergänzen Sie ihn in `MATTER_SIDECAR_ALLOWED_HOSTS`. Die Seite nennt die falsche Variable. |

Der Tab **Systemzustand** zeigt mehr:

| Was Sie sehen                                        | Was tun                                                                                                                           |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Speicher getrennt**                                | Normal, solange Attraccess oder die Datenbank neu startet. Matter läuft von selbst weiter.                                        |
| **Von anderer Instanz belegt**                       | Ein zweites Attraccess benutzt denselben Sidecar. Jede Installation braucht ihren eigenen.                                        |
| **Unsichere Verbindung**                             | Verwenden Sie `https://`, oder betreiben Sie den Sidecar auf demselben Rechner.                                                   |
| **Speicherfehler**                                   | Sehen Sie in die Logs von Sidecar und Attraccess. Prüfen Sie auch die Datenbank.                                                  |
| Ein Gerät ist **Veraltet** oder **Nicht erreichbar** | Prüfen Sie Strom und WLAN. Bei einem schlafenden Schloss kann es bis zu etwa 90 Minuten dauern, bis es als nicht erreichbar gilt. |
| Der Verlauf eines Geräts bleibt leer                 | Unter **Einstellungen → Audit-Log → Protokollierung** müssen die Aufzeichnung und der Bereich **Matter** eingeschaltet sein.      |

Sie können auch den Sidecar selbst fragen, auf seinem Rechner:

```bash
curl -k https://127.0.0.1:8581/health/live
curl -k https://127.0.0.1:8581/health/ready
curl -k -H "Authorization: Bearer $MATTER_SIDECAR_AUTH_TOKEN" https://127.0.0.1:8581/version
```

`/health/live` antwortet, wenn der Sidecar läuft. `/health/ready` antwortet mit `503`, bis Attraccess verbunden ist. Verwenden Sie es deshalb nicht für einen automatischen Neustart. `/version` zeigt die installierte Version.

### Eine inkompatible Kombination

Attraccess, das Matter-Plugin und der Sidecar müssen aus Releases stammen, die zusammenpassen. Die Seite zeigt, was sie **empfangen** hat und welche Kombinationen **unterstützt** werden.

1. Vergleichen Sie beide Listen.
2. Aktualisieren Sie den Teil, der nicht passt, oder gehen Sie bei ihm auf eine ältere Version zurück. Meist ist es der Sidecar.
3. Starten Sie den Sidecar neu.

Nur die ersten drei Zahlen zählen: `0.5.4` und `0.5.4-nightly.…` passen zusammen. matter.js steht in denselben Listen und muss in genau derselben Version vorliegen.

## Stromausfall und nicht erreichbare Geräte

- **Nach einem Stromausfall** stellt das WAGO Home Relay 6A Wi-Fi (2757-1109) seine Ausgänge wieder her: Ein Ausgang, der eingeschaltet war, schaltet sich wieder ein. **Eine daran angeschlossene Maschine kann also von selbst anlaufen, wenn der Strom zurückkommt**, auch wenn niemand da ist.
- **Sobald das Relais wieder verbunden ist**, [stellt Attraccess wieder her, was Flows zuletzt eingestellt haben](devices/overview.md#nach-einer-unterbrechung): Endete die Sitzung während des Stromausfalls, wird der Ausgang ausgeschaltet. Bis dahin kann die Maschine laufen. Während einer laufenden Sitzung wird der Ausgang wieder eingeschaltet, außer Sie wählen für das Gerät **Nur ausschalten** oder **Nichts tun**.
- **Solange ein Gerät nicht erreichbar ist**, lässt sich eine Sitzung weder starten noch beenden, wenn ihr Flow auf **Flow abbrechen** steht (siehe [Ein Gerät steuern](plugins/matter/flow-node.md#ein-gerät-steuern)).

> [!WARNING]
> Das Relais ist **keine Sicherheitsfunktion**.

## Von der Installation vorgegeben

Mit den Containern von oben bekommt Attraccess die Verbindung aus seiner Umgebung. **Infrastruktur** zeigt sie dann als **Von der Installation vorgegeben**, und Sie können sie dort nicht ändern.

| Variable von Attraccess                                           | Bedeutung                                                                                |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_URL`                                              | Adresse des Sidecars, zum Beispiel `https://host.docker.internal:8581`                   |
| `MATTER_SIDECAR_AUTH_TOKEN` oder `MATTER_SIDECAR_AUTH_TOKEN_FILE` | Das Token, dasselbe wie beim Sidecar. Setzen Sie nur eine der beiden.                    |
| `MATTER_SIDECAR_CA_FILE`                                          | Nur wenn der Sidecar ein eigenes Zertifikat von Ihnen verwendet: die Datei mit dessen CA |

Adresse und Token müssen beide gesetzt sein. Starten Sie Attraccess nach jeder Änderung neu.

## Von Hand verbinden

Ohne diese Variablen tragen Sie die Verbindung in Attraccess ein:

1. Öffnen Sie **Einstellungen → Matter → Infrastruktur**.
2. Tragen Sie die **Sidecar-URL** und das Token ein.
3. Ergänzen Sie das **CA-Zertifikat** nur, wenn der Sidecar ein eigenes Zertifikat von Ihnen verwendet.
4. Wählen Sie **Speichern**. Nach einigen Sekunden sehen Sie **Verbunden**.

Das Token wird verschlüsselt gespeichert und nie wieder angezeigt. Ändern Sie Adresse oder Zertifikat, müssen Sie es neu eingeben. **Konfiguration entfernen** trennt Matter; Ihre Geräte bleiben in der Datenbank.

### TLS oder Loopback ist Pflicht

Über die Verbindung laufen die Schlüssel Ihrer Geräte. Sie funktioniert nur verschlüsselt oder auf demselben Rechner:

- **Derselbe Rechner, ohne Container**: `http://127.0.0.1:8581`. Es ist nichts einzustellen.
- **Container auf dem Rechner** (Standard): `https://host.docker.internal:8581`. Es ist nichts einzustellen: Das Zertifikat entsteht aus dem Token.
- **Ein anderer Rechner**: `https://<Name>:8581`. Setzen Sie beim Sidecar `MATTER_SIDECAR_BIND_HOST=0.0.0.0`, `MATTER_SIDECAR_ALLOWED_HOSTS=<Name>` und ein eigenes Zertifikat.
- **Hinter einem Reverse Proxy auf seinem Rechner**: `https://example.com/matter`. Setzen Sie `MATTER_SIDECAR_ALLOWED_HOSTS=example.com`. Der Proxy muss den Pfad entfernen, WebSockets und den Header `Authorization` weiterreichen und Nachrichten von 16 MiB erlauben.

## Einstellungen des Sidecars

Der Sidecar liest diese Variablen beim Start. Ist eine falsch, beendet er sich und nennt sie. Das Image setzt schon, was die übliche Installation braucht.

| Variable                                                         | Bedeutung                                                                                                                                                 |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN` oder `…_AUTH_TOKEN_FILE`             | Das Token, 32 bis 512 Zeichen ohne Leerzeichen. Eine Datei ist sicherer als eine Variable.                                                                |
| `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` oder `…_PREVIOUS_FILE`      | Das alte Token, während Sie es [wechseln](#das-token-wechseln)                                                                                            |
| `MATTER_SIDECAR_BIND_HOST`                                       | Adresse, auf der er lauscht. Das Image setzt `0.0.0.0`. Voreingestellt: `127.0.0.1`.                                                                      |
| `MATTER_SIDECAR_ALLOWED_HOSTS`                                   | Namen, unter denen er erreichbar sein darf, durch Kommas getrennt. Pflicht, wenn er nicht nur auf dem eigenen Rechner erreichbar ist.                     |
| `MATTER_SIDECAR_PORT`                                            | TCP-Port für Attraccess. Voreingestellt: `8581`.                                                                                                          |
| `MATTER_SIDECAR_MATTER_PORT`                                     | UDP-Port für die Geräte. Voreingestellt: ein freier Port.                                                                                                 |
| `MATTER_SIDECAR_TLS_CERT_FILE` und `MATTER_SIDECAR_TLS_KEY_FILE` | Eigenes Zertifikat und Schlüssel (PEM). Setzen Sie beide oder keine.                                                                                      |
| `MATTER_SIDECAR_DCL_REFRESH`                                     | Liste der vertrauenswürdigen Hersteller aus dem Internet laden. Voreingestellt: `true`.                                                                   |
| `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE`                      | Administratoren dürfen Geräte hinzufügen, bei denen die Prüfung fehlschlägt. **Nur für die Entwicklung, nie im echten Betrieb.** Voreingestellt: `false`. |

### Vertrauensspeicher für die Attestierung

Wenn Sie ein Gerät hinzufügen, prüft der Sidecar, ob es echt und zertifiziert ist. Die Liste dafür bringt er mit, die Prüfung funktioniert also auch ohne Internet. Mit Internetzugang (HTTPS) hält er die Liste über das offizielle Matter-Register aktuell. `MATTER_SIDECAR_DCL_REFRESH=false` schaltet das ab; zurückgezogene Zertifikate fallen dann erst nach einem Update des Sidecars auf.

## Das Token wechseln

Wechseln Sie das Token, wenn es jemand gesehen haben könnte: Wer es hat, kann jedes Gerät steuern und sich als Sidecar ausgeben.

**Übliche Installation**: Setzen Sie das neue Token für beide Dienste und starten Sie beide neu. So lange pausiert Matter.

**Von Hand verbunden**, fast ohne Pause:

1. Setzen Sie das neue Token als `MATTER_SIDECAR_AUTH_TOKEN` und das alte als `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS`. Starten Sie den Sidecar neu.
2. Wählen Sie unter **Infrastruktur** die Schaltfläche **Ersetzen**, tragen Sie das neue Token ein und wählen Sie **Speichern**.
3. Entfernen Sie `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` und starten Sie den Sidecar neu.

## Update von einem früheren Matter-Release

Das betrifft Sie nur, wenn Ihr Sidecar noch `MATTER_SIDECAR_STORAGE_DIR` verwendet.

> [!WARNING]
> Nach dem Update beginnt Matter **bei null**. Sie müssen jedes Gerät zurücksetzen und neu hinzufügen. Alte Matter-Backups und Wiederherstellungsschlüssel funktionieren nicht mehr.

1. Setzen Sie jedes Gerät auf Werkseinstellungen zurück.
2. Aktualisieren Sie den Sidecar, dann das Plugin. Die Verbindungseinstellungen bleiben.
3. Entfernen Sie `MATTER_SIDECAR_STORAGE_DIR` und das zugehörige Volume aus Ihrer Installation und löschen Sie den alten Ordner. Er enthält alte Schlüssel.
4. [Richten Sie Matter ein](plugins/matter/admin-ui.md#matter-einrichten) und [fügen Sie die Geräte](plugins/matter/commissioning.md) neu hinzu.

Für Entwickler: [Architektur](plugins/matter/architecture.md) und [Datenmodell und Verlauf](plugins/matter/data-model.md).
