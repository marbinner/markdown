import { defineConfig } from '@playwright/test'

// WebKit is the engine of Safari and of every browser on an iPhone.
const browsers = ['chromium', 'firefox', 'webkit'] as const

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  timeout: 30000,
  workers: 2,
  use: { baseURL: 'http://localhost:4173/markdown/', viewport: { width: 1400, height: 900 } },
  projects: browsers.map((browserName) => ({ name: browserName, use: { browserName } })),
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173/markdown/',
    reuseExistingServer: true,
  },
})
