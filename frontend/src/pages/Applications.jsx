import { useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { api, fmt } from '../api'
import Modal from '../components/Modal'
import { ENVS, totalSecrets } from '../envs'

/** Overview: totals, then every application with its secrets per environment. */
export default function Applications() {
  const { apps, appsError, reloadApps } = useOutletContext()
  const navigate = useNavigate()
  const [showCreate, setShowCreate] = useState(false)
  const [filter, setFilter] = useState('')

  const list = apps ?? []
  const perEnv = Object.fromEntries(ENVS.map((e) => [e, list.reduce((n, a) => n + (a.secretCounts?.[e] ?? 0), 0)]))
  const all = ENVS.reduce((n, e) => n + perEnv[e], 0)
  const maxCount = Math.max(1, ...list.flatMap((a) => ENVS.map((e) => a.secretCounts?.[e] ?? 0)))
  const f = filter.trim().toLowerCase()
  const shown = list.filter((a) => !f || a.name.includes(f) || (a.description ?? '').toLowerCase().includes(f))

  return (
    <div className="page">
      <div className="card kpis">
        <Kpi label="Applications" value={apps ? list.length : '…'} sub="registered" />
        <Kpi label="Secrets" value={apps ? all : '…'} sub="across all environments" />
        {ENVS.map((e) => (
          <Kpi key={e} label={`In ${e}`} value={apps ? perEnv[e] : '…'}
            sub={<><span className={`meter env-${e}`}><i style={{ width: `${all ? (perEnv[e] / all) * 100 : 0}%` }} /></span>{all ? Math.round((perEnv[e] / all) * 100) : 0}% of secrets</>} />
        ))}
      </div>

      <div className="section-head">
        <h2>Applications <span className="count">{list.length}</span></h2>
        <div className="toolbar">
          <input className="search" type="search" placeholder="Filter applications…" value={filter}
            onChange={(e) => setFilter(e.target.value)} aria-label="Filter applications" />
          <button className="primary" onClick={() => setShowCreate(true)}>+ New application</button>
        </div>
      </div>

      {appsError && <div className="banner bad">{appsError}</div>}

      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>Name</th><th>Description</th>
              {ENVS.map((e) => <th key={e}>{e}</th>)}
              <th className="right">Total</th><th>Created</th><th />
            </tr>
          </thead>
          <tbody>
            {!apps && <tr><td colSpan={8} className="empty-row">loading<span className="cursor" /></td></tr>}
            {apps && shown.length === 0 && (
              <tr><td colSpan={8} className="empty-row">{f ? 'No application matches this filter.' : 'No applications yet. Create the first one.'}</td></tr>
            )}
            {shown.map((a) => (
              <tr key={a.id} className="clickable" onClick={() => navigate(`/apps/${a.id}`)}>
                <td>
                  <span className="name-cell">
                    <span className="app-glyph" aria-hidden="true">{a.name[0].toUpperCase()}</span>
                    <b>{a.name}</b>
                  </span>
                </td>
                <td className="muted">{a.description || '—'}</td>
                {ENVS.map((e) => {
                  const n = a.secretCounts?.[e] ?? 0
                  return (
                    <td key={e}>
                      <span className="meter-cell"><span className={`meter env-${e}`}><i style={{ width: `${(n / maxCount) * 100}%` }} /></span>{n}</span>
                    </td>
                  )
                })}
                <td className="right"><b>{totalSecrets(a)}</b></td>
                <td className="muted">{fmt(a.createdAt)}</td>
                <td className="right"><span className="row-go">→</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showCreate && (
        <CreateApp onClose={() => setShowCreate(false)}
          onCreated={(app) => { setShowCreate(false); reloadApps(); if (app?.id) navigate(`/apps/${app.id}`) }} />
      )}
    </div>
  )
}

export function Kpi({ label, value, sub }) {
  return (
    <div className="kpi">
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      {sub && <span className="kpi-sub">{sub}</span>}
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
      onCreated(await api.createApp(name.trim(), description.trim()))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Modal title="New application" onClose={onClose}>
      <form onSubmit={submit} className="form">
        {error && <div className="banner bad">{error}</div>}
        <label className="field">Name
          <input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="payment-service" autoFocus required />
          <small>lowercase letters, digits and dashes</small>
        </label>
        <label className="field">Description
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
        </label>
        <div className="form-actions">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Create</button>
        </div>
      </form>
    </Modal>
  )
}
