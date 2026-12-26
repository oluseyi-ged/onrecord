import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  use: { ...devices['Pixel 7'], baseURL: 'http://127.0.0.1:5199' },
  webServer: {
    command: 'vite --mode e2e --host 127.0.0.1 --port 5199 --strictPort',
    url: 'http://127.0.0.1:5199',
    // Blank config sends the dev server to the emulators even when .env.local exists.
    env: { VITE_FIREBASE_API_KEY: '' },
  },
})
