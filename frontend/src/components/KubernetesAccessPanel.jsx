import { useEffect, useState } from 'react'
import { api, fmt } from '../api'
import { Confirm, useToast } from './Feedback'
import Modal from './Modal'

const manifest = (sa, audience) => `spec:
  serviceAccountName: ${sa}
  securityContext: {runAsNonRoot: true, runAsUser: 10001, runAsGroup: 10001, fsGroup: 10001}
  initContainers:
    - name: vault-agent
      image: vault-agent:1.0.0
      env:
        - {name: VAULT_URL, value: "http://vault-manager.infra-dev.svc:8080"}
        - {name: VAULT_KEYS, value: "DB_URL,DB_PASSWORD"}
      volumeMounts:
        - {name: vault-token, mountPath: /var/run/secrets/vault, readOnly: true}
        - {name: vault-secrets, mountPath: /vault/secrets}
  containers:
    - name: app
      volumeMounts:
        - {name: vault-secrets, mountPath: /vault/secrets, readOnly: true}
  volumes:
    - name: vault-token
      projected:
        sources:
          - serviceAccountToken: {path: token, audience: ${audience}, expirationSeconds: 600}
    - name: vault-secrets
      emptyDir: {medium: Memory}`

/** Which Kubernetes ServiceAccounts read this environment's secrets: a rule instead of a client id and secret. */
export default function KubernetesAccessPanel({ app, env, rules, reload }) {
  const toast = useToast()
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => { api.kubernetesStatus().then(setStatus).catch((e) => setError(e.message)) }, [])

  const toggle = async (r) => {
    try {
      await api.toggleK8sAccess(app.id, r.id, !r.enabled)
      toast(`${r.enabled ? 'Disabled' : 'Enabled'} ${r.namespace}/${r.serviceAccount}`)
      reload()
    } catch (e) { toast(e.message, 'bad') }
  }
  const yaml = manifest(rules?.[0]?.serviceAccount ?? app.name, status?.audience ?? 'vault-manager')
  const copy = async () => { await navigator.clipboard?.writeText(yaml); setCopied(true) }

  return (
    <section className="page" aria-label="Kubernetes access">
      <div className="section-head">
        <p className="section-note flat">Pods of these ServiceAccounts read the <b>{env}</b> secrets with the token Kubernetes gives them. No client ID or secret to store.</p>
        <div className="toolbar">
          <button className="primary" onClick={() => setAdding(true)}>+ Add ServiceAccount</button>
        </div>
      </div>
      {error && <div className="banner bad">{error}</div>}
      {status && !status.enabled && (
        <div className="banner warn">Kubernetes sign-in is off on this vault. You can add rules, but pods are refused until it runs with <code>VAULT_KUBERNETES_AUTH=true</code>.</div>
      )}
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr><th>Namespace</th><th>ServiceAccount</th><th>Status</th><th>Added</th><th>Last used</th><th /></tr>
          </thead>
          <tbody>
            {!rules && <tr><td colSpan={6} className="empty-row">loading<span className="cursor" /></td></tr>}
            {rules?.length === 0 && (
              <tr><td colSpan={6} className="empty-row">No ServiceAccount reads the {env} secrets yet. <button className="mini" onClick={() => setAdding(true)}>Add the first one</button></td></tr>
            )}
            {rules?.map((r) => (
              <tr key={r.id}>
                <td><code>{r.namespace}</code></td>
                <td><code>{r.serviceAccount}</code></td>
                <td><span className={`tag ${r.enabled ? 'ok' : 'off'}`}>{r.enabled ? 'active' : 'disabled'}</span></td>
                <td className="muted">{fmt(r.createdAt)}{r.createdBy && ` by ${r.createdBy}`}</td>
                <td className="muted">{fmt(r.lastUsedAt)}</td>
                <td className="row-actions">
                  <button className="mini" onClick={() => toggle(r)}>{r.enabled ? 'Disable' : 'Enable'}</button>
                  <button className="mini danger" onClick={() => setRemoving(r)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card panel">
        <h3>Add the agent to the Deployment</h3>
        <p><code>vault-agent</code> writes each secret to a file in <code>/vault/secrets</code>, in memory, before the app starts. If a key is missing or access is refused, the app does not start.</p>
        <pre>{yaml}</pre>
        <p><button className="mini" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button> How the app reads the files: <code>docs/kubernetes-access.md</code></p>
      </div>
      {adding && (
        <AddRule app={app} env={env} onClose={() => setAdding(false)}
          onAdded={(r) => { setAdding(false); toast(`${r.namespace}/${r.serviceAccount} can read ${env}`); reload() }} />
      )}
      {removing && (
        <Confirm title={`Remove ${removing.namespace}/${removing.serviceAccount}?`} confirmLabel="Remove access" onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.deleteK8sAccess(app.id, removing.id)
            toast(`Removed ${removing.namespace}/${removing.serviceAccount}`)
            reload()
          }}>
          <p>Its pods can no longer read the <b>{env}</b> secrets of <b>{app.name}</b>, so new ones will not start. Running pods keep what they already read. To pause it instead, use Disable.</p>
        </Confirm>
      )}
    </section>
  )
}

function AddRule({ app, env, onClose, onAdded }) {
  const [namespace, setNamespace] = useState('')
  const [serviceAccount, setServiceAccount] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      onAdded(await api.createK8sAccess(app.id, env, namespace.trim(), serviceAccount.trim()))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <Modal title={`Kubernetes access to ${app.name} (${env.toUpperCase()})`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="banner bad">{error}</div>}
        <label className="field">Namespace
          <input value={namespace} onChange={(e) => setNamespace(e.target.value)} placeholder="product-dev" autoFocus required spellCheck={false} />
        </label>
        <label className="field">ServiceAccount
          <input value={serviceAccount} onChange={(e) => setServiceAccount(e.target.value)} placeholder={app.name} required spellCheck={false} />
        </label>
        <p className="login-note">Anyone who can create pods in this namespace can use its ServiceAccounts, and so read these secrets. One ServiceAccount reads one application and environment.</p>
        <div className="form-actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || !namespace.trim() || !serviceAccount.trim()}>Allow access</button>
        </div>
      </form>
    </Modal>
  )
}
