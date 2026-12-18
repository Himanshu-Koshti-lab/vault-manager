import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ThemeSwitch } from '../theme'

/**
 * Profile menu at the right of the top bar: the avatar opens a panel with who is signed in, the dark / light switch,
 * Account and Sign out. It closes on Escape or a click elsewhere.
 */
export default function UserMenu({ user, onSignOut }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const button = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const esc = (e) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  const navigate = useNavigate()
  const letter = user?.[0]?.toUpperCase()
  return (
    <div className="user-menu" ref={ref}>
      <button ref={button} className="avatar-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Account: ${user}`} title={`${user} (admin)`}>
        <span className="avatar">{letter}</span>
      </button>
      {open && (
        <div className="user-menu-panel" role="menu" aria-label="Account">
          <div className="um-user">
            <span className="avatar">{letter}</span>
            <div className="um-user-main">
              <div className="um-name">{user}<span className="tag admin">admin</span></div>
              <div className="um-cap">Full access</div>
            </div>
          </div>
          <div className="user-menu-section">
            <span className="user-menu-label">Theme</span>
            <ThemeSwitch />
          </div>
          <div className="user-menu-actions">
            <button role="menuitem" onClick={() => { setOpen(false); navigate('/account') }}>Account</button>
            <button role="menuitem" onClick={() => { setOpen(false); onSignOut() }}>⏻ Sign out</button>
          </div>
        </div>
      )}
    </div>
  )
}
