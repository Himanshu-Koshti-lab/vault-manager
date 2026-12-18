import { useState } from 'react'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Visibility from '@mui/icons-material/Visibility'
import VisibilityOff from '@mui/icons-material/VisibilityOff'

/**
 * Write-only secret input. The admin can temporarily reveal what they are typing (to catch typos), but stored values
 * are never loaded into the browser.
 */
export default function SecretInput({ value, onChange, autoFocus, label = 'Value' }) {
  const [show, setShow] = useState(false)
  return (
    <TextField label={label} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} fullWidth
      type={show ? 'text' : 'password'} multiline={show} minRows={show ? 2 : undefined} autoComplete="new-password"
      placeholder="Enter secret value"
      slotProps={{
        htmlInput: { spellCheck: false, className: 'mono' },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <Tooltip title={show ? 'Hide' : 'Show what you typed'}>
                <IconButton onClick={() => setShow(!show)} edge="end" aria-label={show ? 'Hide value' : 'Show typed value'}>
                  {show ? <VisibilityOff /> : <Visibility />}
                </IconButton>
              </Tooltip>
            </InputAdornment>
          ),
        },
      }} />
  )
}
