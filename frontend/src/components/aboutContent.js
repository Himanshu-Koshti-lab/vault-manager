export const ABOUT = {
    app: 'Vault Manager',
    tagline: 'a small secrets vault',
    intro: 'Admins write key/value secrets per application and environment (dev, qa, prod) here, and the UI can never show a stored value. Your backend service reads its own secrets at startup with a client id and secret that belong to one application in one environment, so the same build runs everywhere with a different credential.',
    diagramTitle: 'How your service gets its secrets',
    nodes: [
        { id: 'admin', col: 0, row: 0, title: 'Admin', sub: 'Vault Manager console', tone: 'violet' },
        { id: 'vault', col: 1, row: 1, title: 'Vault Manager', sub: 'consumer API /api/v1', tone: 'accent' },
        { id: 'db', col: 2, row: 1, title: 'PostgreSQL', sub: 'encrypted values + audit', tone: 'sky' },
        { id: 'store', col: 0, row: 2, title: 'Secret store', sub: 'K8s Secret / CI variables', tone: 'muted' },
        { id: 'svc', col: 1, row: 2, title: 'Your service', sub: 'reads secrets at startup', tone: 'ok' },
    ],
    steps: [
        { from: 'admin', to: 'vault', label: 'adds secrets for an env', detail: 'encrypted in the browser', at: { x: 300, y: 112, anchor: 'middle' } },
        { from: 'vault', to: 'db', label: 'stores them encrypted', detail: 'AES-256-GCM, every change audited' },
        { from: 'admin', to: 'store', label: 'saves client id + secret', detail: 'shown once, at Generate', at: { x: 135, y: 232, anchor: 'start' } },
        { from: 'store', to: 'svc', label: 'passes VAULT_CLIENT_*', detail: 'as env vars at deploy' },
        { from: 'svc', to: 'vault', lane: -1, label: 'GET /api/v1/secrets', detail: 'X-Vault-Client-Id / -Secret' },
        { from: 'vault', to: 'svc', lane: 1, label: 'only this app + env', detail: 'decrypted, Cache-Control: no-store' },
    ],
    stepsTitle: 'Connect your service in four steps',
    cards: [
        {
            title: 'Create the application and its secrets',
            body: 'In this console, open or create your application, pick the environment in the header (dev, qa or prod) and add the keys your service needs on the Secrets tab.',
            code: 'payment-service · dev\n  DB_URL       = jdbc:postgresql://db:5432/payments\n  DB_PASSWORD  = ••••••••\n  STRIPE_KEY   = ••••••••',
            note: 'Values are encrypted in the browser before they are sent, and nobody can read them back here.',
        },
        {
            title: 'Generate a credential',
            body: 'On the Credentials tab click Generate credential. Copy the Client ID and Client secret now: the secret is stored as a BCrypt hash and cannot be shown again.',
            note: 'One credential per environment. A `-dev` credential can never read qa or prod secrets.',
        },
        {
            title: 'Give the three values to your service',
            body: 'Store them in your platform’s secret store (a Kubernetes Secret, CI/CD variables…), never in git.',
            code: 'kubectl create secret generic payment-service-vault \\\n  --from-literal=VAULT_URL=https://vault.example.com \\\n  --from-literal=VAULT_CLIENT_ID=payment-service-dev \\\n  --from-literal=VAULT_CLIENT_SECRET="$SECRET"',
        },
        {
            title: 'Read the secrets at startup',
            body: 'Call the consumer API once before your service starts serving, keep the values in memory, and fail the startup if any key is `missing`.',
            code: 'curl -s "$VAULT_URL/api/v1/secrets?keys=DB_URL,DB_PASSWORD" \\\n  -H "X-Vault-Client-Id: $VAULT_CLIENT_ID" \\\n  -H "X-Vault-Client-Secret: $VAULT_CLIENT_SECRET"',
        },
    ],
    codeTitle: 'Use it from your code',
    stacks: [
        {
            name: 'Kubernetes, no credential',
            hint: 'The `vault-agent` init container signs in with the pod’s own ServiceAccount token, so there is no client id or secret to store. An admin adds one rule on the Kubernetes access tab, which also shows the full manifest. Guide: `docs/kubernetes-access.md`.',
            code: 'initContainers:\n  - name: vault-agent\n    image: vault-agent:1.0.0\n    env:\n      - {name: VAULT_URL, value: "http://vault-manager.infra-dev.svc:8080"}\n      - {name: VAULT_KEYS, value: "DB_URL,DB_PASSWORD"}\n    volumeMounts:\n      - {name: vault-token, mountPath: /var/run/secrets/vault, readOnly: true}\n      - {name: vault-secrets, mountPath: /vault/secrets}',
        },
        {
            name: 'Spring Boot',
            hint: 'An `EnvironmentPostProcessor` loads the secrets before the context starts, so ordinary `${KEY}` placeholders work. The full class is in `docs/consumer-integration.md`.',
            code: '# application.yml\nvault:\n  url: ${VAULT_URL}\n  client-id: ${VAULT_CLIENT_ID}\n  client-secret: ${VAULT_CLIENT_SECRET}\n  keys: DB_URL,DB_PASSWORD\n\nspring:\n  datasource:\n    url: ${DB_URL}\n    password: ${DB_PASSWORD}',
        },
        {
            name: 'Node.js',
            hint: 'Read once at startup, before the server listens:',
            code: "const res = await fetch(`${process.env.VAULT_URL}/api/v1/secrets?keys=DB_URL,DB_PASSWORD`, {\n  headers: {\n    'X-Vault-Client-Id': process.env.VAULT_CLIENT_ID,\n    'X-Vault-Client-Secret': process.env.VAULT_CLIENT_SECRET,\n  },\n})\nif (!res.ok) throw new Error(`vault: ${res.status}`)\nconst { secrets, missing } = await res.json()\nif (missing.length) throw new Error(`vault: missing ${missing}`)",
        },
        {
            name: 'Python',
            hint: 'Basic auth works too: `client-id:client-secret`.',
            code: "import os, requests\n\nr = requests.get(f\"{os.environ['VAULT_URL']}/api/v1/secrets\",\n                 auth=(os.environ['VAULT_CLIENT_ID'], os.environ['VAULT_CLIENT_SECRET']),\n                 timeout=10)\nr.raise_for_status()\nsecrets = r.json()['secrets']",
        },
    ],
    talks: [
        ['Admin → Vault Manager', 'adds, updates, deletes secrets; generates credentials', 'when something changes', 'sign-in, values RSA-encrypted in the browser, HTTPS'],
        ['Vault Manager → PostgreSQL', 'stores values and the audit log', 'on every change and read', 'AES-256-GCM values, BCrypt client secrets'],
        ['Your service → Vault Manager', '`GET /api/v1/secrets` (or `POST /api/v1/secrets/fetch`)', 'at startup, and after a rotation', '`X-Vault-Client-Id` + `X-Vault-Client-Secret`, or Basic auth; HTTPS'],
        ['Vault Manager → your service', '`{"secrets": {…}, "missing": []}`', 'in the same call', 'only the credential’s app and environment; `no-store`'],
    ],
    foot: 'Wrong or revoked credentials get `401`. Rotating: generate a new credential, deploy it, then revoke the old one. Full guide: `docs/consumer-integration.md`.',
};
