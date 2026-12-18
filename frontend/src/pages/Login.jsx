import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { ThemeSwitch } from '../theme'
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
    <div className="login-screen">
      <ThemeSwitch className="login-theme" />
      <form className="card login-card" onSubmit={submit}>
        <div className="login-brand">
          <img src="/favicon.svg" alt="" width={40} height={40} />
          <div>
            <div className="login-title">Vault Manager</div>
            <div className="muted">Administrator sign in</div>
          </div>
        </div>
        <p className="login-note">Secrets per application and environment. Written by admins, read only by your services.</p>
        {error && <div className="banner bad" role="alert">{error}</div>}
        <label className="field">Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" required />
        </label>
        <label className="field">Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        <button type="submit" className="primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="secure-note">Your password is encrypted in the browser before it is sent.</p>
        <p className="login-note">Demo login: <code>admin</code> / <code>Admin@123</code></p>
        <div className="login-facts" aria-label="How secrets are kept">
          <span className="tag admin">AES-256-GCM at rest</span>
          <span className="tag">write-only values</span>
          <span className="tag">every read audited</span>
        </div>
      </form>
    </div>
  )
}
