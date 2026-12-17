// Dev server for the local end-to-end smoke test (see e2e/README.md).
// Proxies /sb/rest/v1 to a local PostgREST so the app can run without a Supabase project.
import { defineConfig, mergeConfig } from 'vite'
import base from '../vite.config'

export default mergeConfig(base, defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/sb/rest/v1': { target: 'http://localhost:3000', rewrite: (p) => p.replace(/^\/sb\/rest\/v1/, '') },
    },
  },
}))
