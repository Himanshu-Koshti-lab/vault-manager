import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import LockIcon from '@mui/icons-material/LockOutlined'
import { api } from '../api'
import { useAuth } from '../auth'
import { Logo, ThemeToggle } from '../components/ui'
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
    <Box sx={(t) => ({
      minHeight: '100%', display: 'grid', placeItems: 'center', p: 2, position: 'relative',
      background: 'radial-gradient(900px 520px at 50% -10%, rgba(132, 204, 22, .18), transparent 70%), #f6f8f0',
      ...t.applyStyles('dark', { background: 'radial-gradient(900px 520px at 50% -10%, rgba(132, 204, 22, .16), transparent 70%), #121410' }),
    })}>
      <ThemeToggle sx={{ position: 'absolute', top: 16, right: 16 }} />
      <Card elevation={3} sx={{ width: 400, maxWidth: '100%', borderRadius: '28px' }}>
        <CardContent component="form" onSubmit={submit} sx={{ p: 4, '&:last-child': { pb: 4 } }}>
          <Stack spacing={2.5}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <Logo size={44} />
              <Box>
                <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>Vault Manager</Typography>
                <Typography variant="body2" color="text.secondary">Administrator sign in</Typography>
              </Box>
            </Stack>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Username" value={username} onChange={(e) => setUsername(e.target.value)}
              autoFocus autoComplete="username" required fullWidth size="medium" />
            <TextField label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password" required fullWidth size="medium" />
            <Button type="submit" variant="contained" size="large" disabled={busy} fullWidth>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.secondary' }}>
              <LockIcon sx={{ fontSize: 16 }} />
              <Typography variant="caption">Your password is encrypted in the browser before it is sent.</Typography>
            </Stack>
            {dev?.enabled && (
              <>
                <Divider><Typography variant="caption" color="text.secondary">or</Typography></Divider>
                <Button variant="outlined" size="large" fullWidth disabled={busy} onClick={() => run(devLogin)}>
                  Sign in as {dev.username}
                  <Chip component="span" label="dev" size="small" sx={{ ml: 1, height: 20, fontSize: 11 }} />
                </Button>
              </>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  )
}
