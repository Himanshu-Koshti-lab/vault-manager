import Avatar from '@mui/material/Avatar'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import { useColorScheme } from '@mui/material/styles'
import DarkMode from '@mui/icons-material/DarkModeOutlined'
import LightMode from '@mui/icons-material/LightModeOutlined'
import { ENV_COLORS } from '../theme'

/** Dark / light, kept in this browser (localStorage "vault-theme"). */
export function ThemeToggle({ sx }) {
  const { mode, systemMode, setMode } = useColorScheme()
  const current = (mode === 'system' ? systemMode : mode) ?? 'dark'
  const next = current === 'dark' ? 'light' : 'dark'
  return (
    <Tooltip title={`Switch to ${next} theme`}>
      <IconButton onClick={() => setMode(next)} aria-label={`Switch to ${next} theme`} sx={sx}>
        {current === 'dark' ? <LightMode /> : <DarkMode />}
      </IconButton>
    </Tooltip>
  )
}

/** dev / qa / prod as an outlined chip in the environment's colour. */
export function EnvChip({ env, count, size = 'small', sx }) {
  return (
    <Chip component="span" size={size} variant="outlined" label={count === undefined ? env : `${env} · ${count}`}
      sx={(t) => ({
        fontWeight: 600, borderColor: ENV_COLORS.light[env], color: ENV_COLORS.light[env],
        ...t.applyStyles('dark', { borderColor: ENV_COLORS.dark[env], color: ENV_COLORS.dark[env] }),
        ...sx,
      })} />
  )
}

/** The first letter of an application, as a tonal avatar. */
export function AppAvatar({ name, size = 40 }) {
  return (
    <Avatar variant="rounded" sx={(t) => ({
      width: size, height: size, fontSize: size * .45, fontWeight: 700, borderRadius: 3,
      bgcolor: 'rgba(77, 124, 15, .12)', color: 'primary.dark',
      ...t.applyStyles('dark', { bgcolor: 'rgba(163, 230, 53, .14)', color: 'primary.light' }),
    })}>{name[0].toUpperCase()}</Avatar>
  )
}

/** Logo: the favicon as an image. */
export function Logo({ size = 32 }) {
  return <img src="/favicon.svg" alt="" width={size} height={size} style={{ display: 'block' }} />
}
