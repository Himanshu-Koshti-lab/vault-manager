import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link as RouterLink, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Breadcrumbs from '@mui/material/Breadcrumbs'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Chip from '@mui/material/Chip'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import Link from '@mui/material/Link'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid'
import AddIcon from '@mui/icons-material/Add'
import BlockIcon from '@mui/icons-material/Block'
import CheckIcon from '@mui/icons-material/CheckCircleOutlined'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import EditIcon from '@mui/icons-material/EditOutlined'
import KeyIcon from '@mui/icons-material/KeyOutlined'
import LockIcon from '@mui/icons-material/LockOutlined'
import { api, fmt } from '../api'
import { Confirm, useToast } from '../components/Feedback'
import SecretInput from '../components/SecretInput'
import { AppAvatar, EnvChip } from '../components/ui'
import { ENVS, totalSecrets } from '../envs'
import { MONO } from '../theme'

// Address consumer services use to reach the vault API. The backend serves the UI too, so by default that
// is the UI's own origin; set VITE_PUBLIC_VAULT_URL at build time when services use another address.
const VAULT_URL = import.meta.env.VITE_PUBLIC_VAULT_URL || window.location.origin

const TABS = [['secrets', 'Secrets'], ['credentials', 'Credentials'], ['connect', 'Connect']]
const date = (v) => (v ? new Date(v) : null)

/** Shared DataGrid setup: sortable and filterable columns, a toolbar with quick search, no row selection. */
const gridProps = {
  showToolbar: true,
  disableRowSelectionOnClick: true,
  autoHeight: true,
  density: 'standard',
  pageSizeOptions: [10, 25, 50],
  initialState: { pagination: { paginationModel: { pageSize: 10 } } },
  slotProps: { toolbar: { showQuickFilter: true, quickFilterProps: { debounceMs: 200 } } },
  sx: { borderRadius: '16px', bgcolor: 'background.paper', '& .MuiDataGrid-cell:focus, & .MuiDataGrid-columnHeader:focus': { outlineOffset: -2 } },
}

/**
 * One application: environment in the header, then one tab at a time (Secrets, Credentials, Connect), and the danger
 * zone at the bottom. Environment and tab are in the URL (?env=prod&tab=credentials).
 */
