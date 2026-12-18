import { useCallback, useEffect, useState } from 'react'
import { Link as RouterLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import AppBar from '@mui/material/AppBar'
import Avatar from '@mui/material/Avatar'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Container from '@mui/material/Container'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Toolbar from '@mui/material/Toolbar'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import AppsIcon from '@mui/icons-material/AppsOutlined'
import HistoryIcon from '@mui/icons-material/HistoryOutlined'
import LogoutIcon from '@mui/icons-material/Logout'
import PersonIcon from '@mui/icons-material/PersonOutlined'
import TimerIcon from '@mui/icons-material/TimerOutlined'
import { api, tokenStore } from '../api'
import { useAuth } from '../auth'
import { ToastProvider } from './Feedback'
import { Logo, ThemeToggle } from './ui'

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

const NAV = [
  { to: '/', label: 'Applications', icon: <AppsIcon fontSize="small" />, match: (p) => p === '/' || p.startsWith('/apps/') },
  { to: '/audit', label: 'Audit log', icon: <HistoryIcon fontSize="small" />, match: (p) => p.startsWith('/audit') },
]

/**
 * Shell: a top app bar (brand, navigation, vault health, session, theme, account menu) over the page. The applications
 * are loaded here and shared with the pages through useOutletContext(); pages call reloadApps() after a change.
 */
export default function Layout() {
  const { user, logout } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [apps, setApps] = useState(null)
  const [appsError, setAppsError] = useState('')
  const [menu, setMenu] = useState(null)
  const { health, minutesLeft } = useStatus()

  const reloadApps = useCallback(
    () => api.listApps().then((a) => { setApps(a); setAppsError('') }).catch((e) => setAppsError(e.message)),
    [])
  useEffect(() => { reloadApps() }, [reloadApps])

  const up = health === 'UP'
  const low = minutesLeft !== null && minutesLeft <= SESSION_WARN_MIN
  return (
    <ToastProvider>
      <AppBar position="sticky" sx={{ bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
        <Toolbar sx={{ gap: { xs: 1, md: 2 } }}>
          <Stack component={RouterLink} to="/" direction="row" spacing={1.25}
            sx={{ alignItems: 'center', color: 'inherit', textDecoration: 'none', mr: { md: 2 } }} aria-label="Vault Manager: all applications">
            <Logo size={32} />
            <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.1 }}>Vault Manager</Typography>
              <Typography variant="caption" color="text.secondary">Secrets per app & environment</Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={0.5} component="nav" aria-label="Main">
            {NAV.map((n) => {
              const active = n.match(pathname)
              return (
                <Button key={n.to} component={RouterLink} to={n.to} startIcon={n.icon} aria-current={active ? 'page' : undefined}
                  aria-label={n.label}
                  sx={(t) => ({ whiteSpace: 'nowrap', minWidth: 0,
                    ...(active
                      ? { color: 'primary.main', bgcolor: `rgba(${t.vars.palette.primary.mainChannel} / .14)` }
                      : { color: 'text.secondary' }),
                    '& .MuiButton-startIcon': { mr: { xs: 0, sm: 1 }, ml: { xs: 0, sm: -0.5 } } })}>
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{n.label}</Box>
                </Button>
              )
            })}
          </Stack>

          <Box sx={{ flex: 1 }} />

          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', display: { xs: 'none', md: 'flex' } }}>
            <Tooltip title="GET /actuator/health, every 30 s">
              <Chip size="small" variant="outlined" color={health === null ? 'default' : up ? 'success' : 'error'}
                label={appsError ? 'vault unreachable' : health === null ? 'checking…' : up ? 'vault healthy' : `vault ${health.toLowerCase()}`}
                icon={<Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'currentColor', ml: '8px !important' }} />} />
            </Tooltip>
            {minutesLeft !== null && (
              <Tooltip title="Sign in again when it runs out">
                <Chip size="small" variant={low ? 'filled' : 'outlined'} color={low ? 'warning' : 'default'}
                  icon={<TimerIcon />} label={`${minutesLeft} min left`} />
              </Tooltip>
            )}
          </Stack>

          <ThemeToggle />
          <Tooltip title={`${user} (admin)`}>
            <IconButton onClick={(e) => setMenu(e.currentTarget)} aria-label="Account menu" aria-haspopup="menu">
              <Avatar sx={{ width: 34, height: 34, bgcolor: 'primary.main', color: 'primary.contrastText', fontWeight: 700 }}>
                {user?.[0]?.toUpperCase()}
              </Avatar>
            </IconButton>
          </Tooltip>
          <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
            <Box sx={{ px: 2, py: 1 }}>
              <Typography variant="subtitle2">{user}</Typography>
              <Typography variant="caption" color="text.secondary">Administrator · full access</Typography>
            </Box>
            <Divider />
            <MenuItem onClick={() => { setMenu(null); navigate('/account') }}>
              <ListItemIcon><PersonIcon fontSize="small" /></ListItemIcon>Account
            </MenuItem>
            <MenuItem onClick={() => { setMenu(null); logout() }}>
              <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon>Sign out
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Container maxWidth="xl" component="main" sx={{ py: { xs: 2, md: 4 } }}>
        <Outlet context={{ apps, appsError, reloadApps }} />
      </Container>
    </ToastProvider>
  )
}
