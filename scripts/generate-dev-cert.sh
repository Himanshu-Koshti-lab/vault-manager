#!/usr/bin/env bash
# Generates a self-signed certificate for LOCAL DEVELOPMENT ONLY (localhost / 127.0.0.1).
# Output: certs/dev-cert.pem and certs/dev-key.pem (git-ignored).
# Production certificates come from AWS ACM, Let's Encrypt or your internal CA - see docs/encryption-and-https.md.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)/certs"
mkdir -p "$DIR"
chmod 700 "$DIR"

if [[ -f "$DIR/dev-cert.pem" && "${1:-}" != "--force" ]]; then
  echo "Certificate already exists in $DIR (use --force to replace it)"
  exit 0
fi

openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -keyout "$DIR/dev-key.pem" -out "$DIR/dev-cert.pem" -days 365 \
  -subj "/CN=localhost/O=Vault Manager dev" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1" \
  -addext "keyUsage=digitalSignature" \
  -addext "extendedKeyUsage=serverAuth" 2>/dev/null

chmod 600 "$DIR/dev-key.pem"
echo "Created $DIR/dev-cert.pem and $DIR/dev-key.pem (valid 365 days, self-signed)"
echo "Your browser will warn about it until you trust it; see docs/encryption-and-https.md, section 4."
