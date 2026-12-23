# Kubernetes access: no stored credential

A pod can read its secrets with the identity Kubernetes already gives it, instead of a client ID and secret. Nobody
creates, hands over, stores or rotates a credential. This page covers how it works, how to set it up, and its limits.

Outside Kubernetes (your machine, a plain server, CI), use a client ID and secret as before
([consumer-integration.md](consumer-integration.md)). Both work side by side.

## How it works

```mermaid
sequenceDiagram
    autonumber
    participant K as Kubernetes
    participant A as vault-agent (init container)
    participant V as Vault Manager
    participant App as your app

    K->>A: mounts a short-lived ServiceAccount token (audience "vault-manager")
    A->>V: GET /api/v1/secrets?keys=… (Authorization: Bearer token)
    V->>K: TokenReview: is this token genuine, and meant for me?
    K-->>V: yes, system:serviceaccount:product-dev:falcon
    V->>V: access rule: product-dev/falcon → app falcon, env dev
    V-->>A: only that application's secrets for that environment
    A->>A: writes one file per key to an in-memory volume, exits 0
    K->>App: starts the app, which reads /vault/secrets
```

- **The token** is issued by Kubernetes for this pod, only for the vault, and expires after 10 minutes. It can't be used
  on the Kubernetes API, and Kubernetes refuses it once the pod is gone.
- **The rule** ties one ServiceAccount to one application and one environment, like a client credential does.
- **The secrets** live in a memory-backed volume of the pod. They are not written to a Kubernetes Secret or to disk.

## Set it up

### 1. Admin: allow the ServiceAccount

Open the application, pick the environment, and on the **Kubernetes access** tab click **Add ServiceAccount**. Enter the
namespace and the ServiceAccount the pods run as. The name `default` is refused: every pod that names no ServiceAccount
runs as it.

![The Kubernetes access tab: rules and the manifest to copy](screenshots/17-kubernetes-access.png)

### 2. Team: add the agent to the Deployment

Give the service its own ServiceAccount. The tab shows this manifest with your names filled in:

```yaml
spec:
  serviceAccountName: payment-service
  securityContext: {runAsNonRoot: true, runAsUser: 10001, runAsGroup: 10001, fsGroup: 10001}
  initContainers:
    - name: vault-agent
      image: vault-agent:1.0.0
      env:
        - {name: VAULT_URL, value: "http://vault-manager.infra-dev.svc:8080"}
        - {name: VAULT_KEYS, value: "DB_URL,DB_PASSWORD"}
      volumeMounts:
        - {name: vault-token, mountPath: /var/run/secrets/vault, readOnly: true}
        - {name: vault-secrets, mountPath: /vault/secrets}
  containers:
    - name: app
      volumeMounts:
        - {name: vault-secrets, mountPath: /vault/secrets, readOnly: true}
  volumes:
    - name: vault-token
      projected:
        sources:
          - serviceAccountToken: {path: token, audience: vault-manager, expirationSeconds: 600}
    - name: vault-secrets
      emptyDir: {medium: Memory}
```

The files are readable by the pod's user and group only, so the app must run with the same user or `fsGroup`. The
namespace also needs the vault's `env` label ([onboarding.md](onboarding.md#5-step-3-admin-generates-credentials-and-hands-them-over)).
In kind, build and load the image once with `make agent-image`.

### 3. Team: read the files

| Stack | How |
|---|---|
| Spring Boot | `spring.config.import: "configtree:/vault/secrets/"`. Then `${DB_PASSWORD}` works everywhere, with no other code |
| Node.js | `for (const f of fs.readdirSync(dir)) process.env[f] = fs.readFileSync(path.join(dir, f), 'utf8')`, before the rest of the configuration is read |
| Python | `{p.name: p.read_text() for p in pathlib.Path("/vault/secrets").iterdir()}` |
| Anything else | Read the file named after the key |

## Agent settings

| Env var | Default | What it sets |
|---|---|---|
| `VAULT_URL` | (required) | The vault's address |
| `VAULT_KEYS` | every secret | Comma-separated keys. Name them: only then can the agent tell that one is missing |
| `VAULT_TIMEOUT` | `60` | Seconds to keep trying while the vault is unreachable or answers 5xx |
| `VAULT_SECRETS_DIR` | `/vault/secrets` | Where the files go |
| `VAULT_TOKEN_FILE` | `/var/run/secrets/vault/token` | The projected token |
| `VAULT_CA_FILE` | system CAs | An internal CA, for an `https://` vault |

The agent exits with code 1, and the app does not start, when access is refused, a key is missing, or the timeout
passes. It logs the names of the keys, never their values.

## Vault settings

Off by default; `deploy/` turns it on. The settings are in [configuration.md](configuration.md#kubernetes-access). The
vault's ServiceAccount needs `create` on `tokenreviews` and nothing else in the cluster (`deploy/base/kubernetes-auth.yaml`).

To try it with a vault on your machine, let `kubectl proxy` reach the cluster with your own login. The proxy gives every
program on your machine that access, so stop it afterwards.

```bash
kubectl proxy --port=8001 &
VAULT_KUBERNETES_AUTH=true VAULT_KUBERNETES_API_URL=http://127.0.0.1:8001 \
  VAULT_KUBERNETES_TOKEN_FILE= VAULT_KUBERNETES_CA_FILE= scripts/vault.sh start

TOKEN=$(kubectl -n product-dev create token <serviceaccount> --audience vault-manager)
curl -s "http://localhost:8080/api/v1/secrets?keys=DB_URL" -H "Authorization: Bearer $TOKEN" | jq '{application, environment, missing}'
```

## What to know before using it

- **Creating pods means reading secrets.** Anyone who can create pods, or tokens, in a namespace can use its
  ServiceAccounts. Limit that with RBAC, and don't mix teams in one namespace.
- **Startup only.** A changed secret reaches the app at its next restart.
- **One cluster.** The vault trusts the cluster it asks. Pods of another cluster need a client ID and secret.
- **The vault and the Kubernetes API must be up** when a pod starts. Running pods are not affected.
- **HTTPS.** Token and secrets travel in this request, so outside the cluster network use `https://`.

## Troubleshooting

`kubectl -n <namespace> logs <pod> -c vault-agent` says why the app did not start.

| Message | Cause | Fix |
|---|---|---|
| `No enabled access rule for ServiceAccount a/b (HTTP 403)` | No rule, or it is disabled | Add or enable it on the **Kubernetes access** tab. The audit log has a `K8S_AUTH_FAILED` row |
| `HTTP 401` | Kubernetes refuses the token, its audience is not `vault-manager`, or sign-in is off on this vault | Check `audience` in the volume, and `VAULT_KUBERNETES_AUTH` |
| `The vault cannot reach Kubernetes … (HTTP 503)` | The TokenReview call failed | See the vault's log. Usually the ClusterRoleBinding is missing |
| `not in the vault: X` | The key does not exist in this environment | Add it on the **Secrets** tab |
| `cannot reach http://…` | Wrong address, or the namespace has no `env` label | Check `VAULT_URL` and `kubectl get ns --show-labels` |
| App: `EACCES` / permission denied | The app runs as another user than the agent | Set the same `runAsUser`, or an `fsGroup`, for the pod |

*See also:* [consumer-integration.md](consumer-integration.md) · [encryption-and-https.md](encryption-and-https.md) · [api.md](api.md#consumer)
