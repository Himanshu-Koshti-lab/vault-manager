# Encryption and HTTPS

Every layer of encryption in Vault Manager: what each one protects, how the in-browser encryption works, and how the
keys are managed. Setting up HTTPS is covered in [getting-started.md](getting-started.md#https-on-your-machine)
(locally), [deploy-aws.md](deploy-aws.md) and [deploy-own-server.md](deploy-own-server.md). The settings are in
[configuration.md](configuration.md#http-and-https).

## Encryption layers at a glance

| Layer | Protects | How |
|---|---|---|
| **HTTPS (TLS 1.2 / 1.3)** | *Everything* on the network: logins, secret values sent by the admin, client credentials, and secrets returned to consumer apps | TLS ends at the load balancer, at nginx, or in Spring Boot itself (`tls` profile). HSTS tells browsers never to use plain HTTP |
| **Require HTTPS** | Mistakes: a client or proxy accidentally using `http://` | With `VAULT_REQUIRE_HTTPS=true`, every request that didn't arrive over HTTPS gets `403 HTTPS_REQUIRED` |
| **In-browser encryption** | Admin passwords and secret values *inside* the HTTPS connection: after TLS ends, in proxies, load balancers, request logs and APM tools | RSA-OAEP-256 + AES-256-GCM envelope, bound to one target, with a single-use nonce ([below](#how-in-browser-encryption-works)) |
| **Encryption at rest** | Secret values in the database and in backups | AES-256-GCM with the master key (`VAULT_MASTER_KEY`), bound to application, environment and key |
| **BCrypt (cost 12)** | Admin password and client secrets | One-way hash. The original can't be recovered, only checked |
| **Database TLS** | Traffic between the vault and PostgreSQL | `sslmode=verify-full` ([below](#encrypting-the-database-connection)) |

```
 Browser ──HTTPS──▶ ALB / nginx ──(HTTP or HTTPS)──▶ Vault backend ──TLS──▶ PostgreSQL
   │                    │                                │
   │ password / value   │ sees only the encrypted        │ decrypts with the transport key,
   │ encrypted in the   │ envelope, even where TLS       │ then encrypts with the master key
   │ browser            │ has ended                      │ before storing
```

## What each layer protects against, and what it doesn't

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
| An attacker who controls the vault server, or has both the database and `VAULT_MASTER_KEY` | ❌ | Out of scope. Protect the host and keep the master key elsewhere ([keys](#managing-the-keys)) |
| Malicious JavaScript in the admin page (a compromised build or XSS) | ❌ | Keep the build pipeline and dependencies trusted |
| Brute force against login or client secrets | ⚠️ partly | BCrypt slows it down. Add rate limiting at the load balancer or WAF ([AWS](deploy-aws.md#step-5-load-balancer), [own server](deploy-own-server.md#step-6-nginx-etcnginxsites-availablevault-manager)) |

**HTTPS is required. In-browser encryption is extra defence on top of it, not a replacement.** Without
HTTPS, an attacker who can change traffic could serve a modified admin page that skips the encryption.

**HSTS.** API responses sent over HTTPS include `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
Add the same header for the UI in nginx or CloudFront.

## How in-browser encryption works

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

## Encrypting the database connection

| Setup | Setting |
|---|---|
| Same machine, bound to `127.0.0.1` | TLS optional (traffic doesn't leave the host) |
| Separate database server | `?sslmode=verify-full&sslrootcert=/path/ca.pem`. Turn on `ssl = on` in `postgresql.conf` and use `hostssl` lines in `pg_hba.conf` |
| AWS RDS | `?sslmode=verify-full&sslrootcert=/opt/vault-manager/rds-ca.pem`, with `rds.force_ssl=1` |

Use `verify-full`, not `require`: `require` encrypts but doesn't check *who* you're talking to.

## Managing the keys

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

## Consumer applications and HTTPS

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
