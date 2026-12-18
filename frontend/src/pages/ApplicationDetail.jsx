import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { api, fmt } from '../api'
import Modal from '../components/Modal'
import SecretInput from '../components/SecretInput'
import { ENVS, totalSecrets } from '../envs'

// Address consumer services use to reach the vault API. The backend serves the UI too, so by default that
// is the UI's own origin; set VITE_PUBLIC_VAULT_URL at build time when services use another address.
const VAULT_URL = import.meta.env.VITE_PUBLIC_VAULT_URL || window.location.origin

export default function ApplicationDetail() {
  const { appId } = useParams()
  const navigate = useNavigate()
  const { reloadApps } = useOutletContext()
  const [params, setParams] = useSearchParams()
  const env = ENVS.includes(params.get('env')) ? params.get('env') : 'dev'
  const [app, setApp] = useState(null)
  const [error, setError] = useState('')

  const loadApp = useCallback(() => api.getApp(appId).then((a) => { setApp(a); setError('') }).catch((e) => setError(e.message)), [appId])
  useEffect(() => { setApp(null); loadApp() }, [loadApp])
  // A change of secrets updates this header and the counts in the sidebar.
  const changed = () => { loadApp(); reloadApps() }

  const deleteApp = async () => {
    if (prompt(`Type "${app.name}" to delete this application and ALL its secrets and credentials`) !== app.name) return
    try {
      await api.deleteApp(appId)
      reloadApps()
      navigate('/')
    } catch (e) {
      setError(e.message)
    }
  }

  if (!app) return error ? <div className="banner bad">{error}</div> : <p className="muted">loading<span className="cursor" /></p>

  return (
    <div className="page">
      <div className="card app-head">
        <div className="app-head-top">
          <span className="app-glyph" aria-hidden="true">{app.name[0].toUpperCase()}</span>
          <div className="app-head-main">
            <div className="app-head-name">{app.name}</div>
            <div className="app-meta">
              <span>{app.description || 'No description'}</span>
              <span>{totalSecrets(app)} secrets</span>
              <span>created {fmt(app.createdAt)}</span>
            </div>
          </div>
          <button className="danger" onClick={deleteApp}>Delete application</button>
        </div>
        <nav className="env-tabs" aria-label="Environment">
          {ENVS.map((e) => (
            <button key={e} className={e === env ? 'active' : ''} onClick={() => setParams({ env: e })} aria-pressed={e === env}>
              <span className={`tag env-${e}`}>{e}</span>
              secrets <span className="count">{app.secretCounts?.[e] ?? 0}</span>
            </button>
          ))}
        </nav>
      </div>
      {error && <div className="banner bad">{error}</div>}

      <SecretsPanel appId={appId} env={env} onChanged={changed} />
      <CredentialsPanel appId={appId} env={env} />
      <IntegrationHint env={env} />
    </div>
  )
}

// ------------------------------------------------------------------ secrets

