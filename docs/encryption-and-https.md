# Encryption and HTTPS

This guide explains every layer of encryption in Vault Manager, and how to set up HTTPS for
**local development**, **AWS** and **your own physical server**.

> Every hostname, password and key below is a **placeholder or dummy value**. Replace `vault.example.com`
> with your real domain.

---

## Contents

1. [Encryption layers at a glance](#1-encryption-layers-at-a-glance)
2. [What each layer protects against, and what it doesn't](#2-what-each-layer-protects-against-and-what-it-doesnt)
3. [How in-browser encryption works](#3-how-in-browser-encryption-works)
4. [HTTPS for local development](#4-https-for-local-development)
5. [HTTPS settings reference](#5-https-settings-reference)
6. [Deploying on AWS](#6-deploying-on-aws)
7. [Deploying on your own physical server](#7-deploying-on-your-own-physical-server)
8. [Encrypting the database connection](#8-encrypting-the-database-connection)
9. [Managing the keys](#9-managing-the-keys)
10. [Consumer applications and HTTPS](#10-consumer-applications-and-https)
11. [Verification checklist](#11-verification-checklist)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. Encryption layers at a glance

| Layer | Protects | How |
|---|---|---|
| **HTTPS (TLS 1.2 / 1.3)** | *Everything* on the network: logins, secret values sent by the admin, client credentials, and secrets returned to consumer apps | TLS ends at the load balancer, at nginx, or in Spring Boot itself (`tls` profile). HSTS tells browsers never to use plain HTTP |
| **Require HTTPS** | Mistakes: a client or proxy accidentally using `http://` | With `VAULT_REQUIRE_HTTPS=true`, every request that didn't arrive over HTTPS gets `403 HTTPS_REQUIRED` |
| **In-browser encryption** | Admin passwords and secret values *inside* the HTTPS connection: after TLS ends, in proxies, load balancers, request logs and APM tools | RSA-OAEP-256 + AES-256-GCM envelope, bound to one target, with a single-use nonce (section 3) |
| **Encryption at rest** | Secret values in the database and in backups | AES-256-GCM with the master key (`VAULT_MASTER_KEY`), bound to application, environment and key |
| **BCrypt (cost 12)** | Admin password and client secrets | One-way hash. The original can't be recovered, only checked |
| **Database TLS** | Traffic between the vault and PostgreSQL | `sslmode=verify-full` (section 8) |

```
 Browser ──HTTPS──▶ ALB / nginx ──(HTTP or HTTPS)──▶ Vault backend ──TLS──▶ PostgreSQL
   │                    │                                │
   │ password / value   │ sees only the encrypted        │ decrypts with the transport key,
   │ encrypted in the   │ envelope, even where TLS       │ then encrypts with the master key
   │ browser            │ has ended                      │ before storing
```

---

## 2. What each layer protects against, and what it doesn't

| Threat | Protected? | By |
|---|---|---|
| Someone on the network (Wi-Fi, ISP, compromised router) reading traffic | ✅ | HTTPS |
| Someone on the network changing traffic, for example injecting JavaScript | ✅ | HTTPS + HSTS |
| A request accidentally sent over `http://` | ✅ | Require HTTPS (403) and HSTS |
| Load balancer, proxy or APM logging request bodies after TLS ends | ✅ for admin passwords and secret values | In-browser encryption |
| A captured admin request replayed later (for example, rolling a password back) | ✅ | Single-use nonce |
| An encrypted value redirected to another key, environment or app | ✅ | AES-GCM associated data (the target is bound in) |
| Stolen database dump or backup | ✅ | AES-256-GCM at rest; BCrypt hashes |
| Secrets in **responses** to consumer apps | ✅ in transit | HTTPS only. Responses aren't encrypted again at the application level |
| An attacker who controls the vault server, or has both the database and `VAULT_MASTER_KEY` | ❌ | Out of scope. Protect the host and keep the master key elsewhere (section 9) |
| Malicious JavaScript in the admin page (a compromised build or XSS) | ❌ | Keep the build pipeline and dependencies trusted |
| Brute force against login or client secrets | ⚠️ partly | BCrypt slows it down. Add rate limiting at the load balancer or WAF (sections 6 and 7) |

**HTTPS is required. In-browser encryption is extra defence on top of it, not a replacement.** Without
HTTPS, an attacker who can change traffic could serve a modified admin page that skips the encryption.

---

## 3. How in-browser encryption works

The admin UI never sends a password or secret value as readable text. This applies to:

| Request | Encrypted fields | Target bound in (associated data) |
|---|---|---|
| `POST /api/auth/login` | `password` | `vault-transport:v1\|login\|<username>` |
| `POST /api/auth/change-password` | `currentPassword`, `newPassword` | `vault-transport:v1\|change-password\|<username>` |
| `POST /api/admin/applications/{id}/envs/{env}/secrets` | `value` | `vault-transport:v1\|secret-create\|<id>\|<env>\|<key>` |
| `PUT /api/admin/applications/{id}/envs/{env}/secrets/{key}` | `value` | `vault-transport:v1\|secret-update\|<id>\|<env>\|<key>` |

### Protocol (scheme `RSA-OAEP-256+A256GCM`)

1. **Get a key and nonce.** `GET /api/auth/transport-key` is public and sent with `Cache-Control: no-store`:
   ```json
   {
     "keyId": "tk_VEdbVY8g_Qcby9ck",
     "algorithm": "RSA-OAEP-256+A256GCM",
     "publicKey": "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA…",
     "nonce": "q9V…Zw.1795957398.Hk2…8A",
     "nonceExpiresAt": "2026-11-29T13:03:18Z"
   }
   ```
   `publicKey` is an RSA-3072 public key (X.509 SubjectPublicKeyInfo, base64). `nonce` is single-use and
   valid for 5 minutes.
2. **Encrypt the fields.** The browser builds the JSON `{"value": "…", "nonce": "<nonce>"}` and encrypts it
   with a **fresh random AES-256 key** in AES-GCM mode: 12-byte random IV, 128-bit tag, and the target
   string from the table above as **associated data**.
3. **Wrap the AES key** with the RSA public key using **RSA-OAEP, SHA-256, MGF1-SHA-256**.
4. **Send the envelope** in place of the plain value. All fields are base64:
   ```json
   { "value": { "keyId": "tk_…", "encryptedKey": "…", "iv": "…", "ciphertext": "…" } }
   ```
5. **The server:**
   * finds the private key for `keyId` (`409 TRANSPORT_KEY_UNKNOWN` if it has expired; the UI fetches a new one and retries once);
   * unwraps the AES key and decrypts **using the target it works out itself**. If the payload was made for another target or was tampered with, decryption fails (`400 TRANSPORT_DECRYPT_FAILED`);
   * checks the nonce's HMAC signature and expiry, then **uses it up**. A second use gets `409 TRANSPORT_NONCE_REJECTED`;
   * encrypts the value with the master key and stores it, exactly as before.

A request that sends a plain string where an envelope is expected is rejected with `400 MALFORMED_REQUEST`.

The browser code is in `frontend/src/transportCrypto.js`; the server code is in
`backend/.../crypto/TransportCryptoService.java` and `TransportContext.java`. A Java version of the client
side, used by the tests, is in `backend/src/test/.../TransportTestClient.java`. Use it as a reference if
you write a CLI or automation that sets secrets.

### Keys and nonces with several instances

* **Transport key pairs** are stored in PostgreSQL (`transport_keys`). The private key is encrypted with
  the master key. Every instance behind a load balancer can therefore open a payload, whichever instance
  issued the key. A new key pair is generated every `VAULT_TRANSPORT_KEY_ROTATION_HOURS` (default 168,
  one week). Old keys keep working for one more hour and are then deleted.
* **Nonces** aren't stored when they're issued. Each is an HMAC-signed token (`random.expiry.hmac`), signed
  with a key derived from the master key. Only **used** nonces are stored, in `used_nonces`, until they
  expire, so calls to the public endpoint can't fill up the database.
* Every instance must use the **same `VAULT_MASTER_KEY`**.

### Browser requirement

Web Crypto is only available on **secure pages**: HTTPS, or `http://localhost`. If the admin UI is opened
over plain HTTP from any other address, the login page shows *"This page must be opened over HTTPS…"*
and nothing is sent.

---

## 4. HTTPS for local development

```bash
# 1. Create a self-signed certificate for localhost (written to certs/, which git ignores)
./scripts/generate-dev-cert.sh

# 2. Start PostgreSQL
docker compose up -d

# 3. Backend with HTTPS on https://localhost:8443
cd backend
SPRING_PROFILES_ACTIVE=tls ./mvnw spring-boot:run

# 4. Admin UI with HTTPS on https://localhost:5173, proxying to https://localhost:8443
cd frontend
npm run dev:https
```

Open **https://localhost:5173**. The browser warns about the self-signed certificate. Either accept it for
local development, or trust it:

| OS / tool | Trust `certs/dev-cert.pem` |
|---|---|
| Linux (Arch) | `sudo trust anchor certs/dev-cert.pem` |
| Linux (Debian/Ubuntu) | `sudo cp certs/dev-cert.pem /usr/local/share/ca-certificates/vault-dev.crt && sudo update-ca-certificates` |
| macOS | `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain certs/dev-cert.pem` |
| Windows | `certutil -addstore -f Root certs\dev-cert.pem` |
| curl | `curl --cacert certs/dev-cert.pem https://localhost:8443/actuator/health` |

Plain `http://localhost` still works in development, and the browser still encrypts values there, because
browsers treat `localhost` as secure. Never expose plain HTTP beyond localhost.

---

## 5. HTTPS settings reference

| Env var | Default | Purpose |
|---|---|---|
| `SPRING_PROFILES_ACTIVE=tls` | off | Spring Boot handles TLS itself: port 8443, TLS 1.3/1.2, HTTP/2, certificate hot reload |
| `VAULT_TLS_CERT` | `../certs/dev-cert.pem` | PEM certificate **chain** (server certificate first), with `tls` profile |
| `VAULT_TLS_KEY` | `../certs/dev-key.pem` | PEM private key, with `tls` profile |
| `VAULT_REQUIRE_HTTPS` | `false` (`true` with `tls`) | **Set to `true` in every real deployment.** Refuses non-HTTPS requests with 403. `/actuator/health` is exempt |
| `VAULT_FORWARD_HEADERS` | `native` | Trust `X-Forwarded-Proto` and `X-Forwarded-For` from a proxy. Tomcat only trusts private addresses (10/8, 172.16/12, 192.168/16, 100.64/10, 169.254/16, 127/8, IPv6 loopback/link-local/ULA) |
| `VAULT_BIND_ADDRESS` | `0.0.0.0` | Use `127.0.0.1` when nginx runs on the same machine |
| `VAULT_CORS_ORIGINS` | localhost dev origins | Only needed if the UI is on a different origin from the API |
| `VAULT_TRANSPORT_KEY_ROTATION_HOURS` | `168` | How often a new transport key pair is generated |
| `VAULT_TRANSPORT_NONCE_TTL_SECONDS` | `300` | How long a nonce stays valid |

**HSTS.** API responses sent over HTTPS include
`Strict-Transport-Security: max-age=31536000; includeSubDomains`. Add the same header for the UI in nginx
or CloudFront (sections 6 and 7).

> ⚠️ **Forwarded headers and spoofing.** A request counts as HTTPS if it comes from a trusted address with
> `X-Forwarded-Proto: https`. Make sure **only your proxy or load balancer can reach the backend port**:
> bind to `127.0.0.1` behind a local nginx, or on AWS allow the app port only from the ALB's security group.
> Otherwise any machine on the same private network could fake that header.

---

## 6. Deploying on AWS

### Recommended architecture

```
                 Route 53: vault.example.com
                            │
                  ┌─────────▼──────────┐   ACM certificate, TLS 1.3/1.2
   Internet ────▶ │ Application Load   │   :80  → redirect to :443
                  │ Balancer (public)  │   :443 → target group
                  │ + AWS WAF (opt.)   │   adds X-Forwarded-Proto: https
                  └─────────┬──────────┘
                            │ HTTP :80 (UI) / :8080 (API), private subnets only
                  ┌─────────▼──────────┐
                  │ EC2 / ECS tasks    │  nginx (UI) + vault backend
                  │ VAULT_REQUIRE_     │  VAULT_REQUIRE_HTTPS=true
                  │ HTTPS=true         │  secrets from Secrets Manager
                  └─────────┬──────────┘
                            │ TLS (sslmode=verify-full)
                  ┌─────────▼──────────┐
                  │ RDS PostgreSQL 17  │  rds.force_ssl=1, encrypted with KMS
                  └────────────────────┘
```

### Step 1: Certificate (ACM)

1. **ACM → Request certificate → Public**, domain `vault.example.com`, **DNS validation**.
2. If the domain is in Route 53, click **Create records in Route 53**. ACM renews the certificate
   automatically.

### Step 2: Network and security groups

| Security group | Inbound | Source |
|---|---|---|
| `vault-alb-sg` | 443, 80 | `0.0.0.0/0`, or better, your office or VPN ranges |
| `vault-app-sg` | 8080 (API), 80 (UI nginx) | **`vault-alb-sg` only** |
| `vault-db-sg` | 5432 | **`vault-app-sg` only** |

Put the app and the database in **private subnets**. Only the ALB goes in public subnets.

> Tomcat trusts `X-Forwarded-Proto` only from private addresses (10/8, 172.16/12, 192.168/16, 100.64/10).
> Standard VPC ranges are covered. If your VPC uses a non-private range, set
> `SERVER_TOMCAT_REMOTEIP_INTERNALPROXIES` to a regular expression matching your ALB subnets.

### Step 3: Database (RDS for PostgreSQL 17)

* Turn on **storage encryption** (KMS) and automated backups.
* Parameter group: `rds.force_ssl = 1` (the default on PostgreSQL 15 and later).
* Download the RDS CA bundle to the app host:
  `curl -o /opt/vault-manager/rds-ca.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
* `VAULT_DB_URL=jdbc:postgresql://<rds-endpoint>:5432/vault?sslmode=verify-full&sslrootcert=/opt/vault-manager/rds-ca.pem`

### Step 4: Application secrets (Secrets Manager or SSM Parameter Store)

Store these as **SecureString** or Secrets Manager secrets, encrypted with KMS. **Never bake them into the
image or AMI:**

| Secret | Generate with |
|---|---|
| `VAULT_MASTER_KEY` | `openssl rand -base64 32` |
| `VAULT_JWT_SECRET` | `openssl rand -base64 48` |
| `VAULT_DB_PASSWORD` | RDS-managed password, or `openssl rand -base64 24` |
| `VAULT_ADMIN_PASSWORD` | Your choice. Change it after the first login |

* **ECS:** reference them in the task definition's `secrets` section (`valueFrom` = secret ARN). The task
  execution role needs `secretsmanager:GetSecretValue` and `kms:Decrypt`.
* **EC2:** load them at boot into `/etc/vault-manager/vault.env` (mode `600`) with the AWS CLI and the
  instance role, then use the systemd unit from section 7.

Also set `VAULT_REQUIRE_HTTPS=true` and `VAULT_SEED_DEMO=false`.

### Step 5: Load balancer

1. **Target group** `vault-api`: HTTP, port 8080, health check path **`/actuator/health`**, success code 200.
   (This endpoint stays open over HTTP for exactly this purpose.)
2. **Target group** `vault-ui` (if nginx serves the UI on the same hosts): HTTP, port 80, health check `/`.
3. **Listener HTTPS :443:**
   * certificate: the ACM certificate;
   * security policy: **`ELBSecurityPolicy-TLS13-1-2-2021-06`** (TLS 1.3 and 1.2 only);
   * rule `/api/*` → `vault-api`; default → `vault-ui`.
4. **Listener HTTP :80:** a single action, **Redirect to HTTPS :443 (301)**. Browsers are redirected;
   API clients must always use `https://`.
5. **Attributes:** turn on *Drop invalid header fields*. Access logs to S3 are safe to turn on: they don't
   contain request bodies, and the bodies are encrypted anyway.
6. **(Recommended) AWS WAF**: add a **rate-based rule** on `/api/auth/login` and `/api/v1/*` (for example
   100 requests per 5 minutes per IP). The vault has no rate limiting of its own yet.

**End-to-end TLS (optional).** If your policy requires encryption *inside* the VPC as well, run the backend
with `SPRING_PROFILES_ACTIVE=tls` and a certificate from your private CA, and set the target group to
**HTTPS :8443**. The ALB doesn't check target certificates, so a self-signed one is acceptable.

### Step 6: UI

Build it with the public URL:

```bash
cd frontend
VITE_PUBLIC_VAULT_URL=https://vault.example.com npm run build     # outputs dist/
```

* **Same hosts as the API (simplest):** serve `dist/` with nginx on port 80 (the `server` block from
  section 7, without TLS) behind the `vault-ui` target group.
* **S3 + CloudFront:** upload `dist/` to a private S3 bucket using Origin Access Control. Add a second
  CloudFront origin pointing to the ALB (HTTPS only) for the path `/api/*`, with caching **disabled** and all
  headers forwarded, including `Authorization`. Add an HSTS response-headers policy. UI and API then share
  one origin, so no CORS setup is needed.

### Step 7: DNS

Route 53 **A/AAAA alias** `vault.example.com` → the ALB, or the CloudFront distribution.

---

## 7. Deploying on your own physical server

### Recommended layout: nginx in front, everything else on localhost

```
 Internet / LAN ──▶ :443 nginx (TLS, HSTS, serves UI)
                         ├── /       → /var/www/vault-manager (frontend dist)
                         └── /api/   → http://127.0.0.1:8080  (vault backend, VAULT_BIND_ADDRESS=127.0.0.1)
                                                │
                                      127.0.0.1:5434 PostgreSQL (docker compose, bound to localhost)
```

### Step 1: Install and prepare

```bash
# Java 21+, nginx, Docker (Debian/Ubuntu example)
sudo apt install openjdk-21-jre-headless nginx docker.io docker-compose-plugin
sudo useradd --system --home /opt/vault-manager --shell /usr/sbin/nologin vault
sudo mkdir -p /opt/vault-manager /etc/vault-manager /var/www/vault-manager

# Build on your workstation or CI, then copy:
#   backend/target/vault-manager-*.jar  → /opt/vault-manager/vault-manager.jar
#   frontend/dist/*                     → /var/www/vault-manager/
```

### Step 2: PostgreSQL on localhost only

In `docker-compose.yml` on the server, bind the port to localhost and use a strong password:

```yaml
    ports:
      - "127.0.0.1:5434:5432"
    environment:
      POSTGRES_PASSWORD: ${VAULT_DB_PASSWORD}   # from a root-only .env file, not the dummy value
```

### Step 3: Certificate

Choose **one**:

| Situation | Certificate |
|---|---|
| Server has a public DNS name and port 80 is reachable | **Let's Encrypt**: `sudo apt install certbot python3-certbot-nginx && sudo certbot --nginx -d vault.example.com`. The renewal timer is installed automatically |
| Internal only, no public DNS | **Internal CA** (your company PKI, or `step-ca`). Issue a certificate for `vault.internal.example.com` and **install the CA certificate on every client**: browsers and consumer apps (section 10) |
| Internal only, quick | Self-signed, like `scripts/generate-dev-cert.sh` but with your hostname. Every client must trust it explicitly. Not recommended beyond a lab |

### Step 4: Backend settings (`/etc/vault-manager/vault.env`, mode 600, owner root)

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

### Step 5: systemd service (`/etc/systemd/system/vault-manager.service`)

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

### Step 6: nginx (`/etc/nginx/sites-available/vault-manager`)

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

### Step 7: Firewall

```bash
sudo ufw default deny incoming
sudo ufw allow OpenSSH
sudo ufw allow 443/tcp
sudo ufw allow 80/tcp        # only needed for the HTTPS redirect and Let's Encrypt HTTP challenges
sudo ufw enable
```

Ports 8080 and 5434 are bound to `127.0.0.1`, so they can't be reached from outside even without
firewall rules.

### Alternative: no nginx, Spring Boot handles TLS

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

---

## 8. Encrypting the database connection

| Setup | Setting |
|---|---|
| Same machine, bound to `127.0.0.1` | TLS optional (traffic doesn't leave the host) |
| Separate database server | `?sslmode=verify-full&sslrootcert=/path/ca.pem`. Turn on `ssl = on` in `postgresql.conf` and use `hostssl` lines in `pg_hba.conf` |
| AWS RDS | `?sslmode=verify-full&sslrootcert=/opt/vault-manager/rds-ca.pem`, with `rds.force_ssl=1` |

Use `verify-full`, not `require`: `require` encrypts but doesn't check *who* you're talking to.

---

## 9. Managing the keys

| Key | Where it lives | Rotation |
|---|---|---|
| `VAULT_MASTER_KEY` (AES-256) | Secrets Manager or SSM on AWS; a root-only env file on your own server. **Never in the database or in git** | ⚠️ No automatic rotation yet. Changing it makes every stored secret **and** every transport key unreadable. Keep an offline backup |
| Transport key pairs (RSA-3072) | `transport_keys` table, private key encrypted with the master key | Automatic, every `VAULT_TRANSPORT_KEY_ROTATION_HOURS` |
| Nonce signing key | Derived from the master key at startup | Changes with the master key |
| `VAULT_JWT_SECRET` (HMAC) | Same place as the master key | Change it at any time; existing admin sessions end (log in again) |
| TLS private key | ACM (AWS, never leaves AWS), or `/etc/letsencrypt` / `/etc/vault-manager/tls` with mode 600 | ACM and certbot renew automatically; Spring Boot reloads it on change |
| Client secrets | BCrypt hashes in the database | Generate a new credential, deploy it, revoke the old one |

**Backups:** a database backup holds only ciphertext and hashes. Store the master-key backup **separately**
from the database backups. Anyone who has both can read every secret.

---

## 10. Consumer applications and HTTPS

* Set `VAULT_URL=https://vault.example.com`. **Never `http://`**: with `VAULT_REQUIRE_HTTPS=true` the vault
  answers `403 HTTPS_REQUIRED`, and the client secret has already crossed the network by then.
* Public certificates (ACM, Let's Encrypt) work out of the box in Java, Node.js and Python.
* With an **internal CA**, make the consumer trust it:

| Runtime | Trust an internal CA |
|---|---|
| Java | `keytool -importcert -alias vault-ca -file ca.pem -keystore truststore.p12 -storepass changeit -noprompt`, then `-Djavax.net.ssl.trustStore=truststore.p12 -Djavax.net.ssl.trustStorePassword=changeit`. Or install it into the OS or JDK `cacerts` |
| Node.js | `NODE_EXTRA_CA_CERTS=/path/ca.pem` |
| Python (`requests`) | `REQUESTS_CA_BUNDLE=/path/ca.pem`; for `urllib`, pass an `ssl.create_default_context(cafile=...)` context |
| curl / shell | `--cacert /path/ca.pem` |
| Docker images | Copy the CA into the image and run `update-ca-certificates` (Debian) or `update-ca-trust` (RHEL) |

**Never turn off certificate checks** (`-k`, `verify=False`, a trust-all `TrustManager`). That brings back
exactly the man-in-the-middle problem HTTPS solves.

The full consumer guide is in [consumer-integration.md](consumer-integration.md).

---

## 11. Verification checklist

Run these against your deployment, replacing the hostname:

```bash
H=https://vault.example.com

# Valid certificate, TLS 1.2+ only
curl -sS -o /dev/null -w "%{http_code} %{ssl_verify_result}\n" $H/actuator/health     # 200 0
curl -sS --tls-max 1.1 $H/actuator/health                                              # must fail

# HSTS and no-store on the API
curl -sSI $H/api/auth/transport-key | grep -iE "strict-transport-security|cache-control"

# Plain HTTP is redirected (via the LB or nginx) and never served
curl -sSI http://vault.example.com/ | head -1                                          # 301

# Backend refuses anything that didn't arrive over HTTPS (run on the app host, bypassing the proxy)
curl -s http://127.0.0.1:8080/api/auth/transport-key                                   # 403 HTTPS_REQUIRED

# The backend port is not reachable from outside
nc -zv vault.example.com 8080                                                          # must fail
```

In the browser: open DevTools → **Network**, update a secret, and look at the request body. `value` must be
an object with `keyId`, `encryptedKey`, `iv` and `ciphertext`, never your plain value.

External check: <https://www.ssllabs.com/ssltest/> should give **A** or better (public endpoints only).

---

## 12. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Login page: *"This page must be opened over HTTPS…"* | UI opened over `http://` on an address other than localhost | Use the `https://` URL, and fix any proxy that serves the UI over HTTP |
| `403 Invalid CORS request` on login or saves behind nginx | nginx doesn't pass the original host and port, so the backend treats the UI as another origin | Use `proxy_set_header Host $http_host;` and `X-Forwarded-Port $server_port;` (section 7, step 6) |
| Every API call returns `403 HTTPS_REQUIRED` behind a load balancer | The proxy doesn't send `X-Forwarded-Proto`, or its address isn't trusted | nginx: `proxy_set_header X-Forwarded-Proto $scheme;`. AWS: check the VPC address range (section 6, step 2) |
| Load balancer marks targets unhealthy | Health check not on `/actuator/health`, or wrong port or protocol | `/actuator/health` on 8080 over HTTP (or 8443 over HTTPS with the `tls` profile) |
| `409 TRANSPORT_KEY_UNKNOWN` or `TRANSPORT_NONCE_REJECTED` keeps happening | Instances use different `VAULT_MASTER_KEY` values, or clocks differ by more than the nonce lifetime | Same master key everywhere; run NTP or chrony |
| `400 TRANSPORT_DECRYPT_FAILED` from your own script | Target string or OAEP settings don't match | Use the exact target format (section 3) and RSA-OAEP with **SHA-256 for both the hash and MGF1** |
| `PKIX path building failed` in a Java consumer | Vault certificate signed by a CA the JVM doesn't trust | Import the CA (section 10). Don't turn off verification |
| Backend fails at startup with the `tls` profile | Wrong certificate or key path, or unreadable file | Check `VAULT_TLS_CERT` and `VAULT_TLS_KEY` and the file permissions for the service user |
