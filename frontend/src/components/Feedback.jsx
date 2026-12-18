import { createContext, useCallback, useContext, useState } from 'react'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Snackbar from '@mui/material/Snackbar'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

/*
 * Feedback: a snackbar for what happened (5 s), and a Confirm dialog before anything that cannot be undone.
 * No browser pop-ups (confirm/prompt).
 */

const ToastContext = createContext(() => {})

/** toast(message, tone = 'success' | 'error') from any page under the provider. */
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)
  const show = useCallback((message, tone = 'success') => setToast({ message, tone: tone === 'bad' ? 'error' : tone === 'ok' ? 'success' : tone, key: Date.now() }), [])
  const close = (_, reason) => { if (reason !== 'clickaway') setToast(null) }
  return (
    <ToastContext.Provider value={show}>
      {children}
      <Snackbar key={toast?.key} open={Boolean(toast)} autoHideDuration={5000} onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {toast ? <Alert onClose={close} severity={toast.tone} variant="filled" sx={{ alignItems: 'center' }}>{toast.message}</Alert> : undefined}
      </Snackbar>
    </ToastContext.Provider>
  )
}

/**
 * Asks before a destructive action. `requireText`: the user types it to enable the button (deleting an application).
 * `onConfirm` may throw: the message shows in the dialog, which stays open.
 */
export function Confirm({ title, children, confirmLabel, requireText, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')
  const go = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onConfirm()
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth
      slotProps={{ paper: { component: 'form', onSubmit: go } }}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography component="div" variant="body2" color="text.secondary">{children}</Typography>
          {requireText && (
            <TextField label={`Type ${requireText} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)}
              autoFocus fullWidth autoComplete="off" slotProps={{ htmlInput: { spellCheck: false } }} />
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="caption" color="text.secondary">Recorded in the audit log with your user name.</Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="contained" color="error" autoFocus={!requireText}
          disabled={busy || (requireText !== undefined && typed !== requireText)}>
          {busy ? 'Working…' : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