export default function ApplicationDetail() {
  const { appId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { reloadApps } = useOutletContext()
  const [params, setParams] = useSearchParams()
  const env = ENVS.includes(params.get('env')) ? params.get('env') : 'dev'
  const tab = TABS.some(([t]) => t === params.get('tab')) ? params.get('tab') : 'secrets'
  const go = (changes) => {
    const next = { env, tab, ...changes }
    setParams({ ...(next.env !== 'dev' && { env: next.env }), ...(next.tab !== 'secrets' && { tab: next.tab }) })
  }

  const [app, setApp] = useState(null)
  const [error, setError] = useState('')
  const [creds, setCreds] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const loadApp = useCallback(() => api.getApp(appId).then((a) => { setApp(a); setError('') }).catch((e) => setError(e.message)), [appId])
  useEffect(() => { setApp(null); loadApp() }, [loadApp])
  const loadCreds = useCallback(() => api.listCredentials(appId, env).then(setCreds).catch((e) => setError(e.message)), [appId, env])
  useEffect(() => { setCreds(null); loadCreds() }, [loadCreds])
  const changed = () => { loadApp(); reloadApps() }

  if (!app) return error ? <Alert severity="error">{error}</Alert> : <Skeleton variant="rounded" height={180} sx={{ borderRadius: '16px' }} />

  const counts = { secrets: app.secretCounts?.[env] ?? 0, credentials: creds?.length }
  return (
    <Stack spacing={3}>
      <Breadcrumbs aria-label="Where you are">
        <Link component={RouterLink} to="/" underline="hover" color="inherit">Applications</Link>
        <Typography color="text.primary" className="mono">{app.name}</Typography>
      </Breadcrumbs>

      <Card>
        <CardContent sx={{ pb: 0 }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' } }}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flex: 1, minWidth: 0 }}>
              <AppAvatar name={app.name} size={52} />
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="h5" component="h1" className="mono" noWrap>{app.name}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {app.description || 'No description'} · {totalSecrets(app)} secrets · created {fmt(app.createdAt)}
                </Typography>
              </Box>
            </Stack>
            <Stack spacing={0.5} sx={{ alignItems: { md: 'flex-end' } }}>
              <Typography variant="caption" color="text.secondary">Environment</Typography>
              <ToggleButtonGroup exclusive size="small" value={env} onChange={(_, v) => v && go({ env: v })} aria-label="Environment">
                {ENVS.map((e) => (
                  <ToggleButton key={e} value={e} sx={{ px: 1.5, gap: 1, textTransform: 'none' }} aria-label={`${e}: ${app.secretCounts?.[e] ?? 0} secrets`}>
                    <EnvChip env={e} /> {app.secretCounts?.[e] ?? 0}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            </Stack>
          </Stack>
          <Tabs value={tab} onChange={(_, t) => go({ tab: t })} sx={{ mt: 2 }} aria-label="Sections">
            {TABS.map(([t, label]) => (
              <Tab key={t} value={t} iconPosition="end"
                label={label} icon={counts[t] !== undefined ? <Chip size="small" label={counts[t]} sx={{ height: 20 }} /> : undefined} />
            ))}
          </Tabs>
        </CardContent>
      </Card>
      {error && <Alert severity="error">{error}</Alert>}

      {tab === 'secrets' && <SecretsPanel appId={appId} env={env} onChanged={changed} />}
      {tab === 'credentials' && <CredentialsPanel appId={appId} env={env} creds={creds} reload={loadCreds} />}
      {tab === 'connect' && <ConnectPanel app={app} env={env} creds={creds} onCredentials={() => go({ tab: 'credentials' })} />}

      <Card component="section" aria-label="Danger zone" sx={(t) => ({ borderColor: `rgba(${t.vars.palette.error.mainChannel} / .45)` })}>
        <CardContent>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="subtitle1" color="error" sx={{ fontWeight: 600 }}>Danger zone</Typography>
              <Typography variant="body2" color="text.secondary">
                Deleting <b>{app.name}</b> removes all its secrets and client credentials, in every environment. Services using it lose access at once.
              </Typography>
            </Box>
            <Button variant="outlined" color="error" startIcon={<DeleteIcon />} onClick={() => setDeleting(true)}>Delete application</Button>
          </Stack>
        </CardContent>
      </Card>

      {deleting && (
        <Confirm title={`Delete ${app.name}?`} confirmLabel="Delete application" requireText={app.name}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await api.deleteApp(appId)
            reloadApps()
            toast(`Deleted ${app.name} with all its secrets and credentials`)
            navigate('/')
          }}>
          This deletes <b>{totalSecrets(app)}</b> secrets and every client credential of <b>{app.name}</b>, in dev, qa and prod. It cannot be undone.
        </Confirm>
      )}
    </Stack>
  )
}

// ------------------------------------------------------------------ secrets

function SecretsPanel({ appId, env, onChanged }) {
  const toast = useToast()
  const [secrets, setSecrets] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // key being updated, or '' for new
  const [removing, setRemoving] = useState(null)

  const load = useCallback(() => api.listSecrets(appId, env).then(setSecrets).catch((e) => setError(e.message)), [appId, env])
  useEffect(() => { setError(''); setSecrets(null); load() }, [load])
  const saved = (msg) => { setEditing(null); toast(msg); load(); onChanged() }

  const columns = useMemo(() => [
    { field: 'key', headerName: 'Key', flex: 1.2, minWidth: 180, renderCell: (p) => <Box component="span" sx={{ fontFamily: MONO, fontWeight: 600 }}>{p.value}</Box> },
    { field: 'value', headerName: 'Value', flex: 1, minWidth: 140, sortable: false, filterable: false, disableColumnMenu: true,
      renderCell: () => (
        <Tooltip title="Hidden: values cannot be viewed">
          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, color: 'text.disabled' }}>
            <LockIcon sx={{ fontSize: 16 }} />••••••••••
          </Box>
        </Tooltip>
      ) },
    { field: 'version', headerName: 'Version', type: 'number', width: 100, renderCell: (p) => <Chip size="small" variant="outlined" label={`v${p.value}`} /> },
    { field: 'updatedAt', headerName: 'Last updated', type: 'dateTime', flex: 1, minWidth: 190, valueGetter: date, valueFormatter: (v) => fmt(v) },
    { field: 'updatedBy', headerName: 'By', width: 120 },
    { field: 'actions', type: 'actions', headerName: '', width: 100, getActions: (p) => [
      <GridActionsCellItem key="u" icon={<EditIcon />} label={`Update ${p.row.key}`} onClick={() => setEditing(p.row.key)} />,
      <GridActionsCellItem key="d" icon={<DeleteIcon color="error" />} label={`Delete ${p.row.key}`} onClick={() => setRemoving(p.row.key)} />,
    ] },
  ], [])

  return (
    <Stack spacing={2} component="section" aria-label="Secrets">
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flex: 1, color: 'text.secondary' }}>
          <LockIcon fontSize="small" />
          <Typography variant="body2">Values are write-only: encrypted at rest, they can be replaced but never viewed here.</Typography>
        </Stack>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('')}>Add secret</Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      <DataGrid {...gridProps} rows={secrets ?? []} columns={columns} getRowId={(r) => r.key} loading={!secrets && !error}
        initialState={{ ...gridProps.initialState, sorting: { sortModel: [{ field: 'key', sort: 'asc' }] } }}
        localeText={{ noRowsLabel: `No secrets in ${env} yet` }} aria-label={`Secrets in ${env}`} />
      {editing !== null && (
        <SecretForm appId={appId} env={env} secretKey={editing} onClose={() => setEditing(null)} onSaved={saved} />
      )}
      {removing && (
        <Confirm title={`Delete ${removing}?`} confirmLabel="Delete secret" onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.deleteSecret(appId, env, removing)
            toast(`Deleted ${removing} from ${env}`)
            load(); onChanged()
          }}>
          Removes <code>{removing}</code> from <EnvChip env={env} />. Services reading it stop receiving it at their next start.
        </Confirm>
      )}
    </Stack>
  )
}

