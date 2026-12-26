import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const missing = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']
    .map((k) => `VITE_FIREBASE_${k}`)
    .filter((k) => !env[k])
  if (command === 'build' && missing.length && !process.env.ALLOW_UNCONFIGURED_BUILD)
    throw new Error(`Set ${missing.join(', ')} in .env.local before building (see .env.example).`)
  return { plugins: [react()] }
})
