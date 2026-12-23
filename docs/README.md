# Vault Manager documentation

Start with the [README](../README.md) to run the vault. Each page below covers **one topic**. Pick the group that fits what you're doing.

## Using the vault

| Page | Read it to… |
|---|---|
| [Getting started](getting-started.md) | run the vault locally, with or without HTTPS |
| [Admin UI](admin-ui.md) | manage applications, secrets, credentials and the audit log |
| [Onboarding](onboarding.md) | bring a team or service onto the vault, from request to go-live |
| [Consumer integration](consumer-integration.md) | read secrets from your service (Spring Boot, Java, Node.js, Python, Kubernetes) |
| [Kubernetes access](kubernetes-access.md) | let pods read their secrets with their own identity, with no client ID or secret to store |

## Running the vault

| Page | Read it to… |
|---|---|
| [Configuration](configuration.md) | look up any setting (the only list of them) |
| [Deployment](deployment.md) | run the container image in Kubernetes, or in kind |
| [Deploying on AWS](deploy-aws.md) | set up ALB, ACM, RDS and Secrets Manager |
| [Deploying on your own server](deploy-own-server.md) | set up nginx, systemd, a certificate and a firewall |
| [Database](database.md) | see how the vault gets its PostgreSQL database from PGaas in Kubernetes |
| [Production](production.md) | go through the checklist, verify a deployment, know the limitations |
| [Troubleshooting](troubleshooting.md) | fix a common problem |

## How it works

| Page | Read it to… |
|---|---|
| [Architecture](architecture.md) | see the components, the data model and how credentials are scoped |
| [Encryption and HTTPS](encryption-and-https.md) | understand every encryption layer, the in-browser protocol and the keys |
| [API](api.md) | call any endpoint |
| [Development](development.md) | find your way around the code, run the tests, change the schema |

## How these pages are organised

The pages follow the SOLID principles, applied to writing:

- **Single responsibility.** Each page covers one topic. Facts don't repeat: a setting is described only in
  [configuration.md](configuration.md), and an endpoint only in [api.md](api.md). Other pages link to them.
- **Open for extension.** A new feature gets a new page and a new row above, so existing pages don't need rewriting.
- **Same shape everywhere.** Every page opens with what it covers, then gives steps or tables, then a *See also* line.
- **Separate audiences.** Users, operators and developers each have their own group, so nobody has to read past what
  they don't need.
- **Depend on the source of truth.** Pages describe behaviour and link to the reference pages; they don't copy
  defaults that could drift.

Screenshots are in [screenshots/](screenshots/). Every value in them is a dummy.
