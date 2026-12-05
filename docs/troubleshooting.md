# Troubleshooting

Common problems, by symptom. Consumer-side problems are in
[consumer-integration.md](consumer-integration.md#10-troubleshooting), and the PGaas database in
[database.md](database.md#troubleshooting).

| Symptom | Cause | Fix |
|---|---|---|
| Login page: *"This page must be opened over HTTPS…"* | UI opened over `http://` on an address other than localhost | Use the `https://` URL, and fix any proxy that serves the UI over HTTP |
| `403 Invalid CORS request` on login or saves behind nginx | nginx doesn't pass the original host and port, so the backend treats the UI as another origin | Use `proxy_set_header Host $http_host;` and `X-Forwarded-Port $server_port;` ([own server, step 6](deploy-own-server.md#step-6-nginx-etcnginxsites-availablevault-manager)) |
| Every API call returns `403 HTTPS_REQUIRED` behind a load balancer | The proxy doesn't send `X-Forwarded-Proto`, or its address isn't trusted | nginx: `proxy_set_header X-Forwarded-Proto $scheme;`. AWS: check the VPC address range ([AWS, step 2](deploy-aws.md#step-2-network-and-security-groups)) |
| Load balancer marks targets unhealthy | Health check not on `/actuator/health`, or wrong port or protocol | `/actuator/health` on 8080 over HTTP (or 8443 over HTTPS with the `tls` profile) |
| `409 TRANSPORT_KEY_UNKNOWN` or `TRANSPORT_NONCE_REJECTED` keeps happening | Instances use different `VAULT_MASTER_KEY` values, or clocks differ by more than the nonce lifetime | Same master key everywhere; run NTP or chrony |
| `400 TRANSPORT_DECRYPT_FAILED` from your own script | Target string or OAEP settings don't match | Use the exact target format ([protocol](encryption-and-https.md#protocol-scheme-rsa-oaep-256a256gcm)) and RSA-OAEP with **SHA-256 for both the hash and MGF1** |
| `PKIX path building failed` in a Java consumer | Vault certificate signed by a CA the JVM doesn't trust | Import the CA ([trusting an internal CA](encryption-and-https.md#consumer-applications-and-https)). Don't turn off verification |
| Backend fails at startup with the `tls` profile | Wrong certificate or key path, or unreadable file | Check `VAULT_TLS_CERT` and `VAULT_TLS_KEY` and the file permissions for the service user |
| `make deploy` waits and Vault Manager never starts | The database hasn't been delivered yet | `kubectl -n vault-manager logs deploy/vault-manager-pgaas-agent` ([database.md](database.md#troubleshooting)) |
| Tests fail at startup | Docker isn't running; Testcontainers needs it | Start Docker, then `./mvnw test` |
