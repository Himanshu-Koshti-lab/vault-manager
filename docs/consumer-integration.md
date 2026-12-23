# Integrating a consumer application with Vault Manager

This guide shows how a backend service (a *consumer application*) reads its secrets from Vault Manager
at startup. It covers Spring Boot, plain Java, Node.js, Python and shell / Docker.

> Every URL, client id and client secret below is a **dummy value** from the demo seed data.

---

## Contents

1. [How it works](#1-how-it-works)
2. [Get credentials for your application](#2-get-credentials-for-your-application)
3. [Consumer API](#3-consumer-api)
4. [Spring Boot (recommended)](#4-spring-boot-recommended)
5. [Plain Java (no dependencies)](#5-plain-java-no-dependencies)
6. [Node.js](#6-nodejs)
7. [Python](#7-python)
8. [Shell, Docker and Kubernetes](#8-shell-docker-and-kubernetes)
9. [Rotating secrets and credentials](#9-rotating-secrets-and-credentials)
10. [Troubleshooting](#10-troubleshooting)
11. [Checklist](#11-checklist)

---

## 1. How it works

```
 consumer app (order-service, prod)                      Vault Manager
 ──────────────────────────────────                      ─────────────
 startup
   │  GET /api/v1/secrets?keys=DB_URL,DB_PASSWORD
   │  X-Vault-Client-Id:     order-service-prod
   │  X-Vault-Client-Secret: ••••••••             ──▶  1. check the secret against its BCrypt hash
   │                                                   2. find the app + env this credential belongs to
   │                                                   3. decrypt the requested values (AES-256-GCM)
   │  {"secrets":{"DB_URL":"…","DB_PASSWORD":"…"},  ◀──  4. record the read in the audit log
   │   "missing":[]}
   ▼
 keeps the secrets in memory, then starts serving traffic
```

> **In Kubernetes you can skip the credential:** the `vault-agent` init container signs in with the pod's own identity.
> See [kubernetes-access.md](kubernetes-access.md). The rest of this page is for a client ID and secret.

Your application needs **three values**:

| Variable | Example (dummy) | Meaning |
|---|---|---|
| `VAULT_URL` | `http://localhost:8080` (dev) / `https://vault.example.com` (real) | Host URL of Vault Manager. **Always `https://` outside local development** |
| `VAULT_CLIENT_ID` | `order-service-prod` | Identifies the application **and** the environment |
| `VAULT_CLIENT_SECRET` | `dummy-prod-client-secret` | Shown only once, when the credential is generated |

> 🔒 **Use HTTPS.** The client secret travels in every request and the secrets come back in the response,
> so outside local development `VAULT_URL` must start with `https://`. With `VAULT_REQUIRE_HTTPS=true` the
> vault rejects plain HTTP (`403 HTTPS_REQUIRED`). If the vault uses an internal CA, see
> [encryption-and-https.md](encryption-and-https.md#consumer-applications-and-https) for how
> to trust it in Java, Node.js and Python. Never turn off certificate checks.

**The environment comes from the credential, not from your code.** Each credential belongs to one
application and one environment. Deploy the same build with the `…-dev` credential in dev and the
`…-prod` credential in prod. A dev credential can never read qa or prod secrets.

---

## 2. Get credentials for your application

1. Log in to the admin UI (`http://localhost:5173`).
2. Create the application, for example `payment-service`, or open an existing one.
3. Pick the environment in the header (**dev**, **qa** or **prod**) and add the secrets your service needs on the
   **Secrets** tab.
4. On the **Credentials** tab, click **Generate credential**.
5. Copy the **Client ID** and **Client secret** now. The secret is stored as a BCrypt hash and
   **can't be shown again**.
6. Store them in your deployment platform's secret store (Kubernetes Secret, CI/CD variables, systemd
   credentials, and so on). **Never commit them to git.**

Repeat steps 3–6 for each environment.

---

## 3. Consumer API

### Authentication

Send **one** of these on every request:

```http
X-Vault-Client-Id: order-service-prod
X-Vault-Client-Secret: dummy-prod-client-secret
```

```http
Authorization: Basic base64("order-service-prod:dummy-prod-client-secret")
```

### Endpoints

| Method | Path | Use |
|---|---|---|
| `GET` | `/api/v1/secrets` | Every secret of this application and environment |
| `GET` | `/api/v1/secrets?keys=A,B,C` | Only the listed keys |
| `POST` | `/api/v1/secrets/fetch` with body `{"keys":["A","B"]}` | Only the listed keys; better for long lists |
| `GET` | `/api/v1/secrets/{key}` | One key, including its version |

### Responses

Several keys:

```json
{
  "application": "order-service",
  "environment": "prod",
  "secrets": {
    "DB_PASSWORD": "dummy-prod-db-password",
    "DB_URL": "jdbc:postgresql://prod-db.example.internal:5432/orders"
  },
  "missing": []
}
```

One key:

```json
{ "application": "order-service", "environment": "prod", "key": "DB_PASSWORD",
  "value": "dummy-prod-db-password", "version": 3 }
```

Keys you asked for that don't exist come back in `missing`. Treat a non-empty `missing` list as a
startup failure.

| Status | Meaning |
|---|---|
| `200` | OK. The response has `Cache-Control: no-store` |
| `401` | Wrong client id or secret, or the credential has been disabled or revoked |
| `404` | Single-key request for a key that doesn't exist |

### Quick test with curl

```bash
curl -s "http://localhost:8080/api/v1/secrets?keys=DB_URL,DB_PASSWORD" \
  -H "X-Vault-Client-Id: order-service-dev" \
  -H "X-Vault-Client-Secret: dummy-dev-client-secret"
```

---

## 4. Spring Boot (recommended)

The best approach for Spring Boot is an **`EnvironmentPostProcessor`**. It runs **before** the
application context is created and adds the vault secrets as the highest-priority property source.
That means you can use ordinary `${KEY}` placeholders anywhere: `application.yml`, `@Value`, or
`@ConfigurationProperties`. The rest of your code doesn't need to know about the vault.

Tested with Spring Boot 3.5 and Java 21.

### 4.1 Dependencies

`spring-boot-starter` and Jackson are usually already on the classpath. If not, add:

```xml
<dependency>
    <groupId>com.fasterxml.jackson.core</groupId>
    <artifactId>jackson-databind</artifactId>
</dependency>
```

The HTTP call uses the JDK's built-in `java.net.http.HttpClient`, so no other library is needed.

### 4.2 `VaultEnvironmentPostProcessor.java`

```java
package com.example.orders.vault;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Loads secrets from Vault Manager BEFORE the application context starts and exposes them as a
 * high-priority property source, so ${KEY} placeholders resolve from the vault.
 *
 * Properties:
 *   vault.enabled        default true (set false for unit tests / offline work)
 *   vault.url            e.g. http://localhost:8080
 *   vault.client-id      e.g. order-service-dev
 *   vault.client-secret  inject via env var VAULT_CLIENT_SECRET - never commit it
 *   vault.keys           optional comma-separated list; empty = load all secrets of the app/env
 */
public class VaultEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment env, SpringApplication application) {
        if (!env.getProperty("vault.enabled", Boolean.class, true)) return;

        String url = env.getRequiredProperty("vault.url");
        String clientId = env.getRequiredProperty("vault.client-id");
        String clientSecret = env.getRequiredProperty("vault.client-secret");
        String keys = env.getProperty("vault.keys", "");

        try {
            String query = keys.isBlank() ? "" : "?keys=" + URLEncoder.encode(keys, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/api/v1/secrets" + query))
                    .header("X-Vault-Client-Id", clientId)
                    .header("X-Vault-Client-Secret", clientSecret)
                    .timeout(Duration.ofSeconds(10))
                    .GET().build();
            HttpResponse<String> res = HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) {
                throw new IllegalStateException("Vault returned HTTP " + res.statusCode() + ": " + res.body());
            }

            JsonNode body = new ObjectMapper().readTree(res.body());
            if (!body.path("missing").isEmpty()) {
                throw new IllegalStateException("Secrets missing in vault: " + body.get("missing"));
            }

            Map<String, Object> props = new LinkedHashMap<>();
            body.get("secrets").properties().forEach(e -> props.put(e.getKey(), e.getValue().asText()));
            env.getPropertySources().addFirst(new MapPropertySource("vault-manager", props));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while loading secrets from vault", e);
        } catch (Exception e) {
            // Fail fast: an app that cannot get its secrets should not start half-configured.
            throw new IllegalStateException("Could not load secrets from Vault Manager at " + url, e);
        }
    }

    @Override
    public int getOrder() {
        // Run after application.yml and env vars are loaded, so the vault.* settings are available.
        return Ordered.LOWEST_PRECEDENCE;
    }
}
```

### 4.3 Register it

Spring Boot finds post-processors through `spring.factories`.
Create `src/main/resources/META-INF/spring.factories`:

```properties
org.springframework.boot.env.EnvironmentPostProcessor=com.example.orders.vault.VaultEnvironmentPostProcessor
```

> Spring Boot 4 moved this interface to `org.springframework.boot.EnvironmentPostProcessor`. If you're
> on Boot 4, use that name in both the import and `spring.factories`.

### 4.4 `application.yml`

```yaml
vault:
  url: ${VAULT_URL:http://localhost:8080}
  client-id: ${VAULT_CLIENT_ID}
  client-secret: ${VAULT_CLIENT_SECRET}
  keys: DB_URL,DB_USERNAME,DB_PASSWORD,PAYMENT_API_KEY   # leave out to load everything

spring:
  datasource:
    url: ${DB_URL}              # ← resolved from the vault
    username: ${DB_USERNAME}
    password: ${DB_PASSWORD}

payment:
  api-key: ${PAYMENT_API_KEY}
```

### 4.5 Use the values in code

Nothing vault-specific is needed:

```java
@Service
public class PaymentClient {
    private final String apiKey;

    public PaymentClient(@Value("${payment.api-key}") String apiKey) {
        this.apiKey = apiKey;
    }
}
```

### 4.6 Run it

```bash
export VAULT_URL=http://localhost:8080
export VAULT_CLIENT_ID=order-service-prod
export VAULT_CLIENT_SECRET=dummy-prod-client-secret
./mvnw spring-boot:run
```

If the vault can't be reached, the credential is wrong, or a key is missing, the application **won't
start**, and the error message says why.

### 4.7 Tests and local development

Turn the vault off in unit tests and supply the values directly:

```yaml
# src/test/resources/application-test.yml
vault:
  enabled: false
DB_URL: jdbc:h2:mem:test
DB_USERNAME: sa
DB_PASSWORD: ""
PAYMENT_API_KEY: test-key
```

---

## 5. Plain Java (no dependencies)

Works on JDK 11 and later. Use a JSON library such as Jackson or Gson to parse the response.

```java
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

public class VaultClient {
    public static String fetchSecretsJson(String... keys) throws Exception {
        String url = System.getenv("VAULT_URL");
        String query = keys.length == 0 ? ""
                : "?keys=" + URLEncoder.encode(String.join(",", keys), StandardCharsets.UTF_8);

        HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/api/v1/secrets" + query))
                .header("X-Vault-Client-Id", System.getenv("VAULT_CLIENT_ID"))
                .header("X-Vault-Client-Secret", System.getenv("VAULT_CLIENT_SECRET"))
                .timeout(Duration.ofSeconds(10))
                .GET().build();

        HttpResponse<String> res = HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) {
            throw new IllegalStateException("Vault returned " + res.statusCode() + ": " + res.body());
        }
        return res.body(); // {"application":…,"environment":…,"secrets":{…},"missing":[…]}
    }
}
```

---

## 6. Node.js

Node 18 and later have `fetch` built in.

```js
// vault.mjs
export async function loadSecrets(keys = []) {
  const res = await fetch(`${process.env.VAULT_URL}/api/v1/secrets/fetch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Vault-Client-Id': process.env.VAULT_CLIENT_ID,
      'X-Vault-Client-Secret': process.env.VAULT_CLIENT_SECRET,
    },
    body: JSON.stringify({ keys }),
  })
  if (!res.ok) throw new Error(`Vault returned ${res.status}: ${await res.text()}`)
  const { secrets, missing } = await res.json()
  if (missing.length) throw new Error(`Missing secrets: ${missing.join(', ')}`)
  return secrets
}
```

```js
// server.mjs — load before starting the app
import { loadSecrets } from './vault.mjs'

const secrets = await loadSecrets(['DB_URL', 'PAYMENT_API_KEY'])
Object.assign(process.env, secrets)          // optional: expose as env vars

const { startServer } = await import('./app.mjs')
startServer()
```

---

## 7. Python

Uses only the standard library and HTTP Basic auth.

```python
import base64
import json
import os
import urllib.request


def load_secrets(*keys: str) -> dict:
    url = os.environ["VAULT_URL"]
    query = f"?keys={','.join(keys)}" if keys else ""
    token = base64.b64encode(
        f"{os.environ['VAULT_CLIENT_ID']}:{os.environ['VAULT_CLIENT_SECRET']}".encode()
    ).decode()

    req = urllib.request.Request(f"{url}/api/v1/secrets{query}")
    req.add_header("Authorization", f"Basic {token}")
    with urllib.request.urlopen(req, timeout=10) as res:
        body = json.load(res)

    if body["missing"]:
        raise RuntimeError(f"Missing secrets: {body['missing']}")
    return body["secrets"]


SECRETS = load_secrets("DB_URL", "DB_PASSWORD")
```

With `requests`:

```python
import requests

res = requests.get(
    f"{VAULT_URL}/api/v1/secrets",
    params={"keys": "DB_URL,DB_PASSWORD"},
    auth=(VAULT_CLIENT_ID, VAULT_CLIENT_SECRET),
    timeout=10,
)
res.raise_for_status()
secrets = res.json()["secrets"]
```

---

## 8. Shell, Docker and Kubernetes

### Container entrypoint that exports secrets as environment variables

This works for any language. It needs `curl` and `jq` in the image.

```bash
#!/bin/sh
# entrypoint.sh
set -eu

# VAULT_KEYS: the keys this service needs, for example DB_URL,DB_PASSWORD. Leave it out to load everything.
body=$(curl -sSf --max-time 10 "$VAULT_URL/api/v1/secrets${VAULT_KEYS:+?keys=$VAULT_KEYS}" \
  -H "X-Vault-Client-Id: $VAULT_CLIENT_ID" \
  -H "X-Vault-Client-Secret: $VAULT_CLIENT_SECRET") \
  || { echo "Could not load secrets from Vault Manager" >&2; exit 1; }

exports=$(printf '%s' "$body" | jq -er '
  if (.missing | length) > 0 then error("Secrets missing in vault: \(.missing | join(", "))")
  else .secrets | to_entries[] | "export \(.key)=\(.value | @sh)" end') \
  || { echo "Vault Manager did not return the secrets this service needs" >&2; exit 1; }

eval "$exports"
exec "$@"
```

The container stops with exit code 1 if the vault can't be reached, the credential is refused, no secrets come back,
or a key in `VAULT_KEYS` is missing. Set `VAULT_KEYS`: without it the vault can't know that a key is missing.

Keep the two steps separate. In `eval "$(curl … | jq …)"` a failed `curl` goes unnoticed, even with `set -e`, and the
app starts without its secrets.

Keys become environment variable names, so this script needs keys made of letters, digits and `_` that don't start
with a digit (`DB_PASSWORD`, not `spring.datasource.password`).

```dockerfile
COPY entrypoint.sh /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
CMD ["java", "-jar", "/app/app.jar"]
```

### Docker Compose

```yaml
services:
  order-service:
    image: order-service:latest
    environment:
      VAULT_URL: http://vault-manager:8080
      VAULT_CLIENT_ID: order-service-dev
      VAULT_CLIENT_SECRET: ${ORDER_SERVICE_VAULT_SECRET}   # from your shell or an .env file that isn't committed
```

### Kubernetes

Store only the vault credential in a Kubernetes Secret. Every other secret comes from the vault.

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: order-service-vault
type: Opaque
stringData:
  VAULT_CLIENT_ID: order-service-prod
  VAULT_CLIENT_SECRET: dummy-prod-client-secret
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-service
spec:
  template:
    spec:
      containers:
        - name: order-service
          image: order-service:latest
          env:
            - name: VAULT_URL
              value: http://vault-manager.infra-dev.svc:8080   # Service "vault-manager" in namespace "infra-dev" (deploy/)
            - name: VAULT_KEYS                                 # read by entrypoint.sh above
              value: DB_URL,DB_PASSWORD
          envFrom:
            - secretRef:
                name: order-service-vault
```

The service's namespace needs the same `env` label as the vault's (`env: dev` for `infra-dev`): the NetworkPolicy
`allow-same-environment` lets no other namespace connect. See
[onboarding.md](onboarding.md#5-step-3-admin-generates-credentials-and-hands-them-over).

---

## 9. Rotating secrets and credentials

**Changing a secret value**, for example a new database password:

1. Update the value in the admin UI. Its version goes up by one.
2. Restart or redeploy the consumer service. It reads secrets only at startup.
3. Check the **Audit log** to confirm the service read the new version.

**Rotating a client credential** without downtime:

1. Generate a **new** credential for the same application and environment.
2. Deploy the service with the new `VAULT_CLIENT_ID` and `VAULT_CLIENT_SECRET`.
3. Once **Last used** on the old credential stops changing, **Disable** it, then **Revoke** it.

If a credential leaks, revoke it at once. Any service using it can no longer start; running instances
keep the secrets they already loaded.

---

## 10. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `401 Valid client credentials required` | Wrong id or secret, credential disabled or revoked, or a header name typo | Check the values and the credential status in the UI. Generate a new credential if the secret is lost |
| `missing: ["X"]` | Key not created in this environment, or different capitalisation (keys are case-sensitive) | Add the key in the correct environment (the switch in the application's header) |
| Values from the wrong environment | Wrong credential deployed | Check `environment` in the response. It comes from the credential |
| Startup is slow (~0.2 s per call) | BCrypt check of the client secret, which is slow on purpose | Fetch everything in **one** call at startup and keep it in memory |
| `403 HTTPS_REQUIRED` | `VAULT_URL` uses `http://` | Switch to `https://` |
| `PKIX path building failed` / `CERTIFICATE_VERIFY_FAILED` | Vault certificate is from a CA your runtime doesn't trust | Trust the CA ([encryption-and-https.md §10](encryption-and-https.md#consumer-applications-and-https)) |
| `Connection refused` / timeout | Vault unreachable from this network. In Kubernetes: the service's namespace doesn't have the vault's `env` label | Check `VAULT_URL`, DNS and firewall rules, and `kubectl get ns --show-labels`. The service is meant to fail at startup in this case |
| Spring: `Could not resolve placeholder 'DB_URL'` | Post-processor not registered, or `vault.enabled=false` | Check `META-INF/spring.factories` and the class name in it |

The **Audit log** page in the admin UI shows every read (`SECRETS_READ`) and every failed attempt
(`CLIENT_AUTH_FAILED`), with the client id. Start there.

---

## 11. Checklist

- [ ] One credential **per application per environment**. Never share credentials between services.
- [ ] `VAULT_CLIENT_SECRET` comes from the platform's secret store, not from git or the image.
- [ ] Secrets are fetched **once at startup**, in **one** request, and kept in memory.
- [ ] The service **fails fast** if the vault can't be reached or `missing` isn't empty.
- [ ] Secret values are **never logged**, not even at debug level.
- [ ] Ask only for the keys you need (`keys=`), so a leaked credential exposes as little as possible.
- [ ] Use `https://` for `VAULT_URL` outside local development, and keep certificate checks on.
