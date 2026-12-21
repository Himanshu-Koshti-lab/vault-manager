import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useMatch } from 'react-router-dom'
import { api, tokenStore } from '../api'
import { useAuth } from '../auth'
import { totalSecrets } from '../envs'
import { ToastProvider } from './Feedback'
import Sidebar from './Sidebar'
import UserMenu from './UserMenu'
import AboutButton from './About'

const HEALTH_POLL_MS = 30_000
const SESSION_WARN_MIN = 5

/** Expiry of the admin session: the `exp` claim of the JWT, as a Date (null when unreadable). */
function sessionExpiry() {
  try {
    const payload = tokenStore.get().split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return new Date(JSON.parse(atob(payload)).exp * 1000)
  } catch {
    return null
  }
}

/** Backend health (/actuator/health) and the minutes left in this session, both refreshed in the background. */
function useStatus() {
  const [health, setHealth] = useState(null) // 'UP', another status, or 'unreachable'
  const [minutesLeft, setMinutesLeft] = useState(null)
  useEffect(() => {
    const check = () => fetch('/actuator/health', { cache: 'no-store' })
      .then((r) => r.json()).then((b) => setHealth(b.status ?? 'unknown')).catch(() => setHealth('unreachable'))
    const tick = () => {
      const exp = sessionExpiry()
      setMinutesLeft(exp ? Math.max(0, Math.ceil((exp - Date.now()) / 60_000)) : null)
    }
    check(); tick()
    const h = setInterval(check, HEALTH_POLL_MS)
    const t = setInterval(tick, 15_000)
    return () => { clearInterval(h); clearInterval(t) }
  }, [])
  return { health, minutesLeft }
}

/**
 * Shell: sidebar, a top bar with where you are and the profile menu, the page, and a status bar. The applications are loaded here, so the
 * sidebar and the pages share one list; pages get it with useOutletContext() and call reloadApps() after a change.
 */
export default function Layout() {
  const { user, logout } = useAuth()
  const [apps, setApps] = useState(null)
  const [appsError, setAppsError] = useState('')

  const reloadApps = useCallback(
    () => api.listApps().then((a) => { setApps(a); setAppsError('') }).catch((e) => setAppsError(e.message)),
    [])
  useEffect(() => { reloadApps() }, [reloadApps])

  const secrets = apps?.reduce((n, a) => n + totalSecrets(a), 0)
  const { health, minutesLeft } = useStatus()
  const up = health === 'UP'
  return (
    <ToastProvider>
    <div className="shell">
      <Sidebar apps={apps} />
      <main className="workspace">
        <header className="topbar">
          <Crumbs user={user} apps={apps} />
          <AboutButton />
          <UserMenu user={user} onSignOut={logout} />
        </header>
        <div className="content">
          <Outlet context={{ apps, appsError, reloadApps }} />
        </div>
        <footer className="statusbar">
          {appsError ? (
            <span className="seg bad-text"><span className="dot bad" /> vault unreachable: {appsError}</span>
          ) : (
            <span className={`seg${health && !up ? ' bad-text' : ''}`} title="GET /actuator/health, every 30 s">
              {health === null ? 'checking…' : up ? <><span className="live-dot" /> vault <b>healthy</b></> : <><span className="dot bad" /> vault {health.toLowerCase()}</>}
            </span>
          )}
          {minutesLeft !== null && (
            <span className={`seg${minutesLeft <= SESSION_WARN_MIN ? ' warn-text' : ''}`} title="Sign in again when it runs out">
              session <b>{minutesLeft} min</b> left
            </span>
          )}
          {apps && <span className="seg"><b>{apps.length}</b> applications · <b>{secrets}</b> secrets</span>}
          <span className="seg">AES-256-GCM at rest · values write-only</span>
        </footer>
      </main>
    </div>
    </ToastProvider>
  )
}

/** Title of the current screen, with a way back for the detail screens. */
function Crumbs({ user, apps }) {
  const appMatch = useMatch('/apps/:appId')
  const audit = useMatch('/audit')
  const account = useMatch('/account')
  if (appMatch) {
    const app = apps?.find((a) => String(a.id) === appMatch.params.appId)
    return (
      <div className="crumbs">
        <Link className="crumb-root" to="/">← Applications</Link>
        <span className="crumb-sep">/</span>
        <h1>{app?.name ?? '…'}</h1>
      </div>
    )
  }
  if (audit) {
    return <div className="crumbs"><h1>Audit log</h1><span className="crumb-note">Every admin change and every client read</span></div>
  }
  if (account) {
    return (
      <div className="crumbs">
        <span className="crumb-root">{user}</span>
        <span className="crumb-sep">/</span>
        <h1>Account</h1>
        <span className="crumb-note">Your password</span>
      </div>
    )
  }
  return <div className="crumbs"><h1>Applications</h1><span className="crumb-note">Secrets and client credentials per environment</span></div>
}
