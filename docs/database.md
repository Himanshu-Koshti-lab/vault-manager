# Vault Manager's database: PostgreSQL from PGaas

In Kubernetes, Vault Manager does not run its own database. It gets a PostgreSQL database,
`vault-manager-dev-host-request-db`, from [PGaas](https://github.com/Himanshu-Koshti-lab/PGaas) through
**pgaas-agent**, which runs next to it in the `vault-manager` namespace. The full design, for any app, is in
PGaas's [docs/database-setup.md](https://github.com/Himanshu-Koshti-lab/PGaas/blob/main/docs/database-setup.md).

**No app code changed.** The agent's Secret has `SPRING_DATASOURCE_URL`, `_USERNAME` and `_PASSWORD`;
`deploy/20-app.yaml` maps them to the `VAULT_DB_*` variables the app already reads.

**Local development stays separate:** `docker compose up -d` runs a PostgreSQL on port 5434 with dummy keys. A
local run could not decrypt the cluster's secrets without the cluster's master key, and that key should not leave
the cluster.

## Setting it up (once)

```mermaid
flowchart TD
    A["PGaas repo: registry/databases.json lists<br/>vault-manager / dev → vault-manager-pgaas-agent"] --> B["PGaas admin: Registry →<br/>issue token for vault-manager/dev"]
    B --> C["make pgaas-token<br/>(Secret vault-manager-pgaas-token, not echoed)"]
    C --> Q{"Existing install with<br/>its own Postgres (≤ 1.5.0)?"}
    Q -- "no (new install)" --> D["make deploy"]
    Q -- "yes" --> MV["make move-to-pgaas<br/>(once, see below)"]
    MV --> OK
    D --> E["agent writes Secret<br/>vault-manager-db"]
    E --> F["2 pods start;<br/>Flyway creates the schema"]
    F --> OK(["Vault Manager on PGaas ✓"])
```

## What happens on `make deploy`

```mermaid
sequenceDiagram
    autonumber
    participant M as make deploy
    participant Agent as vault-manager-pgaas-agent
    participant PGaas
    participant S as Secret vault-manager-db
    participant App as Vault Manager pods (×2)
    participant PG as PostgreSQL

    M->>M: check-moved: refuse if an old Postgres<br/>still holds the data
    M->>Agent: apply 30-pgaas-agent.yaml
    M->>App: apply 20-app.yaml
    Note over App: CreateContainerConfigError:<br/>waiting for vault-manager-db
    Agent->>PGaas: POST /api/v1/databases/vault-manager/dev (token)
    PGaas-->>Agent: 202
    PGaas->>PG: create vault-manager-dev-host-request-db + its login (if missing)
    PGaas->>Agent: signed credentials
    Agent->>S: write SPRING_DATASOURCE_URL / _USERNAME / _PASSWORD
    S-->>App: mapped to VAULT_DB_URL / _USER / _PASSWORD → containers start
    App->>PG: Flyway: create or validate the schema
```

## Moving an existing install (`make move-to-pgaas`)

Up to 1.5.0 the data lived in a PostgreSQL StatefulSet in the namespace. The move copies it, proves the copy is
identical, and only then switches:

```mermaid
flowchart TD
    S0["make move-to-pgaas"] --> S1["start pgaas-agent;<br/>wait for Secret vault-manager-db"]
    S1 --> G1{"PGaas database<br/>already has tables?"}
    G1 -- yes --> STOP1(["stop: never overwrite"])
    G1 -- no --> S2["scale Vault Manager to 0<br/>(no writes while copying)"]
    S2 --> S3["pg_dump (old Postgres) | psql (PGaas)<br/>one transaction, --no-owner"]
    S3 --> G2{"row count + checksum<br/>of every table equal?"}
    G2 -- no --> BACK(["restart on the OLD database;<br/>nothing switched"])
    G2 -- yes --> S4["label namespace pgaas/database=moved"]
    S4 --> S5["apply deploy/: pods start on PGaas<br/>(same VAULT_MASTER_KEY)"]
    S5 --> DONE(["done; old Postgres kept as a fallback"])
    S3 -. "any error" .-> BACK
```

The kind cluster was moved this way: all 8 tables matched (15 secrets, 3 client credentials, 22 audit events,
…), the demo client read the same 5 decrypted secrets before and after, and new audit events went to PGaas
while the old database stayed unchanged.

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
kubectl -n vault-manager logs deploy/vault-manager-pgaas-agent
make status        # ends with "database: vault-manager-dev-host-request-db" once delivered
```

| Symptom | Do this |
|---|---|
| `make deploy`: "still keeps its data in its own Postgres" | run `make move-to-pgaas` once |
| Agent log: `PGaas answered 403 … not in registry` | the registry entry is not merged yet, or PGaas has not read it (**sync now**) |
| Agent log: `PGaas answered 401` | wrong or revoked token: get a new one, then `make pgaas-token` |
| Pods start but secrets fail to decrypt | `VAULT_MASTER_KEY` changed. Restore the original key in `vault-manager-secrets` |
