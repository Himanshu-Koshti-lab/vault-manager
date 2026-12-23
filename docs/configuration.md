# Configuration

Every setting Vault Manager reads. This is the **only** list of them; the other pages link here. The defaults in
`backend/src/main/resources/application.yml` are **dummies**. Override each one with an environment variable.

## Keys and admin

| Env var | Default (dummy) | What it sets |
|---|---|---|
| `VAULT_MASTER_KEY` | base64 of `dummy-master-key-32-bytes-long!!` | **The AES-256 key, 32 bytes in base64.** Generate with `openssl rand -base64 32` |
| `VAULT_JWT_SECRET` | `dummy-jwt-signing-secret-…` | HMAC key for admin sessions (at least 32 characters). Generate with `openssl rand -base64 48` |
| `VAULT_JWT_EXPIRY_MINUTES` | `60` | How long an admin session lasts |
| `VAULT_ADMIN_USERNAME` | `admin` | The first admin, created only if missing |
| `VAULT_ADMIN_PASSWORD` | `Admin@123` | Its password, stored as BCrypt |
| `VAULT_SEED_DEMO` | `true` (`false` with `dev`) | Seed the `order-service` demo data. **Set `false` in production** |
| `VAULT_DEV_LOGIN` | `false` (`true` with `dev`) | The sign-in page offers **Sign in as admin**, no password (`POST /api/auth/dev-login`). **Development only** |

> 🔑 **Keep the master key safe.** If you lose `VAULT_MASTER_KEY`, every stored secret is lost. If you change it,
> stored secrets can no longer be decrypted: the vault still starts, but reads fail. Keep it outside the database, for
> example in a KMS, an HSM or your platform's secret store ([key management](encryption-and-https.md#managing-the-keys)).

## HTTP and HTTPS

| Env var | Default | What it sets |
|---|---|---|
| `PORT` | `8080` (`8443` with the `tls` profile) | HTTP port |
| `VAULT_BIND_ADDRESS` | `0.0.0.0` | Use `127.0.0.1` when nginx runs on the same machine |
| `VAULT_REQUIRE_HTTPS` | `false` (`true` with `tls`) | Refuse requests that didn't arrive over HTTPS (`403 HTTPS_REQUIRED`). **Set `true` in every real deployment.** The health endpoints are exempt |
| `VAULT_FORWARD_HEADERS` | `native` | Trust `X-Forwarded-Proto` and `X-Forwarded-For` from a proxy. Only private addresses are trusted (10/8, 172.16/12, 192.168/16, 100.64/10, 169.254/16, 127/8, and IPv6 loopback, link-local and ULA) |
| `SERVER_TOMCAT_REMOTEIP_INTERNALPROXIES` | private ranges | A regular expression for proxy addresses, if your load balancer is outside the private ranges |
| `SPRING_PROFILES_ACTIVE=dev` | off | A developer machine: one-click admin sign-in and no demo app (`application-dev.yml`). `scripts/vault.sh` and the kind dev overlay set it. **Never in a real deployment** |
| `SPRING_PROFILES_ACTIVE=tls` | off | Spring Boot handles TLS itself: port 8443, TLS 1.3/1.2, HTTP/2, and the certificate reloads when its files change |
| `VAULT_TLS_CERT` | `../certs/dev-cert.pem` | PEM certificate **chain**, server certificate first (with `tls`) |
| `VAULT_TLS_KEY` | `../certs/dev-key.pem` | PEM private key (with `tls`) |
| `VAULT_CORS_ORIGINS` | `http://localhost:5173,https://localhost:5173` | Origins allowed to call the admin API. Only needed when the UI is on another origin |

> ⚠️ **Forwarded headers can be faked.** A request counts as HTTPS if it comes from a trusted address with
> `X-Forwarded-Proto: https`. Make sure **only your proxy or load balancer can reach the backend port**. Otherwise
> any machine on the same private network could fake that header.

## In-browser encryption

| Env var | Default | What it sets |
|---|---|---|
| `VAULT_TRANSPORT_KEY_ROTATION_HOURS` | `168` | How often a new transport key pair is generated |
| `VAULT_TRANSPORT_NONCE_TTL_SECONDS` | `300` | How long a nonce stays valid |

## Kubernetes access

Pods sign in with their ServiceAccount token ([kubernetes-access.md](kubernetes-access.md)).

| Env var | Default | What it sets |
|---|---|---|
| `VAULT_KUBERNETES_AUTH` | `false` (`true` in `deploy/`) | Accept Kubernetes tokens on `/api/v1/**` |
| `VAULT_KUBERNETES_AUDIENCE` | `vault-manager` | The audience a token must be issued for. Change it if one cluster runs several vaults |
| `VAULT_KUBERNETES_API_URL` | `https://kubernetes.default.svc` | The Kubernetes API that checks the tokens |
| `VAULT_KUBERNETES_TOKEN_FILE` | the pod's own token | The vault's token for that API; it needs `create` on `tokenreviews`. Blank with `kubectl proxy` |
| `VAULT_KUBERNETES_CA_FILE` | the pod's cluster CA | CA of that API. Blank for plain HTTP or a public certificate |

## Database

| Env var | Default (dummy) | What it sets |
|---|---|---|
| `VAULT_DB_URL` | `jdbc:postgresql://localhost:5434/vault` | PostgreSQL JDBC URL. Add `?sslmode=verify-full&sslrootcert=…` for TLS ([details](encryption-and-https.md#encrypting-the-database-connection)) |
| `VAULT_DB_USER` / `VAULT_DB_PASSWORD` | `vault` / `vault_dummy_password` | The database login. In Kubernetes they come from PGaas ([database.md](database.md)) |
| `VAULT_DB_POOL_SIZE` | `10` | Maximum database connections |

## Admin UI

Set these at build time, in `frontend/.env` (see `.env.example`) or as Docker build args:

| Var | What it sets |
|---|---|
| `VITE_API_BASE_URL` | The backend URL, when the UI is hosted separately. Leave it empty with the Vite proxy, a reverse proxy, or the container image |
| `VITE_PUBLIC_VAULT_URL` | The vault URL shown in the "Use from a backend" snippet. Default: the UI's own origin |

*See also:* [production.md](production.md) · [deployment.md](deployment.md)
