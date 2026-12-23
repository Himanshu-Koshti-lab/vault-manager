"""vault-agent: reads a pod's secrets from Vault Manager before the app starts. No stored credential.

Runs as an init container:
1. Kubernetes mounts a short-lived ServiceAccount token, issued only for the vault (audience "vault-manager").
2. The agent sends it to GET /api/v1/secrets. The vault checks it with Kubernetes and looks up its access rule.
3. Each secret becomes one file, named after its key, in a volume the app shares. Use an in-memory emptyDir.
4. The agent exits 0 and the app starts. Anything missing or refused: exit 1, and the app does not start.

Settings (environment): VAULT_URL, VAULT_KEYS (comma-separated; empty = every secret), VAULT_SECRETS_DIR,
VAULT_TOKEN_FILE, VAULT_CA_FILE (an internal CA), VAULT_TIMEOUT (seconds to keep trying). Secret values are never logged.
"""
import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

KEY = re.compile(r"[A-Za-z0-9._-]{1,128}")


class Refused(Exception):
    """Trying again will not help."""


class NotYet(Exception):
    """The vault is unreachable or not ready: try again."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would send the token to another address."""

    def redirect_request(self, *args):
        return None


def log(message):
    print(f"vault-agent: {message}", file=sys.stderr, flush=True)


def explain(error):
    """The vault's own message (it never holds a secret), or the status alone."""
    try:
        return f"{json.loads(error.read(65536))['message']} (HTTP {error.code})"
    except (ValueError, KeyError, TypeError, OSError):
        return f"the vault answered HTTP {error.code}"
    finally:
        error.close()


def fetch(url, token, keys, ca_file=None):
    """The secrets as {key: value}. Raises Refused or NotYet."""
    query = "?" + urllib.parse.urlencode({"keys": ",".join(keys)}) if keys else ""
    request = urllib.request.Request(f"{url.rstrip('/')}/api/v1/secrets{query}", headers={"Authorization": f"Bearer {token}"})
    context = ssl.create_default_context(cafile=ca_file or None)
    opener = urllib.request.build_opener(NoRedirect, urllib.request.HTTPSHandler(context=context))
    try:
        with opener.open(request, timeout=10) as response:
            body = json.load(response)
            secrets, missing = body["secrets"], body["missing"]
    except urllib.error.HTTPError as e:
        raise (NotYet if e.code >= 500 or e.code == 429 else Refused)(explain(e)) from None
    except urllib.error.URLError as e:
        if isinstance(e.reason, ssl.SSLCertVerificationError):
            raise Refused(f"the vault's certificate is not trusted: {e.reason.verify_message}") from None
        raise NotYet(f"cannot reach {url}: {e.reason}") from None
    except (ValueError, KeyError, TypeError):
        raise Refused(f"{url} did not answer like Vault Manager") from None
    except OSError as e:
        raise NotYet(f"cannot reach {url}: {e}") from None
    if missing:
        raise Refused(f"not in the vault: {', '.join(missing)}")
    if not secrets:
        raise Refused("the vault has no secrets for this application and environment")
    return secrets


def write(directory, secrets):
    """One file per key, readable by the pod's user and group only. Files of keys that are gone are removed."""
    for key in secrets:
        if not KEY.fullmatch(key) or key in (".", ".."):
            raise Refused(f"cannot use {key!r} as a file name")
    for name in os.listdir(directory):
        if name not in secrets and KEY.fullmatch(name) and os.path.isfile(os.path.join(directory, name)):
            os.unlink(os.path.join(directory, name))
    for key, value in secrets.items():
        path = os.path.join(directory, key)
        if os.path.lexists(path):
            os.unlink(path)
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o440), "w", encoding="utf-8", newline="") as f:
            f.write(value)


def run(env, sleep=time.sleep, clock=time.monotonic):
    url = env.get("VAULT_URL", "")
    if not url.startswith(("http://", "https://")):
        raise Refused("set VAULT_URL, for example http://vault-manager.infra-dev.svc:8080")
    keys = [k.strip() for k in env.get("VAULT_KEYS", "").split(",") if k.strip()]
    directory = env.get("VAULT_SECRETS_DIR", "/vault/secrets")
    token_file = env.get("VAULT_TOKEN_FILE", "/var/run/secrets/vault/token")
    deadline = clock() + float(env.get("VAULT_TIMEOUT", "60"))
    wait = 1
    while True:
        try:
            # Read each time: Kubernetes renews the file.
            with open(token_file, encoding="ascii") as f:
                secrets = fetch(url, f.read().strip(), keys, env.get("VAULT_CA_FILE"))
            break
        except NotYet as e:
            if clock() + wait > deadline:
                raise Refused(f"gave up: {e}") from None
            log(f"{e}; trying again in {wait}s")
            sleep(wait)
            wait = min(wait * 2, 10)
    write(directory, secrets)
    log(f"wrote {len(secrets)} secrets to {directory}: {', '.join(sorted(secrets))}")


if __name__ == "__main__":
    try:
        run(os.environ)
    except (Refused, OSError, ValueError) as problem:
        log(f"the app will not start: {problem}")
        sys.exit(1)
