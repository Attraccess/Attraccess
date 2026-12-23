# SSL einrichten

<!-- llms-description: Wie Sie Attraccess mit dem Nginx Proxy Manager oder Traefik eine HTTPS-Adresse geben und für Tests ein selbst-signiertes Zertifikat nutzen. -->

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

Nur für Tests. Attraccess erstellt sich selbst ein Zertifikat, und jeder Browser warnt davor.

1. Setzen Sie zuerst die **Anwendungs-URL** in Attraccess; das Zertifikat wird für ihre Domain und für `localhost` erstellt. Vor der Ersteinrichtung gilt es nur für `localhost`: Starten Sie Attraccess nach der Einrichtung neu.
2. Setzen Sie `SSL_GENERATE_SELF_SIGNED_CERTIFICATES=true` in `.env` und starten Sie Attraccess neu.
3. Öffnen Sie Attraccess mit `https://` und bestätigen Sie die Warnung.

Zum Abschalten entfernen Sie die Zeile. Der Wert `false` schaltet es nicht ab.

## Ihr eigenes Zertifikat

Attraccess kann selbst keine Zertifikatsdatei laden. Geben Sie Ihr Zertifikat dem Reverse Proxy, zum Beispiel im Nginx Proxy Manager unter **SSL Certificates** → **Custom**.

## Siehe auch

- [Installation mit Docker Compose](installation/docker-compose.md)
- [Sicherheit](settings/security.md)
- [Umgebungsvariablen](installation/environment-variables.md)
