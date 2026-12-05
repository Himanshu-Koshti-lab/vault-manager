# 🔐 Vault Manager

A small secrets vault: it stores **key/value secrets per application and environment** (`dev`, `qa`, `prod`).

- **Admin UI (React).** An admin logs in, creates applications, and **adds, updates or deletes** secrets.
  The UI **can't show a stored secret value**. Values can be written but never read back.
- **Consumer API (Spring Boot).** Backend applications use a **host URL + client id + client secret** to
  get the secrets they need at startup.
- **Security.**
  - **HTTPS** with HSTS. Plain-HTTP requests can be refused.
  - Passwords and secret values are **encrypted in the browser** before they're sent.
  - Secret values are stored **AES-256-GCM encrypted**; the admin password and client secrets are stored as
    **BCrypt** hashes.
  - Every change and every read goes into an audit log.
  - Details and deployment guides (AWS, your own server) are in
    **[docs/encryption-and-https.md](docs/encryption-and-https.md)**.

> ⚠️ Every password, key, URL and credential in this repository is a **dummy value** for local development.
> Replace all of them before any real use (see [Configuration](#configuration)).

---

## Screenshots

| | |
|---|---|
| **Admin login**<br>![Admin login](docs/screenshots/01-login.png) | **Applications**, with totals and secret counts per environment<br>![Applications](docs/screenshots/02-applications.png) |
| **Secrets for one environment.** Values are always masked<br>![Secrets](docs/screenshots/03-secrets-dev.png) | **Updating a secret** is write-only: the current value is never loaded<br>![Update secret](docs/screenshots/04-update-secret.png) |
| **New client credential**, with the secret shown once<br>![Credential created](docs/screenshots/05-credential-created.png) | **Audit log**, grouped by day, filterable and paginated<br>![Audit log](docs/screenshots/06-audit-log.png) |

> The credential in the screenshot was revoked straight after it was taken, so the secret shown doesn't work.

---

## Contents

1. [Architecture](#architecture)
2. [Why BCrypt *and* AES?](#why-bcrypt-and-aes)
3. [Quick start](#quick-start)
4. [Using the admin UI](#using-the-admin-ui)
5. [Using the vault from another application](#using-the-vault-from-another-application)
6. [API reference](#api-reference)
7. [Configuration](#configuration)
8. [Container image](#container-image)
9. [Production checklist](#production-checklist)
10. [Known limitations and roadmap](#known-limitations-and-roadmap)
11. [Project layout](#project-layout)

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
                                                │  PostgreSQL 17    │
                                                │  (Flyway schema)  │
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
* Docker with Docker Compose, for PostgreSQL and for the tests

### One command: `scripts/vault.sh`

The script starts PostgreSQL, builds the backend only if sources have changed, and starts the
backend and admin UI in the background. It waits until each service is healthy.

```bash
scripts/vault.sh start            # HTTP:  UI http://localhost:5173,  backend http://localhost:8080
scripts/vault.sh start --https    # HTTPS: UI https://localhost:5173, backend https://localhost:8443
                                  #        (generates a self-signed dev certificate if missing)
scripts/vault.sh status
scripts/vault.sh logs backend     # or: logs frontend
scripts/vault.sh restart [--https]
scripts/vault.sh stop             # stops UI, backend and PostgreSQL; data is kept
```

PIDs and logs are kept in `.run/`, which is git-ignored. To run each piece by hand instead,
follow the steps below.

### 1. Start PostgreSQL

```bash
docker compose up -d        # from the repository root
```

This starts PostgreSQL 17 in the container `vault-manager-postgres` on **localhost:5434**
(database `vault`, user `vault`, password `vault_dummy_password`, all dummy values). Port 5434 avoids
clashing with any other Postgres already on 5432. Data is kept in the `vault-pgdata` Docker volume;
`docker compose down -v` deletes it.

To use an existing PostgreSQL server instead, set `VAULT_DB_URL`, `VAULT_DB_USER` and
`VAULT_DB_PASSWORD` (see [Configuration](#configuration)).

### 2. Start the backend

```bash
cd backend
./mvnw spring-boot:run
# or: ./mvnw package && java -jar target/vault-manager-1.6.0.jar
```

The backend starts on **http://localhost:8080**. On startup, Flyway creates or upgrades the database
schema. On first start the backend also seeds:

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

### 3. Start the admin UI

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** and log in with `admin` / `Admin@123`.
The Vite dev server proxies `/api` to `http://localhost:8080`.

### 4. Try the consumer API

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

### Optional: run everything over HTTPS locally

```bash
./scripts/generate-dev-cert.sh                              # self-signed cert for localhost, in certs/
cd backend && SPRING_PROFILES_ACTIVE=tls ./mvnw spring-boot:run     # https://localhost:8443
cd frontend && npm run dev:https                            # https://localhost:5173
```

See [docs/encryption-and-https.md](docs/encryption-and-https.md#4-https-for-local-development) for
trusting the certificate, and for deploying with HTTPS on AWS or your own server.

### Run the tests

```bash
cd backend && ./mvnw test
```

The tests start a throwaway PostgreSQL 17 container with Testcontainers, so **Docker must be running**.
They cover admin login, write-only behaviour (the admin API never returns a value), encryption at rest,
credential scoping per environment, newly generated credentials, and rejection of wrong credentials.

---

## Using the admin UI

| Screen | What you can do |
|---|---|
| **Login** | Admin login with username and password (BCrypt-verified, JWT session valid for 60 minutes) |
| **Applications** | Totals (applications, secrets, prod secrets), each application with secret counts per environment, and create new ones |
| **Application → DEV / QA / PROD tabs** | **Secrets**: add, update with a new value (version goes up), delete. Values always show as `••••••`. <br>**Client credentials**: generate, disable or enable, revoke |
| **Audit log** | Every login, change and client read, grouped by day. Search, filter by actor, environment and action, and page through 10, 25, 50 or 100 rows at a time. The page and filters are kept in the URL |
| **Account** | Change the admin password |

**Look and feel.** The UI is a full-width bento grid: each page is a set of flat, rounded tiles. Colours
follow a 60/30/10 split of Oatmeal Knit (`#ede4d3`, page and tiles), Dusk Slate (`#4b5466`, top bar,
headline tiles and text) and Tangerine Volt (`#ff7a1a`, primary actions and highlights). Environments are
colour-coded: dev slate, qa sand, prod tangerine. Fonts (Inter, Nunito) are bundled with the app; the
UI loads nothing from third-party servers.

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

**Full guide: [docs/consumer-integration.md](docs/consumer-integration.md).** It covers Spring Boot,
plain Java, Node.js, Python, Docker and Kubernetes, plus rotation and troubleshooting.

**Onboarding a new team or service?** Start with **[docs/onboarding.md](docs/onboarding.md)**: who does
what, how to request access, how credentials are handed over, a go-live checklist and day-2 operations.

To run a Spring Boot or Node.js app on the vault together with [PGaas](https://github.com/Himanshu-Koshti-lab/PGaas),
[RPaaS](https://github.com/Himanshu-Koshti-lab/RPaaS) and
[monitoring-infrastructure](https://github.com/Himanshu-Koshti-lab/monitoring-infrastructure), see
**[platform-docs](https://github.com/Himanshu-Koshti-lab/platform-docs)**. Its [vault guide](https://github.com/Himanshu-Koshti-lab/platform-docs/blob/main/docs/vault/README.md) has ready-to-copy
code for Spring Boot 3.x and 4.x and Node, and runs the vault on ports 8085 and 5175 so it doesn't
clash with RPaaS.

A consumer service needs three values, usually supplied as environment variables:

```bash
VAULT_URL=http://localhost:8080          # host URL of the vault
VAULT_CLIENT_ID=order-service-prod       # identifies the app and environment
VAULT_CLIENT_SECRET=dummy-prod-client-secret
```

The environment is set by the credential, so the same build runs everywhere: deploy with the dev
credential in dev and the prod credential in prod. Get only the secrets you need:

```bash
curl -s "$VAULT_URL/api/v1/secrets?keys=DB_URL,DB_PASSWORD" \
  -H "X-Vault-Client-Id: $VAULT_CLIENT_ID" \
  -H "X-Vault-Client-Secret: $VAULT_CLIENT_SECRET"
```

For Spring Boot, the guide gives a ready-to-copy `EnvironmentPostProcessor`. It loads the secrets
before the application starts, so plain `${DB_PASSWORD}` placeholders in `application.yml` resolve
from the vault.

---

## API reference

All responses are JSON. Errors look like this:
`{"status":404,"error":"Not Found","message":"Secret 'X' not found","timestamp":"…"}`

### Auth (admin)

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/auth/transport-key` | | public key and single-use nonce for in-browser encryption (public, `no-store`) |
| POST | `/api/auth/login` | `{"username","password":🔒}` | → `{"token","username","expiresAt"}` |
| GET | `/api/auth/me` | | current admin |
| POST | `/api/auth/change-password` | `{"passwords":🔒}` (`currentPassword`, `newPassword`) | 204 |

Admin endpoints need `Authorization: Bearer <token>`.

🔒 = an **encrypted payload** `{"keyId","encryptedKey","iv","ciphertext"}`, never plain text. Plain values
are rejected with `400 MALFORMED_REQUEST`. The format is described in
[docs/encryption-and-https.md, section 3](docs/encryption-and-https.md#3-how-in-browser-encryption-works).

### Admin

`{env}` is `dev`, `qa` or `prod`.

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/admin/applications` | | list with secret counts per environment |
| POST | `/api/admin/applications` | `{"name","description"}` | 201 |
| GET | `/api/admin/applications/{id}` | | application |
| DELETE | `/api/admin/applications/{id}` | | 204 (also deletes its secrets and credentials) |
| GET | `/api/admin/applications/{id}/envs/{env}/secrets` | | **metadata only**: key, version, updatedAt, updatedBy |
| POST | `/api/admin/applications/{id}/envs/{env}/secrets` | `{"key","value":🔒}` | 201, metadata |
| PUT | `/api/admin/applications/{id}/envs/{env}/secrets/{key}` | `{"value":🔒}` | metadata (version + 1) |
| DELETE | `/api/admin/applications/{id}/envs/{env}/secrets/{key}` | | 204 |
| GET | `/api/admin/applications/{id}/envs/{env}/credentials` | | client ids, status, last used |
| POST | `/api/admin/applications/{id}/envs/{env}/credentials` | `{"label"}` (optional) | 201, `{"clientId","clientSecret",…}`, **shown once** |
| PATCH | `/api/admin/applications/{id}/credentials/{clientId}` | `{"enabled":false}` | 204 |
| DELETE | `/api/admin/applications/{id}/credentials/{clientId}` | | 204 (revoke) |
| GET | `/api/admin/audit?limit=100` | | latest audit events (max 500) |
| GET | `/api/admin/audit/page?page=0&size=25&q=&actorType=&env=&action=` | | one page of audit events, newest first: `{"items","page","size","totalItems","totalPages","actions"}`. `page` starts at 0, `size` is capped at 100. Filters are optional: `q` searches actor, action, application and details; `actorType` is `admin` or `client`; `env` is `dev`, `qa` or `prod`; `action` is an exact action name |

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
| `VAULT_CORS_ORIGINS` | `http://localhost:5173,https://localhost:5173` | comma-separated origins allowed to call the admin API |
| `VAULT_REQUIRE_HTTPS` | `false` (`true` with the `tls` profile) | refuse requests that didn't arrive over HTTPS. **Set `true` in production** |
| `SPRING_PROFILES_ACTIVE=tls` + `VAULT_TLS_CERT` / `VAULT_TLS_KEY` | off | let Spring Boot handle HTTPS itself (port 8443, PEM files, hot reload) |
| `VAULT_BIND_ADDRESS` / `VAULT_FORWARD_HEADERS` | `0.0.0.0` / `native` | bind address, and whether to trust `X-Forwarded-*` from a proxy |
| `VAULT_TRANSPORT_KEY_ROTATION_HOURS` / `VAULT_TRANSPORT_NONCE_TTL_SECONDS` | `168` / `300` | in-browser encryption key rotation and nonce lifetime |
| `VAULT_DB_URL` | `jdbc:postgresql://localhost:5434/vault` | PostgreSQL JDBC URL |
| `VAULT_DB_USER` / `VAULT_DB_PASSWORD` | `vault` / `vault_dummy_password` | database login |
| `VAULT_DB_POOL_SIZE` | `10` | maximum database connections |

All HTTPS and encryption settings are explained in
[docs/encryption-and-https.md, section 5](docs/encryption-and-https.md#5-https-settings-reference).

> 🔑 **Keep the master key safe.** If you lose `VAULT_MASTER_KEY`, every stored secret is lost. If you
> change it, existing secrets can't be decrypted (startup still works, but reads fail). Store it outside the
> database, for example in a KMS, HSM or your platform's secret store.

Frontend (`frontend/.env`, see `.env.example`):

| Var | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend URL when the UI is hosted separately. Leave empty when using the Vite proxy or a reverse proxy |
| `VITE_PUBLIC_VAULT_URL` | URL shown in the "Use from a backend" snippet |

### Database and schema migrations

The vault uses **PostgreSQL** (tested with 17). The schema is managed by **Flyway**:

* Migration scripts are in `backend/src/main/resources/db/migration` (`V1__init_schema.sql`, …).
* They run automatically at startup. Hibernate runs with `ddl-auto: validate`, so it **checks** that the
  schema matches the entities but never changes it.
* To change the schema, add a new script such as `V2__add_column.sql`. **Never edit a migration that
  has already been applied**, because Flyway checks every applied script against its stored checksum.

The database user needs permission to create tables in its schema. Flyway records what it has applied
in the `flyway_schema_history` table.

**Where the database lives:** in Kubernetes, Vault Manager uses a PostgreSQL database from
[PGaas](https://github.com/Himanshu-Koshti-lab/PGaas), `vault-manager-dev-host-request-db`, delivered by
pgaas-agent ([Kubernetes (kind)](#kubernetes-kind), [flow charts](docs/database.md)). For local development it
keeps its own PostgreSQL in Docker (`docker compose up -d`, port 5434) with dummy keys, so the cluster's master key
never leaves the cluster.

Connect to the local database:

```bash
docker exec -it vault-manager-postgres psql -U vault -d vault
```

### Production build of the UI

```bash
cd frontend && npm run build      # outputs frontend/dist
```

Serve `dist/` from any static host or nginx, and proxy `/api` to the backend (recommended, no CORS
needed). Or set `VITE_API_BASE_URL` at build time and add the UI origin to `VAULT_CORS_ORIGINS`.
The container image below serves the UI from the backend itself, so you need neither.

---

## Container image

The `Dockerfile` at the repository root builds one image. The backend serves the REST API (the admin API
and the consumer `/api/v1`) and the built admin UI on port 8080, on the same origin, so no CORS settings are
needed. Client-side routes such as `/apps/3` get `index.html`. UI pages get a Content-Security-Policy,
`X-Frame-Options: DENY` and HSTS; hashed assets are cached for a year and `index.html` is always revalidated.

```bash
docker build -t vault-manager:1.6.0 .
docker compose --profile app up -d --build   # PostgreSQL + Vault Manager → http://localhost:8080
```

The `app` compose profile is opt-in, so `docker compose up -d` still starts only PostgreSQL. Stop
`scripts/vault.sh` first, because its backend also uses port 8080. Compose uses the dummy secrets, so it is
for local use only. Local development is unchanged: without a built UI on the classpath the backend serves
only the API, and the Vite dev server serves the UI. Tests are not run during the image build, because
Testcontainers needs Docker; run `./mvnw test` in CI.

What a Kubernetes deployment needs from the image:

| | |
|---|---|
| Port | `8080` (`PORT`): UI, admin API and consumer API |
| Probes | liveness `GET /actuator/health/liveness`, readiness `GET /actuator/health/readiness`. Both answer over plain HTTP even with `VAULT_REQUIRE_HTTPS=true` |
| User | UID/GID `10001`, so `runAsNonRoot: true` works. With `readOnlyRootFilesystem: true`, mount an `emptyDir` at `/tmp` |
| Secrets | `VAULT_MASTER_KEY`, `VAULT_JWT_SECRET`, `VAULT_ADMIN_PASSWORD` and `VAULT_DB_PASSWORD` from a Secret |
| Settings | `VAULT_DB_URL`, `VAULT_SEED_DEMO=false`, `VAULT_REQUIRE_HTTPS=true` |
| Build-time (optional) | `--build-arg VITE_PUBLIC_VAULT_URL=...`: the vault URL shown in the "Use from a backend" snippet, if services reach the vault at another address than the UI. Default: the UI's own origin |
| Memory | the JVM sizes its heap to 75% of the container memory limit, so set a memory limit |

- **TLS:** terminate it at the Ingress. The backend trusts `X-Forwarded-Proto` from private-network
  addresses, which includes the Ingress controller's pod IP, so `VAULT_REQUIRE_HTTPS=true` works behind it.
  With it on, the UI is refused over plain HTTP too.
- **Browser crypto:** the UI encrypts passwords and secret values with WebCrypto, which browsers allow only on
  HTTPS or `localhost`. `kubectl port-forward` to localhost works (leave `VAULT_REQUIRE_HTTPS` off for that);
  a plain-HTTP Ingress does not.
- **Replicas:** the backend is stateless. Admin sessions are JWTs, and the in-browser encryption key pairs live in
  the database, so any replica can serve any request. Flyway and the first-start seeding (admin user, demo data)
  each take a database lock, so replicas can start together, even on an empty database. Every replica needs the
  same `VAULT_MASTER_KEY` and `VAULT_JWT_SECRET`.

### Kubernetes (kind)

`deploy/` holds plain Kubernetes manifests that run Vault Manager in a local [kind](https://kind.sigs.k8s.io/)
cluster (default name `learn`, see `KIND_CLUSTER` in the `Makefile`). Its database comes from
**[PGaas](https://github.com/Himanshu-Koshti-lab/PGaas)** in the same cluster ([flow charts](docs/database.md)):

1. PGaas's [`registry/databases.json`](https://github.com/Himanshu-Koshti-lab/PGaas/blob/main/registry/databases.json)
   lists `vault-manager/dev`, with the address of the agent below.
2. A PGaas admin issues the app token (PGaas → **Registry** → **issue token**). Store it once with
   `make pgaas-token`; it asks for the token and does not echo it.
3. [pgaas-agent](https://github.com/Himanshu-Koshti-lab/PGaas/tree/main/agent) asks PGaas for the database.
   PGaas creates `vault-manager-dev-host-request-db` and sends the credentials to the agent, which checks their
   signature and writes them to the Secret `vault-manager-db`.
4. Vault Manager reads `VAULT_DB_URL`, `VAULT_DB_USER` and `VAULT_DB_PASSWORD` from that Secret. The pods wait
   until it exists; then Flyway creates or checks the schema.

```bash
make pgaas-token      # once: the app token from a PGaas admin
make deploy           # build image → kind load → create secrets → kubectl apply → wait for the agent and the app
make port-forward     # → http://localhost:8103, user admin
make admin-password   # the generated admin password
make status           # pods, services, and which database was delivered
make undeploy         # deletes the vault-manager namespace (the database stays in PGaas)
```

`make deploy` needs PGaas running in the cluster and the `pgaas-agent` image (`make agent-image` in the PGaas
repo). If Vault Manager does not start, `kubectl -n vault-manager logs deploy/vault-manager-pgaas-agent` says why.

| File | What it creates |
|---|---|
| `deploy/00-namespace.yaml` | the `vault-manager` namespace that holds everything below |
| `deploy/20-app.yaml` | Vault Manager: ConfigMap `vault-manager-config`, Service `vault-manager`, and a Deployment with 2 replicas spread over nodes, reading its database from `vault-manager-db` |
| `deploy/30-pgaas-agent.yaml` | pgaas-agent: its ServiceAccount, a Role that may write only `vault-manager-db`, its Service (the registry address) and Deployment |

`make secrets` (run by `make deploy`) creates the Secret `vault-manager-secrets` once, with a random master key,
JWT secret and admin password. It is never regenerated, because a new master key could not decrypt the secrets
already stored. **The master key stays in this namespace, not in PGaas:** the database holds only ciphertext and
hashes, so PGaas admins who can open the database still cannot read a secret. Keep a copy of `VAULT_MASTER_KEY`
outside the cluster if the data matters. The kind setup seeds the demo application and leaves
`VAULT_REQUIRE_HTTPS` off, because port-forward is plain HTTP.

#### Moving an install from before 1.6.0

Up to 1.5.0, Vault Manager ran its own PostgreSQL in the namespace. `make deploy` refuses to switch such an
install, because it would start on an empty database. Move it once instead:

```bash
make pgaas-token      # if not done yet
make move-to-pgaas    # copy the data into PGaas, check it, switch over
```

`scripts/move-to-pgaas.sh` starts pgaas-agent, refuses if the PGaas database already has tables, stops Vault
Manager, copies everything with `pg_dump | psql` in one transaction, compares the row count and a checksum of
every table, and only then starts Vault Manager on PGaas. If anything fails before the switch, Vault Manager is
started again on the old database. The master key does not change, so every secret still decrypts. The old
PostgreSQL is left untouched; delete it once you are happy:

```bash
kubectl -n vault-manager delete statefulset postgres service postgres pvc data-postgres-0
```

---

## Production checklist

This project is a working reference implementation. Before you trust it with real secrets:

- [ ] Replace **all** dummy values: master key, JWT secret, admin password. Set `VAULT_SEED_DEMO=false`
      and delete the demo `order-service` credentials.
- [ ] Serve over **HTTPS only**, and set `VAULT_REQUIRE_HTTPS=true`. Follow the AWS or own-server guide in
      [docs/encryption-and-https.md](docs/encryption-and-https.md) and its verification checklist.
- [ ] Use a managed or replicated PostgreSQL with backups, TLS (`sslmode=verify-full`) and a strong, unique
      database password. In kind that is PGaas, which generates the password and delivers it signed; add backups
      and TLS there before real use. The backups contain only ciphertext and hashes, but keep them private anyway.
- [ ] Keep the master key in a KMS or HSM, or at least separate from the database.
- [ ] Change the admin password after the first login (Account page).
- [ ] Add rate limiting on `/api/auth/login` and `/api/v1/**` at the load balancer, WAF or nginx. The
      vault doesn't include it.
- [ ] Ship audit events to your SIEM or log pipeline.
- [ ] Consider network restrictions so only your services can reach `/api/v1/**`.

---

## Known limitations and roadmap

| Limitation | Impact | Planned fix |
|---|---|---|
| No rate limiting or lockout on login and the consumer API | Passwords and client secrets can be guessed by brute force | Add rate limiting and lockout. Until then, use AWS WAF or nginx `limit_req` (see the deployment guide) |
| Responses from the consumer API are protected by HTTPS only | Anyone who can read traffic after TLS ends (inside the VPC, on the proxy host) can read secrets sent to consumer apps | Use end-to-end TLS to the backend (`tls` profile) where that matters |
| The master key can't be rotated yet | Changing `VAULT_MASTER_KEY` makes stored secrets unreadable | A re-encryption tool for master-key rotation |
| On a fresh database, `/actuator/health` reports `UP` about a second before the admin user and demo data exist | The first login can fail with 401 during that second | Report "ready" only after setup has finished |

✅ **Fixed in this version:** secret values and the admin password used to travel as readable JSON. They
are now protected by HTTPS **and** encrypted in the browser. Plain-text values are rejected.

---

## Project layout

```
vault-manager/
├── docker-compose.yml               local PostgreSQL 17 (port 5434)
├── scripts/generate-dev-cert.sh     self-signed localhost certificate for HTTPS in development
├── scripts/vault.sh                 start / stop / status / logs for the whole local stack
├── backend/                         Spring Boot 3.5 (Java 21)
│   ├── pom.xml, mvnw
│   ├── src/main/resources/db/migration/   Flyway SQL migrations
│   └── src/main/java/com/example/vault/
│       ├── config/       SecurityConfig (2 filter chains), VaultProperties, DataSeeder
│       ├── crypto/       SecretCipher (AES-256-GCM at rest), TransportCryptoService + TransportContext (in-browser encryption)
│       ├── domain/       VaultApplication, Secret, ClientCredential, AdminUser, AuditEvent, Environment
│       ├── repository/   Spring Data JPA repositories
│       ├── security/     ClientCredentialsAuthFilter, RequireHttpsFilter, ClientPrincipal, JsonAuthEntryPoint
│       ├── service/      ApplicationService, SecretService, CredentialService, AdminAuthService, AuditService
│       └── web/          AuthController, AdminController, ClientSecretsController, DTOs, error handling
├── frontend/                        React 19 + Vite + React Router
│   └── src/
│       ├── api.js, auth.jsx, App.jsx, styles.css
│       ├── transportCrypto.js      encrypts passwords and secret values in the browser (Web Crypto)
│       ├── components/   Layout, Modal, SecretInput (write-only input)
│       └── pages/        Login, Applications, ApplicationDetail, AuditLog, Account
└── docs/
    ├── consumer-integration.md      how consumer applications read their secrets
    ├── onboarding.md                onboarding a team or service: request, handover, go-live, offboarding
    ├── encryption-and-https.md      encryption layers, HTTPS setup, deploying on AWS and your own server
    └── screenshots/
```
