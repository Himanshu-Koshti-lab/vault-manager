import { useEffect, useState } from 'react'
import { NavLink, useMatch } from 'react-router-dom'
import { ENVS } from '../envs'
import { ThemeSwitch } from '../theme'

const COLLAPSED_KEY = 'vault-sidebar-collapsed'

/** Collapsed or not, remembered in this browser. Ctrl+B (⌘B) toggles it too. */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSED_KEY) === 'true' } catch { return false }
  })
  useEffect(() => {
    try { localStorage.setItem(COLLAPSED_KEY, String(collapsed)) } catch { /* private mode: lasts for this page */ }
  }, [collapsed])
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); setCollapsed((c) => !c) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return [collapsed, () => setCollapsed((c) => !c)]
}

const total = (a) => ENVS.reduce((n, e) => n + (a.secretCounts?.[e] ?? 0), 0)

/**
 * Left rail: brand, the applications, the screens and the signed-in admin. Collapses to a narrow rail of icons
 * (names in tooltips) with the « button or Ctrl+B.
 */
export default function Sidebar({ user, apps, onSignOut }) {
  const [collapsed, toggle] = useCollapsed()
  const openApp = useMatch('/apps/:appId')?.params.appId
  const onAccount = useMatch('/account') !== null

  if (collapsed) {
    return (
      <aside className="sidebar collapsed" aria-label="Sidebar (collapsed)">
        <div className="sb-brand">
          <img src="/favicon.svg" alt="Vault Manager" width={28} height={28} title="Vault Manager" />
        </div>
        <button className="icon-btn sb-toggle" onClick={toggle} title="Expand sidebar (Ctrl+B)" aria-label="Expand sidebar" aria-expanded={false}>»</button>
        <nav className="sb-nav" aria-label="Applications">
          {apps?.map((a) => (
            <NavLink key={a.id} to={`/apps/${a.id}`} className={`rail-item${String(a.id) === openApp ? ' active' : ''}`}
              title={`${a.name} · ${total(a)} secrets`} aria-label={a.name}>
              <span className="rail-abbr">{a.name.slice(0, 2).toUpperCase()}</span>
            </NavLink>
          ))}
        </nav>
        <nav className="sb-links" aria-label="Screens">
          <RailLink to="/" end glyph="▦" label="Overview" />
          <RailLink to="/audit" glyph="≡" label="Audit log" />
        </nav>
        <div className="sb-session">
          <NavLink to="/account" className={`avatar avatar-btn${onAccount ? ' active' : ''}`} title={`${user} (admin): account`} aria-label="Account">
            {user?.[0]?.toUpperCase()}
          </NavLink>
          <ThemeSwitch compact />
          <button className="icon-btn sb-signout" onClick={onSignOut} title="Sign out" aria-label="Sign out">⏻</button>
        </div>
      </aside>
    )
  }

  return (
    <aside className="sidebar">
      <div className="sb-brand">
        <img src="/favicon.svg" alt="" width={28} height={28} />
        <div>
          <div className="sb-title">Vault Manager</div>
          <div className="sb-sub">Secrets per app & env</div>
        </div>
        <button className="icon-btn sb-toggle" onClick={toggle} title="Collapse sidebar (Ctrl+B)" aria-label="Collapse sidebar" aria-expanded>«</button>
      </div>

      <nav className="sb-links" aria-label="Screens">
        <NavItem to="/" end glyph="▦" label="Overview" />
        <NavItem to="/audit" glyph="≡" label="Audit log" />
      </nav>

      <div className="sb-section">
        <span>Applications</span>
        <span className="sb-count">{apps ? apps.length : '…'}</span>
      </div>
      <nav className="sb-nav" aria-label="Applications">
        {!apps && <div className="sb-empty">loading<span className="cursor" /></div>}
        {apps?.length === 0 && <div className="sb-empty">No applications yet</div>}
        {apps?.map((a) => (
          <NavLink key={a.id} to={`/apps/${a.id}`} className={`app-item${String(a.id) === openApp ? ' active' : ''}`}
            title={a.description || a.name}>
            <span className="app-line">
              <span className="app-glyph" aria-hidden="true">{a.name[0].toUpperCase()}</span>
              <span className="app-name">{a.name}</span>
              <span className="app-num">{total(a)}</span>
            </span>
            <span className="app-envs">
              {ENVS.map((e) => <span key={e}>{e} <b>{a.secretCounts?.[e] ?? 0}</b></span>)}
            </span>
          </NavLink>
        ))}
      </nav>

      <div className="sb-session">
        <div className="sb-user">
          <span className="avatar">{user?.[0]?.toUpperCase()}</span>
          <div className="sb-user-main">
            <div className="sb-user-name">{user}<span className="tag admin">admin</span></div>
            <div className="sb-user-cap">Secrets, credentials & audit</div>
          </div>
        </div>
        <ThemeSwitch />
        <div className="sb-actions">
          <NavLink to="/account">Account</NavLink>
          <button className="sb-signout" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </aside>
  )
}

function NavItem({ to, end, glyph, label }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
      <span className="nav-glyph">{glyph}</span>
      <span>{label}</span>
    </NavLink>
  )
}

function RailLink({ to, end, glyph, label }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `rail-item${isActive ? ' active' : ''}`} title={label} aria-label={label}>
      <span className="nav-glyph">{glyph}</span>
    </NavLink>
  )
}
