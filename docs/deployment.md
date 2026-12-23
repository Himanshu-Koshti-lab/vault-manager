# Deployment

How to build and run the Vault Manager container image, what Kubernetes needs from it, and how the local kind
setup works. Step-by-step guides for [AWS](deploy-aws.md) and [your own server](deploy-own-server.md) are separate
pages. The settings are in [configuration.md](configuration.md).

## Container image

The root `Dockerfile` builds one image. The backend serves the REST API (admin and consumer) and the built admin UI
on port 8080, on the same origin, so no CORS settings are needed.

- Client-side routes such as `/apps/3` get `index.html`.
- UI pages get a Content-Security-Policy, `X-Frame-Options: DENY` and HSTS.
- Hashed assets are cached for a year, and `index.html` is always revalidated.

```bash
docker build -t vault-manager:3.0.0 .
docker compose --profile app up -d --build   # PostgreSQL + Vault Manager → http://localhost:8080
```

- The `app` compose profile is opt-in, so `docker compose up -d` still starts only PostgreSQL.
- Stop `scripts/vault.sh` first, because its backend also uses port 8080.
- Compose uses the dummy secrets, so it is for local use only.
- The image build doesn't run the tests, because Testcontainers needs Docker. Run them in CI.

**Without the image:** build the UI with `cd frontend && npm run build` (output in `frontend/dist`). Serve `dist/` from
any static host or nginx, and proxy `/api` to the backend. Or set `VITE_API_BASE_URL` at build time and add the UI's
origin to `VAULT_CORS_ORIGINS`.

## Kubernetes requirements

| | |
|---|---|
| **Port** | `8080` (`PORT`): the UI, the admin API and the consumer API |
| **Probes** | Liveness `GET /actuator/health/liveness`, readiness `GET /actuator/health/readiness`. Both answer over plain HTTP even with `VAULT_REQUIRE_HTTPS=true` |
| **User** | UID/GID `10001`, so `runAsNonRoot: true` works. With `readOnlyRootFilesystem: true`, mount an `emptyDir` at `/tmp` |
| **Secrets** | `VAULT_MASTER_KEY`, `VAULT_JWT_SECRET`, `VAULT_ADMIN_PASSWORD` and `VAULT_DB_PASSWORD`, from a Secret |
| **Settings** | `VAULT_DB_URL`, `VAULT_SEED_DEMO=false`, `VAULT_REQUIRE_HTTPS=true` |
| **Build arg** (optional) | `VITE_PUBLIC_VAULT_URL`, if services reach the vault at a different address from the UI |
| **Memory** | The JVM sizes its heap to 60 % of the memory limit, so set one (512 Mi here). The image also uses the serial GC, the C1 compiler only and 512 KiB thread stacks (`JAVA_TOOL_OPTIONS` in the `Dockerfile`): about 250–350 MiB in use |

- **TLS:** terminate it at the Ingress. The backend trusts `X-Forwarded-Proto` from private-network addresses, which
  include the Ingress controller's pod IP, so `VAULT_REQUIRE_HTTPS=true` works behind it. With that on, the UI is
  refused over plain HTTP too.
- **Browser crypto:** the UI encrypts passwords and values with Web Crypto, which browsers allow only over HTTPS or on
  `localhost`. So `kubectl port-forward` works (with `VAULT_REQUIRE_HTTPS` off), but a plain-HTTP Ingress doesn't.
- **Replicas:** the backend is stateless. Admin sessions are JWTs, and the transport key pairs are in the database,
  so any replica can serve any request. Flyway and the first-start seeding each take a database lock, so replicas can
  start together. Every replica needs the same `VAULT_MASTER_KEY` and `VAULT_JWT_SECRET`.

## kind

`deploy/` runs Vault Manager in a local [kind](https://kind.sigs.k8s.io/) cluster (`KIND_CLUSTER`, default `learn`).
It goes into the namespace `infra-<env>`, shared with PGaas and the other infra apps. `ENV` picks the environment,
default `dev`: `make deploy ENV=dev`. Its database comes from the PGaas of the same environment: see
[database.md](database.md) for the setup and the flow.

| Command | Does |
|---|---|
| `make pgaas-token` | Once: store the PGaas app token (it isn't shown) |
| `make deploy` | Build the image → load it into kind → create secrets → apply → wait for the agent and the app |
| `make agent-image` | Build `vault-agent`, the init container other apps use, and load it into kind |
| `make port-forward` | Serve the vault at http://localhost:8103 |
| `make admin-password` | Print the generated admin password |
| `make status` | Show pods, services, and which database was delivered |
| `make undeploy` | Delete Vault Manager, its keys and its token. The shared namespace and the database in PGaas stay |

`make deploy` needs PGaas running in the cluster, and the `pgaas-agent` image (`make agent-image` in the PGaas repo).

| File | Creates |
|---|---|
| `deploy/base/` | What runs in every environment, without a namespace ([Kustomize](https://kubectl.docs.kubernetes.io/references/kustomize/), built into `kubectl`) |
| `deploy/overlays/<env>/` | `dev` (the only environment): the namespace `infra-<env>` (labels `group: infra`, `env: <env>`), and the PGaas of that environment for pgaas-agent. Each overlay's `namespace.yaml` also holds the namespace's shared objects, identical in every repo of the group: the NetworkPolicy `allow-same-environment` (only pods of namespaces with the same `env` label may connect), a ResourceQuota and container defaults (LimitRange). `make port-forward` serves it on 8103 |
| `deploy/base/app.yaml` | ConfigMap `vault-manager-config`, Service `vault-manager`, and a Deployment with 2 replicas (1 in dev, by the overlay) spread over nodes, reading its database from `vault-manager-db` |
| `deploy/base/kubernetes-auth.yaml` | A ClusterRole and binding that let the vault check the tokens of pods (TokenReview), for [Kubernetes access](kubernetes-access.md) |
| `deploy/base/pgaas-agent.yaml` | pgaas-agent: its ServiceAccount, a Role that may write only `vault-manager-db`, its Service (the registry address) and Deployment |

**Secrets.** `make secrets` (run by `make deploy`) creates the Secret `vault-manager-secrets` once, with a random
master key, JWT secret and admin password. It never regenerates it, because a new master key couldn't decrypt the
secrets already stored. Keep a copy of `VAULT_MASTER_KEY` outside the cluster if the data matters.

The dev overlay sets `SPRING_PROFILES_ACTIVE=dev` and `VAULT_SEED_DEMO=false`: the vault starts with no applications, and
the sign-in page offers **Sign in as admin** without a password, so never use it for real secrets. The base alone would
seed the demo application. `VAULT_REQUIRE_HTTPS` is off because port-forward is plain HTTP.

**Moving from the `vault-manager` namespace:** versions up to 1.6.0 ran in their own namespace. In `infra-dev`
Vault Manager starts fresh, with a new master key and an empty database from the new PGaas; nothing is carried over.
Remove the old one with `kubectl delete namespace vault-manager`.

*See also:* [production.md](production.md) · [database.md](database.md)

## Monitoring

The monitoring stack (monitoring-infrastructure, one instance in `infra-dev`) reads `/actuator/prometheus` on port 8080 in every
environment: the pod template's `prometheus.io/*` annotations opt in, and each namespace's NetworkPolicy
`allow-monitoring` lets only that Prometheus in. The endpoint needs no login and holds counters and timings only.
Like the health checks it answers over plain HTTP; every other path still needs HTTPS. Logs (stdout) and container CPU/memory are collected without any setting. In Grafana: dashboard *Kubernetes
apps*, app `vault-manager`.
