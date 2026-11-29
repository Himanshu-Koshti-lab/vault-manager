# 🔐 Vault Manager

A small secrets vault: it stores **key/value secrets per application and environment** (`dev`, `qa`, `prod`).

- **Admin UI (React).** An admin logs in, creates applications, and **adds, updates or deletes** secrets.
  The UI **can't show a stored secret value**. Values can be written but never read back.
- **Consumer API (Spring Boot).** Backend applications use a **host URL + client id + client secret** to
  get the secrets they need at startup.
- **Security.** The admin password and client secrets are stored as **BCrypt** hashes. Secret values are
  stored **AES-256-GCM encrypted**. Every change and every read goes into an audit log.

> ⚠️ Every password, key, URL and credential in this repository is a **dummy value** for local development.
> Replace all of them before any real use (see [Configuration](#configuration)).

---

## Contents

1. [Architecture](#architecture)
2. [Why BCrypt *and* AES?](#why-bcrypt-and-aes)
3. [Quick start](#quick-start)
4. [Using the admin UI](#using-the-admin-ui)
5. [Using the vault from another application](#using-the-vault-from-another-application)
6. [API reference](#api-reference)
7. [Configuration](#configuration)
8. [Production checklist](#production-checklist)
9. [Known limitations and roadmap](#known-limitations-and-roadmap)
10. [Project layout](#project-layout)

---

## Architecture

```
 ┌──────────────────────┐   JWT (admin)    ┌──────────────────────────────┐
 │  React admin UI      │ ───────────────▶ │  Spring Boot  (port 8080)    │
 │  (Vite, port 5173)   │  /api/auth/**    │                              │
 │  write-only secrets  │  /api/admin/**   │  • Admin API   (JWT, BCrypt) │
 └──────────────────────┘                  │  • Consumer API (client id + │
                                           │    secret, BCrypt-verified)  │
 ┌──────────────────────┐  client id +     │  • AES-256-GCM encryption    │
 │  Your backend apps   │  client secret   │  • Audit log                 │
 │  order-service (dev) │ ───────────────▶ │                              │
 │  order-service (prod)│  /api/v1/**      └──────────────┬───────────────┘
 └──────────────────────┘                                 │ JPA
                                                ┌─────────▼─────────┐
                                                │  H2 (file) / any  │
                                                │  JDBC database    │
                                                └───────────────────┘
```

**Data model**

| Entity | What it stores |
|---|---|
| `applications` | `order-service`, `payment-service`, … |
| `secrets` | `(application, environment, key)` → **AES-GCM encrypted** value, version, updated by/at |
| `client_credentials` | `clientId`, **BCrypt hash** of client secret, bound to one `(application, environment)` |
| `admin_users` | username + **BCrypt hash** of password |
| `audit_events` | who did what and when (never the secret values) |

**Scoping rule.** A client credential belongs to exactly one application and one environment. The
`order-service-dev` credential can only read **dev** secrets of **order-service**. It can't read `qa`,
`prod`, or another application's secrets.

---

## Why BCrypt *and* AES?

You asked for the secrets to be stored in BCrypt format. That works for some values and not for others:

* **BCrypt is a one-way hash.** After a value is hashed, nobody can turn it back into the original, the vault
  included. That suits values that only need to be **checked**, so we use BCrypt (cost 12) for:
  * the **admin password**
  * every application's **client secret**
* Secret values such as `DB_PASSWORD` have to be **returned** to the application that needs them. If they
  were BCrypt hashed, they would be lost for good. So they are **encrypted** with AES-256-GCM using a
  master key (`VAULT_MASTER_KEY`). The `application|environment|key` triple is bound in as associated data,
  so an encrypted value copied to another row can't be decrypted.

The effect is the same as you intended: **the database never holds a plain-text secret or password**, and
the admin UI never gets a secret value.

---

## Quick start

### Prerequisites

* Java **21+** (Maven is not needed: the bundled `./mvnw` downloads it)
* Node.js **18+** and npm

### 1. Start the backend

```bash
cd backend
./mvnw spring-boot:run
# or: ./mvnw package && java -jar target/vault-manager-1.0.0.jar
```

The backend starts on **http://localhost:8080** and stores its data in `backend/data/vaultdb.mv.db`.
On first start it seeds:

* admin user **`admin` / `Admin@123`**
* a demo application **`order-service`** with dummy secrets in dev, qa and prod
  (`DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `PAYMENT_API_KEY`, `JWT_SIGNING_KEY`)
* demo client credentials:

| Environment | Client ID | Client Secret (dummy) |
|---|---|---|
| dev  | `order-service-dev`  | `dummy-dev-client-secret`  |
| qa   | `order-service-qa`   | `dummy-qa-client-secret`   |
| prod | `order-service-prod` | `dummy-prod-client-secret` |

Health check: `curl http://localhost:8080/actuator/health`

### 2. Start the admin UI

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** and log in with `admin` / `Admin@123`.
The Vite dev server proxies `/api` to `http://localhost:8080`.

### 3. Try the consumer API

```bash
curl -s "http://localhost:8080/api/v1/secrets?keys=DB_URL,DB_PASSWORD" \
  -H "X-Vault-Client-Id: order-service-dev" \
  -H "X-Vault-Client-Secret: dummy-dev-client-secret"
```

```json
{
  "application": "order-service",
  "environment": "dev",
  "secrets": {
    "DB_PASSWORD": "dummy-dev-db-password",
    "DB_URL": "jdbc:postgresql://dev-db.example.internal:5432/orders"
  },
  "missing": []
}
```

### Run the tests

```bash
cd backend && ./mvnw test
```

The tests cover admin login, write-only behaviour (the admin API never returns a value), encryption at
rest, credential scoping per environment, newly generated credentials, and rejection of wrong credentials.

---

## Using the admin UI

| Screen | What you can do |
|---|---|
| **Login** | Admin login with username and password (BCrypt-verified, JWT session valid for 60 minutes) |
| **Applications** | List applications with secret counts per environment, and create new ones |
| **Application → DEV / QA / PROD tabs** | **Secrets**: add, update with a new value (version goes up), delete. Values always show as `••••••`. <br>**Client credentials**: generate, disable or enable, revoke |
| **Audit log** | Every login, change and client read, with filtering |
| **Account** | Change the admin password |

**Write-only values.** No API endpoint returns a stored value to the UI. When you update a secret, the
form starts empty and the old value is never loaded. The "Show typed" button only shows what you are
typing at that moment, so you can check for typos.

**Generating credentials for a new service:**

1. Create the application, for example `payment-service`.
2. Open the **PROD** tab and add the secrets.
3. Under **Client credentials**, click **Generate credential**.
4. Copy the **client secret** now. It is stored as a BCrypt hash and **can't be shown again**.
   If you lose it, revoke the credential and generate a new one.
5. Give the service three values: **Vault URL**, **Client ID** and **Client Secret**.

---

## Using the vault from another application

A service needs three values, usually supplied as environment variables:

```bash
VAULT_URL=http://localhost:8080          # host URL of the vault
VAULT_CLIENT_ID=order-service-prod       # identifies the app and environment
VAULT_CLIENT_SECRET=dummy-prod-client-secret
```

The environment is set by the credential, so the same code runs everywhere: deploy with the dev
credential in dev and the prod credential in prod.

### Authentication

Send **either** of these on every request to `/api/v1/**`:

```
X-Vault-Client-Id: <client id>
X-Vault-Client-Secret: <client secret>
```
or
```
Authorization: Basic base64(<client id>:<client secret>)
```

### Get only the secrets you need

```bash
# All secrets of this app and environment
GET  /api/v1/secrets

# Only some keys (query string)
GET  /api/v1/secrets?keys=DB_URL,DB_PASSWORD

# Only some keys (JSON body; use this for long lists)
POST /api/v1/secrets/fetch     {"keys": ["DB_URL", "DB_PASSWORD"]}

# One key
GET  /api/v1/secrets/DB_PASSWORD
→ {"application":"order-service","environment":"dev","key":"DB_PASSWORD","value":"…","version":3}
```

Requested keys that don't exist are listed in `missing`, so your application can fail fast.

### Java / Spring Boot (recommended pattern)

A full example that builds and runs is in [`examples/spring-boot-client`](examples/spring-boot-client).
It uses an `EnvironmentPostProcessor` to load secrets **before** the Spring context starts, so you can use
them as ordinary placeholders:

```yaml
# application.yml of the consuming service
vault:
  url: ${VAULT_URL}
  client-id: ${VAULT_CLIENT_ID}
  client-secret: ${VAULT_CLIENT_SECRET}
  keys: DB_URL,DB_USERNAME,DB_PASSWORD      # leave out to load everything

spring:
  datasource:
    url: ${DB_URL}              # ← resolved from the vault
    username: ${DB_USERNAME}
    password: ${DB_PASSWORD}
```

```java
// Register it in src/main/resources/META-INF/spring.factories:
// org.springframework.boot.env.EnvironmentPostProcessor=com.example.orders.vault.VaultEnvironmentPostProcessor
public class VaultEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {
    public void postProcessEnvironment(ConfigurableEnvironment env, SpringApplication app) {
        HttpRequest req = HttpRequest.newBuilder(URI.create(env.getRequiredProperty("vault.url")
                        + "/api/v1/secrets?keys=" + env.getProperty("vault.keys", "")))
                .header("X-Vault-Client-Id", env.getRequiredProperty("vault.client-id"))
                .header("X-Vault-Client-Secret", env.getRequiredProperty("vault.client-secret"))
                .build();
        // … send it, read the "secrets" map, then:
        env.getPropertySources().addFirst(new MapPropertySource("vault-manager", secrets));
    }
}
```

Run it:

```bash
cd examples/spring-boot-client
VAULT_CLIENT_ID=order-service-prod VAULT_CLIENT_SECRET=dummy-prod-client-secret ./mvnw spring-boot:run
# DB url      = jdbc:postgresql://prod-db.example.internal:5432/orders
# DB username = orders_prod
# DB password = ********************** (22 chars, loaded from vault)
```

### Plain Java (no dependencies)

[`examples/VaultClientExample.java`](examples/VaultClientExample.java):

```bash
VAULT_CLIENT_ID=order-service-dev VAULT_CLIENT_SECRET=dummy-dev-client-secret java examples/VaultClientExample.java
```

### Node.js

[`examples/vault-client.mjs`](examples/vault-client.mjs):

```js
const res = await fetch(`${process.env.VAULT_URL}/api/v1/secrets/fetch`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Vault-Client-Id': process.env.VAULT_CLIENT_ID,
    'X-Vault-Client-Secret': process.env.VAULT_CLIENT_SECRET,
  },
  body: JSON.stringify({ keys: ['DB_URL', 'PAYMENT_API_KEY'] }),
})
const { secrets } = await res.json()
```

### Python

[`examples/vault_client.py`](examples/vault_client.py) uses only the standard library and HTTP Basic auth:

```bash
VAULT_CLIENT_ID=order-service-prod VAULT_CLIENT_SECRET=dummy-prod-client-secret python3 examples/vault_client.py
```

### Shell / Docker entrypoint

```bash
export $(curl -sf "$VAULT_URL/api/v1/secrets" \
  -H "X-Vault-Client-Id: $VAULT_CLIENT_ID" -H "X-Vault-Client-Secret: $VAULT_CLIENT_SECRET" \
  | jq -r '.secrets | to_entries[] | "\(.key)=\(.value)"')
exec java -jar app.jar
```

### Good practice for consuming services

* Get secrets **once at startup** and keep them in memory. Checking the client secret uses BCrypt, which
  is deliberately slow (about 100–250 ms), so don't call the vault on every request.
* **Fail fast.** If the vault can't be reached or `missing` isn't empty, don't start.
* Never log secret values. Never commit `VAULT_CLIENT_SECRET`; put it in your platform's secret
  mechanism (a Kubernetes Secret, CI variables, and so on).
* To rotate a client secret: generate a new credential, deploy the service with it, then revoke the old one.

---

## API reference

All responses are JSON. Errors look like this:
`{"status":404,"error":"Not Found","message":"Secret 'X' not found","timestamp":"…"}`

### Auth (admin)

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | `{"username","password"}` | → `{"token","username","expiresAt"}` |
| GET | `/api/auth/me` | | current admin |
| POST | `/api/auth/change-password` | `{"currentPassword","newPassword"}` | 204 |

Admin endpoints need `Authorization: Bearer <token>`.

### Admin

`{env}` is `dev`, `qa` or `prod`.

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/admin/applications` | | list with secret counts per environment |
| POST | `/api/admin/applications` | `{"name","description"}` | 201 |
| GET | `/api/admin/applications/{id}` | | application |
| DELETE | `/api/admin/applications/{id}` | | 204 (also deletes its secrets and credentials) |
| GET | `/api/admin/applications/{id}/envs/{env}/secrets` | | **metadata only**: key, version, updatedAt, updatedBy |
| POST | `/api/admin/applications/{id}/envs/{env}/secrets` | `{"key","value"}` | 201, metadata |
| PUT | `/api/admin/applications/{id}/envs/{env}/secrets/{key}` | `{"value"}` | metadata (version + 1) |
| DELETE | `/api/admin/applications/{id}/envs/{env}/secrets/{key}` | | 204 |
| GET | `/api/admin/applications/{id}/envs/{env}/credentials` | | client ids, status, last used |
| POST | `/api/admin/applications/{id}/envs/{env}/credentials` | `{"label"}` (optional) | 201, `{"clientId","clientSecret",…}`, **shown once** |
| PATCH | `/api/admin/applications/{id}/credentials/{clientId}` | `{"enabled":false}` | 204 |
| DELETE | `/api/admin/applications/{id}/credentials/{clientId}` | | 204 (revoke) |
| GET | `/api/admin/audit?limit=100` | | latest audit events |

### Consumer (backend applications)

Needs client credentials (headers or Basic).

| Method | Path | Response |
|---|---|---|
| GET | `/api/v1/secrets[?keys=A,B]` | `{"application","environment","secrets":{…},"missing":[…]}` |
| POST | `/api/v1/secrets/fetch` | same, body `{"keys":["A","B"]}` |
| GET | `/api/v1/secrets/{key}` | `{"application","environment","key","value","version"}` |

Consumer responses are sent with `Cache-Control: no-store`.

### Validation rules

* Application name: `^[a-z0-9][a-z0-9-]{1,62}$`, for example `order-service`
* Secret key: `^[A-Za-z0-9._-]{1,128}$`, for example `DB_PASSWORD` or `spring.datasource.password`
* Secret value: 1–4000 characters

---

## Configuration

Every backend setting can be overridden with an environment variable. The defaults in
`backend/src/main/resources/application.yml` are **dummies**.

| Env var | Default (dummy) | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP port |
| `VAULT_MASTER_KEY` | base64 of `dummy-master-key-32-bytes-long!!` | **AES-256 key, 32 bytes base64.** Generate with `openssl rand -base64 32` |
| `VAULT_JWT_SECRET` | `dummy-jwt-signing-secret-…` | HMAC key for admin JWTs (at least 32 chars) |
| `VAULT_JWT_EXPIRY_MINUTES` | `60` | admin session length |
| `VAULT_ADMIN_USERNAME` | `admin` | initial admin, created only if missing |
| `VAULT_ADMIN_PASSWORD` | `Admin@123` | initial admin password, stored as BCrypt |
| `VAULT_SEED_DEMO` | `true` | seed the `order-service` demo data |
| `VAULT_CORS_ORIGINS` | `http://localhost:5173` | comma-separated origins allowed to call the admin API |
| `VAULT_DB_URL` / `VAULT_DB_USER` / `VAULT_DB_PASSWORD` | H2 file `./data/vaultdb` | JDBC connection |

> 🔑 **Keep the master key safe.** If you lose `VAULT_MASTER_KEY`, every stored secret is lost. If you
> change it, existing secrets can't be decrypted (startup still works, but reads fail). Store it outside the
> database, for example in a KMS, HSM or your platform's secret store.

Frontend (`frontend/.env`, see `.env.example`):

| Var | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend URL when the UI is hosted separately. Leave empty when using the Vite proxy or a reverse proxy |
| `VITE_PUBLIC_VAULT_URL` | URL shown in the "Use from a backend" snippet |

### Using PostgreSQL instead of H2

Add the driver to `backend/pom.xml`:

```xml
<dependency>
  <groupId>org.postgresql</groupId>
  <artifactId>postgresql</artifactId>
  <scope>runtime</scope>
</dependency>
```

Then start with:

```bash
VAULT_DB_URL=jdbc:postgresql://localhost:5432/vault VAULT_DB_USER=vault VAULT_DB_PASSWORD=*** java -jar target/vault-manager-1.0.0.jar
```

### Production build of the UI

```bash
cd frontend && npm run build      # outputs frontend/dist
```

Serve `dist/` from any static host or nginx, and proxy `/api` to the backend (recommended, no CORS
needed). Or set `VITE_API_BASE_URL` at build time and add the UI origin to `VAULT_CORS_ORIGINS`.

---

## Production checklist

This project is a working reference implementation. Before you trust it with real secrets:

- [ ] Replace **all** dummy values: master key, JWT secret, admin password. Set `VAULT_SEED_DEMO=false`
      and delete the demo `order-service` credentials.
- [ ] Serve over **HTTPS only**. Client secrets and values travel in requests and responses.
- [ ] Use a real database with backups. The backups contain only ciphertext and hashes, but keep them
      private anyway.
- [ ] Keep the master key in a KMS or HSM, or at least separate from the database.
- [ ] Change the admin password after the first login (Account page).
- [ ] Add rate limiting or lockout on `/api/auth/login` and `/api/v1/**`. It isn't included.
- [ ] Ship audit events to your SIEM or log pipeline.
- [ ] Consider network restrictions so only your services can reach `/api/v1/**`.

---

## Known limitations and roadmap

| Limitation | Impact | Planned fix |
|---|---|---|
| **Secret values and the admin password are sent as readable JSON.** The backend has no HTTPS yet. | Anyone watching the traffic can read a value while it is being added or updated, and can read the secrets the vault returns. So can any proxy or log that records request bodies. | 1. **HTTPS everywhere**: TLS on the backend and the UI, HSTS, and rejecting requests that didn't arrive over HTTPS.<br>2. **Encrypting values in the browser**: the UI encrypts the value with a one-off AES key, locks that key with the server's RSA public key, and binds it to the target secret. A single-use token stops replays. The backend rejects plain-text values. |
| No rate limiting or lockout on login and the consumer API | Passwords and client secrets can be guessed by brute force | Add rate limiting and lockout |
| On a fresh database, `/actuator/health` reports `UP` about a second before the admin user and demo data exist | The first login can fail with 401 during that second | Report "ready" only after setup has finished |

Until HTTPS is in place, run the vault only on `localhost` or a trusted network.

---

## Project layout

```
vault-manager/
├── backend/                         Spring Boot 3.5 (Java 21)
│   ├── pom.xml, mvnw
│   └── src/main/java/com/example/vault/
│       ├── config/       SecurityConfig (2 filter chains), VaultProperties, DataSeeder
│       ├── crypto/       SecretCipher (AES-256-GCM)
│       ├── domain/       VaultApplication, Secret, ClientCredential, AdminUser, AuditEvent, Environment
│       ├── repository/   Spring Data JPA repositories
│       ├── security/     ClientCredentialsAuthFilter, ClientPrincipal, JsonAuthEntryPoint
│       ├── service/      ApplicationService, SecretService, CredentialService, AdminAuthService, AuditService
│       └── web/          AuthController, AdminController, ClientSecretsController, DTOs, error handling
├── frontend/                        React 19 + Vite + React Router
│   └── src/
│       ├── api.js, auth.jsx, App.jsx, styles.css
│       ├── components/   Layout, Modal, SecretInput (write-only input)
│       └── pages/        Login, Applications, ApplicationDetail, AuditLog, Account
└── examples/
    ├── spring-boot-client/          loads vault secrets into ${…} placeholders at startup
    ├── VaultClientExample.java      plain JDK HttpClient
    ├── vault-client.mjs             Node 18+
    └── vault_client.py              Python 3 standard library
```
