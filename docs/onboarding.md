# Onboarding a team to Vault Manager

Use this guide when a team wants a service to read its secrets from Vault Manager. It covers the steps
from the first request to go-live, who does each step, and how to look after the service later.

The code for each language is in **[consumer-integration.md](consumer-integration.md)**. This guide links
to it rather than repeating it.

> Every URL, client id and client secret below is a **dummy value**.

---

## Contents

1. [Roles](#1-roles)
2. [Before you start](#2-before-you-start)
3. [Step 1: Request access](#3-step-1-request-access)
4. [Step 2: Admin creates the application and secrets](#4-step-2-admin-creates-the-application-and-secrets)
5. [Step 3: Admin generates credentials and hands them over](#5-step-3-admin-generates-credentials-and-hands-them-over)
6. [Step 4: Team integrates the service](#6-step-4-team-integrates-the-service)
7. [Step 5: Verify in dev, then promote](#7-step-5-verify-in-dev-then-promote)
8. [Go-live checklist](#8-go-live-checklist)
9. [Day-2 operations](#9-day-2-operations)
10. [Offboarding a service](#10-offboarding-a-service)
11. [FAQ](#11-faq)

---

## 1. Roles

| Role | Who | Does |
|---|---|---|
| **Vault admin** | Platform team (holds the admin UI login) | Creates applications, enters secret values, generates and revokes credentials, reads the audit log |
| **Service team** | The team that owns the consumer service | Lists the secrets it needs, stores the client credential in its platform, writes the startup code |

There is a single admin account. Service teams **don't** log in to the admin UI. They get a
client credential for each environment, and that credential can only **read** their own secrets.

---

## 2. Before you start

The service team should know:

* **The application name.** Lowercase letters, digits and `-`, 2–63 characters, for example `payment-service`.
  Use the name the service already has in git and in deployments.
* **The environments** it runs in: `dev`, `qa`, `prod`.
* **The secret keys** it needs, for example `DB_URL`, `DB_PASSWORD`, `STRIPE_API_KEY`. Keys can use
  `A-Z a-z 0-9 . _ -` and are **case-sensitive**. Use exactly the names your config refers to
  (`${DB_PASSWORD}` in Spring needs a key called `DB_PASSWORD`).
* **Where its runtime secrets live**: a Kubernetes Secret, CI/CD variables, systemd credentials, and so on.
  The client credential goes there.

What belongs in the vault: passwords, API keys, tokens, connection strings with credentials in them.
What doesn't: plain settings such as feature flags, timeouts or public URLs. Keep those in normal config.

---

## 3. Step 1: Request access

The service team sends the vault admin a request. A template:

```text
Application:   payment-service
Owner team:    Payments (contact: <name / channel>)
Environments:  dev, qa, prod
Secret keys:   DB_URL, DB_USERNAME, DB_PASSWORD, STRIPE_API_KEY
Runs on:       Kubernetes, namespace "payments"
Value source:  dev/qa values from <person>; prod values from <person> at go-live
```

**Never put secret values in the request**, a ticket or a chat message. The admin gets the values over
an agreed private channel, or the person who owns a value types it into the admin UI next to the admin.

---

## 4. Step 2: Admin creates the application and secrets

In the admin UI:

1. **Applications → New application.** Enter the name and a short description that names the owner team.
2. Open the application and pick the **DEV** tab.
3. **Add secret** for each key. The value is encrypted in the browser before it is sent and stored
   AES-256-GCM encrypted. Nobody can read it back through the UI, the admin included.
4. Repeat for **QA** and **PROD**. Every environment has its own values. Use different values in each:
   a dev database password should never also be the prod one.

> Because values are write-only, keep the original of each value with its real owner (the database
> team, the vendor portal, and so on). If you need it again, get it from there, not from the vault.

---

## 5. Step 3: Admin generates credentials and hands them over

**Does the service run in the vault's Kubernetes cluster?** Then no credential is needed: add its ServiceAccount on the
**Kubernetes access** tab, and the team follows [kubernetes-access.md](kubernetes-access.md) instead of steps 3 and 4.

Otherwise, for **each** environment the service runs in:

1. Pick the environment in the application's header, open the **Credentials** tab and click **Generate
   credential**. Add a label such as `payments k8s`.
2. Copy the **client ID** (for example `payment-service-dev-3f9a1c2b`) and the **client secret**. The
   secret is shown **once only**: it is stored as a BCrypt hash.
3. Hand both over **privately**: a password manager share, or put them straight into the team's secret
   store. Not email, not chat, not the ticket.

Then send the team the non-secret details:

```text
VAULT_URL        https://vault.example.com    (in-cluster: see below)
VAULT_CLIENT_ID  payment-service-dev-3f9a1c2b
Keys created:    DB_URL, DB_USERNAME, DB_PASSWORD, STRIPE_API_KEY
```

Which `VAULT_URL` to use:

| Where the service runs | `VAULT_URL` |
|---|---|
| Local development | `http://localhost:8080` (or `https://localhost:8443` with `scripts/vault.sh start --https`) |
| Same Kubernetes cluster as the vault (`deploy/`) | `http://vault-manager.infra-dev.svc:8080` (namespace `infra-<env>`) |
| Anywhere else | The vault's public `https://` URL |

**In the same cluster, check the namespace label first.** The NetworkPolicy `allow-same-environment` in
`infra-<env>` accepts connections only from namespaces with the same `env` label. `product-dev` already has
`env=dev`. For another namespace, such as `payments`, the platform team adds it:

```bash
kubectl get namespace payments --show-labels
kubectl label namespace payments env=dev
```

Without the label, requests to the vault time out or are refused. The label opens every app in `infra-dev` to that
namespace, not only the vault, so agree on it with the platform team.

The credential decides the application **and** the environment. A `…-dev-…` credential can only
read dev secrets of that one application. One credential per application per environment;
never share one between services.

---

## 6. Step 4: Team integrates the service

1. **Store the credential** in the platform's secret store as `VAULT_CLIENT_ID` and `VAULT_CLIENT_SECRET`.
   Set `VAULT_URL` as plain config. For Kubernetes:

   ```bash
   kubectl -n payments create secret generic payment-service-vault \
     --from-literal=VAULT_CLIENT_ID=payment-service-dev-3f9a1c2b \
     --from-literal=VAULT_CLIENT_SECRET='<secret>'
   ```

   and load it with `envFrom: [{secretRef: {name: payment-service-vault}}]`.

2. **Add the startup code** for your stack from [consumer-integration.md](consumer-integration.md):

   | Stack | Section |
   |---|---|
   | Spring Boot | [§4 `EnvironmentPostProcessor`](consumer-integration.md#4-spring-boot-recommended): `${DB_PASSWORD}` placeholders just work |
   | Plain Java | [§5](consumer-integration.md#5-plain-java-no-dependencies) |
   | Node.js | [§6](consumer-integration.md#6-nodejs) |
   | Python | [§7](consumer-integration.md#7-python) |
   | Anything in a container | [§8 entrypoint script](consumer-integration.md#8-shell-docker-and-kubernetes) |

3. Follow these rules in the code:
   * Fetch **once at startup**, in **one** request, and keep the values in memory. Each request does a
     BCrypt check, which takes about 0.2 s on purpose.
   * Ask only for the keys you need (`?keys=…`).
   * **Fail fast**: stop startup on any non-200 response or a non-empty `missing` list.
   * **Never log** secret values, not even at debug level.

---

## 7. Step 5: Verify in dev, then promote

1. Test the credential before deploying:

   ```bash
   curl -s "$VAULT_URL/api/v1/secrets?keys=DB_URL,DB_PASSWORD" \
     -H "X-Vault-Client-Id: $VAULT_CLIENT_ID" \
     -H "X-Vault-Client-Secret: $VAULT_CLIENT_SECRET" | jq '{application, environment, missing}'
   ```

   Expect your application name, `"environment": "dev"` and `"missing": []`. (This prints only the
   metadata, so the values don't land in your shell history or terminal.)

2. Deploy the service to dev and check that it starts.
3. Ask the admin to check the **Audit log**: there should be a `SECRETS_READ` row for your client ID,
   and no `CLIENT_AUTH_FAILED` rows.
4. Repeat for **qa**, then **prod**, each with its own credential. The build doesn't change between
   environments; only the credential does.

---

## 8. Go-live checklist

- [ ] Application exists, and every key the service needs is set in **prod**, with prod-only values.
- [ ] A **prod** credential was generated for this service only, and is stored in the prod secret store.
- [ ] `VAULT_URL` is `https://` (or the in-cluster Service), and certificate checks are on. If the vault
      uses an internal CA, the runtime trusts it ([encryption-and-https.md §10](encryption-and-https.md#consumer-applications-and-https)).
- [ ] The service fails at startup if the vault is unreachable, a key is missing or it gets a 401.
- [ ] No secret values in logs, git, container images or tickets.
- [ ] A test deploy produced a `SECRETS_READ` audit row for the prod client ID.
- [ ] The owner team and a contact are in the application's description.

---

## 9. Day-2 operations

**Changing a secret value** (for example a new database password):

1. Owner gives the admin the new value privately. The admin **Updates** the secret; its version goes up.
2. Team restarts or redeploys the service, which reads secrets only at startup.
3. Admin checks the audit log for a new `SECRETS_READ` from that client ID.

For database passwords, have both the old and the new password valid while you switch, then remove the
old one once every instance has restarted.

**Adding a key:** the admin adds it to every environment **before** the team deploys code that needs it.
Otherwise the service fails at startup with that key in `missing`.

**Rotating a client credential** with no downtime:

1. Admin generates a **new** credential for the same application and environment.
2. Team deploys with the new values.
3. When **Last used** on the old credential stops changing, the admin **Disables** it, then **Revokes** it.

**A credential has leaked:** the admin revokes it straight away, then generates a new one. Running
instances keep the values they already loaded, but new instances can't start until they have the new
credential. Rotate every secret value the leaked credential could read, too.

---

## 10. Offboarding a service

1. Team removes the service and its `VAULT_*` settings from every environment.
2. Admin **Revokes** each of the application's credentials and checks the audit log shows no more reads.
3. Admin **Deletes** the application. This also deletes all its secrets and credentials, and **can't be
   undone**.
4. Owners of the underlying resources (databases, vendor accounts) rotate or remove those values too.

---

## 11. FAQ

**Can my team log in and see our secrets?**
No. Values are write-only in the UI, and the only way to read them is with a client credential, which
is meant for the service, not for people.

**We lost the client secret.**
It can't be recovered. Ask the admin to generate a new credential and revoke the old one.

**Can one credential read dev and prod?**
No. Each credential is bound to one application and one environment.

**Do we need the vault at runtime, or only at startup?**
Only at startup. If the vault is down, running instances carry on, but new ones can't start.

**What does an error mean?**
See the [troubleshooting table](consumer-integration.md#10-troubleshooting). The common ones are
`401` (wrong or revoked credential), `missing: [...]` (key not set in this environment, or different
capitalisation) and `403 HTTPS_REQUIRED` (`VAULT_URL` uses `http://`).
