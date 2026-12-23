# Architecture

The components, what each table stores, and how a credential is limited to one application and environment.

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

In the container image, the backend also serves the built UI on the same port, so the UI and the API share one
origin ([deployment.md](deployment.md#container-image)).

## Data model

| Table | Stores |
|---|---|
| `applications` | `order-service`, `payment-service`, … |
| `secrets` | `(application, environment, key)` → the **AES-GCM encrypted** value, its version, and who updated it when |
| `client_credentials` | `clientId` and the **BCrypt hash** of its secret, bound to one `(application, environment)` |
| `kubernetes_access` | Kubernetes ServiceAccounts, each bound to one `(application, environment)`. No credential ([details](kubernetes-access.md)) |
| `admin_users` | Username and the **BCrypt hash** of the password |
| `audit_events` | Who did what and when; never the secret values |
| `transport_keys`, `used_nonces` | Key pairs and used nonces for the in-browser encryption ([details](encryption-and-https.md#keys-and-nonces-with-several-instances)) |

## Credential scoping

A client credential belongs to **exactly one application and one environment**. The `order-service-dev` credential
can read only the **dev** secrets of **order-service**: not `qa`, not `prod`, and not another application's secrets.

So the same build runs everywhere: deploy it with the dev credential in dev and the prod credential in prod.

## Why both BCrypt and AES?

- **BCrypt is a one-way hash.** Nobody can turn a hash back into the original, the vault included. That suits values
  that only need to be **checked**: the admin password and every client secret (cost 12).
- **Secret values must be returned** to the services that need them, so they can't be hashed. They are **encrypted**
  with AES-256-GCM using the master key (`VAULT_MASTER_KEY`). The `application|environment|key` triple is bound in as
  associated data, so an encrypted value copied to another row can't be decrypted.

Either way, the database never holds a plain-text secret or password, and the admin UI never receives a secret value.

*See also:* [encryption-and-https.md](encryption-and-https.md) · [development.md](development.md#schema-migrations)
