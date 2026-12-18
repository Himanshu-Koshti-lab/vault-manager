import { useState } from 'react'
import Alert from '@mui/material/Alert'
import Avatar from '@mui/material/Avatar'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Chip from '@mui/material/Chip'
import Grid from '@mui/material/Grid'
import List from '@mui/material/List'
import ListItem from '@mui/material/ListItem'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import HistoryIcon from '@mui/icons-material/HistoryOutlined'
import LockIcon from '@mui/icons-material/LockOutlined'
import ShieldIcon from '@mui/icons-material/ShieldOutlined'
import { api } from '../api'
import { useAuth } from '../auth'
import { useToast } from '../components/Feedback'

export default function Account() {
  const { user } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmNext, setConfirmNext] = useState('')
  const [error, setError] = useState('')
  const toast = useToast()
  const mismatch = confirmNext !== '' && next !== confirmNext

  const submit = async (e) => {
    e.preventDefault()
    if (next !== confirmNext) return setError('New passwords do not match')
    try {
      await api.changePassword(user, current, next)
      setCurrent(''); setNext(''); setConfirmNext('')
      setError('')
      toast('Password changed')
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Stack spacing={3}>
      <Card>
        <CardContent>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <Avatar sx={{ width: 56, height: 56, bgcolor: 'primary.main', color: 'primary.contrastText', fontSize: 24, fontWeight: 700 }}>
              {user?.[0]?.toUpperCase()}
            </Avatar>
            <Box>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="h5" component="h1">{user}</Typography>
                <Chip size="small" color="primary" label="admin" />
              </Stack>
              <Typography color="text.secondary">Manages applications, secrets and client credentials, and reads the audit log.</Typography>
            </Box>
          </Stack>
        </CardContent>
      </Card>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent component="form" onSubmit={submit}>
              <Stack spacing={2.5}>
                <Typography variant="h6">Change password</Typography>
                {error && <Alert severity="error">{error}</Alert>}
                <TextField label="Current password" type="password" value={current} onChange={(e) => setCurrent(e.target.value)}
                  autoComplete="current-password" required fullWidth />
                <TextField label="New password" type="password" value={next} onChange={(e) => setNext(e.target.value)}
                  autoComplete="new-password" required fullWidth helperText="At least 8 characters"
                  slotProps={{ htmlInput: { minLength: 8 } }} />
                <TextField label="Confirm new password" type="password" value={confirmNext} onChange={(e) => setConfirmNext(e.target.value)}
                  autoComplete="new-password" required fullWidth error={mismatch} helperText={mismatch ? 'Does not match' : ' '} />
                <Box><Button type="submit" variant="contained">Change password</Button></Box>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Card variant="outlined" sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="h6">How your password is protected</Typography>
              <List>
                <ListItem disableGutters><ListItemIcon><LockIcon color="primary" /></ListItemIcon>
                  <ListItemText primary="Encrypted in the browser" secondary="before it is sent to the server" /></ListItem>
                <ListItem disableGutters><ListItemIcon><ShieldIcon color="primary" /></ListItemIcon>
                  <ListItemText primary="Stored as a BCrypt hash" secondary="never the password itself" /></ListItem>
                <ListItem disableGutters><ListItemIcon><HistoryIcon color="primary" /></ListItemIcon>
                  <ListItemText primary="Audited" secondary="every sign-in and failed attempt is in the audit log" /></ListItem>
              </List>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Stack>
  )
}
