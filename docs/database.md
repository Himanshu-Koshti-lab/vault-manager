# Vault Manager's database: PostgreSQL from PGaas

In Kubernetes, Vault Manager does not run its own database. 1.6.0 started with an empty one: data from the
PostgreSQL that earlier versions ran in the namespace is not carried over. It gets a PostgreSQL database,
`vault-manager-dev-host-request-db`, from [PGaas](https://github.com/Himanshu-Koshti-lab/PGaas) through
**pgaas-agent**, which runs as a sidecar in its pod, in the namespace `infra-dev`. The full design, for any app, is in
PGaas's [docs/database-setup.md](https://github.com/Himanshu-Koshti-lab/PGaas/blob/main/docs/database-setup.md).

**No app code changed.** The agent's Secret has `SPRING_DATASOURCE_URL`, `_USERNAME` and `_PASSWORD`;
`deploy/base/app.yaml` maps them to the `VAULT_DB_*` variables the app already reads.

**Local development stays separate:** `docker compose up -d` runs a PostgreSQL on port 5434 with dummy keys. A
local run could not decrypt the cluster's secrets without the cluster's master key, and that key should not leave
the cluster.

## pgaas-agent as a sidecar

pgaas-agent runs **in Vault Manager's pod**, as a native sidecar (an init container with `restartPolicy: Always`), not as a
Deployment of its own. It starts first; on the very first start Vault Manager waits for the Secret `vault-manager-db` that the agent
writes once PGaas delivers. Every Vault Manager pod has its own agent; any of them can receive the delivery, and the
credentials stay the same when an agent asks again.

- **Only the agent has a Kubernetes token.** The pod runs as the ServiceAccount `vault-manager-pgaas-agent` with
  `automountServiceAccountToken: false`; the projected volume `agent-sa` (token, CA, namespace) is mounted into the
  agent container alone.
- **The registry address did not change.** The Service `vault-manager-pgaas-agent` selects the Vault Manager pods and forwards its port
  8080 to the sidecar's port 9080 (not 8080: the agent shares the pod's network with the app), so
  `http://vault-manager-pgaas-agent.infra-dev.svc.cluster.local:8080` still works.
- **The Service also routes to pods that are not Ready yet** (`publishNotReadyAddresses`). A pod is Ready only when
  the app is, and the app needs the Secret first: without this a first install could never receive the delivery.
- Logs: `kubectl -n infra-dev logs deploy/vault-manager -c pgaas-agent`.


## Setting it up (once)

```mermaid
flowchart TD
    A["PGaas repo: registry/databases.json lists<br/>vault-manager / dev → vault-manager-pgaas-agent"] --> B["PGaas admin: Registry →<br/>issue token for vault-manager/dev"]
    B --> C["make pgaas-token<br/>(Secret vault-manager-pgaas-token, not echoed)"]
    C --> D["make deploy"]
    D --> E["agent writes Secret<br/>vault-manager-db"]
    E --> F["the pod starts;<br/>Flyway creates the schema"]
    F --> OK(["Vault Manager on PGaas ✓"])
```

## What happens on `make deploy`

```mermaid
sequenceDiagram
    autonumber
    participant M as make deploy
    participant Agent as pgaas-agent (sidecar)
    participant PGaas
    participant S as Secret vault-manager-db
    participant App as Vault Manager container
    participant PG as PostgreSQL

    M->>Agent: kubectl apply -k deploy/overlays/dev
    Note over Agent,App: one pod: the agent starts first
    Note over App: CreateContainerConfigError:<br/>waiting for vault-manager-db
    Agent->>PGaas: POST /api/v1/databases/vault-manager/dev (token)
    PGaas-->>Agent: 202
    PGaas->>PG: create vault-manager-dev-host-request-db + its login (if missing)
    PGaas->>Agent: signed credentials
    Agent->>S: write SPRING_DATASOURCE_URL / _USERNAME / _PASSWORD
    S-->>App: mapped to VAULT_DB_URL / _USER / _PASSWORD → containers start
    App->>PG: Flyway: create or validate the schema
```

## Why this is safe for a vault

| Concern | Answer |
|---|---|
| Can PGaas admins read secrets? | No. The database holds AES-GCM ciphertext and BCrypt hashes; the master key stays in `vault-manager-secrets` in this namespace. |
| Who can connect to the database? | Only Vault Manager's own login. `CONNECT` is revoked from everyone else; PGaas's monitor can only read statistics. |
| Is the database password exposed? | No. PGaas generates it and delivers it signed to the agent; nobody types or copies it. |
| What if the agent or PGaas restarts? | The pods keep running with their Secret. The agent asks again and gets the same credentials. |
| What about backups? | They contain only ciphertext and hashes. Keep a copy of `VAULT_MASTER_KEY` outside the cluster, or a backup cannot be decrypted. |

## Troubleshooting

```bash
kubectl -n infra-dev logs deploy/vault-manager -c pgaas-agent
make status        # ends with "database: vault-manager-dev-host-request-db" once delivered
```

| Symptom | Do this |
|---|---|
| Agent log: `PGaas answered 403 … not in registry` | the registry entry is not merged yet, or PGaas has not read it (**sync now**) |
| Agent log: `PGaas answered 401` | wrong or revoked token: get a new one, then `make pgaas-token` |
| Pods start but secrets fail to decrypt | `VAULT_MASTER_KEY` changed. Restore the original key in `vault-manager-secrets` |
