# 🔐 Vault Manager

**A small secrets vault.** It stores key/value secrets for each application and environment (`dev`, `qa`, `prod`).
An admin writes the secrets in a web UI, and backend services read them at startup with a client ID and secret.

- **Write-only UI.** Admins can add, update and delete secrets, but the UI can never show a stored value.
- **Scoped credentials.** Each client credential reads only one application's secrets, in one environment.
- **Encrypted everywhere.** HTTPS with HSTS. Passwords and values are encrypted in the browser before they're sent.
  Values are stored AES-256-GCM encrypted; passwords and client secrets as BCrypt hashes. Every change and read is audited.
- **Admin console.** Built with Material UI, in a minimal, soft palette: slate surfaces, a muted
  slate-blue accent, dark and light (the dark theme is soft charcoal, not black). A top
  app bar, applications as cards, and each application with an environment switch and three tabs: Secrets,
  Credentials and Connect. Tables sort, filter and search. Destructive actions ask first, and deleting an application
  asks you to type its name.

![Applications as cards, with secret counts per environment](docs/screenshots/02-applications.png)

| Secrets (values always masked) | Sorted and searched |
|---|---|
| ![Secrets for one environment](docs/screenshots/03-secrets-dev.png) | ![Secrets sorted by last update and searched for DB_](docs/screenshots/05-secrets-sorted-filtered.png) |
| **Delete application (type its name)** | **Light theme** |
| ![Delete dialog that asks for the application's name](docs/screenshots/13-confirm-delete-app.png) | ![Secrets in the light theme](docs/screenshots/17-secrets-light.png) |

> ⚠️ Every password, key and credential in this repository is a **dummy value** for local development. Replace them
> all before real use ([production checklist](docs/production.md)).

See all 19 screenshots on one page: [docs/screenshots.md](docs/screenshots.md).

## Run it

### On your machine

Needs Java 21+, Node.js 18+ and Docker.

```bash
scripts/vault.sh start      # PostgreSQL + backend (:8080) + admin UI (:5173), waits until healthy
scripts/vault.sh stop       # stops everything; data is kept
```

Open **http://localhost:5173** and click **Sign in as admin**. `vault.sh` runs the Spring profile `dev`, which offers
that one-click sign-in and starts with no applications. The password sign-in works too: `admin` / `Admin@123` (dummy).

For the demo app `order-service`, start with `VAULT_SEED_DEMO=true scripts/vault.sh start`. Then read its dev secrets
the way a backend service would:

```bash
curl -s "http://localhost:8080/api/v1/secrets?keys=DB_URL,DB_PASSWORD" \
  -H "X-Vault-Client-Id: order-service-dev" -H "X-Vault-Client-Secret: dummy-dev-client-secret"
```

### In Kubernetes (kind)

Needs PGaas running in the cluster ([database](docs/database.md)), and an app token for `vault-manager/dev`
issued by a PGaas admin.

```bash
make pgaas-token      # once: paste the PGaas app token (it isn't shown)
make deploy           # build → load into kind (namespace infra-dev) → secrets → apply → wait for the database and the app
make port-forward     # → http://localhost:8103
make admin-password   # the generated admin password
```

[Getting started](docs/getting-started.md) has more: running each part by hand, HTTPS locally, and the tests.

## Documentation

| | |
|---|---|
| [Getting started](docs/getting-started.md) | Run it locally, HTTPS locally, seeded demo data |
| [Admin UI](docs/admin-ui.md) | Screens, write-only values, generating credentials |
| [Onboarding](docs/onboarding.md) | Bringing a team or service onto the vault |
| [Consumer integration](docs/consumer-integration.md) | Reading secrets from Spring Boot, Java, Node.js, Python, Kubernetes |
| [Architecture](docs/architecture.md) | Components, data model, credential scoping |
| [Encryption and HTTPS](docs/encryption-and-https.md) | Every encryption layer, the in-browser protocol, keys |
| [Configuration](docs/configuration.md) | Every setting |
| [API](docs/api.md) | Every endpoint |
| [Deployment](docs/deployment.md) | Container image, Kubernetes, kind; [AWS](docs/deploy-aws.md) and [own server](docs/deploy-own-server.md) guides |
| [Production](docs/production.md) | Checklist, verification, known limitations |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and fixes |
| [Development](docs/development.md) | Code layout, tests, schema migrations |

All pages: **[docs/](docs/README.md)** · Running it with PGaas, RPaaS and monitoring: [platform-docs](https://github.com/Himanshu-Koshti-lab/platform-docs) ([how apps use the platforms, with charts](https://github.com/Himanshu-Koshti-lab/platform-docs/blob/main/docs/app-integration-flow.md))
