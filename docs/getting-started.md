# Getting started

How to run Vault Manager on your machine, with or without HTTPS, and what demo data it starts with. To run it in
Kubernetes, see [deployment.md](deployment.md#kind).

## Prerequisites

- Java **21+** (no Maven needed: `./mvnw` downloads it)
- Node.js **18+** and npm
- Docker with Docker Compose, for PostgreSQL and the tests

## One command: `scripts/vault.sh`

The script starts PostgreSQL, builds the backend only when the sources have changed, and starts the backend and the
admin UI in the background. It waits until each one is healthy.

```bash
scripts/vault.sh start            # HTTP:  UI http://localhost:5173,  backend http://localhost:8080
scripts/vault.sh start --https    # HTTPS: UI https://localhost:5173, backend https://localhost:8443
scripts/vault.sh status
scripts/vault.sh logs backend     # or: logs frontend
scripts/vault.sh restart [--https]
scripts/vault.sh stop             # stops UI, backend and PostgreSQL; data is kept
```

PIDs and logs go to `.run/`, which git ignores.

## Step by step

```bash
docker compose up -d                       # 1. PostgreSQL 17 on localhost:5434
cd backend && ./mvnw spring-boot:run       # 2. backend on http://localhost:8080
cd frontend && npm install && npm run dev  # 3. admin UI on http://localhost:5173 (proxies /api to :8080)
```

1. **PostgreSQL** runs in the container `vault-manager-postgres`, with database and user `vault` (dummy
   password). Port 5434 avoids clashing with another Postgres on 5432. Data is kept in the `vault-pgdata` volume, and
   `docker compose down -v` deletes it. To use another server, set the `VAULT_DB_*` settings
   ([configuration](configuration.md#database)).
2. **The backend** runs Flyway to create or upgrade the schema. Check it with `curl http://localhost:8080/actuator/health`.
   To build a jar instead, run `./mvnw package && java -jar target/vault-manager-2.7.0.jar`.
3. **The admin UI:** open http://localhost:5173 and sign in. (`scripts/vault.sh` runs the profile `dev`: a
   **Sign in as admin** button and no demo data; see [configuration.md](configuration.md).)

## Demo data

On the first start, the backend seeds dummy data (`VAULT_SEED_DEMO`):

- the admin **`admin` / `Admin@123`**
- the application **`order-service`**, with `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `PAYMENT_API_KEY` and
  `JWT_SIGNING_KEY` in each of dev, qa and prod
- these client credentials:

| Environment | Client ID | Client secret (dummy) |
|---|---|---|
| dev | `order-service-dev` | `dummy-dev-client-secret` |
| qa | `order-service-qa` | `dummy-qa-client-secret` |
| prod | `order-service-prod` | `dummy-prod-client-secret` |

Try the consumer API:

```bash
curl -s "http://localhost:8080/api/v1/secrets?keys=DB_URL,DB_PASSWORD" \
  -H "X-Vault-Client-Id: order-service-dev" \
  -H "X-Vault-Client-Secret: dummy-dev-client-secret"
```

```json
{ "application": "order-service", "environment": "dev",
  "secrets": { "DB_PASSWORD": "dummy-dev-db-password", "DB_URL": "jdbc:postgresql://dev-db.example.internal:5432/orders" },
  "missing": [] }
```

## HTTPS on your machine

```bash
./scripts/generate-dev-cert.sh                                    # self-signed certificate for localhost, in certs/
cd backend && SPRING_PROFILES_ACTIVE=tls ./mvnw spring-boot:run   # https://localhost:8443
cd frontend && npm run dev:https                                  # https://localhost:5173, proxies to :8443
```

The browser warns about the self-signed certificate. You can accept it for local development, or trust it:

| OS or tool | Trust `certs/dev-cert.pem` |
|---|---|
| Linux (Arch) | `sudo trust anchor certs/dev-cert.pem` |
| Linux (Debian/Ubuntu) | `sudo cp certs/dev-cert.pem /usr/local/share/ca-certificates/vault-dev.crt && sudo update-ca-certificates` |
| macOS | `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain certs/dev-cert.pem` |
| Windows | `certutil -addstore -f Root certs\dev-cert.pem` |
| curl | `curl --cacert certs/dev-cert.pem https://localhost:8443/actuator/health` |

Plain `http://localhost` also works, and the browser still encrypts values there, because browsers treat `localhost`
as secure. Never expose plain HTTP beyond localhost.

*Next:* [admin-ui.md](admin-ui.md) · [consumer-integration.md](consumer-integration.md) · [development.md](development.md#tests)
