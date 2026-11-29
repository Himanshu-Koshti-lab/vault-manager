import { useState } from 'react'

/**
 * Write-only secret input. The admin can temporarily reveal what they are typing
 * (to catch typos), but stored values are never loaded into the browser.
 */
export default function SecretInput({ value, onChange, autoFocus, placeholder = 'Enter secret value' }) {
  const [show, setShow] = useState(false)
  return (
    <div className="secret-input">
      {show ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={3}
          autoFocus={autoFocus} placeholder={placeholder} spellCheck={false} autoComplete="off" />
      ) : (
        <input type="password" value={value} onChange={(e) => onChange(e.target.value)}
          autoFocus={autoFocus} placeholder={placeholder} autoComplete="new-password" />
      )}
      <button type="button" className="btn ghost small" onClick={() => setShow(!show)}>
        {show ? 'Hide' : 'Show typed'}
      </button>
    </div>
  )
}
