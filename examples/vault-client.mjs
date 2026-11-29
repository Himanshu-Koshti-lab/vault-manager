// Node 18+ (built-in fetch). Run:
//   VAULT_URL=http://localhost:8080 VAULT_CLIENT_ID=order-service-qa \
//   VAULT_CLIENT_SECRET=dummy-qa-client-secret node vault-client.mjs
const url = process.env.VAULT_URL ?? 'http://localhost:8080'
const clientId = process.env.VAULT_CLIENT_ID ?? 'order-service-qa'
const clientSecret = process.env.VAULT_CLIENT_SECRET ?? 'dummy-qa-client-secret'

export async function loadSecrets(keys = []) {
  const res = await fetch(`${url}/api/v1/secrets/fetch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Vault-Client-Id': clientId,
      'X-Vault-Client-Secret': clientSecret,
    },
    body: JSON.stringify({ keys }),
  })
  if (!res.ok) throw new Error(`Vault returned ${res.status}: ${await res.text()}`)
  const { secrets, missing } = await res.json()
  if (missing.length) throw new Error(`Missing secrets: ${missing.join(', ')}`)
  return secrets
}

const secrets = await loadSecrets(['DB_URL', 'PAYMENT_API_KEY'])
Object.assign(process.env, secrets) // expose as env vars to the rest of the app
console.log('Loaded keys:', Object.keys(secrets))
