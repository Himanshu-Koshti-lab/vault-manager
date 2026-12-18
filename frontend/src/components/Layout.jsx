import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useMatch } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { totalSecrets } from '../envs'
import Sidebar from './Sidebar'

/**
 * Shell: sidebar, a top bar with where you are, the page, and a status bar. The applications are loaded here, so the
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
  return (
    <div className="shell">
      <Sidebar user={user} apps={apps} onSignOut={logout} />
      <main className="workspace">
        <header className="topbar"><Crumbs user={user} apps={apps} /></header>
        <div className="content">
          <Outlet context={{ apps, appsError, reloadApps }} />
        </div>
        <footer className="statusbar">
          {appsError ? (
            <span className="seg bad-text"><span className="dot bad" /> vault unreachable: {appsError}</span>
          ) : apps ? (
            <>
              <span className="seg"><span className="live-dot" /> connected to <b>{window.location.host}</b></span>
              <span className="seg"><b>{apps.length}</b> applications</span>
              <span className="seg"><b>{secrets}</b> secrets, AES-256-GCM at rest</span>
              <span className="seg">values write-only</span>
            </>
          ) : (
            <span className="seg muted">connecting…</span>
          )}
        </footer>
      </main>
    </div>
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
