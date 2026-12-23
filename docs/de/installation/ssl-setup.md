# SSL einrichten

<!-- llms-description: Wie Sie Attraccess mit dem Nginx Proxy Manager oder Traefik eine HTTPS-Adresse geben, Ihr eigenes Zertifikat nutzen und für Tests ein selbst-signiertes. -->

HTTPS verschlüsselt die Verbindung zwischen Browser und Attraccess. Nutzen Sie es für alles außer einem ersten Versuch: [SSO](user-management/sso-oidc.md), Passkeys und die App auf dem Handy funktionieren nicht ohne.

Das erledigt ein **Reverse Proxy** vor Attraccess. Er holt sich ein kostenloses Zertifikat von Let's Encrypt und erneuert es selbst.

```mermaid
flowchart LR
  accTitle: HTTPS mit einem Reverse Proxy
  B[Browser] -->|HTTPS| P[Reverse Proxy]
  P -->|im Server| A[Attraccess, Port 3000]
  L[Let's Encrypt] -.->|Zertifikat| P
```

Sie brauchen eine Domain, die auf Ihren Server zeigt, und die Ports 80 und 443 müssen aus dem Internet erreichbar sein.

> [!WARNING]
> Stellen Sie bei jedem Reverse Proxy unter **Einstellungen → Sicherheit** die **Vertrauenswürdigen Proxys** ein, meist auf `1`. Sonst scheinen alle Besucher [dieselbe Adresse](settings/security.md#reverse-proxies-und-die-echte-client-ip) zu haben.

## Option 1: Reverse Proxy (empfohlen)

### Nginx Proxy Manager

Sie richten ihn im Browser ein. Die [zweite Datei unserer Docker-Compose-Anleitung](installation/docker-compose.md#mit-reverse-proxy-empfohlen) enthält ihn schon.

1. Öffnen Sie `http://ihr-server:81` und legen Sie das Administratorkonto an. Bei älteren Versionen melden Sie sich stattdessen mit `admin@example.com` und `changeme` an; ändern Sie beides sofort.
2. Gehen Sie zu **Hosts → Proxy Hosts** und legen Sie einen Proxy-Host an:

   | Feld                      | Wert                                              |
   | ------------------------- | ------------------------------------------------- |
   | **Domain Names**          | Ihre Domain, z. B. `attraccess.ihre-domain.de`    |
   | **Forward Hostname / IP** | `attraccess`                                      |
   | **Forward Port**          | `3000`                                            |
   | **Websockets Support**    | An. Reader und Live-Aktualisierungen brauchen es. |

3. Fordern Sie auf dem Reiter **SSL** ein neues Zertifikat an und schalten Sie **Force SSL** ein.
4. Öffnen Sie Ihre Domain. Der Browser zeigt ein Schloss.

> [!WARNING]
> Port 81 ist die Verwaltung des Proxys. Sperren Sie ihn in der Firewall für das Internet.

### Traefik

Läuft Traefik schon auf Ihrem Server, ergänzen Sie diese Zeilen beim Dienst `attraccess` in Ihrer [`docker-compose.yml`](installation/docker-compose.md) und entfernen Sie dort `ports:`. `letsencrypt` ist der Name des Certificate Resolvers in Ihren Traefik-Einstellungen.

```yaml
services:
  attraccess:
    labels:
      - 'traefik.enable=true'
      - 'traefik.http.routers.attraccess.rule=Host(`attraccess.ihre-domain.de`)'
      - 'traefik.http.routers.attraccess.tls.certresolver=letsencrypt'
      - 'traefik.http.services.attraccess.loadbalancer.server.port=3000'
    expose:
      - '3000'
```

Traefik muss im selben Docker-Netzwerk sein wie Attraccess.

### Danach

Prüfen Sie, dass die **Anwendungs-URL** unter **Einstellungen → Allgemein** mit `https://` beginnt. Links in E-Mails und [Lizenzen](settings/overview.md#lizenzschlüssel) nutzen diese Adresse. Der Einrichtungsassistent trägt sie ein, wenn Sie Attraccess dort öffnen.

Stellen Sie dann unter **Einstellungen → Sicherheit** die [vertrauenswürdigen Proxys](settings/security.md#reverse-proxies-und-die-echte-client-ip) ein.

## Option 2: Selbst-signierte Zertifikate

Nur für Tests. Attraccess erstellt sich selbst ein Zertifikat, und jeder Browser warnt davor. Attractap-Reader akzeptieren es nicht.

1. Setzen Sie zuerst die **Anwendungs-URL** in Attraccess; das Zertifikat wird für ihre Domain und für `localhost` erstellt. Vor der Ersteinrichtung gilt es nur für `localhost`: Starten Sie Attraccess nach der Einrichtung neu.
2. Setzen Sie `SSL_GENERATE_SELF_SIGNED_CERTIFICATES=true` in `.env` und führen Sie `docker compose up -d` aus.
3. Öffnen Sie Attraccess mit `https://` und bestätigen Sie die Warnung.

Das Zertifikat bleibt nach einem Neustart dasselbe. Attraccess erstellt beim Start ein neues, wenn sich die Adresse geändert hat oder 30 Tage oder weniger übrig sind.

**So schalten Sie es ab:**

1. Stellen Sie die **Anwendungs-URL** auf ihre `http://`-Adresse und melden Sie sich ab. Sonst können Sie sich danach nicht anmelden. Hinter einem Proxy mit HTTPS behalten Sie die `https://`-Adresse und lassen den Proxy nach Schritt 2 an `http` weiterleiten.
2. Entfernen Sie die Zeile oder setzen Sie sie auf `false`, und führen Sie `docker compose up -d` aus.
3. Wer sich dann noch nicht anmelden kann, löscht im Browser die Cookies dieser Adresse.

## Option 3: Ihr eigenes Zertifikat

**Mit einem Reverse Proxy:** Geben Sie Ihr Zertifikat dem Proxy, zum Beispiel im Nginx Proxy Manager unter **SSL Certificates** → **Custom**. Setzen Sie die Variablen unten nicht: Mit ihnen antwortet Attraccess nur noch mit `https`, und der Proxy erreicht es nicht mehr.

**Ohne Proxy:** Attraccess nutzt das Zertifikat selbst.

1. Legen Sie zwei Dateien in einen Ordner `ssl` neben Ihrer `docker-compose.yml`:
   - `fullchain.pem`: zuerst das Zertifikat Ihres Servers, danach die Zwischenzertifikate
   - `privkey.pem`: der Schlüssel, ohne Passwort
2. Machen Sie sie für den Benutzer `10001` lesbar. Unter ihm läuft Attraccess im Docker-Image.

   ```bash
   sudo chown 10001 ssl/fullchain.pem ssl/privkey.pem
   sudo chmod 400 ssl/privkey.pem
   ```

3. Ergänzen Sie diese Zeilen beim Dienst `attraccess`:

   ```yaml
   services:
     attraccess:
       volumes:
         - ./ssl:/certs:ro
       environment:
         SSL_CERT_FILE: /certs/fullchain.pem
         SSL_KEY_FILE: /certs/privkey.pem
   ```

4. Führen Sie `docker compose up -d` aus und öffnen Sie Attraccess mit `https://` und demselben Port wie bisher, zum Beispiel `https://attraccess.ihre-domain.de:3000`. Der Port antwortet jetzt nur noch mit `https`.
5. Stellen Sie **Einstellungen → Allgemein → Anwendungs-URL** auf diese Adresse.
6. Stellen Sie Ihre Attractap-Reader auf SSL um; bis dahin sind sie offline. An einem [Touch-Reader](attractap/setup.md#an-einem-touch-reader): **Einstellungen** → **API** → **SSL verwenden** → **Speichern**. Alle anderen: Verbinden Sie sie per USB und klicken Sie auf **Aktuellen Server anwenden**. Reader akzeptieren nur Zertifikate einer öffentlichen Stelle wie Let's Encrypt.

**Nach jeder Erneuerung** kopieren Sie die neuen Dateien in den Ordner `ssl`, wiederholen Schritt 2 und führen `docker compose restart attraccess` aus. Attraccess liest die Dateien nur beim Start. Kopieren Sie die Dateien selbst: Ein Link, zum Beispiel auf `/etc/letsencrypt/live/`, funktioniert im Container nicht.

Startet Attraccess nicht, nennt `docker compose logs attraccess` die Variable und das Problem. Suchen Sie die letzte Zeile, die `Error:` enthält.

## Siehe auch

- [Installation mit Docker Compose](installation/docker-compose.md)
- [Sicherheit](settings/security.md)
- [Umgebungsvariablen](installation/environment-variables.md)
