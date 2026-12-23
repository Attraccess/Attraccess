# Matter: Betriebsanleitung

<!-- llms-description: Betriebsanleitung für den Matter-Sidecar: das Container-Image, Bauen und starten, Konfiguration, Anbindung an Attraccess, Topologien, Token-Rotation und Fehlersuche bei Geräten. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

> **Was der Sidecar tut.** Der Sidecar führt Matter aus: Er nimmt Geräte in Betrieb, teilt und entfernt sie (siehe [Inbetriebnahme](plugins/matter/commissioning.md)) und hält je Gerät ein Abonnement, über das er Zustand, Ereignisse und Erreichbarkeit an das Plugin überträgt. Er **speichert nichts**: Das Plugin verwahrt die Fabric in der Attraccess-Datenbank. Lesen Sie zuerst die [Architektur](plugins/matter/architecture.md) und das [Datenmodell](plugins/matter/data-model.md). Spielen Sie bei einem Update zuerst den Sidecar und dann das Plugin ein: Ein nicht zusammenpassendes Paar erscheint als `incompatible`.

## Als Container betreiben

Die mitgelieferten Installationen betreiben den Sidecar als eigenen Container neben Attraccess: die [Docker-Compose-Beispiele](installation/docker-compose.md#matter-sidecar), `coolify.docker-compose.yml` und `docker-compose.balena.yml`. Der Dienst ist standardmäßig enthalten. Ohne das Matter-Plugin beeinflusst er Attraccess nicht, und keiner der beiden Dienste wartet auf den anderen.

| Image                               | Tags                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------- |
| `ghcr.io/attraccess/matter-sidecar` | `latest` (Releases), `next` (Nightlies), `<Plugin-Version>`, `sha-<sha7>` |
| `attraccess/matter-sidecar`         | dieselben, auf Docker Hub                                                 |

Das Image erscheint zusammen mit dem Matter-Plugin: Jede Nightly und jedes Release, das `@attraccess/plugin-matter` veröffentlicht, veröffentlicht vorher das passende Image für `linux/amd64` und `linux/arm64`. Sein Versions-Tag ist die Version des Plugins. Verwenden Sie `latest` mit einem Release-Image von Attraccess und `next` mit einem Nightly-Image (`MATTER_SIDECAR_IMAGE=ghcr.io/attraccess/matter-sidecar:next`). balena baut das Image stattdessen aus dem Quellcode. Das Image läuft als Benutzer ohne Root-Rechte mit `node` als Hauptprozess, enthält nur das Sidecar-Bundle und die festgelegten matter.js-Pakete und kein Token. Es speichert nichts auf der Festplatte, braucht also kein Volume, und beim Ersetzen des Containers geht nichts verloren.

**Was das Image setzt:** `MATTER_SIDECAR_BIND_HOST=0.0.0.0`, `MATTER_SIDECAR_ALLOWED_HOSTS=host.docker.internal`, `MATTER_SIDECAR_PORT=8581` und `MATTER_SIDECAR_IDLE_WITHOUT_TOKEN=true`. Sein Health-Check ruft `/health/live` über Loopback ab (`node /app/healthcheck.js`). Geben Sie dem Container etwa 15 Sekunden zum Beenden (`stop_grace_period`) und etwa 512 MB Arbeitsspeicher.

**Host-Netzwerk (nur Linux).** Der Container nutzt `network_mode: host`: Matter findet und erreicht Geräte über mDNS und IPv6 im LAN, und ein Bridge-Netz eines Containers gibt das nicht weiter. Docker Desktop unter macOS und Windows hat kein echtes Host-Netzwerk, betreiben Sie ihn also auf einem Linux-Host. Attraccess bleibt in seinem eigenen Netz und erreicht den Sidecar über den Host als `https://host.docker.internal:8581` (`extra_hosts: host.docker.internal:host-gateway`).

**Firewall.** Im Host-Netzwerk lauscht der Sidecar auf **allen Schnittstellen des Hosts** auf TCP 8581 (HTTPS; jede Anfrage außer den Health-Checks braucht das Token). Attraccess erreicht ihn aus seinem Docker-Netz über das Host-Gateway, daher sperrt eine Host-Firewall, die standardmäßig alles ablehnt (ufw, firewalld), auch Attraccess aus: **Erlauben Sie TCP 8581 aus den Docker-Bridge-Netzen** (zum Beispiel `ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp`) und **sperren Sie ihn für das Internet** und andere nicht vertrauenswürdige Netze. Sonst zeigt die Matter-Seite **Eingeschränkt** – **Nicht erreichbar**. Sobald eine Fabric existiert, nutzt der Sidecar außerdem mDNS (UDP 5353) und einen beim Start gewählten UDP-Port für Matter (`MATTER_SIDECAR_MATTER_PORT`); erlauben Sie diese nur aus dem LAN. Geben Sie einen festen Port vor, zum Beispiel `5540`, damit die Firewall-Regel ihn nennen kann. Die mitgelieferten Compose-Dateien reichen diese Variable nicht durch: Ergänzen Sie `MATTER_SIDECAR_MATTER_PORT: 5540` unter `environment` beim Dienst `matter-sidecar` (in der Coolify-Datei, die eine Liste verwendet: `- MATTER_SIDECAR_MATTER_PORT=5540`; bei balena als Gerätevariable).

**TLS aus dem Token.** Ohne Zertifikatsdateien leitet der Sidecar Schlüssel und Zertifikat für TLS aus dem Token ab: Dasselbe Token ergibt immer dasselbe Zertifikat, Neustarts und neue Container ändern also nichts, und ein neues Token ergibt ein neues Zertifikat. Attraccess leitet die passende CA aus demselben Token ab und prüft Zertifikat und Hostnamen ganz normal; die Prüfung wird nie abgeschaltet. Das Zertifikat nennt die erlaubten Hosts sowie `localhost` und `127.0.0.1`. Zertifikatsdateien (`MATTER_SIDECAR_TLS_CERT_FILE`, `…_KEY_FILE`) haben immer Vorrang. Siehe [Sicherheitshinweise](#sicherheitshinweise).

**Das Token.** Ein Token, das Attraccess und der Sidecar unter dem Namen `MATTER_SIDECAR_AUTH_TOKEN` teilen, nirgends mit einem Standardwert:

- **Docker Compose:** `MATTER_SIDECAR_AUTH_TOKEN` in `.env` (`openssl rand -base64 48`).
- **Coolify:** wird als `SERVICE_PASSWORD_64_MATTERSIDECAR` erzeugt und an beide Dienste übergeben; nichts einzugeben.
- **balena:** wird auf dem Gerät erzeugt und an beide Dienste übergeben; nichts einzugeben. Mit der Gerätevariablen `MATTER_SIDECAR_AUTH_TOKEN` (32 bis 512 Zeichen) können Sie es überschreiben.

**Ohne Token** schreibt der Sidecar des Images eine Zeile, `Matter sidecar idle: set MATTER_SIDECAR_AUTH_TOKEN …`, bleibt gesund und tut nichts, bis das Token gesetzt ist und beide Dienste neu gestartet sind. Ohne `MATTER_SIDECAR_IDLE_WITHOUT_TOKEN=true` (außerhalb des Images) startet er ohne Token weiterhin nicht.

### Updates und Versionsunterschiede

Image und Plugin stammen aus derselben Release-Linie. Aktualisieren Sie zuerst den Sidecar (neues Image holen, Container neu erstellen), dann das Plugin. Bis beide zusammenpassen, zeigt die Matter-Seite `incompatible` und nennt die unterstützte Kombination (siehe [Eine inkompatible Kombination](#eine-inkompatible-kombination)); Attraccess selbst läuft weiter. Legen Sie ein Versions-Tag statt `latest` fest, wenn Sie das Plugin von Hand aktualisieren.

## Bauen und starten

```bash
pnpm nx run matter-sidecar:build
export MATTER_SIDECAR_AUTH_TOKEN="$(openssl rand -base64 48)"   # Wert aufbewahren: das Plugin braucht ihn
node dist/apps/matter-sidecar/main.js
```

Der Build bündelt den Sidecar in `dist/apps/matter-sidecar/main.js` und stempelt die aktuelle Git-Revision ein. matter.js wird zur Laufzeit aus `node_modules` geladen, es läuft also das festgelegte Release. Erforderlich ist Node.js `>=26.13.0 <27`.

Der Sidecar **startet nicht ohne Service-Token** (siehe unten). Er braucht weder Speicherverzeichnis noch Volume. Er **erzeugt nie von sich aus eine Fabric**: Das tut ein Administrator in Attraccess. Solange sich das Attraccess-Plugin nicht verbunden und seinen Speicher angehängt hat, betreibt der Sidecar kein Matter-Netzwerk und antwortet `503 storage_unavailable`. **Sobald eine Fabric existiert und der Speicher angehängt ist, öffnet er das Matter-Netzwerk** (mDNS und UDP auf `MATTER_SIDECAR_MATTER_PORT`, standardmäßig ein beim Start gewählter freier Port); Host und Container-Netz müssen diesen Verkehr zulassen. Standardmäßig lauscht er nur auf `127.0.0.1`. Bevorzugen Sie, wo möglich, `MATTER_SIDECAR_AUTH_TOKEN_FILE` (eine Datei oder ein Deployment-Secret) gegenüber der Umgebungsvariable, weil Umgebungsvariablen für andere Prozesse desselben Benutzers sichtbar sind.

## Konfiguration

Alle Einstellungen sind Umgebungsvariablen und werden validiert, bevor der Sidecar lauscht. Eine leere Variable gilt als nicht gesetzt. Ein fehlender oder ungültiger Wert beendet nur den Sidecar und nennt die zu korrigierende Variable.

| Variable                                                       | Standard         | Bereich                        | Bedeutung                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------- | ---------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN` / `MATTER_SIDECAR_AUTH_TOKEN_FILE` | **erforderlich** | 32–512 druckbare ASCII-Zeichen | Das Service-Token. Die Datei-Variante wird beim Start gelesen, umgebende Leerzeichen werden entfernt. Setzen Sie nur eine der beiden.                                                                                                                     |
| `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` / `…_PREVIOUS_FILE`       | nicht gesetzt    | wie oben                       | Das alte Token, das während einer Rotation zusätzlich zum aktuellen akzeptiert wird.                                                                                                                                                                      |
| `MATTER_SIDECAR_BIND_HOST`                                     | `127.0.0.1`      | eine Adresse                   | Adresse, auf der gelauscht wird (das Image setzt `0.0.0.0`). Alles außer Loopback braucht erlaubte Hosts und bietet HTTPS an.                                                                                                                             |
| `MATTER_SIDECAR_ALLOWED_HOSTS`                                 | nicht gesetzt    | kommagetrennte Namen           | Zusätzlich zu Loopback akzeptierte `Host`-Namen. **Pflicht**, wenn die Bind-Adresse nicht Loopback ist.                                                                                                                                                   |
| `MATTER_SIDECAR_TLS_CERT_FILE` / `MATTER_SIDECAR_TLS_KEY_FILE` | nicht gesetzt    | PEM-Dateipfade                 | HTTPS und WSS mit diesem Zertifikat anbieten. Beide oder keine setzen. Ohne sie bietet eine Bindung außerhalb von Loopback HTTPS mit dem [aus dem Token abgeleiteten Zertifikat](#als-container-betreiben) an.                                            |
| `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE`                         | `false`          | `true` / `false`               | Nicht-Loopback-Bindung **ohne** TLS erlauben. Protokolliert eine Warnung. **In diesem Modus läuft Matter nicht**: Der Speicherkanal wird abgelehnt.                                                                                                       |
| `MATTER_SIDECAR_PORT`                                          | `8581`           | `0`–`65535`                    | TCP-Port (`0` wählt einen freien Port)                                                                                                                                                                                                                    |
| `MATTER_SIDECAR_MATTER_PORT`                                   | `0`              | `0`–`65535`                    | UDP-Port des Matter-Endpunkts des Controllers, sobald eine Fabric existiert (`0` wählt einen freien Port). Die Matter-Erkennung nutzt mDNS (UDP 5353).                                                                                                    |
| `MATTER_SIDECAR_MAX_MESSAGE_BYTES`                             | `1048576`        | `1`–`16777216`                 | Größter Request-Body und größte WebSocket-Nachricht. Der Speicherkanal hat ein eigenes Limit von 16 MiB.                                                                                                                                                  |
| `MATTER_SIDECAR_REQUEST_DEADLINE_MS`                           | `10000`          | `1`–`60000`                    | Frist einer Anfrage                                                                                                                                                                                                                                       |
| `MATTER_SIDECAR_SHUTDOWN_GRACE_MS`                             | `5000`           | `1`–`60000`                    | Zeit für das Herunterfahren                                                                                                                                                                                                                               |
| `MATTER_SIDECAR_REPLAY_MAX_EVENTS`                             | `1000`           | `1`–`100000`                   | Für die Wiedergabe vorgehaltene Events                                                                                                                                                                                                                    |
| `MATTER_SIDECAR_REPLAY_MAX_AGE_MS`                             | `300000`         | `1`–`86400000`                 | Höchstalter wiedergebbarer Events                                                                                                                                                                                                                         |
| `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE`                    | `false`          | `true` / `false`               | Nur Entwicklung: erlaubt einem Administrator, ein Gerät mit fehlgeschlagener Attestierung nach ausdrücklicher Bestätigung in Betrieb zu nehmen. Der Sidecar schreibt beim Start eine Warnung ins Log, wenn es an ist. **In Produktion ungesetzt lassen.** |
| `MATTER_SIDECAR_DCL_REFRESH`                                   | `true`           | `true` / `false`               | Vertrauensspeicher der Attestierung aus dem CSA-DCL aktualisieren, wenn es erreichbar ist. `false` nutzt nur das mitgelieferte Seed und die zwischengespeicherte Kopie.                                                                                   |
| `MATTER_SIDECAR_CLIENT_QUEUE_BYTES`                            | `1048576`        | `1`–`67108864`                 | Warteschlangenbudget je WebSocket-Client, einschließlich der Wiedergabe nach einem Neuverbinden                                                                                                                                                           |
| `MATTER_SIDECAR_IDLE_WITHOUT_TOKEN`                            | `false`          | `true` / `false`               | Ohne jedes Token eine Zeile schreiben und warten, statt nicht zu starten. Das Container-Image setzt `true`.                                                                                                                                               |

Der Sidecar startet nicht (und nennt die zu korrigierende Variable), wenn: kein Token gesetzt ist (außer mit `MATTER_SIDECAR_IDLE_WITHOUT_TOKEN=true`), ein Token falsche Länge oder Zeichen hat, sowohl `X` als auch `X_FILE` gesetzt sind, die Bind-Adresse nicht Loopback ist und kein erlaubter Host angegeben ist, oder nur eine der Dateien für Zertifikat und Schlüssel gesetzt ist.

### Speicher

Der Sidecar hat **keinen eigenen Speicher**. Seine Matter-Daten liegen in der Attraccess-Datenbank und erreichen ihn über den [Speicherkanal](plugins/matter/architecture.md#der-speicherkanal). Sie sichern sie mit der normalen [Datenbanksicherung](plugins/matter/backup-restore.md). Sie können den Sidecar verschieben oder ersetzen, ohne etwas zu kopieren.

- **Matter pausiert, während Attraccess neu startet** oder solange Datenbank oder Verbindung ausgefallen sind. Die Geräte arbeiten selbstständig weiter. Verpasste Geräteereignisse werden danach nachgelesen, soweit die Geräte sie noch haben.
- **Ein Besitzer.** Bei mehreren Attraccess-API-Instanzen besitzt nur eine den Speicher. Den anderen wird der Speicher mit `storage_owned` verweigert, bis sie sich trennt; Geräte lesen und bedienen können sie über den Sidecar trotzdem. Alle Instanzen müssen dieselbe Datenbank nutzen.
- **Pausieren ist normal.** `GET /health/ready` antwortet 503, solange kein Speicher angehängt ist. Verwenden Sie es nicht als Liveness-Probe, und lassen Sie den Attraccess-Dienst nicht darauf warten, dass der Sidecar bereit ist: Er wird erst bereit, nachdem Attraccess sich verbunden hat.

Die Fabric hat einen von zwei Zuständen, die der Bereich **Matter** unter **Einstellungen** zeigt, sobald der Speicher angehängt ist:

| Zustand         | Bedeutung                                                |
| --------------- | -------------------------------------------------------- |
| `uninitialized` | Es existiert keine Fabric. Ein Administrator erzeugt sie |
| `initialized`   | Eine Fabric existiert                                    |

### TLS oder Loopback ist Pflicht

Der Speicherkanal überträgt die Geheimnisse der Fabric. Sidecar und Plugin nutzen ihn nur über **TLS** oder **Loopback**:

- Sidecar an Loopback gebunden (Standard): funktioniert mit `http://127.0.0.1:8581`.
- Sidecar über ein Netzwerk erreichbar: Er bietet selbst TLS an, mit `MATTER_SIDECAR_TLS_CERT_FILE` und `MATTER_SIDECAR_TLS_KEY_FILE` oder sonst mit dem aus dem Token abgeleiteten Zertifikat, und die Sidecar-URL muss mit `https://` beginnen.
- Reines HTTP an einer Nicht-Loopback-Adresse (`MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true`) wird mit `insecure_transport` abgelehnt, auch hinter einem TLS-terminierenden Reverse-Proxy. Dasselbe gilt, wenn das Plugin eine `http://`-URL zu einem anderen Rechner bekommt.

### Ein Token erzeugen

```bash
openssl rand -base64 48
```

Jede Folge von 32–512 druckbaren ASCII-Zeichen (ohne Leerzeichen) funktioniert. Behandeln Sie das Token wie ein Passwort. Der Sidecar nimmt es auch aus einer Datei: `MATTER_SIDECAR_AUTH_TOKEN_FILE=/run/secrets/matter-token`.

### Vertrauensspeicher für die Attestierung

Die Inbetriebnahme prüft jedes Gerät gegen die Produktions-Zertifikatswurzeln und Certification-Declaration-Signer des CSA Distributed Compliance Ledger (DCL). Der Sidecar-Build enthält einen Schnappschuss als `apps/matter-sidecar/trust/dcl-seed.json` (mit Datum `builtAt`), daher funktioniert er offline. Ist das DCL erreichbar, aktualisiert der Sidecar die Daten (nur Produktionseinträge) und hält sie im Arbeitsspeicher; nach einem Neustart beginnt er wieder beim mitgelieferten Schnappschuss. Das braucht optional ausgehendes HTTPS vom Sidecar zum CSA-DCL; mit `MATTER_SIDECAR_DCL_REFRESH=false` unterbinden Sie das. Widerrufsdaten sind nur so frisch wie die letzte Aktualisierung oder der Seed-Build.

**Release-Checkliste:** Führen Sie vor jedem Matter-Release `node apps/matter-sidecar/scripts/refresh-dcl-seed.mjs` aus (braucht Zugriff auf das DCL), committen Sie die geänderte `dcl-seed.json` und prüfen Sie, dass `builtAt` aktuell ist.

Setup- und Freigabecodes sind Geheimnisse: Der Sidecar schwärzt sie in seinen Logs und speichert sie nie. Siehe [Inbetriebnahme](plugins/matter/commissioning.md).

## Attraccess mit dem Sidecar verbinden

1. Installieren Sie das Matter-Plugin (es braucht Attraccess 2.0 oder neuer). Es fordert die Berechtigungen `PLUGIN_STORAGE` und `MANAGE_SECRETS` an.
2. Öffnen Sie **Einstellungen → Matter → Infrastruktur** (sichtbar für Benutzer mit `matter.devices.read`; die Einstellungen zu ändern erfordert `matter.devices.manage`, siehe [Berechtigungen](plugins/matter/permissions.md) und [Matter: Verwaltungsseite](plugins/matter/admin-ui.md)).
3. Geben Sie die **Sidecar-URL** (zum Beispiel `http://127.0.0.1:8581`) und das **Token** ein und klicken Sie auf **Speichern**. Tragen Sie ein **CA-Zertifikat** nur ein, wenn der Sidecar eine private CA verwendet. Es wird dem Standard-Truststore von Node.js hinzugefügt (den mitgelieferten Stammzertifikaten plus etwaigen `NODE_EXTRA_CA_CERTS`) und ersetzt ihn nicht.

Über `http://` muss die URL auf diesen Rechner (Loopback) zeigen. Die Seite zeigt den Verbindungszustand und aktualisiert ihn alle fünf Sekunden; solange der Sidecar nicht verbunden ist, nennt ein Banner auf jedem Tab den Grund, und **Jetzt erneut versuchen** verbindet sofort neu, statt auf den nächsten Versuch zu warten. Nach dem Speichern sollte sie innerhalb weniger Sekunden **Verbunden** erreichen und die Versionen von Sidecar, matter.js und Wire-Protokoll anzeigen (als **zuletzt bekannt** markiert, solange keine Verbindung besteht). Das Formular prüft URL, Token und CA-Zertifikat schon beim Tippen. Das Token wird verschlüsselt gespeichert und nie wieder angezeigt; mit **Ersetzen** geben Sie ein neues ein. Wenn Sie die URL oder das CA-Zertifikat ändern, fragt die Seite das Token erneut ab: Ein gespeichertes Token wird nur an den Endpunkt gesendet, für den es eingegeben wurde. **Konfiguration entfernen** löscht die Einstellungen und trennt die Verbindung; Matter pausiert dann.

| Zustand                             | Was zu tun ist                                                                                                                                                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nicht konfiguriert                  | URL und Token eingeben.                                                                                                                                                                                                                                                                           |
| Eingeschränkt – nicht erreichbar    | Prüfen Sie, ob der Sidecar läuft, sowie URL, Port und Firewall. Die Seite zeigt, wann der nächste Versuch stattfindet. Sobald der Sidecar wieder da ist, verbindet sie sich selbst.                                                                                                               |
| Eingeschränkt – nicht autorisiert   | Der Sidecar hat das Token abgelehnt. Vergleichen Sie es mit `MATTER_SIDECAR_AUTH_TOKEN` (bei einer Rotation auch mit dem vorherigen Token) und geben Sie es erneut ein.                                                                                                                           |
| Eingeschränkt – inkompatibel        | Die Seite zeigt die empfangene und die unterstützte Kombination. Bringen Sie Attraccess, das Plugin oder den Sidecar **per Update oder Downgrade** auf eine unterstützte Kombination. Meldet die Seite, dass diese Attraccess-Version ihre Version nicht meldet, ist Attraccess älter als 1.11.0. |
| Eingeschränkt – falsch konfiguriert | Prüfen Sie die URL (und das Pfadpräfix) und ob das CA-Zertifikat zu Sidecar-Zertifikat und Hostnamen passt. Meldet die Seite, dass der Host-Name nicht erlaubt ist, tragen Sie ihn in `MATTER_SIDECAR_ALLOWED_HOSTS` ein. Die Zertifikatsprüfung lässt sich nicht abschalten.                     |

Eine Warnung erscheint, wenn die URL unverschlüsseltes `http` zu einer anderen Adresse als diesem Rechner nutzt: Das Token würde unverschlüsselt durchs Netz gehen.

### Von der Installation vorgegeben

Die mitgelieferten Installationen geben Attraccess die Verbindung stattdessen über seine Umgebung vor. Dann zeigt die Seite Infrastruktur URL und Vertrauen nur lesend, markiert als **Von der Installation vorgegeben**, und **Speichern**, **Ersetzen** und **Konfiguration entfernen** sind gesperrt; früher gespeicherte Einstellungen bleiben erhalten, werden aber nicht verwendet. Ohne diese Variablen funktioniert die Seite wie oben beschrieben.

| Variable von Attraccess                                        | Bedeutung                                                                                                                                            |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_URL`                                           | Die Sidecar-URL, zum Beispiel `https://host.docker.internal:8581`. `http://` nur zu Loopback.                                                        |
| `MATTER_SIDECAR_AUTH_TOKEN` / `MATTER_SIDECAR_AUTH_TOKEN_FILE` | Das Service-Token, dasselbe wie beim Sidecar. Setzen Sie nur eine der beiden.                                                                        |
| `MATTER_SIDECAR_CA_FILE`                                       | Optional: PEM-Datei mit der CA der eigenen Zertifikatsdateien des Sidecars. Ohne sie vertraut eine `https://`-URL der aus dem Token abgeleiteten CA. |

URL und Token müssen beide gesetzt sein, sonst werden die Variablen ignoriert. Ein falscher Wert hält Attraccess nicht an: Die Seite zeigt die Verbindung als **falsch konfiguriert** und nennt die zu korrigierende Variable. Das Token wird nie angezeigt, protokolliert oder zurückgegeben. Attraccess liest die Variablen beim Start, **starten Sie Attraccess also nach einer Änderung neu**. `pnpm serve --with-matter` setzt sie für die Entwicklung.

## Topologien

- **Gleicher Host, Loopback (empfohlen).** Betreiben Sie den Sidecar neben Attraccess mit den Standardwerten. URL `http://127.0.0.1:8581`. TLS ist nicht nötig: Der Verkehr verlässt den Rechner nie. Bei Containern braucht das einen gemeinsamen Netzwerk-Namensraum.
- **Container im Host-Netzwerk (mitgelieferte Installationen).** Siehe [Als Container betreiben](#als-container-betreiben). URL `https://host.docker.internal:8581`, TLS aus dem Token abgeleitet, eingerichtet über [die Installation](#von-der-installation-vorgegeben).
- **Container-Netz oder zweiter Host.** Der Sidecar lauscht im Netzwerk und bietet selbst TLS an:
  `MATTER_SIDECAR_BIND_HOST=0.0.0.0`, `MATTER_SIDECAR_ALLOWED_HOSTS=matter-sidecar` (der Name, den Attraccess verwendet), `MATTER_SIDECAR_TLS_CERT_FILE` und `MATTER_SIDECAR_TLS_KEY_FILE`. Tragen Sie die CA im Bereich Matter unter Einstellungen ein. URL `https://matter-sidecar:8581`. Veröffentlichen Sie den Port nicht im Internet. Reines HTTP funktioniert hier nicht.
- **Reverse-Proxy auf dem Host des Sidecars, mit TLS und Pfadpräfix.** Der Sidecar bleibt auf Loopback, der Proxy terminiert TLS und leitet `https://example.com/matter/…` an ihn weiter. Der Proxy muss das Präfix entfernen, WebSocket-Upgrades (`/v1/events`, `/v1/storage` und `/v1/commissioning/ble`) und den `Authorization`-Header weiterreichen und einen in `MATTER_SIDECAR_ALLOWED_HOSTS` aufgeführten `Host`-Namen übergeben. Erlauben Sie WebSocket-Nachrichten bis 16 MiB. Die URL `https://example.com/matter` führt zu `/matter/v1/...`. Ein Proxy auf einem anderen Host braucht auch TLS am Sidecar.

## Token-Rotation

Rotieren Sie das Token, ohne etwas neu zu bauen und ohne dauerhafte Unterbrechung:

1. Setzen Sie das **neue** Token als `MATTER_SIDECAR_AUTH_TOKEN` und das **alte** als `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` (Deployment-Secrets oder Dateien) und starten Sie den Sidecar neu. Das Plugin zeigt währenddessen kurz „nicht erreichbar“ und verbindet sich dann selbst wieder, weil das alte Token weiter akzeptiert wird. Matter pausiert solange.
2. Geben Sie das **neue** Token im Bereich Matter unter Einstellungen ein (**Ersetzen**, dann **Speichern**). Das Plugin verbindet sich damit neu.
3. Entfernen Sie `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` und starten Sie den Sidecar neu.

Token-Dateien werden nur beim Start gelesen, daher braucht jeder Schritt einen Neustart.

**Wenn die Installation die Verbindung vorgibt** (die mitgelieferten Manifeste), folgt das abgeleitete Zertifikat dem aktuellen Token, das alte Token kann den Wechsel also nicht überbrücken: Setzen Sie das neue Token für beide Dienste (`.env` von Compose, die Coolify-Variable oder die balena-Variable) und starten Sie beide neu. Matter pausiert, bis beide mit dem neuen Token laufen.

## Health und Version

```bash
curl http://127.0.0.1:8581/health/live
curl http://127.0.0.1:8581/health/ready
curl -H "Authorization: Bearer $MATTER_SIDECAR_AUTH_TOKEN" http://127.0.0.1:8581/version
```

- `/health/live` antwortet `{"status":"live"}`, solange der Prozess läuft.
- `/health/ready` antwortet mit 200 und `"status":"ready"`, sobald Konfiguration, matter.js-Start, Transport **und das Anhängen des Speichers** erfolgreich waren. Ohne angehängten Speicher antwortet es mit 503 und `"starting"`, während des Herunterfahrens mit 503 und `"draining"`. `checks` nennt `configuration`, `matterPlatform`, `transport`, `storage` und `shuttingDown`.
- `/version` braucht das Token. Es meldet `build.version` und `build.commit` (die Git-Revision, aus der gebaut wurde), `sidecar` (das Sidecar-Release), `matterJs` (das tatsächlich geladene matter.js-Release) und `wireVersion` (`1`).

`/health/live` und `/health/ready` sind anonym, damit Container-Probes funktionieren, und verraten keine Versionen. `/version` braucht das Token, aber keine Kompatibilitäts-Header und bleibt daher nutzbar, während Sie ein Versionsproblem untersuchen. Ohne gültiges Token lautet die Antwort HTTP 401, und es wird nichts über Versionen verraten.

## Eine inkompatible Kombination

Eine `/v1/`-Anfrage oder ein WebSocket-Upgrade auf `/v1/events`, `/v1/storage` oder `/v1/commissioning/ble` mit nicht unterstützter Release-Kombination scheitert mit HTTP 409:

```json
{
  "error": {
    "code": "incompatible_release",
    "message": "Attraccess, the Matter plugin and the Matter sidecar are not a supported combination. Upgrade or downgrade one of them to a supported combination.",
    "correlationId": "5a1f6c0e-6f55-4a53-9a6e-2c6d6b0f5b1c",
    "retryable": false,
    "details": {
      "received": { "wireVersion": 1, "attraccess": "1.10.0", "plugin": "0.5.4-alpha.0", "sidecar": "0.5.4-alpha.0" },
      "problems": [],
      "running": { "sidecar": "0.5.4-alpha.0", "matterJs": "0.18.2" },
      "supported": [
        {
          "wireVersion": 1,
          "attraccess": "^2.1.0-beta.0",
          "plugin": "0.5.4-alpha.0",
          "sidecar": "0.5.4-alpha.0",
          "matterJs": "0.18.2"
        }
      ]
    }
  }
}
```

Die Fehlermeldung ist englisch, weil sie Teil des Vertrags ist. Fehlerhafte oder fehlende Release-Werte werden nie zurückgegeben; sie erscheinen als `null` in `received` und stehen in `problems` (zum Beispiel `plugin:malformed`).

Plugin- und Sidecar-Versionen werden nach `major.minor.patch` verglichen; ein Prerelease- oder Nightly-Suffix wird ignoriert. Das npm-Release `0.5.4` und Nightly-Builds wie `0.5.4-nightly.<run>.<attempt>` funktionieren daher mit einem Sidecar, der `0.5.4-alpha.0` meldet, sofern beide mit derselben matter.js-Version gebaut wurden; diese muss exakt übereinstimmen (`matterJs`). Plugin-Pakete und Sidecars, die vor Einführung dieser Regel (ATT-1374) gebaut wurden, vergleichen weiterhin die vollständige Version, sodass eine Mischung aus alt und neu als `incompatible` erscheint. Ein alter Sidecar meldet dasselbe `0.5.4-alpha.0` und ist an der Version nicht zu erkennen: Vergleichen Sie `build.commit` aus `/version` mit dem Commit des installierten Plugin-Pakets (`gitHead` oder `attraccess.publishedCommit` im npm-Paket, zum Beispiel `npm view @attraccess/plugin-matter@<version> gitHead`). Bauen Sie den Sidecar immer aus diesem Commit (`git checkout <commit>`, dann [Bauen und starten](#bauen-und-starten)).

So beheben Sie es: Vergleichen Sie `received` mit `supported` und bringen Sie Attraccess, das Matter-Plugin oder den Sidecar **per Update oder Downgrade** auf einen Stand, bei dem alle drei einer unterstützten Kombination entsprechen. Mit `/version` sehen Sie, was der Sidecar ausführt. Eine falsche Wire-Version liefert HTTP 426 und nennt die unterstützte Version. Es gibt keinen Fallback auf eine andere Wire-Version: Ein nicht passender Sidecar braucht ein Update oder Downgrade.

## Fehlersuche bei Geräten

Der Tab **Systemzustand** des Bereichs **Matter** unter Einstellungen zeigt die Zahl der Geräte je Zustand und den Speicherzustand. Die eigene Seite eines Geräts zeigt seinen Zustand und seinen Verlauf. Die Zustände und Einträge beschreibt das [Datenmodell](plugins/matter/data-model.md#zustand-und-verlauf-der-geräte).

- **Matter pausiert (`storage_unavailable`).** Prüfen Sie den Speicherzustand im Systemzustand. _Von anderer Instanz belegt_: Eine andere Attraccess-Instanz hält den Speicher. _Unsichere Verbindung_: Nutzen Sie TLS oder Loopback. _Speicherfehler_: Prüfen Sie das Sidecar-Log, das Log von Attraccess und die Datenbank.
- **Schlafend oder offline.** `sleeping` ist ein Batteriegerät oder ein anderes zeitweise verbundenes Gerät zwischen zwei Check-ins; es ist nicht offline. Als `unreachable` gilt es erst, wenn sein Fenster der Funkstille abgelaufen ist oder der Sidecar einen verpassten Check-in oder das Verlassen des Geräts sieht. Bei einem Schloss mit langer Ruhezeit kann das etwa 90 Minuten dauern.
- **Veraltet.** Der Sidecar ist mit dem Gerät verbunden, aber das Gerät hat sich nicht innerhalb seines Fensters gemeldet. Prüfen Sie das Netz des Geräts (WLAN, Thread) und seine Stromversorgung.
- **Lücken im Verlauf.** Ein Eintrag `history_gap` bedeutet, dass das Gerät einige Ereignisse nicht mehr hatte, als sie wieder gelesen werden konnten, etwa nach einem langen Ausfall. Der Eintrag nennt die Ereignisnummern, die verpasst worden sein können. Bei einem Gerät, das mit einem anderen Ökosystem geteilt ist, kann eine Lücke auch aus dessen privaten Ereignissen bestehen, die das Gerät nur ihm zeigt (siehe [Datenmodell](plugins/matter/data-model.md#wiederherstellung-nach-unbeobachteter-zeit)).
- **Gar kein Verlauf.** Der Verlauf wird im Audit-Log gespeichert. Solange die Audit-Erfassung pausiert oder die Domäne `matter` unter **Einstellungen → Auditprotokoll → Protokollierung** abgeschaltet ist, wird nichts eingetragen, und diese Ereignisse fehlen dauerhaft.

## Update von einem früheren Matter-Release

> [!WARNING]
> Dieses Release startet Matter **bei null**. Das Update entfernt die alten Matter-Tabellen. **Die alte Fabric ist weg: Legen Sie eine neue Fabric an und nehmen Sie jedes Gerät erneut in Betrieb.** Setzen Sie jedes Gerät vorher auf Werkseinstellungen zurück. Alte Matter-Backup-Dateien und Wiederherstellungsschlüssel sind nicht mehr verwendbar.

Die Verbindungseinstellungen bleiben erhalten. Danach:

1. Aktualisieren Sie den Sidecar, dann das Plugin.
2. Entfernen Sie `MATTER_SIDECAR_STORAGE_DIR` und das zugehörige Volume aus Ihrem Deployment. Das alte Verzeichnis enthält Schlüssel der alten Fabric: Löschen Sie es.
3. Stellen Sie sicher, dass die Verbindung TLS oder Loopback nutzt (siehe [TLS oder Loopback ist Pflicht](#tls-oder-loopback-ist-pflicht)).
4. Legen Sie unter **Einstellungen → Matter → Netzwerk** die Fabric an und nehmen Sie Ihre Geräte in Betrieb.

## Herunterfahren

`SIGTERM` und `SIGINT` fahren den Sidecar geordnet herunter: Er meldet sich als nicht bereit, schreibt noch gehaltene Matter-Daten an das Plugin, nimmt keine neue Arbeit an, schließt WebSocket-Clients mit Code 1001, beendet laufende Anfragen und endet innerhalb der Schonfrist. Wiederholte Signale sind unbedenklich. Ein Fehler einer Anfrage oder eines Clients beendet den Prozess nie, und ein fataler Fehler beendet nur den Sidecar, mit einer verständlichen Meldung auf stderr. Ist der Port bereits belegt, rät die Meldung, `MATTER_SIDECAR_PORT` auf einen freien Port zu setzen. Attraccess läuft weiter.

## Sicherheitshinweise

- Jede Anfrage außer `/health/live` und `/health/ready` braucht `Authorization: Bearer <token>`. Halten Sie das Token geheim, übergeben Sie es dem Sidecar über ein Secret oder eine Datei und rotieren Sie es mit dem obigen Ablauf, wenn es abgeflossen sein könnte. Es gibt keine Sperre; Länge und Zufälligkeit schützen das Token.
- **Verwenden Sie ein zufällig erzeugtes Token** (`openssl rand -base64 48` oder das von Coolify erzeugte), nie eine selbst gewählte Passphrase. Das aus dem Token abgeleitete Zertifikat wird jedem Client vor der Authentifizierung gesendet, daher kann jeder im Netzwerk damit Rateversuche offline prüfen. Die Ableitung führt vor HKDF einen speicherintensiven scrypt-Schritt aus; das bremst das Raten, macht ein schwaches Token aber nicht sicher.
- Behalten Sie die Loopback-Bindung bei, solange der Sidecar nicht über ein Netzwerk erreichbar sein muss. Für eine entfernte Bindung nutzen Sie TLS (und tragen die CA im Bereich Matter unter Einstellungen ein). `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true` sendet das Token unverschlüsselt, und Matter läuft damit nicht.
- **Das abgeleitete Zertifikat ist nur so geheim wie das Token.** Wer das Token hat, kann denselben Schlüssel ableiten und sich gegenüber Attraccess **als Sidecar ausgeben**, und ihn außerdem aufrufen. Geben Sie das Token nur dem Sidecar und Attraccess. Wo das nicht reicht, verwenden Sie Zertifikatsdateien Ihrer eigenen CA (`MATTER_SIDECAR_TLS_CERT_FILE`, `…_KEY_FILE`, und `MATTER_SIDECAR_CA_FILE` oder, wenn die Verbindung nicht von der Installation vorgegeben ist, das CA-Feld für Attraccess); sie haben immer Vorrang.
- Anfragen mit Browser-`Origin`-Header werden mit HTTP 403 abgewiesen, ebenso ein `Host`, der weder Loopback noch in `MATTER_SIDECAR_ALLOWED_HOSTS` ist. Diese Prüfung läuft vor der Authentifizierung.
- Der Speicherverkehr enthält die Geheimnisse der Fabric. Der Sidecar entscheidet anhand seiner eigenen Konfiguration: Ist er an eine Nicht-Loopback-Adresse ohne eigenes TLS gebunden, lehnt er den Speicherkanal mit `insecure_transport` (HTTP 403) ab. Das Plugin verschlüsselt jeden Wert, bevor es ihn speichert.
- Fehlgeschlagene Authentifizierungen werden auf Warn-Ebene protokolliert (ratenbegrenzt) und enthalten nie das Token oder den Header-Wert. Setup-Codes, WLAN-Zugangsdaten, Thread-Datasets und Fabric-Geheimnisse erscheinen nie in Logs, Events oder Health-Ausgaben.
- Die [Inbetriebnahme über Bluetooth](plugins/matter/commissioning.md#inbetriebnahme-über-bluetooth) braucht keine Bluetooth-Hardware am Host des Sidecars. Der Browser des Administrators oder ein Attractap-Reader trägt die Bluetooth-Verbindung, und das Plugin reicht ihre Bytes über einen WebSocket je Versuch weiter (`/v1/commissioning/ble`). Sie sind durch die Matter-Kopplungssitzung (PASE) verschlüsselt.
- Zertifikate und Token-Dateien werden beim Start gelesen. Erneuern oder rotieren Sie sie mit einem Neustart.

## Prüfungen und erzeugte Dokumente

```bash
pnpm nx run-many -t lint,typecheck,test -p matter-contract,matter-sidecar
pnpm nx run matter-sidecar:test-integration   # echtes lokales HTTP und WebSocket, simulierte Matter-Funktionen
pnpm nx run matter-sidecar:test-built         # der gebaute Prozess
pnpm nx run matter-contract:export-contracts  # schreibt dist/contracts/matter/
pnpm nx run matter-contract:test-artifacts
pnpm nx run-many -t lint,typecheck,test,e2e,pack-test -p plugin-matter   # e2e startet das Plugin gegen den echten Sidecar, einschließlich SIGTERM/SIGKILL
pnpm nx run matter-sidecar:docker-build       # das Container-Image, als attraccess/matter-sidecar:local
pnpm nx run plugin-matter:smoke-image         # das Plugin gegen dieses Image: Neustart, Update, falsche Version, Beenden, Leerlauf
pnpm nx run @attraccess/source:check-matter-compose   # der Sidecar-Dienst in der Coolify-Datei und den Compose-Beispielen
```

Die automatisierten Tests simulieren Matter-Funktionen und -Geräte.

## Mit echter Hardware getestet

Ein Gerät wurde getestet: das **WAGO Home Relay 6A Wi-Fi (2757-1109)**, Firmware 3.0.0, mit einem aus dem Quellcode gebauten Attraccess 2.1.0-beta.0 (Commit 9fb8f363e), Matter-Plugin und Sidecar 0.5.4-alpha.0 und matter.js 0.18.0. Attraccess und der Sidecar liefen direkt auf einem Linux-Host, **nicht** als mitgelieferte Container. Die Ausgänge des Relais wurden nur anhand seines Klickens geprüft; die Kontakte wurden nicht gemessen, und an ihnen war nichts angeschlossen.

- **Funktioniert hat:** das Hinzufügen über Bluetooth mit eingetipptem Einrichtungscode und einem Attractap-Reader (Attestierung verifiziert), das Schalten aus Attraccess, das Anzeigen von Änderungen aus Apple Home, das Einschalten bei Nutzungsbeginn und Ausschalten bei Nutzungsende über einen Flow (anhand des vom Relais gemeldeten Zustands geprüft, nicht am Klicken) und die Rückkehr ohne erneutes Hinzufügen nach Stromausfällen und nach Neustarts von Attraccess und des Sidecars.
- **Nach einem Stromausfall** kam das Relais mit dem vorherigen Zustand der Ausgänge zurück: Ein Ausgang, der eingeschaltet war, schaltete sich wieder ein. **Eine daran angeschlossene Maschine kann also von selbst anlaufen, wenn der Strom zurückkommt**, auch wenn niemand da ist. Nach beiden Ausfällen mit eingeschaltetem Ausgang wurde nicht jedes Klicken der folgenden Befehle bestätigt; das Schalten nach einem solchen Ausfall ist daher nicht vollständig bestätigt.
- **Solange das Relais nicht erreichbar war**, ließ sich eine Sitzung weder starten noch beenden, weil der Flow auf **Flow abbrechen** stand (siehe [Ein Gerät steuern](plugins/matter/flow-node.md#ein-gerät-steuern)).
- **Nicht getestet:** das Scannen des QR-Codes, die beiden Eingänge des Relais, der Verlust des WLANs bei anliegender Spannung, das Modell 2757-1101, Thread und OTA-Updates.

Auf dem Tab **Teile** der Geräteseite zeigen die beiden Schalter des Relais **Von Attraccess getestet**. Das Relais ist **keine Sicherheitsfunktion**.
