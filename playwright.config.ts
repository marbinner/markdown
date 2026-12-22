import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  timeout: 30000,
  workers: 2,
  use: {
    baseURL: 'http://localhost:4173/markdown/',
    viewport: { width: 1400, height: 900 },
    // Nothing listens here, so a request that a test forgot to answer fails
    // instead of reaching a real service.
    proxy: { server: 'http://localhost:9', bypass: 'localhost' },
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' }, grepInvert: /@chromium/ },
    // The engine of Safari and of the browsers on iPhones. With a service worker
    // its requests would pass by the simulated services, so these tests go without.
    {
      name: 'webkit',
      use: { browserName: 'webkit', serviceWorkers: 'block' },
      grepInvert: /@chromium|@offline/,
    },
  ],
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173/markdown/',
    reuseExistingServer: true,
  },
})
