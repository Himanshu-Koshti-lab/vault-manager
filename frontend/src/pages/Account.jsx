import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import { useToast } from '../components/Feedback'

export default function Account() {
  const { user } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmNext, setConfirmNext] = useState('')
  const [msg, setMsg] = useState(null)
  const toast = useToast()

  const submit = async (e) => {
    e.preventDefault()
    if (next !== confirmNext) return setMsg({ type: 'bad', text: 'New passwords do not match' })
    try {
      await api.changePassword(user, current, next)
      setCurrent(''); setNext(''); setConfirmNext('')
      setMsg(null)
      toast('Password changed')
    } catch (err) {
      setMsg({ type: 'bad', text: err.message })
    }
  }

  return (
    <div className="page">
      <div className="card app-head">
        <div className="app-head-top">
          <span className="avatar">{user?.[0]?.toUpperCase()}</span>
          <div className="app-head-main">
            <div className="app-head-name">{user}<span className="tag admin">admin</span></div>
            <div className="app-head-desc">Manages applications, secrets and client credentials, and reads the audit log.</div>
          </div>
        </div>
      </div>
      <div className="two-col">
        <section className="card panel" aria-label="Change password">
          <h3>Change password</h3>
          {msg && <div className={`banner ${msg.type}`}>{msg.text}</div>}
          <form className="form" onSubmit={submit}>
            <label className="field">Current password
              <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
            </label>
            <label className="field">New password (min 8 characters)
              <input type="password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} autoComplete="new-password" required />
            </label>
            <label className="field">Confirm new password
              <input type="password" value={confirmNext} onChange={(e) => setConfirmNext(e.target.value)} autoComplete="new-password" required />
            </label>
            <div className="form-actions"><button type="submit" className="primary">Change password</button></div>
          </form>
        </section>
        <section className="card panel" aria-label="How your password is protected">
          <h3>How your password is protected</h3>
          <ul>
            <li>It is encrypted in your browser before it is sent.</li>
            <li>The server stores only a BCrypt hash, never the password itself.</li>
            <li>Every sign-in and failed attempt is written to the audit log.</li>
          </ul>
        </section>
      </div>
    </div>
  )
}
