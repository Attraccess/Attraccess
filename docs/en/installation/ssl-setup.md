# SSL Setup

<!-- llms-description: How to give Attraccess an HTTPS address with Nginx Proxy Manager, nginx or Traefik, how to use your own certificate, and a self-signed one for tests. -->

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

### nginx

If a plain nginx already runs on your server, first get the certificate with [certbot](https://certbot.eff.org/) and its nginx plugin. certbot also renews it and reloads nginx each time:

```bash
sudo certbot certonly --nginx -d attraccess.your-domain.com --deploy-hook "systemctl reload nginx"
```

Then create this file and replace the domain.

```nginx
# /etc/nginx/conf.d/attraccess.conf
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name attraccess.your-domain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name attraccess.your-domain.com;

    ssl_certificate     /etc/letsencrypt/live/attraccess.your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/attraccess.your-domain.com/privkey.pem;

    client_max_body_size 0;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

1. Check it with `sudo nginx -t` and load it with `sudo systemctl reload nginx`.
2. Attraccess must be reachable at port `3000` on the same server. If nginx itself runs in Docker, write `http://attraccess:3000` instead of `http://127.0.0.1:3000`. It must then be in the same Docker network as Attraccess, and the folder `/etc/letsencrypt` must be mounted into its container.
3. Open your domain. The browser shows a lock.

> [!IMPORTANT]
> The lines with `Upgrade` and `Connection` forward WebSockets. Without them the website works, but live updates and [Attractap readers don't](attractap/connection-help.md#proxy-websocket). `fullchain.pem` matters as well: readers refuse an incomplete certificate.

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

Check that **Settings → General → Application URL** starts with `https://`. Links in emails and your license use this address. The setup wizard fills it in when you open Attraccess there.

Then set the [trusted proxies](settings/security.md#reverse-proxies-and-the-real-client-ip) under **Settings → Security**.

## Option 2: Self-Signed Certificates

Only for tests. Attraccess creates a certificate for itself, and every browser warns about it. Attractap readers do not accept it.

1. Set the **Application URL** in Attraccess first; the certificate is made for its domain and for `localhost`. Before the first-time setup, the certificate is for `localhost` only: restart Attraccess after the setup.
2. Set `SSL_GENERATE_SELF_SIGNED_CERTIFICATES=true` in `.env` and run `docker compose up -d`.
3. Open Attraccess with `https://` and accept the warning.

The certificate stays the same after a restart. Attraccess makes a new one at a start when the address has changed or when 30 days or less are left.

**To switch it off:**

1. Set the **Application URL** to its `http://` address and sign out. Otherwise you cannot sign in afterwards. Behind a proxy with HTTPS, keep the `https://` address and let the proxy forward to `http` after step 2.
2. Remove the line or set it to `false`, and run `docker compose up -d`.
3. Anyone who still cannot sign in deletes the cookies of this address in the browser.

## Option 3: Your Own Certificate

**With a reverse proxy:** give your certificate to the proxy, for example in Nginx Proxy Manager under **SSL Certificates** → **Custom**. Do not set the variables below: with them, Attraccess answers only `https`, and the proxy no longer reaches it.

**Without a proxy:** Attraccess uses the certificate itself.

1. Put two files into a folder `ssl` next to your `docker-compose.yml`:
   - `fullchain.pem`: the certificate of your server first, then the intermediate ones
   - `privkey.pem`: the key, without a password
2. Make them readable for user `10001`. Attraccess runs as this user in the Docker image.

   ```bash
   sudo chown 10001 ssl/fullchain.pem ssl/privkey.pem
   sudo chmod 400 ssl/privkey.pem
   ```

3. Add these lines to the service `attraccess`:

   ```yaml
   services:
     attraccess:
       volumes:
         - ./ssl:/certs:ro
       environment:
         SSL_CERT_FILE: /certs/fullchain.pem
         SSL_KEY_FILE: /certs/privkey.pem
   ```

4. Run `docker compose up -d` and open Attraccess with `https://` and the same port as before, for example `https://attraccess.your-domain.com:3000`. The port now answers only `https`.
5. Set **Settings → General → Application URL** to this address.
6. Switch your Attractap readers to SSL; until then they are offline. On a [Touch reader](attractap/setup.md#on-a-touch-reader): **Settings** → **API** → **Use SSL** → **Save**. All others: connect them over USB and click **Apply current server**. Readers accept only certificates from a public authority such as Let's Encrypt.

**After every renewal**, copy the new files into the folder `ssl`, repeat step 2 and run `docker compose restart attraccess`. Attraccess reads the files only at the start. Copy the files themselves: a link, for example to `/etc/letsencrypt/live/`, does not work inside the container.

If Attraccess does not start, `docker compose logs attraccess` names the variable and the problem. Look for the last line that contains `Error:`.

## See Also

- [Installation with Docker Compose](installation/docker-compose.md)
- [Security](settings/security.md)
- [Environment variables](installation/environment-variables.md)
