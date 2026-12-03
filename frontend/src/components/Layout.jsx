import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Layout() {
  const { user, logout } = useAuth()
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark" aria-hidden="true">🔐</span>Vault Manager</div>
        <nav>
          <NavLink to="/" end>Applications</NavLink>
          <NavLink to="/audit">Audit log</NavLink>
          <NavLink to="/account">Account</NavLink>
        </nav>
        <div className="user">
          <span className="avatar" aria-hidden="true">{user?.[0]}</span>
          <span>{user}</span>
          <button className="btn ghost" onClick={logout}>Log out</button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  )
}
