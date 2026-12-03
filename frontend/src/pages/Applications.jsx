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

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Applications</h2>
          <p className="muted">Each application has its own secrets and client credentials for dev, qa and prod.</p>
        </div>
        <button className="btn primary" onClick={() => setShowCreate(true)}>+ New application</button>
      </div>
      {error && <div className="alert error">{error}</div>}
      {apps.length === 0 ? (
        <div className="card empty">No applications yet. Create one to start storing secrets.</div>
      ) : (
        <div className="grid">
          {apps.map((a) => (
            <Link to={`/apps/${a.id}`} key={a.id} className="card app-card">
              <span className="app-icon" aria-hidden="true">{a.name[0]}</span>
              <h3>{a.name}</h3>
              <p className="muted">{a.description || 'No description'}</p>
              <div className="env-counts">
                {ENVS.map((e) => (
                  <span key={e} className={`pill env-${e}`}>{e}: {a.secretCounts?.[e] ?? 0}</span>
                ))}
              </div>
              <small className="muted">Created {fmt(a.createdAt)}</small>
            </Link>
          ))}
        </div>
      )}
      {showCreate && <CreateApp onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); load() }} />}
    </>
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
