import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import Chip from '@mui/material/Chip'
import Grid from '@mui/material/Grid'
import InputAdornment from '@mui/material/InputAdornment'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { DataGrid } from '@mui/x-data-grid'
import RefreshIcon from '@mui/icons-material/Refresh'
import SearchIcon from '@mui/icons-material/Search'
import { api } from '../api'
import { EnvChip } from '../components/ui'
import { ENVS } from '../envs'
import { MONO } from '../theme'
import { Stat } from './Applications'

const PAGE_SIZES = [10, 25, 50, 100]
const DEFAULT_SIZE = 25

/** Filters, sort and page live in the URL, so refresh, back and shared links keep the view. */
function useAuditQuery() {
  const [params, setParams] = useSearchParams()
  const query = {
    page: Math.max(Number(params.get('page')) || 1, 1),
    size: PAGE_SIZES.includes(Number(params.get('size'))) ? Number(params.get('size')) : DEFAULT_SIZE,
    q: params.get('q') || '',
    actorType: params.get('actor') || '',
    env: params.get('env') || '',
    action: params.get('action') || '',
    order: params.get('order') === 'asc' ? 'asc' : 'desc',
  }
  const update = (changes) => {
    const next = { ...query, page: 1, ...changes } // any filter change goes back to page 1
    const out = {}
    if (next.page > 1) out.page = next.page
    if (next.size !== DEFAULT_SIZE) out.size = next.size
    if (next.q) out.q = next.q
    if (next.actorType) out.actor = next.actorType
    if (next.env) out.env = next.env
    if (next.action) out.action = next.action
    if (next.order === 'asc') out.order = 'asc'
    setParams(out, { replace: !('page' in changes) })
  }
  return [query, update]
}

const actionColor = (a) => (/FAILED|DENIED|REJECT/.test(a) ? 'error' : /DELETE|REVOKE|DISABLE/.test(a) ? 'warning' : 'default')

/**
 * Audit log: every admin change, sign-in and client read. Paged, filtered and sorted on the server (the log can be
 * large); the grid shows one page at a time.
 */
