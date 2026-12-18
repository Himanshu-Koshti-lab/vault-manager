import { useEffect, useState } from 'react'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardActionArea from '@mui/material/CardActionArea'
import CardContent from '@mui/material/CardContent'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Grid from '@mui/material/Grid'
import InputAdornment from '@mui/material/InputAdornment'
import LinearProgress from '@mui/material/LinearProgress'
import MenuItem from '@mui/material/MenuItem'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import AddIcon from '@mui/icons-material/Add'
import SearchIcon from '@mui/icons-material/Search'
import { api, fmt } from '../api'
import { useToast } from '../components/Feedback'
import { AppAvatar, EnvChip, Logo } from '../components/ui'
import { ENVS, totalSecrets } from '../envs'
import { ENV_COLORS } from '../theme'

const SORTS = {
  name: ['Name', (a, b) => a.name.localeCompare(b.name)],
  secrets: ['Most secrets', (a, b) => totalSecrets(b) - totalSecrets(a) || a.name.localeCompare(b.name)],
  newest: ['Newest', (a, b) => new Date(b.createdAt) - new Date(a.createdAt)],
}

/** Overview: totals, then every application as a card. Search and sort are kept in the URL (?q=&sort=). */
export default function Applications() {
  const { apps, appsError, reloadApps } = useOutletContext()
  const navigate = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [showCreate, setShowCreate] = useState(false)
  const q = params.get('q') ?? ''
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'name'
  const setQuery = (changes) => {
    const next = { q, sort, ...changes }
    setParams({ ...(next.q && { q: next.q }), ...(next.sort !== 'name' && { sort: next.sort }) }, { replace: true })
  }

  // ?new=1 opens the create dialog (links from elsewhere).
  useEffect(() => {
    if (params.get('new') === '1') { setShowCreate(true); setParams({}, { replace: true }) }
  }, [params, setParams])

  const list = apps ?? []
  const perEnv = Object.fromEntries(ENVS.map((e) => [e, list.reduce((n, a) => n + (a.secretCounts?.[e] ?? 0), 0)]))
  const all = ENVS.reduce((n, e) => n + perEnv[e], 0)
  const maxCount = Math.max(1, ...list.flatMap((a) => ENVS.map((e) => a.secretCounts?.[e] ?? 0)))
  const f = q.trim().toLowerCase()
  const shown = list.filter((a) => !f || a.name.includes(f) || (a.description ?? '').toLowerCase().includes(f)).sort(SORTS[sort][1])

  const create = showCreate && (
    <CreateApp onClose={() => setShowCreate(false)}
      onCreated={(app) => { setShowCreate(false); reloadApps(); toast(`Created ${app.name}`); if (app?.id) navigate(`/apps/${app.id}`) }} />
  )

  // No applications at all: one card that says what to do.
  if (apps && list.length === 0) {
    return (
      <Stack spacing={3}>
        {appsError && <Alert severity="error">{appsError}</Alert>}
        <Card variant="outlined" sx={{ py: 8, px: 3, textAlign: 'center' }}>
          <Stack spacing={2} sx={{ alignItems: 'center' }}>
            <Logo size={56} />
            <Typography variant="h5" component="h1">No applications yet</Typography>
            <Typography color="text.secondary" sx={{ maxWidth: 480 }}>
              An application holds the secrets of one service, for dev, qa and prod, and the client credentials the
              service reads them with.
            </Typography>
            <Button variant="contained" size="large" startIcon={<AddIcon />} onClick={() => setShowCreate(true)}>
              Create your first application
            </Button>
          </Stack>
        </Card>
        {create}
      </Stack>
    )
  }

  return (
    <Stack spacing={3}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h4" component="h1">Applications</Typography>
          <Typography color="text.secondary">Secrets and client credentials per environment</Typography>
        </Box>
        <Box><Button variant="contained" size="large" startIcon={<AddIcon />} onClick={() => setShowCreate(true)}>New application</Button></Box>
      </Stack>

      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 2.4 }}><Stat label="Applications" value={apps ? list.length : null} sub="registered" /></Grid>
        <Grid size={{ xs: 6, md: 2.4 }}><Stat label="Secrets" value={apps ? all : null} sub="across all environments" /></Grid>
        {ENVS.map((e) => (
          <Grid key={e} size={{ xs: 4, md: 2.4 }}>
            <Stat label={`In ${e}`} value={apps ? perEnv[e] : null} env={e}
              sub={all ? `${Math.round((perEnv[e] / all) * 100)}% of secrets` : 'none yet'} pct={all ? (perEnv[e] / all) * 100 : null} />
          </Grid>
        ))}
      </Grid>

      {appsError && <Alert severity="error">{appsError}</Alert>}

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <TextField placeholder="Search applications" value={q} onChange={(e) => setQuery({ q: e.target.value })}
          sx={{ flex: 1, maxWidth: { sm: 420 } }} aria-label="Search applications"
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> } }} />
        <TextField select label="Sort by" value={sort} onChange={(e) => setQuery({ sort: e.target.value })} sx={{ minWidth: 180 }}>
          {Object.entries(SORTS).map(([k, [label]]) => <MenuItem key={k} value={k}>{label}</MenuItem>)}
        </TextField>
        <Typography variant="body2" color="text.secondary">{apps ? `${shown.length} of ${list.length}` : ''}</Typography>
      </Stack>

      <Grid container spacing={2}>
        {!apps && [0, 1, 2].map((i) => (
          <Grid key={i} size={{ xs: 12, sm: 6, lg: 4 }}><Skeleton variant="rounded" height={210} sx={{ borderRadius: '16px' }} /></Grid>
        ))}
        {apps && shown.length === 0 && (
          <Grid size={12}><Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>No application matches “{q}”.</Typography></Grid>
        )}
        {shown.map((a) => (
          <Grid key={a.id} size={{ xs: 12, sm: 6, lg: 4 }}>
            <AppCard app={a} max={maxCount} onOpen={() => navigate(`/apps/${a.id}`)} />
          </Grid>
        ))}
      </Grid>
      {create}
    </Stack>
  )
}

