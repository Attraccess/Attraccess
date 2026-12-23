# SSL Setup

<!-- llms-description: How to serve Attraccess over HTTPS using a reverse proxy, self-signed or custom certificates, and what SSO requires. -->

HTTPS is strongly recommended for running Attraccess in production, especially if you want to use SSO (Single Sign-On).

## Option 1: Reverse Proxy (Recommended)

The easiest method is a reverse proxy that automatically obtains SSL certificates via Let's Encrypt.

### Nginx Proxy Manager

Nginx Proxy Manager provides a graphical interface for managing proxy hosts and SSL certificates.

Add the proxy to your `docker-compose.yml` (the `attraccess` and `postgres` services are the ones from [Docker Compose Installation](installation/docker-compose.md)):

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:latest
    expose:
      - '3000'
    volumes:
      - attraccess-storage:/app/storage
    env_file:
      - .env
    environment:
      DATABASE_URL: postgres://attraccess:${POSTGRES_PASSWORD}@postgres:5432/attraccess
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  postgres:
    image: postgres:18.7-alpine
    environment:
      POSTGRES_USER: attraccess
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: attraccess
    volumes:
      - postgres-data:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U attraccess -d attraccess']
      interval: 10s
      timeout: 5s
      retries: 5
    restart: unless-stopped

  proxy:
    image: jc21/nginx-proxy-manager:latest
    ports:
      - '80:80'
      - '443:443'
      - '81:81'
    volumes:
      - proxy-data:/data
      - proxy-letsencrypt:/etc/letsencrypt
    restart: unless-stopped

volumes:
  attraccess-storage:
  postgres-data:
  proxy-data:
  proxy-letsencrypt:
```

**Configuration:**

1. Open `http://your-server:81` in your browser
2. Create the administrator of Nginx Proxy Manager. It asks for a name, an email address and a password of your own on the first visit
3. Create a **Proxy Host**:
   - **Domain:** Your domain (e.g. `attraccess.your-domain.com`)
   - **Forward Hostname:** `attraccess`
   - **Forward Port:** `3000`
   - **Websockets Support:** Enable
4. In the **SSL** tab:
   - Request a Let's Encrypt certificate
   - Enable **Force SSL**

### Traefik

If you prefer Traefik, add labels to the Attraccess container:

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:latest
    labels:
      - 'traefik.enable=true'
      - 'traefik.http.routers.attraccess.rule=Host(`attraccess.your-domain.com`)'
      - 'traefik.http.routers.attraccess.tls.certresolver=letsencrypt'
      - 'traefik.http.services.attraccess.loadbalancer.server.port=3000'
    expose:
      - '3000'
    volumes:
      - attraccess-storage:/app/storage
    env_file:
      - .env
    restart: unless-stopped
```

### After setting up the proxy

- Set the **Application URL** under **Settings → General** to the `https` address (the setup wizard fills it in when you open Attraccess there).
- Set the **trusted proxies** under **Settings → Security**, usually to `1`. See [Reverse proxies and the real client IP](settings/security.md#reverse-proxies-and-the-real-client-ip).

## Option 2: Self-Signed Certificates

Attraccess can automatically generate self-signed certificates. This is only suitable for test environments.

Set in your `.env`:

```bash
SSL_GENERATE_SELF_SIGNED_CERTIFICATES=true
```

Certificates are generated automatically at startup and stored in the storage directory. They are issued for the host name of the **Application URL** in Settings, and for `localhost`. Before the first-time setup there is no address yet, so the first certificate is for `localhost` only: restart Attraccess after the setup to get one for your address.

> [!WARNING]
> Browsers will show a warning for self-signed certificates. Do not use this option in production environments.

## Option 3: Custom Certificates

If you have your own SSL certificates, you can use them directly:

```bash
SSL_KEY_FILE=/app/storage/ssl/privkey.pem
SSL_CERT_FILE=/app/storage/ssl/fullchain.pem
```

Mount the certificate files into the container:

```yaml
services:
  attraccess:
    volumes:
      - attraccess-storage:/app/storage
      - ./ssl/privkey.pem:/app/storage/ssl/privkey.pem:ro
      - ./ssl/fullchain.pem:/app/storage/ssl/fullchain.pem:ro
```

## Important for SSO

If you use [OIDC](user-management/sso-oidc.md) or [SAML](user-management/sso-saml.md), your Attraccess URL **must** use HTTPS. SSO providers redirect users back to your URL after login – without HTTPS, session cookies will not work correctly.

## See Also

- [Docker Compose Installation](installation/docker-compose.md)
- [Environment Variables](installation/environment-variables.md)
- [Security](settings/security.md)
