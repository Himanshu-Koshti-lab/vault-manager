import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { assertSecureContext } from '../transportCrypto'

function insecureContextMessage() {
  try {
    assertSecureContext()
    return ''
  } catch (e) {
    return e.message
  }
}

export default function Login() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(insecureContextMessage)
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to="/" replace />

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(username, password)
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-page">
      <div className="bento login-bento">
        <section className="tile slate login-brand span-3 row-2">
          <div className="login-logo" aria-hidden="true">🔐</div>
          <div>
            <h1>Vault<br />Manager</h1>
            <p className="muted">Secrets per application and environment. Written by admins, read only by your services.</p>
          </div>
        </section>
        <form className="tile login-card span-3 row-2" onSubmit={submit}>
          <h2>Administrator sign in</h2>
          {error && <div className="alert error">{error}</div>}
          <label>Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" required />
          </label>
          <label>Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p className="hint">Demo login: <code>admin</code> / <code>Admin@123</code></p>
          <p className="hint">🔒 Your password is encrypted in the browser before it is sent.</p>
        </form>
        <div className="tile feature span-2">
          <span className="icon" aria-hidden="true">🛡️</span>
          <h3>AES-256-GCM</h3>
          <p className="muted">Secret values are encrypted at rest.</p>
        </div>
        <div className="tile feature accent span-2">
          <span className="icon" aria-hidden="true">✍️</span>
          <h3>Write-only</h3>
          <p className="muted">The admin UI never shows a stored value.</p>
        </div>
        <div className="tile feature oat span-2">
          <span className="icon" aria-hidden="true">📜</span>
          <h3>Audited</h3>
          <p className="muted">Every change and every read is logged.</p>
        </div>
      </div>
    </div>
  )
}