function SecretForm({ appId, env, secretKey, onClose, onSaved }) {
  const isNew = secretKey === ''
  const [key, setKey] = useState(secretKey)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      if (isNew) await api.createSecret(appId, env, key.trim(), value)
      else await api.updateSecret(appId, env, key, value)
      setValue('')
      onSaved(isNew ? `Added ${key.trim()} to ${env}` : `Updated ${key} in ${env}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth slotProps={{ paper: { component: 'form', onSubmit: submit } }}>
      <DialogTitle>{isNew ? <>Add secret to <EnvChip env={env} /></> : <>Update <code>{secretKey}</code> in <EnvChip env={env} /></>}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField label="Key" value={key} onChange={(e) => setKey(e.target.value)} disabled={!isNew} placeholder="DB_PASSWORD"
            autoFocus={isNew} required fullWidth slotProps={{ htmlInput: { className: 'mono', 'data-field': 'key' } }} />
          <SecretInput label={isNew ? 'Value' : 'New value'} value={value} onChange={setValue} autoFocus={!isNew} />
          {!isNew && <Typography variant="body2" color="text.secondary">The current value is not shown. Saving replaces it and bumps the version.</Typography>}
          <Alert severity="info" icon={<LockIcon fontSize="inherit" />}>Encrypted in your browser before it is sent. Only the vault server can read it.</Alert>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="contained" disabled={busy || !value}>{isNew ? 'Add secret' : 'Save new value'}</Button>
      </DialogActions>
    </Dialog>
  )
}

// ------------------------------------------------------------------ credentials

function CredentialsPanel({ appId, env, creds, reload }) {
  const toast = useToast()
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)
  const [revoking, setRevoking] = useState(null)
  const [label, setLabel] = useState('')

  const create = async (e) => {
    e.preventDefault()
    try {
      setCreated(await api.createCredential(appId, env, label.trim() || null))
      setLabel('')
      reload()
    } catch (err) { setError(err.message) }
  }
  const toggle = useCallback(async (c) => {
    try {
      await api.toggleCredential(appId, c.clientId, !c.enabled)
      toast(`${c.enabled ? 'Disabled' : 'Enabled'} ${c.clientId}`)
      reload()
    } catch (err) { toast(err.message, 'error') }
  }, [appId, reload, toast])

  const columns = useMemo(() => [
    { field: 'clientId', headerName: 'Client ID', flex: 1.3, minWidth: 220, renderCell: (p) => <Box component="span" sx={{ fontFamily: MONO }}>{p.value}</Box> },
    { field: 'label', headerName: 'Label', flex: 1, minWidth: 140, valueFormatter: (v) => v || '—' },
    { field: 'status', headerName: 'Status', type: 'singleSelect', valueOptions: ['active', 'disabled'], width: 120,
      valueGetter: (_, row) => (row.enabled ? 'active' : 'disabled'),
      renderCell: (p) => <Chip size="small" label={p.value} color={p.value === 'active' ? 'success' : 'default'} variant="outlined" /> },
    { field: 'createdAt', headerName: 'Created', type: 'dateTime', flex: 1, minWidth: 180, valueGetter: date, valueFormatter: (v) => fmt(v) },
    { field: 'lastUsedAt', headerName: 'Last used', type: 'dateTime', flex: 1, minWidth: 180, valueGetter: date, valueFormatter: (v) => (v ? fmt(v) : 'never') },
    { field: 'actions', type: 'actions', headerName: '', width: 100, getActions: (p) => [
      <GridActionsCellItem key="t" icon={p.row.enabled ? <BlockIcon /> : <CheckIcon />} label={p.row.enabled ? `Disable ${p.row.clientId}` : `Enable ${p.row.clientId}`} onClick={() => toggle(p.row)} />,
      <GridActionsCellItem key="r" icon={<DeleteIcon color="error" />} label={`Revoke ${p.row.clientId}`} onClick={() => setRevoking(p.row)} />,
    ] },
  ], [toggle])

  return (
    <Stack spacing={2} component="section" aria-label="Client credentials">
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} component="form" onSubmit={create} sx={{ alignItems: { md: 'center' } }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
          Give these to the backend service. A credential reads only <b>{env}</b> secrets of this application.
        </Typography>
        <TextField label="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} sx={{ minWidth: 240 }}
          slotProps={{ htmlInput: { 'aria-label': 'Credential label' } }} />
        <Button type="submit" variant="contained" startIcon={<KeyIcon />}>Generate credential</Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      <DataGrid {...gridProps} rows={creds ?? []} columns={columns} getRowId={(r) => r.clientId} loading={!creds}
        initialState={{ ...gridProps.initialState, sorting: { sortModel: [{ field: 'createdAt', sort: 'desc' }] } }}
        localeText={{ noRowsLabel: `No credentials for ${env} yet` }} aria-label={`Credentials for ${env}`} />
      {created && <NewCredential cred={created} onClose={() => setCreated(null)} />}
      {revoking && (
        <Confirm title={`Revoke ${revoking.clientId}?`} confirmLabel="Revoke credential" onClose={() => setRevoking(null)}
          onConfirm={async () => {
            await api.revokeCredential(appId, revoking.clientId)
            toast(`Revoked ${revoking.clientId}`)
            reload()
          }}>
          Services using <code>{revoking.clientId}</code>{revoking.label && <> ({revoking.label})</>} lose access to the <b>{env}</b> secrets immediately. To pause it instead, disable it.
        </Confirm>
      )}
    </Stack>
  )
}

function CopyRow({ label, value, secret }) {
  const [copied, setCopied] = useState(false)
  return (
    <Stack spacing={0.5}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', p: 1, pl: 1.5, borderRadius: '12px', border: 1, borderColor: secret ? 'warning.main' : 'divider', bgcolor: 'action.hover', }}>
        <Typography className="mono" variant="body2" sx={{ flex: 1, overflowWrap: 'anywhere' }}>{value}</Typography>
        <Tooltip title={copied ? 'Copied' : 'Copy'}>
          <IconButton size="small" aria-label={`Copy ${label}`} onClick={async () => { await navigator.clipboard?.writeText(value); setCopied(true) }}>
            {copied ? <CheckIcon fontSize="small" color="success" /> : <ContentCopyIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      </Stack>
    </Stack>
  )
}

function NewCredential({ cred, onClose }) {
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Credential created</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Alert severity="warning">Copy the client secret now. It is stored as a BCrypt hash and <b>cannot be shown again</b>.</Alert>
          <CopyRow label="Vault URL" value={VAULT_URL} />
          <CopyRow label="Client ID" value={cred.clientId} />
          <CopyRow label="Client secret" value={cred.clientSecret} secret />
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" color="text.secondary">Scope</Typography>
            <Typography variant="body2" className="mono">{cred.application}</Typography>
            <EnvChip env={cred.environment} />
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="contained" onClick={onClose}>I have saved it</Button>
      </DialogActions>
    </Dialog>
  )
}

// ------------------------------------------------------------------ connect

function ConnectPanel({ app, env, creds, onCredentials }) {
  const active = creds?.filter((c) => c.enabled).length
  const snippet = `curl -s ${VAULT_URL}/api/v1/secrets?keys=DB_URL,DB_PASSWORD \\
  -H "X-Vault-Client-Id: <client-id-for-${env}>" \\
  -H "X-Vault-Client-Secret: <client-secret>"`
  return (
    <Grid container spacing={2} component="section" aria-label="Connect a service">
      <Grid size={{ xs: 12, md: 7 }}>
        <Card sx={{ height: '100%' }}>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6">Read the secrets from a backend</Typography>
              <Typography variant="body2" color="text.secondary">
                A service reads <b>{app.name}</b>'s <EnvChip env={env} /> secrets once at startup, with a client id and secret for this environment.
              </Typography>
              <Box component="pre" className="mono" sx={{ m: 0, p: 2, borderRadius: '12px', bgcolor: 'action.hover', overflowX: 'auto', fontSize: 13, lineHeight: 1.6 }}>{snippet}</Box>
              <Typography variant="body2" color="text.secondary">
                For Spring Boot, Java, Node.js, Python, Docker and Kubernetes, see <code>docs/consumer-integration.md</code> in the repository.
              </Typography>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12, md: 5 }}>
        <Card sx={{ height: '100%' }}>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6">What the service needs</Typography>
              <CopyRow label="Vault URL" value={VAULT_URL} />
              <CopyRow label="Application" value={app.name} />
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><Typography variant="body2" color="text.secondary">Environment</Typography><EnvChip env={env} /></Stack>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" color="text.secondary">Credentials</Typography>
                <Typography variant="body2">{creds ? `${active} active of ${creds.length}` : '…'}</Typography>
                <Button size="small" onClick={onCredentials}>{creds?.length ? 'Manage' : 'Generate one'}</Button>
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  )
}