function SecretsPanel({ appId, env, onChanged }) {
  const [secrets, setSecrets] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null) // key being updated, or '' for new
  const [filter, setFilter] = useState('')

  const load = useCallback(() => api.listSecrets(appId, env).then(setSecrets).catch((e) => setError(e.message)), [appId, env])
  useEffect(() => { setError(''); setNotice(''); load() }, [load])

  const remove = async (key) => {
    if (!confirm(`Delete secret "${key}" from ${env.toUpperCase()}? Applications reading it will stop receiving it.`)) return
    try {
      await api.deleteSecret(appId, env, key)
      setNotice(`Deleted ${key}`)
      load(); onChanged()
    } catch (e) { setError(e.message) }
  }

  const saved = (msg) => { setEditing(null); setNotice(msg); load(); onChanged() }
  const shown = secrets.filter((s) => s.key.toLowerCase().includes(filter.toLowerCase()))

  return (
    <section className="page" aria-label="Secrets">
      <div className="section-head">
        <h2>Secrets <span className={`tag env-${env}`}>{env}</span> <span className="count">{secrets.length}</span></h2>
        <div className="toolbar">
          <input className="search" type="search" placeholder="Filter keys…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter keys" />
          <button className="primary" onClick={() => setEditing('')}>+ Add secret</button>
        </div>
      </div>
      <p className="section-note">Values are write-only: encrypted at rest, they can be replaced but never viewed here.</p>
      {error && <div className="banner bad">{error}</div>}
      {notice && <div className="banner ok">{notice}</div>}
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr><th>Key</th><th>Value</th><th>Version</th><th>Last updated</th><th>By</th><th /></tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={6} className="empty-row">{filter ? 'No key matches this filter.' : `No secrets in ${env} yet.`}</td></tr>}
            {shown.map((s) => (
              <tr key={s.key}>
                <td><code className="key">{s.key}</code></td>
                <td className="masked" title="Hidden: values cannot be viewed">••••••••••••</td>
                <td><span className="tag">v{s.version}</span></td>
                <td className="muted">{fmt(s.updatedAt)}</td>
                <td>{s.updatedBy}</td>
                <td className="row-actions">
                  <button className="mini" onClick={() => setEditing(s.key)}>Update</button>
                  <button className="mini danger" onClick={() => remove(s.key)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing !== null && (
        <SecretForm appId={appId} env={env} secretKey={editing} onClose={() => setEditing(null)} onSaved={saved} />
      )}
    </section>
  )
}

function SecretForm({ appId, env, secretKey, onClose, onSaved }) {
  const isNew = secretKey === ''
  const [key, setKey] = useState(secretKey)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      if (isNew) await api.createSecret(appId, env, key.trim(), value)
      else await api.updateSecret(appId, env, key, value)
      setValue('')
      onSaved(isNew ? `Added ${key.trim()} to ${env}` : `Updated ${key} in ${env}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={isNew ? `Add secret to ${env.toUpperCase()}` : `Update ${secretKey} (${env.toUpperCase()})`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="banner bad">{error}</div>}
        <label className="field">Key
          <input value={key} onChange={(e) => setKey(e.target.value)} disabled={!isNew} placeholder="DB_PASSWORD" autoFocus={isNew} required />
        </label>
        <label className="field">{isNew ? 'Value' : 'New value'}
          <SecretInput value={value} onChange={setValue} autoFocus={!isNew} />
        </label>
        {!isNew && <p className="login-note">The current value is not shown. Saving replaces it and bumps the version.</p>}
        <p className="secure-note">Encrypted in your browser before it is sent. Only the vault server can read it.</p>
        <div className="form-actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || !value}>{isNew ? 'Add secret' : 'Save new value'}</button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ credentials

function CredentialsPanel({ appId, env }) {
  const [creds, setCreds] = useState([])
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)
  const [label, setLabel] = useState('')

  const load = useCallback(() => api.listCredentials(appId, env).then(setCreds).catch((e) => setError(e.message)), [appId, env])
  useEffect(() => { setError(''); load() }, [load])

  const create = async () => {
    try {
      setCreated(await api.createCredential(appId, env, label.trim() || null))
      setLabel('')
      load()
    } catch (e) { setError(e.message) }
  }
  const toggle = async (c) => {
    try { await api.toggleCredential(appId, c.clientId, !c.enabled); load() } catch (e) { setError(e.message) }
  }
  const revoke = async (c) => {
    if (!confirm(`Revoke ${c.clientId}? Applications using it will lose access immediately.`)) return
    try { await api.revokeCredential(appId, c.clientId); load() } catch (e) { setError(e.message) }
  }

  return (
    <section className="page" aria-label="Client credentials">
      <div className="section-head">
        <h2>Client credentials <span className={`tag env-${env}`}>{env}</span> <span className="count">{creds.length}</span></h2>
        <div className="toolbar">
          <input className="search" placeholder="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Credential label" />
          <button className="primary" onClick={create}>Generate credential</button>
        </div>
      </div>
      <p className="section-note">Give these to the backend service. A credential can only read <b>{env}</b> secrets of this application.</p>
      {error && <div className="banner bad">{error}</div>}
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr><th>Client ID</th><th>Label</th><th>Status</th><th>Created</th><th>Last used</th><th /></tr>
          </thead>
          <tbody>
            {creds.length === 0 && <tr><td colSpan={6} className="empty-row">No credentials for {env} yet.</td></tr>}
            {creds.map((c) => (
              <tr key={c.clientId}>
                <td><code>{c.clientId}</code></td>
                <td>{c.label || <span className="faint">—</span>}</td>
                <td><span className={`tag ${c.enabled ? 'ok' : 'off'}`}>{c.enabled ? 'active' : 'disabled'}</span></td>
                <td className="muted">{fmt(c.createdAt)}</td>
                <td className="muted">{fmt(c.lastUsedAt)}</td>
                <td className="row-actions">
                  <button className="mini" onClick={() => toggle(c)}>{c.enabled ? 'Disable' : 'Enable'}</button>
                  <button className="mini danger" onClick={() => revoke(c)}>Revoke</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {created && <NewCredential cred={created} onClose={() => setCreated(null)} />}
    </section>
  )
}

function NewCredential({ cred, onClose }) {
  const [copied, setCopied] = useState('')
  const copy = async (label, text) => {
    await navigator.clipboard?.writeText(text)
    setCopied(label)
  }
  return (
    <Modal title="Credential created" onClose={onClose}>
      <div className="banner warn">Copy the client secret now. It is stored as a BCrypt hash and <b>cannot be shown again</b>.</div>
      <dl className="kv">
        <dt>Vault URL</dt><dd><code>{VAULT_URL}</code></dd>
        <dt>Client ID</dt>
        <dd><code>{cred.clientId}</code> <button className="mini" onClick={() => copy('id', cred.clientId)}>{copied === 'id' ? 'Copied' : 'Copy'}</button></dd>
        <dt>Client secret</dt>
        <dd><code className="secret">{cred.clientSecret}</code> <button className="mini" onClick={() => copy('secret', cred.clientSecret)}>{copied === 'secret' ? 'Copied' : 'Copy'}</button></dd>
        <dt>Scope</dt><dd>{cred.application} <span className={`tag env-${cred.environment}`}>{cred.environment}</span></dd>
      </dl>
      <div className="form-actions"><button className="primary" onClick={onClose}>I have saved it</button></div>
    </Modal>
  )
}

function IntegrationHint({ env }) {
  return (
    <section className="card panel" aria-label="Use from a backend">
      <h3>Use from a backend</h3>
      <p>Call the vault with the client id and secret generated above. For Spring Boot, Java, Node.js, Python, Docker and Kubernetes, see <code>docs/consumer-integration.md</code> in the repository.</p>
      <pre>{`curl -s ${VAULT_URL}/api/v1/secrets?keys=DB_URL,DB_PASSWORD \\
  -H "X-Vault-Client-Id: <client-id-for-${env}>" \\
  -H "X-Vault-Client-Secret: <client-secret>"`}</pre>
    </section>
  )
}
