import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  timeout: 30000,
  workers: 2,
  use: { baseURL: 'http://localhost:4173/markdown/', viewport: { width: 1400, height: 900 } },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173/markdown/',
    reuseExistingServer: true,
  },
})
