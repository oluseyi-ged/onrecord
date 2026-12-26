import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/** Writes sw.js with the list of files this build made, so the app opens offline. */
const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const built = Object.keys(bundle).map((file) => `/${file}`)
    const files = [...new Set([...built, '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png'])]
    const worker = readFileSync('sw.js', 'utf8')
    // Files without a hash in their name count by their contents.
    const unnamed = ['index.html', 'public/manifest.webmanifest', 'public/icon.svg', 'public/icon-192.png']
    const hash = createHash('sha256').update(files.join() + worker)
    for (const file of unnamed) hash.update(readFileSync(file))
    const version = hash.digest('hex').slice(0, 12)
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: `const CACHE = 'onrecord-${version}'\nconst FILES = ${JSON.stringify(files)}\n${worker}`,
    })
  },
})

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const missing = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']
    .map((k) => `VITE_FIREBASE_${k}`)
    .filter((k) => !env[k])
  if (command === 'build' && missing.length && !process.env.ALLOW_UNCONFIGURED_BUILD)
    throw new Error(`Set ${missing.join(', ')} in .env.local before building (see .env.example).`)
  return { plugins: [react(), serviceWorker()] }
})
