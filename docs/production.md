# Production

What to do before the vault holds real secrets, how to check a deployment, and what the vault doesn't do yet.
This project is a working reference implementation.

## Checklist

- [ ] Replace **every** dummy value: master key, JWT secret, admin password ([configuration](configuration.md#keys-and-admin)).
      Set `VAULT_SEED_DEMO=false` and delete the demo `order-service` credentials.
- [ ] Serve over **HTTPS only**, with `VAULT_REQUIRE_HTTPS=true` ([AWS](deploy-aws.md) or [own server](deploy-own-server.md)).
- [ ] Use a managed or replicated PostgreSQL with backups, TLS (`sslmode=verify-full`) and a strong, unique password.
      In kind that is PGaas ([database.md](database.md)); add backups and TLS there before real use. Backups hold only
      ciphertext and hashes, but keep them private anyway.
- [ ] Keep the master key in a KMS or HSM, or at least separate from the database ([keys](encryption-and-https.md#managing-the-keys)).
- [ ] Change the admin password after the first sign-in (Account page).
- [ ] Rate-limit `/api/auth/login` and `/api/v1/**` at the load balancer, WAF or nginx. The vault doesn't do it itself.
- [ ] Send the audit events to your SIEM or log pipeline.
- [ ] Restrict the network, so only your services can reach `/api/v1/**`.

## Verifying a deployment

Run these against your deployment, replacing the hostname:

```bash
H=https://vault.example.com

# Valid certificate, TLS 1.2+ only
curl -sS -o /dev/null -w "%{http_code} %{ssl_verify_result}\n" $H/actuator/health     # 200 0
curl -sS --tls-max 1.1 $H/actuator/health                                              # must fail

# HSTS and no-store on the API
curl -sSI $H/api/auth/transport-key | grep -iE "strict-transport-security|cache-control"

# Plain HTTP is redirected (via the LB or nginx) and never served
curl -sSI http://vault.example.com/ | head -1                                          # 301

# Backend refuses anything that didn't arrive over HTTPS (run on the app host, bypassing the proxy)
curl -s http://127.0.0.1:8080/api/auth/transport-key                                   # 403 HTTPS_REQUIRED

# The backend port is not reachable from outside
nc -zv vault.example.com 8080                                                          # must fail
```

In the browser: open DevTools → **Network**, update a secret, and look at the request body. `value` must be
an object with `keyId`, `encryptedKey`, `iv` and `ciphertext`, never your plain value.

External check: <https://www.ssllabs.com/ssltest/> should give **A** or better (public endpoints only).

## Known limitations

| Limitation | Impact | Planned fix |
|---|---|---|
| No rate limiting or lockout on sign-in and the consumer API | Passwords and client secrets can be guessed by brute force | Add rate limiting and lockout. Until then, use AWS WAF or nginx `limit_req` |
| Consumer API responses are protected by HTTPS only | Anyone who can read traffic after TLS ends (inside the VPC, on the proxy host) can read the secrets sent to services | Use end-to-end TLS to the backend (the `tls` profile) where that matters |
| The master key can't be rotated yet | Changing `VAULT_MASTER_KEY` makes stored secrets unreadable | A re-encryption tool for master-key rotation |
| On a fresh database, `/actuator/health` reports `UP` about a second before the admin user and demo data exist | The first sign-in can fail with `401` during that second | Report "ready" only after setup has finished |

*See also:* [encryption-and-https.md](encryption-and-https.md) · [deployment.md](deployment.md)
