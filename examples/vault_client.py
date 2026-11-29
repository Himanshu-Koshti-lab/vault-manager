"""Python 3 client using only the standard library.

Run:
  VAULT_URL=http://localhost:8080 VAULT_CLIENT_ID=order-service-prod \
  VAULT_CLIENT_SECRET=dummy-prod-client-secret python3 vault_client.py
"""
import base64
import json
import os
import urllib.request

URL = os.getenv("VAULT_URL", "http://localhost:8080")
CLIENT_ID = os.getenv("VAULT_CLIENT_ID", "order-service-prod")
CLIENT_SECRET = os.getenv("VAULT_CLIENT_SECRET", "dummy-prod-client-secret")


def load_secrets(*keys: str) -> dict:
    query = f"?keys={','.join(keys)}" if keys else ""
    req = urllib.request.Request(f"{URL}/api/v1/secrets{query}")
    # HTTP Basic is accepted as an alternative to the X-Vault-Client-* headers
    token = base64.b64encode(f"{CLIENT_ID}:{CLIENT_SECRET}".encode()).decode()
    req.add_header("Authorization", f"Basic {token}")
    with urllib.request.urlopen(req, timeout=10) as res:
        body = json.load(res)
    if body["missing"]:
        raise RuntimeError(f"Missing secrets: {body['missing']}")
    return body["secrets"]


if __name__ == "__main__":
    secrets = load_secrets("DB_USERNAME", "JWT_SIGNING_KEY")
    print("Loaded keys:", list(secrets))
