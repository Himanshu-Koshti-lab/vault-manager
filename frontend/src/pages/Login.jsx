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
      <span className="blob b1" /><span className="blob b2" /><span className="blob b3" /><span className="blob b4" />
      <form className="card login-card" onSubmit={submit}>
        <div className="login-logo">🔐</div>
        <h1>Vault Manager</h1>
        <p className="muted">Administrator sign in</p>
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
    </div>
  )
}
