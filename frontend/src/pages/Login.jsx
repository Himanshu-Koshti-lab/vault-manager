import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { api } from '../api'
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
  const { user, login, devLogin } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(insecureContextMessage)
  const [busy, setBusy] = useState(false)
  // Profile "dev" only: { enabled, username } of the one-click admin sign-in.
  const [dev, setDev] = useState(null)

  useEffect(() => { api.devLoginInfo().then(setDev).catch(() => setDev(null)) }, [])

  if (user) return <Navigate to="/" replace />

  const run = async (signIn) => {
    setBusy(true)
    setError('')
    try {
      await signIn()
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const submit = (e) => { e.preventDefault(); run(() => login(username, password)) }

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
        {error && <div className="banner bad" role="alert">{error}</div>}
        <label className="field">Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" required />
        </label>
        <label className="field">Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        <button type="submit" className="primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="secure-note">Your password is encrypted in the browser before it is sent.</p>
        {dev?.enabled && (
          <>
            <div className="login-or">or</div>
            <button type="button" className="block dev-login" disabled={busy} onClick={() => run(devLogin)}>
              Sign in as {dev.username} <span className="tag">dev</span>
            </button>
          </>
        )}
      </form>
    </div>
  )
}
