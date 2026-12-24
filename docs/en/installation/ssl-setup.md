# SSL Setup

<!-- llms-description: How to give Attraccess an HTTPS address with Nginx Proxy Manager or Traefik, and how to use a self-signed certificate for tests. -->

HTTPS encrypts the connection between the browser and Attraccess. Use it for everything except a first try: [single sign-on](user-management/sso-oidc.md), passkeys and the app on phones don't work without it.

A **reverse proxy** in front of Attraccess does this for you. It gets a free certificate from Let's Encrypt and renews it by itself.

```mermaid
flowchart LR
  accTitle: HTTPS with a reverse proxy
  B[Browser] -->|HTTPS| P[Reverse proxy]
  P -->|inside the server| A[Attraccess, port 3000]
  L[Let's Encrypt] -.->|certificate| P
```

You need a domain that points to your server, and the ports 80 and 443 must be reachable from the internet.

> [!WARNING]
> With every reverse proxy, set the **Trusted proxies** under **Settings → Security**, usually to `1`. Without it, all visitors seem to have [the same address](settings/security.md#reverse-proxies-and-the-real-client-ip).

## Option 1: Reverse Proxy (Recommended)

### Nginx Proxy Manager

You set it up in the browser. The [second file of our Docker Compose guide](installation/docker-compose.md#with-reverse-proxy-recommended) already contains it.

1. Open `http://your-server:81` and create the administrator account. Older versions ask you to sign in with `admin@example.com` and `changeme` instead; change both right away.
2. Go to **Hosts → Proxy Hosts** and add a proxy host:

   | Field                     | Value                                          |
   | ------------------------- | ---------------------------------------------- |
   | **Domain Names**          | Your domain, e.g. `attraccess.your-domain.com` |
   | **Forward Hostname / IP** | `attraccess`                                   |
   | **Forward Port**          | `3000`                                         |
   | **Websockets Support**    | On. Readers and live updates need it.          |

3. On the tab **SSL**, request a new certificate and switch on **Force SSL**.
4. Open your domain. The browser shows a lock.

> [!WARNING]
> Port 81 is the administration of the proxy. Block it in the firewall for the internet.

### Traefik

If Traefik already runs on your server, add these lines to the service `attraccess` in your [`docker-compose.yml`](installation/docker-compose.md) and remove its `ports:`. `letsencrypt` is the name of the certificate resolver in your Traefik settings.

```yaml
services:
  attraccess:
    labels:
      - 'traefik.enable=true'
      - 'traefik.http.routers.attraccess.rule=Host(`attraccess.your-domain.com`)'
      - 'traefik.http.routers.attraccess.tls.certresolver=letsencrypt'
      - 'traefik.http.services.attraccess.loadbalancer.server.port=3000'
    expose:
      - '3000'
```

Traefik must be in the same Docker network as Attraccess.

### After that

Check that **Settings → General → Application URL** starts with `https://`. Links in emails and [licenses](settings/overview.md#license-keys) use this address. The setup wizard fills it in when you open Attraccess there.

Then set the [trusted proxies](settings/security.md#reverse-proxies-and-the-real-client-ip) under **Settings → Security**.

## Option 2: Self-Signed Certificates

Only for tests. Attraccess creates a certificate for itself, and every browser warns about it.

1. Set the **Application URL** in Attraccess first; the certificate is made for its domain and for `localhost`. Before the first-time setup, the certificate is for `localhost` only: restart Attraccess after the setup.
2. Set `SSL_GENERATE_SELF_SIGNED_CERTIFICATES=true` in `.env` and restart Attraccess.
3. Open Attraccess with `https://` and accept the warning.

To switch it off, remove the line. The value `false` does not switch it off.

## Your own certificate

Attraccess cannot load a certificate file itself. Give your certificate to the reverse proxy, for example in Nginx Proxy Manager under **SSL Certificates** → **Custom**.

## See Also

- [Installation with Docker Compose](installation/docker-compose.md)
- [Security](settings/security.md)
- [Environment variables](installation/environment-variables.md)
