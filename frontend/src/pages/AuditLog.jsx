import { useEffect, useState } from 'react'
import { api, fmt } from '../api'

export default function AuditLog() {
  const [events, setEvents] = useState([])
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')

  const load = () => api.audit(300).then(setEvents).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])

  const q = filter.toLowerCase()
  const shown = events.filter((e) =>
    !q || [e.actor, e.action, e.application, e.environment, e.details].some((v) => v?.toLowerCase().includes(q)))

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Audit log</h2>
          <p className="muted">Every admin change and every client read is recorded. Secret values are never logged.</p>
        </div>
        <div className="row">
          <input className="search" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button className="btn" onClick={load}>Refresh</button>
        </div>
      </div>
      {error && <div className="alert error">{error}</div>}
      <section className="card table-wrap">
        <table>
          <thead>
            <tr><th>Time</th><th>Actor</th><th>Action</th><th>Application</th><th>Env</th><th>Details</th></tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id}>
                <td className="nowrap">{fmt(e.timestamp)}</td>
                <td className="actor"><span className={`pill ${e.actorType === 'ADMIN' ? 'admin' : 'client'}`}>{e.actorType.toLowerCase()}</span> {e.actor}</td>
                <td><code>{e.action}</code></td>
                <td>{e.application || '—'}</td>
                <td>{e.environment ? <span className={`pill env-${e.environment}`}>{e.environment}</span> : '—'}</td>
                <td className="small details">{e.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
