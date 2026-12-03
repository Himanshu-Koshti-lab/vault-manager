import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { ENVS, Stat } from './Applications'

const PAGE_SIZES = [10, 25, 50, 100]
const DEFAULT_SIZE = 25

/** Filters and the page live in the URL, so refresh, back and shared links keep the view. */
function useAuditQuery() {
  const [params, setParams] = useSearchParams()
  const query = {
    page: Math.max(Number(params.get('page')) || 1, 1),
    size: PAGE_SIZES.includes(Number(params.get('size'))) ? Number(params.get('size')) : DEFAULT_SIZE,
    q: params.get('q') || '',
    actorType: params.get('actor') || '',
    env: params.get('env') || '',
    action: params.get('action') || '',
  }
  const update = (changes) => {
    const next = { ...query, page: 1, ...changes } // any filter change goes back to page 1
    const out = {}
    if (next.page > 1) out.page = next.page
    if (next.size !== DEFAULT_SIZE) out.size = next.size
    if (next.q) out.q = next.q
    if (next.actorType) out.actor = next.actorType
    if (next.env) out.env = next.env
    if (next.action) out.action = next.action
    setParams(out, { replace: !('page' in changes) })
  }
  return [query, update]
}

export default function AuditLog() {
  const [query, update] = useAuditQuery()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState(query.q)
  const [reload, setReload] = useState(0)

  // debounce the free-text search
  useEffect(() => {
    if (search === query.q) return
    const t = setTimeout(() => update({ q: search.trim() }), 300)
    return () => clearTimeout(t)
  }, [search]) // eslint-disable-line react-hooks/exhaustive-deps

  const { page, size, q, actorType, env, action } = query
  useEffect(() => {
    let live = true
    setLoading(true)
    api.auditPage({ page: page - 1, size, q, actorType, env, action })
      .then((d) => {
        if (!live) return
        setData(d); setError('')
        if (d.totalPages > 0 && page > d.totalPages) update({ page: d.totalPages })
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false))
    return () => { live = false }
  }, [page, size, q, actorType, env, action, reload]) // eslint-disable-line react-hooks/exhaustive-deps

  // headline numbers for the stat tiles (unfiltered); size=1 keeps each call tiny
  const [stats, setStats] = useState(null)
  useEffect(() => {
    Promise.all(['', 'admin', 'client'].map((actorType) => api.auditPage({ size: 1, actorType })))
      .then(([all, admin, client]) => setStats({ all: all.totalItems, admin: admin.totalItems, client: client.totalItems }))
      .catch(() => setStats(null))
  }, [reload])

  const groups = useMemo(() => groupByDay(data?.items ?? []), [data])
  const filtered = Boolean(q || actorType || env || action)
  const clear = () => { setSearch(''); update({ q: '', actorType: '', env: '', action: '' }) }

  return (
    <div className="bento">
      <section className="tile slate hero span-6">
        <div>
          <h2>Audit log</h2>
          <p className="muted">Every admin change and every client read is recorded. Secret values are never logged.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setReload((n) => n + 1)} disabled={loading}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </section>
      <Stat className="span-2 accent" label="Events" value={stats?.all ?? '—'} hint="recorded in total" />
      <Stat className="span-2" label="Admin" value={stats?.admin ?? '—'} hint="changes and sign-ins" />
      <Stat className="span-2 oat" label="Client" value={stats?.client ?? '—'} hint="secret reads" />

      <section className="card audit-filters span-12">
        <input className="search grow" type="search" placeholder="Search actor, action, application or details…"
          value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search audit log" />
        <Segmented label="Actor" value={actorType} onChange={(v) => update({ actorType: v })}
          options={[['', 'All'], ['admin', 'Admin'], ['client', 'Client']]} />
        <Segmented label="Environment" value={env} onChange={(v) => update({ env: v })}
          options={[['', 'All'], ...ENVS.map((e) => [e, e.toUpperCase()])]} />
        <select value={action} onChange={(e) => update({ action: e.target.value })} aria-label="Action">
          <option value="">All actions</option>
          {(data?.actions ?? []).map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        {filtered && <button className="btn ghost small" onClick={clear}>Clear filters</button>}
      </section>

      {error && <div className="alert error span-12">{error}</div>}

      {data && data.totalItems === 0 ? (
        <div className="card empty span-12">{filtered ? 'No events match these filters.' : 'No audit events yet.'}</div>
      ) : (
        <div className={`audit-days ${loading ? 'is-loading' : ''}`}>
          {groups.map((g) => (
            <section className="card audit-day table-wrap span-12" key={g.key}>
              <div className="day-head">
                <h3>{g.label}</h3>
                <span className="pill">{g.items.length} {g.items.length === 1 ? 'event' : 'events'}</span>
              </div>
              <table>
                <thead>
                  <tr><th>Time</th><th>Actor</th><th>Action</th><th>Application</th><th>Env</th><th>Details</th></tr>
                </thead>
                <tbody>
                  {g.items.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap time">{new Date(e.timestamp).toLocaleTimeString()}</td>
                      <td className="actor"><span className={`pill ${e.actorType === 'ADMIN' ? 'admin' : 'client'}`}>{e.actorType.toLowerCase()}</span> {e.actor}</td>
                      <td><code className={`action ${actionTone(e.action)}`}>{e.action}</code></td>
                      <td className="nowrap">{e.application || '—'}</td>
                      <td>{e.environment ? <span className={`pill env-${e.environment}`}>{e.environment}</span> : '—'}</td>
                      <td className="small details">{e.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}

      {data && data.totalItems > 0 && (
        <Pager page={page} size={size} total={data.totalItems} totalPages={data.totalPages}
          onPage={(p) => update({ page: p })} onSize={(s) => update({ size: s })} />
      )}
    </div>
  )
}

function Segmented({ label, value, options, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" className={v === value ? 'active' : ''} aria-pressed={v === value}
          onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

function Pager({ page, size, total, totalPages, onPage, onSize }) {
  const from = (page - 1) * size + 1
  const to = Math.min(page * size, total)
  return (
    <nav className="pager span-12" aria-label="Audit log pages">
      <span className="muted small">Showing <b>{from}–{to}</b> of <b>{total}</b></span>
      <div className="pages">
        <button className="btn small" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">←</button>
        {pageList(page, totalPages).map((p, i) =>
          p === '…' ? <span key={`gap${i}`} className="gap">…</span> : (
            <button key={p} className={`btn small ${p === page ? 'current' : ''}`} aria-current={p === page ? 'page' : undefined}
              onClick={() => onPage(p)}>{p}</button>
          ))}
        <button className="btn small" disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Next page">→</button>
      </div>
      <label className="page-size">Rows
        <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
    </nav>
  )
}

/** 1 … 4 5 [6] 7 8 … 20 */
function pageList(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const pages = new Set([1, total, current - 1, current, current + 1])
  if (current <= 3) [2, 3, 4].forEach((p) => pages.add(p))
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((p) => pages.add(p))
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b)
  return sorted.flatMap((p, i) => (i > 0 && p - sorted[i - 1] > 1 ? ['…', p] : [p]))
}

function groupByDay(items) {
  const today = new Date()
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1)
  const groups = []
  for (const e of items) {
    const d = new Date(e.timestamp)
    const key = d.toDateString()
    let g = groups[groups.length - 1]
    if (!g || g.key !== key) {
      const date = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      const prefix = key === today.toDateString() ? 'Today · ' : key === yesterday.toDateString() ? 'Yesterday · ' : ''
      g = { key, label: prefix + date, items: [] }
      groups.push(g)
    }
    g.items.push(e)
  }
  return groups
}

function actionTone(action) {
  if (/FAILED|DENIED|REJECT/.test(action)) return 'bad'
  if (/DELETE|REVOKE|DISABLE/.test(action)) return 'warn'
  return ''
}
