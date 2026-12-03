import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmt } from '../api'
import Modal from '../components/Modal'

export const ENVS = ['dev', 'qa', 'prod']

export default function Applications() {
  const [apps, setApps] = useState([])
  const [error, setError] = useState('')
  const [showCreate, setShowCreate] = useState(false)

  const load = () => api.listApps().then(setApps).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])

  const totals = ENVS.reduce((t, e) => {
    t[e] = apps.reduce((n, a) => n + (a.secretCounts?.[e] ?? 0), 0)
    return t
  }, {})
  const totalSecrets = ENVS.reduce((n, e) => n + totals[e], 0)
  const maxCount = Math.max(1, ...apps.flatMap((a) => ENVS.map((e) => a.secretCounts?.[e] ?? 0)))

  return (
    <div className="bento">
      <section className="tile slate hero span-6">
        <div>
          <h2>Applications</h2>
          <p className="muted">Each application has its own secrets and client credentials for dev, qa and prod.</p>
        </div>
        <div className="row">
          <button className="btn primary" onClick={() => setShowCreate(true)}>+ New application</button>
        </div>
      </section>
      <Stat className="span-2" label="Applications" value={apps.length} hint="registered" />
      <Stat className="span-2 accent" label="Secrets stored" value={totalSecrets} hint="across all environments" />
      <Stat className="span-2 oat" label="In prod" value={totals.prod ?? 0} hint={`dev ${totals.dev ?? 0} · qa ${totals.qa ?? 0}`} />

      {error && <div className="alert error span-12">{error}</div>}

      {apps.map((a, i) => (
        <Link to={`/apps/${a.id}`} key={a.id} className={`tile app-card ${i % 5 === 0 ? 'big span-6 row-2' : 'span-3'}`}>
          <span className="app-icon" aria-hidden="true">{a.name[0]}</span>
          <h3>{a.name}</h3>
          <p className="muted grow">{a.description || 'No description'}</p>
          <div className="env-bars">
            {ENVS.map((e) => {
              const n = a.secretCounts?.[e] ?? 0
              return (
                <div className="env-bar" key={e}>
                  <span>{e}</span>
                  <span className="track"><span className={`fill env-${e}`} style={{ width: `${(n / maxCount) * 100}%` }} /></span>
                  <span className="right">{n}</span>
                </div>
              )
            })}
          </div>
          <small className="muted">Created {fmt(a.createdAt)}</small>
        </Link>
      ))}
      <button className="new-tile span-3" onClick={() => setShowCreate(true)}>
        <span className="plus">+</span>New application
      </button>

      {showCreate && <CreateApp onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); load() }} />}
    </div>
  )
}

export function Stat({ className = '', label, value, hint }) {
  return (
    <div className={`tile stat ${className}`}>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {hint && <span className="hint-line muted">{hint}</span>}
    </div>
  )
}

function CreateApp({ onClose, onCreated }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    try {
      await api.createApp(name.trim(), description.trim())
      onCreated()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Modal title="New application" onClose={onClose}>
      <form onSubmit={submit} className="form">
        {error && <div className="alert error">{error}</div>}
        <label>Name
          <input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="payment-service" autoFocus required />
          <small className="muted">lowercase letters, digits and dashes</small>
        </label>
        <label>Description
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
        </label>
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary">Create</button>
        </div>
      </form>
    </Modal>
  )
}