export default function AuditLog() {
  const [query, update] = useAuditQuery()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState(query.q)
  const [reload, setReload] = useState(0)

  // debounce the free-text search
  useEffect(() => {
    if (search === query.q) return
    const t = setTimeout(() => update({ q: search.trim() }), 300)
    return () => clearTimeout(t)
  }, [search]) // eslint-disable-line react-hooks/exhaustive-deps

  const { page, size, q, actorType, env, action, order } = query
  useEffect(() => {
    let live = true
    setLoading(true)
    api.auditPage({ page: page - 1, size, q, actorType, env, action, order })
      .then((d) => {
        if (!live) return
        setData(d); setError('')
        if (d.totalPages > 0 && page > d.totalPages) update({ page: d.totalPages })
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false))
    return () => { live = false }
  }, [page, size, q, actorType, env, action, order, reload]) // eslint-disable-line react-hooks/exhaustive-deps

  // headline numbers (unfiltered); size=1 keeps each call tiny
  const [stats, setStats] = useState(null)
  useEffect(() => {
    Promise.all(['', 'admin', 'client'].map((a) => api.auditPage({ size: 1, actorType: a })))
      .then(([all, admin, client]) => setStats({ all: all.totalItems, admin: admin.totalItems, client: client.totalItems }))
      .catch(() => setStats(null))
  }, [reload])

  const filtered = Boolean(q || actorType || env || action)
  const clear = () => { setSearch(''); update({ q: '', actorType: '', env: '', action: '' }) }

  const columns = useMemo(() => [
    { field: 'timestamp', headerName: 'Time', width: 200, valueFormatter: (v) => new Date(v).toLocaleString(),
      renderCell: (p) => <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>{new Date(p.value).toLocaleString()}</Box> },
    { field: 'actor', headerName: 'Actor', flex: 1, minWidth: 200, sortable: false,
      renderCell: (p) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
          <Chip size="small" label={p.row.actorType.toLowerCase()} color={p.row.actorType === 'ADMIN' ? 'primary' : 'secondary'} variant="outlined" />
          <Box component="span" sx={{ fontFamily: MONO, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.value}</Box>
        </Stack>
      ) },
    { field: 'action', headerName: 'Action', width: 200, sortable: false,
      renderCell: (p) => <Chip size="small" label={p.value} color={actionColor(p.value)} sx={{ fontFamily: MONO, fontSize: 12 }} /> },
    { field: 'application', headerName: 'Application', width: 200, sortable: false, valueFormatter: (v) => v || '—',
      renderCell: (p) => <Box component="span" sx={{ fontFamily: MONO, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: p.value ? 'text.primary' : 'text.disabled' }}>{p.value || '—'}</Box> },
    { field: 'environment', headerName: 'Env', width: 90, sortable: false,
      renderCell: (p) => (p.value ? <EnvChip env={p.value} /> : <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>) },
    { field: 'details', headerName: 'Details', flex: 1.6, minWidth: 240, sortable: false },
  ], [])

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" component="h1">Audit log</Typography>
        <Typography color="text.secondary">Every admin change, sign-in and client secret read</Typography>
      </Box>

      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}><Stat label="Events" value={stats?.all} sub="recorded in total" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><Stat label="Admin" value={stats?.admin} sub="changes and sign-ins" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}><Stat label="Client" value={stats?.client} sub="secret reads" /></Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Stat label="Matching" value={data?.totalItems} sub={filtered ? 'with these filters' : 'no filters'} />
        </Grid>
      </Grid>

      <Card variant="outlined" sx={{ p: 2 }}>
        <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2} useFlexGap sx={{ alignItems: { lg: 'center' }, flexWrap: 'wrap' }}>
          <TextField placeholder="Search actor, action, application or details" value={search} onChange={(e) => setSearch(e.target.value)}
            sx={{ flex: 1, minWidth: 260 }} aria-label="Search audit log"
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> } }} />
          <ToggleButtonGroup exclusive size="small" value={actorType} onChange={(_, v) => v !== null && update({ actorType: v })} aria-label="Actor">
            <ToggleButton value="">All</ToggleButton>
            <ToggleButton value="admin">Admin</ToggleButton>
            <ToggleButton value="client">Client</ToggleButton>
          </ToggleButtonGroup>
          <ToggleButtonGroup exclusive size="small" value={env} onChange={(_, v) => v !== null && update({ env: v })} aria-label="Environment">
            <ToggleButton value="">All envs</ToggleButton>
            {ENVS.map((e) => <ToggleButton key={e} value={e}>{e}</ToggleButton>)}
          </ToggleButtonGroup>
          <TextField select label="Action" value={action} onChange={(e) => update({ action: e.target.value })} sx={{ minWidth: 200 }}>
            <MenuItem value="">All actions</MenuItem>
            {(data?.actions ?? []).map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
          </TextField>
          {filtered && <Button onClick={clear}>Clear filters</Button>}
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => setReload((n) => n + 1)} disabled={loading}>Refresh</Button>
        </Stack>
      </Card>

      {error && <Alert severity="error">{error}</Alert>}

      <DataGrid
        rows={data?.items ?? []} columns={columns} loading={loading} autoHeight disableRowSelectionOnClick
        disableColumnFilter getRowHeight={() => 'auto'}
        paginationMode="server" rowCount={data?.totalItems ?? 0} pageSizeOptions={PAGE_SIZES}
        paginationModel={{ page: page - 1, pageSize: size }}
        onPaginationModelChange={(m) => (m.pageSize !== size ? update({ size: m.pageSize }) : update({ page: m.page + 1 }))}
        sortingMode="server" sortingOrder={['desc', 'asc']} sortModel={[{ field: 'timestamp', sort: order }]}
        onSortModelChange={(m) => update({ order: m[0]?.sort === 'asc' ? 'asc' : 'desc' })}
        localeText={{ noRowsLabel: filtered ? 'No events match these filters' : 'No audit events yet' }}
        aria-label="Audit events"
        sx={{ borderRadius: '16px', bgcolor: 'background.paper', '& .MuiDataGrid-cell': { py: 1, display: 'flex', alignItems: 'center' } }} />
    </Stack>
  )
}
