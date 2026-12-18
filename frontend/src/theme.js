import { createTheme } from '@mui/material/styles'

/*
 * Material Design look (Roboto, elevation, pill buttons, tonal surfaces) with Vault Manager's lime accent.
 * Light and dark come from colorSchemes; the scheme is written as data-theme on <html> (index.html sets it before
 * the first paint, from the same localStorage key), so there is no flash.
 */
export const MONO = "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace"

/** Environment colours, the same in every screen: dev sky, qa violet, prod rose (where a mistake hurts). */
export const ENV_COLORS = {
  light: { dev: '#0369a1', qa: '#6d28d9', prod: '#be123c' },
  dark: { dev: '#7dd3fc', qa: '#c4b5fd', prod: '#fb7185' },
}

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'data-theme' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#4d7c0f', light: '#65a30d', dark: '#3f6212', contrastText: '#ffffff' },
        secondary: { main: '#52634a' },
        error: { main: '#be123c' },
        warning: { main: '#b45309' },
        success: { main: '#047857' },
        background: { default: '#f6f8f0', paper: '#ffffff' },
        text: { primary: '#1a1c18', secondary: '#44483e' },
        divider: 'rgba(26, 28, 24, .12)',
      },
    },
    dark: {
      palette: {
        primary: { main: '#a3e635', light: '#bef264', dark: '#84cc16', contrastText: '#1a2e05' },
        secondary: { main: '#bacbae' },
        error: { main: '#fb7185' },
        warning: { main: '#fbbf24' },
        success: { main: '#34d399' },
        background: { default: '#121410', paper: '#1b1d18' },
        text: { primary: '#e3e4da', secondary: '#c4c8b8' },
        divider: 'rgba(227, 228, 218, .12)',
      },
    },
  },
  typography: {
    fontFamily: "Roboto, 'Helvetica Neue', Arial, sans-serif",
    h4: { fontWeight: 500, letterSpacing: 0 },
    h5: { fontWeight: 500 },
    h6: { fontWeight: 500 },
    button: { textTransform: 'none', fontWeight: 500, letterSpacing: '.01em' },
    overline: { letterSpacing: '.08em', fontWeight: 500 },
  },
  shape: { borderRadius: 12 },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 999, paddingInline: 18 } },
    },
    MuiCard: {
      defaultProps: { elevation: 1 },
      styleOverrides: { root: { borderRadius: 16 } },
    },
    MuiPaper: { styleOverrides: { rounded: { borderRadius: 16 } } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 28 } } },
    MuiChip: { styleOverrides: { root: { borderRadius: 8, fontWeight: 500 } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 500, minHeight: 48 } } },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiAppBar: { defaultProps: { elevation: 0, color: 'default' } },
    MuiTooltip: { defaultProps: { arrow: true } },
  },
})
