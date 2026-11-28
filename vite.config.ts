import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the site at https://<user>.github.io/x402-guard-arc/
  base: '/x402-guard-arc/',
  plugins: [react()],
})
