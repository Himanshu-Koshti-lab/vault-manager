import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { api, fmt } from '../api'
import { Confirm, useToast } from '../components/Feedback'
import KubernetesAccessPanel from '../components/KubernetesAccessPanel'
import Modal from '../components/Modal'
import SecretInput from '../components/SecretInput'
import { ENVS, totalSecrets } from '../envs'

// Address consumer services use to reach the vault API. The backend serves the UI too, so by default that
// is the UI's own origin; set VITE_PUBLIC_VAULT_URL at build time when services use another address.
const VAULT_URL = import.meta.env.VITE_PUBLIC_VAULT_URL || window.location.origin

const TABS = [['secrets', 'Secrets'], ['credentials', 'Credentials'], ['kubernetes', 'Kubernetes access'], ['connect', 'Connect']]

/**
 * One application: the environment is picked in the header, then one tab at a time (Secrets, Credentials, Kubernetes
 * access, Connect),
 * and the danger zone at the bottom. Environment and tab are in the URL (?env=prod&tab=credentials).
 */
export default function ApplicationDetail() {
  const { appId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { reloadApps } = useOutletContext()
  const [params, setParams] = useSearchParams()
  const env = ENVS.includes(params.get('env')) ? params.get('env') : 'dev'
  const tab = TABS.some(([t]) => t === params.get('tab')) ? params.get('tab') : 'secrets'
  const go = (changes) => {
    const next = { env, tab, ...changes }
    setParams({ ...(next.env !== 'dev' && { env: next.env }), ...(next.tab !== 'secrets' && { tab: next.tab }) })
  }

  const [app, setApp] = useState(null)
  const [error, setError] = useState('')
  const [creds, setCreds] = useState(null)
  const [rules, setRules] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const loadApp = useCallback(() => api.getApp(appId).then((a) => { setApp(a); setError('') }).catch((e) => setError(e.message)), [appId])
  useEffect(() => { setApp(null); loadApp() }, [loadApp])
  // Credentials of the selected environment: their count shows on the tab.
  const loadCreds = useCallback(() => api.listCredentials(appId, env).then(setCreds).catch((e) => setError(e.message)), [appId, env])
  useEffect(() => { setCreds(null); loadCreds() }, [loadCreds])
  const loadRules = useCallback(() => api.listK8sAccess(appId, env).then(setRules).catch((e) => setError(e.message)), [appId, env])
  useEffect(() => { setRules(null); loadRules() }, [loadRules])
  // A change of secrets updates the header and the counts in the sidebar.
  const changed = () => { loadApp(); reloadApps() }

  if (!app) return error ? <div className="banner bad">{error}</div> : <p className="muted">loading<span className="cursor" /></p>

  const counts = { secrets: app.secretCounts?.[env] ?? 0, credentials: creds?.length, kubernetes: rules?.length }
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
          <div className="env-switch" role="group" aria-label="Environment">
            <span className="faint small">Environment</span>
            <div className="seg-toggle">
              {ENVS.map((e) => (
                <button key={e} type="button" className={e === env ? 'on' : ''} aria-pressed={e === env} onClick={() => go({ env: e })}>
                  <span className={`tag env-${e}`}>{e}</span> {app.secretCounts?.[e] ?? 0}
                </button>
              ))}
            </div>
          </div>
        </div>
        <nav className="page-tabs" aria-label="Sections">
          {TABS.map(([t, label]) => (
            <button key={t} type="button" className={t === tab ? 'active' : ''} aria-current={t === tab ? 'page' : undefined} onClick={() => go({ tab: t })}>
              {label}{counts[t] !== undefined && <span className="count">{counts[t]}</span>}
            </button>
          ))}
        </nav>
      </div>
      {error && <div className="banner bad">{error}</div>}

      {tab === 'secrets' && <SecretsPanel appId={appId} env={env} onChanged={changed} />}
      {tab === 'credentials' && <CredentialsPanel appId={appId} env={env} creds={creds} reload={loadCreds} />}
      {tab === 'kubernetes' && <KubernetesAccessPanel key={env} app={app} env={env} rules={rules} reload={loadRules} />}
      {tab === 'connect' && <ConnectPanel app={app} env={env} creds={creds} rules={rules} onCredentials={() => go({ tab: 'credentials' })} onKubernetes={() => go({ tab: 'kubernetes' })} />}

      <section className="card danger-zone" aria-label="Danger zone">
        <div className="panel">
          <div className="dz-text">
            <h3>Danger zone</h3>
            <p>Deleting <b>{app.name}</b> removes all its secrets, client credentials and Kubernetes access rules, in every environment. Services using it lose access at once.</p>
          </div>
          <button className="danger" onClick={() => setDeleting(true)}>Delete application</button>
        </div>
      </section>

      {deleting && (
        <Confirm title={`Delete ${app.name}?`} confirmLabel="Delete application" requireText={app.name}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await api.deleteApp(appId)
            reloadApps()
            toast(`Deleted ${app.name} with all its secrets and credentials`)
            navigate('/')
          }}>
          <p>This deletes <b>{totalSecrets(app)}</b> secrets, every client credential and every Kubernetes access rule of <b>{app.name}</b>, in dev, qa and prod. It cannot be undone.</p>
        </Confirm>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ secrets

function SecretsPanel({ appId, env, onChanged }) {
  const toast = useToast()
  const [secrets, setSecrets] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // key being updated, or '' for new
  const [removing, setRemoving] = useState(null)
  const [filter, setFilter] = useState('')

  const load = useCallback(() => api.listSecrets(appId, env).then(setSecrets).catch((e) => setError(e.message)), [appId, env])
  useEffect(() => { setError(''); setSecrets(null); load() }, [load])

  const saved = (msg) => { setEditing(null); toast(msg); load(); onChanged() }
  const list = secrets ?? []
  const shown = list.filter((s) => s.key.toLowerCase().includes(filter.toLowerCase()))

  return (
    <section className="page" aria-label="Secrets">
      <div className="section-head">
        <p className="section-note flat">Values are write-only: encrypted at rest, they can be replaced but never viewed here.</p>
        <div className="toolbar">
          <input className="search" type="search" placeholder="Filter keys…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter keys" />
          <button className="primary" onClick={() => setEditing('')}>+ Add secret</button>
        </div>
      </div>
      {error && <div className="banner bad">{error}</div>}
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr><th>Key</th><th>Value</th><th>Version</th><th>Last updated</th><th>By</th><th /></tr>
          </thead>
          <tbody>
            {!secrets && !error && <tr><td colSpan={6} className="empty-row">loading<span className="cursor" /></td></tr>}
            {secrets && shown.length === 0 && (
              <tr><td colSpan={6} className="empty-row">
                {filter ? 'No key matches this filter.' : <>No secrets in {env} yet. <button className="mini" onClick={() => setEditing('')}>Add the first one</button></>}
              </td></tr>
            )}
            {shown.map((s) => (
              <tr key={s.key}>
                <td><code className="key">{s.key}</code></td>
                <td className="masked" title="Hidden: values cannot be viewed">••••••••••••</td>
                <td><span className="tag">v{s.version}</span></td>
                <td className="muted">{fmt(s.updatedAt)}</td>
                <td>{s.updatedBy}</td>
                <td className="row-actions">
                  <button className="mini" onClick={() => setEditing(s.key)}>Update</button>
                  <button className="mini danger" onClick={() => setRemoving(s.key)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing !== null && (
        <SecretForm appId={appId} env={env} secretKey={editing} onClose={() => setEditing(null)} onSaved={saved} />
      )}
      {removing && (
        <Confirm title={`Delete ${removing}?`} confirmLabel="Delete secret" onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.deleteSecret(appId, env, removing)
            toast(`Deleted ${removing} from ${env}`)
            load(); onChanged()
          }}>
          <p>Removes <code>{removing}</code> from <span className={`tag env-${env}`}>{env}</span>. Services reading it stop receiving it at their next start.</p>
        </Confirm>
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

function CredentialsPanel({ appId, env, creds, reload }) {
  const toast = useToast()
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)
  const [revoking, setRevoking] = useState(null)
  const [label, setLabel] = useState('')

  const create = async () => {
    try {
      setCreated(await api.createCredential(appId, env, label.trim() || null))
      setLabel('')
      reload()
    } catch (e) { setError(e.message) }
  }
  const toggle = async (c) => {
    try {
      await api.toggleCredential(appId, c.clientId, !c.enabled)
      toast(`${c.enabled ? 'Disabled' : 'Enabled'} ${c.clientId}`)
      reload()
    } catch (e) { toast(e.message, 'bad') }
  }

  return (
    <section className="page" aria-label="Client credentials">
      <div className="section-head">
        <p className="section-note flat">Give these to the backend service. A credential reads only <b>{env}</b> secrets of this application.</p>
        <div className="toolbar">
          <input className="search" placeholder="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Credential label" />
          <button className="primary" onClick={create}>Generate credential</button>
        </div>
      </div>
      {error && <div className="banner bad">{error}</div>}
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr><th>Client ID</th><th>Label</th><th>Status</th><th>Created</th><th>Last used</th><th /></tr>
          </thead>
          <tbody>
            {!creds && <tr><td colSpan={6} className="empty-row">loading<span className="cursor" /></td></tr>}
            {creds?.length === 0 && <tr><td colSpan={6} className="empty-row">No credentials for {env} yet. Generate one for each service that reads these secrets.</td></tr>}
            {creds?.map((c) => (
              <tr key={c.clientId}>
                <td><code>{c.clientId}</code></td>
                <td>{c.label || <span className="faint">—</span>}</td>
                <td><span className={`tag ${c.enabled ? 'ok' : 'off'}`}>{c.enabled ? 'active' : 'disabled'}</span></td>
                <td className="muted">{fmt(c.createdAt)}</td>
                <td className="muted">{fmt(c.lastUsedAt)}</td>
                <td className="row-actions">
                  <button className="mini" onClick={() => toggle(c)}>{c.enabled ? 'Disable' : 'Enable'}</button>
                  <button className="mini danger" onClick={() => setRevoking(c)}>Revoke</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {created && <NewCredential cred={created} onClose={() => setCreated(null)} />}
      {revoking && (
        <Confirm title={`Revoke ${revoking.clientId}?`} confirmLabel="Revoke credential" onClose={() => setRevoking(null)}
          onConfirm={async () => {
            await api.revokeCredential(appId, revoking.clientId)
            toast(`Revoked ${revoking.clientId}`)
            reload()
          }}>
          <p>Services using <code>{revoking.clientId}</code>{revoking.label && <> ({revoking.label})</>} lose access to the <b>{env}</b> secrets immediately. To pause it instead, use Disable.</p>
        </Confirm>
      )}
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

// ------------------------------------------------------------------ connect

function ConnectPanel({ app, env, creds, rules, onCredentials, onKubernetes }) {
  const active = creds?.filter((c) => c.enabled).length
  const activeRules = rules?.filter((r) => r.enabled).length
  const snippet = `curl -s ${VAULT_URL}/api/v1/secrets?keys=DB_URL,DB_PASSWORD \\
  -H "X-Vault-Client-Id: <client-id-for-${env}>" \\
  -H "X-Vault-Client-Secret: <client-secret>"`
  return (
    <section className="two-col" aria-label="Connect a service">
      <div className="card panel">
        <h3>Read the secrets from a backend</h3>
        <p>A service reads <b>{app.name}</b>'s <span className={`tag env-${env}`}>{env}</span> secrets once at startup, with a client id and secret for this environment.</p>
        <pre>{snippet}</pre>
        <p>In Kubernetes, a pod can read them without any stored credential: see <button className="mini" onClick={onKubernetes}>Kubernetes access</button></p>
        <p>For Spring Boot, Java, Node.js, Python, Docker and Kubernetes, see <code>docs/consumer-integration.md</code> in the repository.</p>
      </div>
      <div className="card panel">
        <h3>What the service needs</h3>
        <dl className="kv">
          <dt>Vault URL</dt><dd><code>{VAULT_URL}</code></dd>
          <dt>Application</dt><dd><code>{app.name}</code></dd>
          <dt>Environment</dt><dd><span className={`tag env-${env}`}>{env}</span></dd>
          <dt>Credentials</dt>
          <dd>{creds ? `${active} active of ${creds.length}` : '…'} <button className="mini" onClick={onCredentials}>{creds?.length ? 'Manage' : 'Generate one'}</button></dd>
          <dt>Kubernetes</dt>
          <dd>{rules ? `${activeRules} active of ${rules.length} rules` : '…'} <button className="mini" onClick={onKubernetes}>{rules?.length ? 'Manage' : 'Add one'}</button></dd>
        </dl>
      </div>
    </section>
  )
}
