# Development

How the code is laid out, how to run the tests, and how to change the database schema. To run the vault, see
[getting-started.md](getting-started.md).

## Stack

| Part | Tech |
|---|---|
| Backend | Spring Boot 3.5 (Java 21), Spring Security, JPA, Flyway |
| Frontend | React 19, Vite, React Router |
| Database | PostgreSQL 17 |
| Tests | JUnit 5 + Testcontainers |

## Project layout

```
vault-manager/
├── docker-compose.yml               local PostgreSQL 17 (port 5434), plus the opt-in "app" profile
├── Dockerfile, Makefile, deploy/    container image and the kind setup
├── scripts/vault.sh                 start / stop / status / logs for the whole local stack
├── scripts/generate-dev-cert.sh     self-signed localhost certificate for HTTPS in development
├── backend/src/main/java/com/example/vault/
│   ├── config/       SecurityConfig (2 filter chains), VaultProperties, DataSeeder
│   ├── crypto/       SecretCipher (AES-256-GCM at rest), TransportCryptoService + TransportContext (in-browser encryption)
│   ├── domain/       VaultApplication, Secret, ClientCredential, AdminUser, AuditEvent, Environment
│   ├── repository/   Spring Data JPA repositories
│   ├── security/     ClientCredentialsAuthFilter, RequireHttpsFilter, ClientPrincipal, JsonAuthEntryPoint
│   ├── service/      ApplicationService, SecretService, CredentialService, AdminAuthService, AuditService
│   └── web/          AuthController, AdminController, ClientSecretsController, DTOs, error handling
├── backend/src/main/resources/db/migration/   Flyway SQL migrations
├── frontend/src/
│   ├── api.js, auth.jsx, App.jsx, envs.js
│   ├── theme.js, styles.css    Material UI theme (PALETTE: light + dark), environment colours; a few global rules
│   ├── transportCrypto.js      encrypts passwords and values in the browser (Web Crypto)
│   ├── components/             Layout (app bar), Feedback (snackbar, Confirm), SecretInput, ui (theme toggle, chips)
│   └── pages/                  Login, Applications, ApplicationDetail, AuditLog, Account
└── docs/                        these pages and their screenshots
```

## Tests

```bash
cd backend && ./mvnw test
```

The tests start a throwaway PostgreSQL 17 with Testcontainers, so **Docker must be running**. They cover:

- admin sign-in
- write-only behaviour: the admin API never returns a value
- encryption at rest
- credential scoping per environment
- newly generated credentials
- wrong credentials being refused
- in-browser encryption: envelopes, targets, nonces and replays
- the HTTPS-only filter

`TransportTestClient.java` is a Java version of the browser's encryption. Use it as a reference if you write a CLI or
automation that sets secrets.

## Schema migrations

The schema is managed by **Flyway**:

- The scripts are in `backend/src/main/resources/db/migration` (`V1__init_schema.sql`, …) and run at startup.
- Hibernate runs with `ddl-auto: validate`: it checks that the schema matches the entities, but never changes it.
- To change the schema, add a new script such as `V2__add_column.sql`. **Never edit a migration that has already been
  applied**: Flyway checks every applied script against its stored checksum.

The database user needs permission to create tables in its schema. Flyway records what it has applied in
`flyway_schema_history`.

To open the local database: `docker exec -it vault-manager-postgres psql -U vault -d vault`.

## Releasing

1. **Feature PR.** If the UI changed, retake the screenshots in `docs/screenshots/` (dummy values only).
2. **Version-bump PR.** Change the version in `backend/pom.xml`, `frontend/package.json` and its lock file,
   `Dockerfile`, `Makefile`, `deploy/base/app.yaml`, `docs/getting-started.md` and `docs/deployment.md`.
3. After the merge: `git tag -a vX.Y.Z -m "vX.Y.Z: <summary>"`, push the tag, `gh release create vX.Y.Z`, then `make deploy`.
