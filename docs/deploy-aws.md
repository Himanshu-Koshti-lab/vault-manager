# Deploying on AWS

A production setup on AWS: an Application Load Balancer with an ACM certificate, the vault in private subnets, RDS
for PostgreSQL, and the keys in Secrets Manager. The settings are explained in [configuration.md](configuration.md).

> Every hostname, password and key below is a **placeholder**. Replace `vault.example.com` with your domain.

## Architecture

```
                 Route 53: vault.example.com
                            │
                  ┌─────────▼──────────┐   ACM certificate, TLS 1.3/1.2
   Internet ────▶ │ Application Load   │   :80  → redirect to :443
                  │ Balancer (public)  │   :443 → target group
                  │ + AWS WAF (opt.)   │   adds X-Forwarded-Proto: https
                  └─────────┬──────────┘
                            │ HTTP :80 (UI) / :8080 (API), private subnets only
                  ┌─────────▼──────────┐
                  │ EC2 / ECS tasks    │  nginx (UI) + vault backend
                  │ VAULT_REQUIRE_     │  VAULT_REQUIRE_HTTPS=true
                  │ HTTPS=true         │  secrets from Secrets Manager
                  └─────────┬──────────┘
                            │ TLS (sslmode=verify-full)
                  ┌─────────▼──────────┐
                  │ RDS PostgreSQL 17  │  rds.force_ssl=1, encrypted with KMS
                  └────────────────────┘
```

## Step 1: Certificate (ACM)

1. **ACM → Request certificate → Public**, domain `vault.example.com`, **DNS validation**.
2. If the domain is in Route 53, click **Create records in Route 53**. ACM renews the certificate
   automatically.

## Step 2: Network and security groups

| Security group | Inbound | Source |
|---|---|---|
| `vault-alb-sg` | 443, 80 | `0.0.0.0/0`, or better, your office or VPN ranges |
| `vault-app-sg` | 8080 (API), 80 (UI nginx) | **`vault-alb-sg` only** |
| `vault-db-sg` | 5432 | **`vault-app-sg` only** |

Put the app and the database in **private subnets**. Only the ALB goes in public subnets.

> Tomcat trusts `X-Forwarded-Proto` only from private addresses (10/8, 172.16/12, 192.168/16, 100.64/10).
> Standard VPC ranges are covered. If your VPC uses a non-private range, set
> `SERVER_TOMCAT_REMOTEIP_INTERNALPROXIES` to a regular expression matching your ALB subnets.

## Step 3: Database (RDS for PostgreSQL 17)

* Turn on **storage encryption** (KMS) and automated backups.
* Parameter group: `rds.force_ssl = 1` (the default on PostgreSQL 15 and later).
* Download the RDS CA bundle to the app host:
  `curl -o /opt/vault-manager/rds-ca.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
* `VAULT_DB_URL=jdbc:postgresql://<rds-endpoint>:5432/vault?sslmode=verify-full&sslrootcert=/opt/vault-manager/rds-ca.pem`

## Step 4: Application secrets (Secrets Manager or SSM Parameter Store)

Store these as **SecureString** or Secrets Manager secrets, encrypted with KMS. **Never bake them into the
image or AMI:**

| Secret | Generate with |
|---|---|
| `VAULT_MASTER_KEY` | `openssl rand -base64 32` |
| `VAULT_JWT_SECRET` | `openssl rand -base64 48` |
| `VAULT_DB_PASSWORD` | RDS-managed password, or `openssl rand -base64 24` |
| `VAULT_ADMIN_PASSWORD` | Your choice. Change it after the first login |

* **ECS:** reference them in the task definition's `secrets` section (`valueFrom` = secret ARN). The task
  execution role needs `secretsmanager:GetSecretValue` and `kms:Decrypt`.
* **EC2:** load them at boot into `/etc/vault-manager/vault.env` (mode `600`) with the AWS CLI and the
  instance role, then use the systemd unit from the [own-server guide](deploy-own-server.md#step-5-systemd-service-etcsystemdsystemvault-managerservice).

Also set `VAULT_REQUIRE_HTTPS=true` and `VAULT_SEED_DEMO=false`.

## Step 5: Load balancer

1. **Target group** `vault-api`: HTTP, port 8080, health check path **`/actuator/health`**, success code 200.
   (This endpoint stays open over HTTP for exactly this purpose.)
2. **Target group** `vault-ui` (if nginx serves the UI on the same hosts): HTTP, port 80, health check `/`.
3. **Listener HTTPS :443:**
   * certificate: the ACM certificate;
   * security policy: **`ELBSecurityPolicy-TLS13-1-2-2021-06`** (TLS 1.3 and 1.2 only);
   * rule `/api/*` → `vault-api`; default → `vault-ui`.
4. **Listener HTTP :80:** a single action, **Redirect to HTTPS :443 (301)**. Browsers are redirected;
   API clients must always use `https://`.
5. **Attributes:** turn on *Drop invalid header fields*. Access logs to S3 are safe to turn on: they don't
   contain request bodies, and the bodies are encrypted anyway.
6. **(Recommended) AWS WAF**: add a **rate-based rule** on `/api/auth/login` and `/api/v1/*` (for example
   100 requests per 5 minutes per IP). The vault has no rate limiting of its own yet.

**End-to-end TLS (optional).** If your policy requires encryption *inside* the VPC as well, run the backend
with `SPRING_PROFILES_ACTIVE=tls` and a certificate from your private CA, and set the target group to
**HTTPS :8443**. The ALB doesn't check target certificates, so a self-signed one is acceptable.

## Step 6: UI

Build it with the public URL:

```bash
cd frontend
VITE_PUBLIC_VAULT_URL=https://vault.example.com npm run build     # outputs dist/
```

* **Same hosts as the API (simplest):** serve `dist/` with nginx on port 80 (the `server` block from the
  [own-server guide](deploy-own-server.md#step-6-nginx-etcnginxsites-availablevault-manager), without TLS) behind the `vault-ui` target group.
* **S3 + CloudFront:** upload `dist/` to a private S3 bucket using Origin Access Control. Add a second
  CloudFront origin pointing to the ALB (HTTPS only) for the path `/api/*`, with caching **disabled** and all
  headers forwarded, including `Authorization`. Add an HSTS response-headers policy. UI and API then share
  one origin, so no CORS setup is needed.

## Step 7: DNS

Route 53 **A/AAAA alias** `vault.example.com` → the ALB, or the CloudFront distribution.

When it's running, go through the [production checklist and verification](production.md).