function AppCard({ app, max, onOpen }) {
  return (
    <Card sx={{ height: '100%' }}>
      {/* A real link target: Tab and Enter open it. */}
      <CardActionArea onClick={onOpen} sx={{ height: '100%', alignItems: 'stretch' }} aria-label={`Open ${app.name}`}>
        <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, height: '100%' }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <AppAvatar name={app.name} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="h6" noWrap className="mono" sx={{ fontSize: 16 }}>{app.name}</Typography>
              <Typography variant="body2" color="text.secondary" noWrap>{app.description || 'No description'}</Typography>
            </Box>
            <Box sx={{ textAlign: 'right' }}>
              <Typography variant="h6" sx={{ lineHeight: 1 }}>{totalSecrets(app)}</Typography>
              <Typography variant="caption" color="text.secondary">secrets</Typography>
            </Box>
          </Stack>
          <Stack spacing={1}>
            {ENVS.map((e) => {
              const n = app.secretCounts?.[e] ?? 0
              return (
                <Stack key={e} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                  <Box sx={{ width: 48 }}><EnvChip env={e} /></Box>
                  <LinearProgress variant="determinate" value={(n / max) * 100} aria-label={`${e}: ${n} secrets`}
                    sx={(t) => ({ flex: 1, height: 6, borderRadius: 3, bgcolor: 'action.hover', '& .MuiLinearProgress-bar': { borderRadius: 3, bgcolor: ENV_COLORS.light[e] },
                      ...t.applyStyles('dark', { '& .MuiLinearProgress-bar': { bgcolor: ENV_COLORS.dark[e] } }) })} />
                  <Typography variant="body2" sx={{ width: 24, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{n}</Typography>
                </Stack>
              )
            })}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 'auto' }}>Created {fmt(app.createdAt)}</Typography>
        </CardContent>
      </CardActionArea>
    </Card>
  )
}

export function Stat({ label, value, sub, env, pct }) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="overline" color="text.secondary">{label}</Typography>
        </Stack>
        <Typography variant="h4" sx={{ fontVariantNumeric: 'tabular-nums' }}>{value ?? <Skeleton width={48} />}</Typography>
        {pct != null && (
          <LinearProgress variant="determinate" value={pct} sx={(t) => ({ my: 1, height: 4, borderRadius: 2, bgcolor: 'action.hover', '& .MuiLinearProgress-bar': { bgcolor: ENV_COLORS.light[env] },
            ...t.applyStyles('dark', { '& .MuiLinearProgress-bar': { bgcolor: ENV_COLORS.dark[env] } }) })} />
        )}
        <Typography variant="body2" color="text.secondary">{sub}</Typography>
      </CardContent>
    </Card>
  )
}

function CreateApp({ onClose, onCreated }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    try {
      onCreated(await api.createApp(name.trim(), description.trim()))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth slotProps={{ paper: { component: 'form', onSubmit: submit } }}>
      <DialogTitle>New application</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="payment-service"
            autoFocus required fullWidth helperText="Lowercase letters, digits and dashes" slotProps={{ htmlInput: { className: 'mono', 'data-field': 'name' } }} />
          <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" fullWidth
            slotProps={{ htmlInput: { 'data-field': 'description' } }} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="contained">Create</Button>
      </DialogActions>
    </Dialog>
  )
}
