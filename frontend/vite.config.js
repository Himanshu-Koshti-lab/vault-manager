import fs from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// HTTPS for local development: run scripts/generate-dev-cert.sh once, then `npm run dev:https`.
// The certificate files are not committed (see .gitignore).
const certDir = process.env.VAULT_DEV_CERT_DIR || '../certs'
const https = process.env.VITE_DEV_HTTPS === 'true'
  ? { cert: fs.readFileSync(`${certDir}/dev-cert.pem`), key: fs.readFileSync(`${certDir}/dev-key.pem`) }
  : undefined

export default defineConfig({
  // MUI and its data grid are large; the grid is split into its own chunk (pages that use it are lazy-loaded).
  build: { chunkSizeWarningLimit: 700 },
  plugins: [react()],
  server: {
    port: 5173,
    https,
    proxy: {
      // the status bar reads /actuator/health
      '/actuator/health': {
        target: process.env.VAULT_API_TARGET || 'http://localhost:8080',
        secure: false,
      },
      '/api': {
        // e.g. https://localhost:8443 when the backend runs with the tls profile
        target: process.env.VAULT_API_TARGET || 'http://localhost:8080',
        changeOrigin: false,
        // accept the self-signed development certificate of the backend
        secure: false,
      },
    },
  },
})
