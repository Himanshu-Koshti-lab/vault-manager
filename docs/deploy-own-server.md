# Deploying on your own server

A production setup on one Linux server: nginx terminates TLS and serves the UI, and the vault and PostgreSQL listen
on localhost only. The settings are explained in [configuration.md](configuration.md).

> Every hostname, password and key below is a **placeholder**. Replace `vault.example.com` with your domain.

## Layout

```
 Internet / LAN ──▶ :443 nginx (TLS, HSTS, serves UI)
                         ├── /       → /var/www/vault-manager (frontend dist)
                         └── /api/   → http://127.0.0.1:8080  (vault backend, VAULT_BIND_ADDRESS=127.0.0.1)
                                                │
                                      127.0.0.1:5434 PostgreSQL (docker compose, bound to localhost)
```

## Step 1: Install and prepare

```bash
# Java 21+, nginx, Docker (Debian/Ubuntu example)
sudo apt install openjdk-21-jre-headless nginx docker.io docker-compose-plugin
sudo useradd --system --home /opt/vault-manager --shell /usr/sbin/nologin vault
sudo mkdir -p /opt/vault-manager /etc/vault-manager /var/www/vault-manager

# Build on your workstation or CI, then copy:
#   backend/target/vault-manager-*.jar  → /opt/vault-manager/vault-manager.jar
#   frontend/dist/*                     → /var/www/vault-manager/
```

## Step 2: PostgreSQL on localhost only

In `docker-compose.yml` on the server, bind the port to localhost and use a strong password:

```yaml
    ports:
      - "127.0.0.1:5434:5432"
    environment:
      POSTGRES_PASSWORD: ${VAULT_DB_PASSWORD}   # from a root-only .env file, not the dummy value
```

## Step 3: Certificate

Choose **one**:

| Situation | Certificate |
|---|---|
| Server has a public DNS name and port 80 is reachable | **Let's Encrypt**: `sudo apt install certbot python3-certbot-nginx && sudo certbot --nginx -d vault.example.com`. The renewal timer is installed automatically |
| Internal only, no public DNS | **Internal CA** (your company PKI, or `step-ca`). Issue a certificate for `vault.internal.example.com` and **install the CA certificate on every client**: browsers and consumer apps ([trusting an internal CA](encryption-and-https.md#consumer-applications-and-https)) |
| Internal only, quick | Self-signed, like `scripts/generate-dev-cert.sh` but with your hostname. Every client must trust it explicitly. Not recommended beyond a lab |

## Step 4: Backend settings (`/etc/vault-manager/vault.env`, mode 600, owner root)

```bash
VAULT_BIND_ADDRESS=127.0.0.1
VAULT_REQUIRE_HTTPS=true
VAULT_FORWARD_HEADERS=native
VAULT_SEED_DEMO=false
VAULT_MASTER_KEY=<openssl rand -base64 32>
VAULT_JWT_SECRET=<openssl rand -base64 48>
VAULT_ADMIN_PASSWORD=<strong password, change after first login>
VAULT_DB_URL=jdbc:postgresql://127.0.0.1:5434/vault
VAULT_DB_USER=vault
VAULT_DB_PASSWORD=<same as in compose .env>
```

## Step 5: systemd service (`/etc/systemd/system/vault-manager.service`)

```ini
[Unit]
Description=Vault Manager
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=vault
Group=vault
EnvironmentFile=/etc/vault-manager/vault.env
ExecStart=/usr/bin/java -Xms256m -Xmx512m -jar /opt/vault-manager/vault-manager.jar
Restart=on-failure
# Hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadOnlyPaths=/opt/vault-manager
CapabilityBoundingSet=
LockPersonality=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now vault-manager
journalctl -u vault-manager -f
```

## Step 6: nginx (`/etc/nginx/sites-available/vault-manager`)

```nginx
server {
    listen 80;
    server_name vault.example.com;
    return 301 https://$host$request_uri;          # browsers only; API clients must use https://
}

server {
    listen 443 ssl;
    http2 on;
    server_name vault.example.com;

    ssl_certificate     /etc/letsencrypt/live/vault.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/vault.example.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_tickets off;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy no-referrer always;

    client_max_body_size 64k;

    root /var/www/vault-manager;
    location / {
        try_files $uri /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8080;
        # Keep the browser's host:port and scheme so the backend sees the same origin as the browser
        # (needed for same-origin checks when nginx listens on a port other than 443).
        proxy_set_header Host              $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Port  $server_port;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    }

    # Optional: per-IP rate limit for login and the consumer API
    # (define in http{}: limit_req_zone $binary_remote_addr zone=vault:10m rate=10r/s;)
    # location ~ ^/api/(auth/login|v1/) { limit_req zone=vault burst=20; proxy_pass http://127.0.0.1:8080; ... }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/vault-manager /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Don't turn on nginx request-body logging. Admin bodies are encrypted, but consumer API responses are not.

## Step 7: Firewall

```bash
sudo ufw default deny incoming
sudo ufw allow OpenSSH
sudo ufw allow 443/tcp
sudo ufw allow 80/tcp        # only needed for the HTTPS redirect and Let's Encrypt HTTP challenges
sudo ufw enable
```

Ports 8080 and 5434 are bound to `127.0.0.1`, so they can't be reached from outside even without
firewall rules.

## Alternative: no nginx, Spring Boot handles TLS

For a small internal setup you can skip nginx:

```bash
SPRING_PROFILES_ACTIVE=tls
PORT=443                                   # or keep 8443
VAULT_TLS_CERT=/etc/vault-manager/tls/fullchain.pem
VAULT_TLS_KEY=/etc/vault-manager/tls/privkey.pem
```

* The certificate is **reloaded automatically** when the files change (`reload-on-update`), so a certbot
  deploy hook only needs to copy the renewed files into place.
* Binding to port 443 as a non-root user needs `AmbientCapabilities=CAP_NET_BIND_SERVICE` in the systemd
  unit. Alternatively, keep 8443 and forward 443 to it in the firewall.
* You then need to serve the UI some other way, and set `VAULT_CORS_ORIGINS` if it's on a different origin.

When it's running, go through the [production checklist and verification](production.md).
