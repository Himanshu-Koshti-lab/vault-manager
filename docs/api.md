# API

Every Vault Manager endpoint. All responses are JSON. Errors look like this:
`{"status":404,"error":"Not Found","message":"Secret 'X' not found","timestamp":"…"}`

🔒 marks an **encrypted payload**, `{"keyId","encryptedKey","iv","ciphertext"}`, never plain text. Plain values are
refused with `400 MALFORMED_REQUEST`. The format is in
[encryption-and-https.md](encryption-and-https.md#how-in-browser-encryption-works).

## Auth

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/auth/transport-key` | | Public key and a single-use nonce for in-browser encryption. Public, `no-store` |
| POST | `/api/auth/login` | `{"username","password":🔒}` | → `{"token","username","expiresAt"}` |
| GET | `/api/auth/dev-login` | | Whether one-click sign-in is on: `{"enabled":true,"username"}` or `{"enabled":false}`. Public |
| POST | `/api/auth/dev-login` | | Signs in as the admin with no password; the response is the same as for login. `404` unless `VAULT_DEV_LOGIN` is on (profile `dev`). **Development only** |
| GET | `/api/auth/me` | | The signed-in admin |
| POST | `/api/auth/change-password` | `{"passwords":🔒}` (`currentPassword`, `newPassword`) | `204` |

## Admin

Send `Authorization: Bearer <token>`. `{env}` is `dev`, `qa` or `prod`.

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/admin/applications` | | Applications, with secret counts per environment |
| POST | `/api/admin/applications` | `{"name","description"}` | `201` |
| GET | `/api/admin/applications/{id}` | | The application |
| DELETE | `/api/admin/applications/{id}` | | `204`; also deletes its secrets and credentials |
| GET | `/api/admin/applications/{id}/envs/{env}/secrets` | | **Metadata only:** key, version, updatedAt, updatedBy |
| POST | `/api/admin/applications/{id}/envs/{env}/secrets` | `{"key","value":🔒}` | `201`, metadata |
| PUT | `/api/admin/applications/{id}/envs/{env}/secrets/{key}` | `{"value":🔒}` | Metadata (version + 1) |
| DELETE | `/api/admin/applications/{id}/envs/{env}/secrets/{key}` | | `204` |
| GET | `/api/admin/applications/{id}/envs/{env}/credentials` | | Client IDs, status, last used |
| POST | `/api/admin/applications/{id}/envs/{env}/credentials` | `{"label"}` (optional) | `201`, `{"clientId","clientSecret",…}`. **The secret is shown only once** |
| PATCH | `/api/admin/applications/{id}/credentials/{clientId}` | `{"enabled":false}` | `204` |
| DELETE | `/api/admin/applications/{id}/credentials/{clientId}` | | `204` (revoke) |
| GET | `/api/admin/kubernetes` | | `{"enabled","audience"}`: whether pods can sign in with Kubernetes tokens |
| GET | `/api/admin/applications/{id}/envs/{env}/kubernetes-access` | | Access rules: id, namespace, serviceAccount, enabled, last used |
| POST | `/api/admin/applications/{id}/envs/{env}/kubernetes-access` | `{"namespace","serviceAccount"}` | `201`, the rule. `409` if the ServiceAccount already has one |
| PATCH | `/api/admin/applications/{id}/kubernetes-access/{ruleId}` | `{"enabled":false}` | `204` |
| DELETE | `/api/admin/applications/{id}/kubernetes-access/{ruleId}` | | `204` |
| GET | `/api/admin/audit?limit=100` | | The latest audit events (at most 500) |
| GET | `/api/admin/audit/page?page=0&size=25&q=&actorType=&env=&action=` | | One page, newest first: `{"items","page","size","totalItems","totalPages","actions"}` |

**Audit page parameters:**
- `page` starts at 0. `size` is at most 100.
- The filters are optional:
  - `q` searches the actor, action, application and details.
  - `actorType` is `admin` or `client`.
  - `env` is `dev`, `qa` or `prod`.
  - `action` is an exact action name.

## Consumer

For backend services. Send the client credentials as `X-Vault-Client-Id` and `X-Vault-Client-Secret` headers, or
with HTTP Basic auth. Pods can send `Authorization: Bearer <ServiceAccount token>` instead
([kubernetes-access.md](kubernetes-access.md)): `403 KUBERNETES_ACCESS_DENIED` means no enabled rule, and
`503 KUBERNETES_UNAVAILABLE` that the vault could not check the token. Responses are sent with `Cache-Control: no-store`.

| Method | Path | Response |
|---|---|---|
| GET | `/api/v1/secrets[?keys=A,B]` | `{"application","environment","secrets":{…},"missing":[…]}` |
| POST | `/api/v1/secrets/fetch` | The same; the body is `{"keys":["A","B"]}` |
| GET | `/api/v1/secrets/{key}` | `{"application","environment","key","value","version"}` |

Code for each language is in [consumer-integration.md](consumer-integration.md).

## Validation

| Field | Rule | Example |
|---|---|---|
| Application name | `^[a-z0-9][a-z0-9-]{1,62}$` | `order-service` |
| Secret key | `^[A-Za-z0-9._-]{1,128}$` | `DB_PASSWORD`, `spring.datasource.password` |
| Secret value | 1–4000 characters | |

## Health

`/actuator/health`, `/actuator/health/liveness` and `/actuator/health/readiness` are public, and answer over plain
HTTP even with `VAULT_REQUIRE_HTTPS=true`.
