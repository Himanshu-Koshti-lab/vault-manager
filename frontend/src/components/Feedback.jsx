import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import Modal from './Modal'

/*
 * Feedback, as in Red Skull: a toast for what happened (fades after 5 s), and a Confirm dialog before anything that
 * cannot be undone. No browser pop-ups (confirm/prompt).
 */

const ToastContext = createContext(() => {})

/** toast(message, tone = 'ok' | 'bad') from any page under the provider. */
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)
  const show = useCallback((message, tone = 'ok') => setToast({ message, tone, at: Date.now() }), [])
  const close = useCallback(() => setToast(null), [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && <Toast key={toast.at} message={toast.message} tone={toast.tone} onClose={close} />}
    </ToastContext.Provider>
  )
}

function Toast({ message, tone, onClose }) {
  useEffect(() => {
    const id = setTimeout(onClose, 5000)
    return () => clearTimeout(id)
  }, [onClose])
  return (
    <div className={`toast ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>
      <span className={`dot ${tone}`} />
      <span>{message}</span>
      <button className="icon-btn" onClick={onClose} aria-label="Dismiss">✕</button>
    </div>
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
    <Modal title={title} onClose={busy ? () => {} : onClose}>
      <form className="form" onSubmit={go}>
        <div className="confirm-body">{children}</div>
        {requireText && (
          <label className="field">
            <span>Type <code>{requireText}</code> to confirm</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus spellCheck={false} autoComplete="off" />
          </label>
        )}
        {error && <div className="banner bad">{error}</div>}
        <div className="form-actions">
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="danger solid" autoFocus={!requireText}
            disabled={busy || (requireText !== undefined && typed !== requireText)}>
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
        <p className="faint small">Recorded in the audit log with your user name.</p>
      </form>
    </Modal>
  )
}
