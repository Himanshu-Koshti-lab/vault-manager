import { createTheme } from '@mui/material/styles'

/*
 * Material UI with a minimal, soft palette: slate surfaces (the dark theme is soft charcoal, not black), one muted
 * slate-blue accent, pastel status and environment colours, flat cards with hairline borders instead of shadows.
 * Light and dark come from colorSchemes; the scheme is written as data-theme on <html> (index.html sets it before
 * the first paint, from the same localStorage key), so there is no flash.
 */
export const MONO = "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace"

/** Environment colours, the same in every screen: dev blue, qa violet, prod rose (where a mistake hurts). Soft. */
export const ENV_COLORS = {
  light: { dev: '#3d7ea6', qa: '#6f5fb0', prod: '#b85566' },
  dark: { dev: '#93c5e8', qa: '#b8a9e0', prod: '#e8a0aa' },
}

/** The palette, per scheme: accent, status colours, surfaces and text. */
export const PALETTE = {
  light: {
    primary: { main: '#4b5a7a', light: '#6b7a9a', dark: '#3b4761', contrastText: '#ffffff' },
    secondary: { main: '#6b7280' },
    error: { main: '#c2465a' },
    warning: { main: '#a86b12' },
    success: { main: '#2f7d5b' },
    background: { default: '#f3f4f6', paper: '#ffffff' },
    text: { primary: '#2a2e35', secondary: '#6b7280' },
    divider: 'rgba(42, 46, 53, .10)',
  },
  dark: {
    primary: { main: '#a9b6d3', light: '#c3cde3', dark: '#8c9abb', contrastText: '#1f2229' },
    secondary: { main: '#9aa1ad' },
    error: { main: '#e8919d' },
    warning: { main: '#e3c07a' },
    success: { main: '#8fcfb0' },
    background: { default: '#1f2229', paper: '#272b33' },
    text: { primary: '#e6e8ec', secondary: '#9aa1ad' },
    divider: 'rgba(230, 232, 236, .09)',
  },
}

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'data-theme' },
  colorSchemes: {
    light: { palette: PALETTE.light },
    dark: { palette: PALETTE.dark },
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
    // Flat: a hairline border instead of a shadow, and no lighter "elevation overlay" on dark surfaces.
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: ({ theme: t }) => ({ borderRadius: 16, border: `1px solid ${t.vars.palette.divider}` }) },
    },
    MuiPaper: { styleOverrides: { rounded: { borderRadius: 16 } } },
    MuiDialog: {
      styleOverrides: { paper: ({ theme: t }) => ({ borderRadius: 24, backgroundImage: 'none', border: `1px solid ${t.vars.palette.divider}` }) },
    },
    MuiMenu: { styleOverrides: { paper: ({ theme: t }) => ({ backgroundImage: 'none', border: `1px solid ${t.vars.palette.divider}` }) } },
    MuiChip: { styleOverrides: { root: { borderRadius: 8, fontWeight: 500 } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 500, minHeight: 48 } } },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiAppBar: { defaultProps: { elevation: 0, color: 'default' } },
    MuiTooltip: { defaultProps: { arrow: true } },
  },
})
