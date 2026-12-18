import { test, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createServer, type ViteDevServer } from 'vite'

let server: ViteDevServer
const root = 'http://localhost:5179/markdown/'
test.beforeAll(async () => {
  server = await createServer({
    server: { port: 5179, strictPort: true },
    cacheDir: 'node_modules/.vite-auth-tests',
    optimizeDeps: { include: ['@mdit/plugin-tex', 'markdown-it-footnote', 'katex', 'markdown-it'] },
    define: {
      'import.meta.env.VITE_CLIENT_ID': JSON.stringify('test-id'),
      'import.meta.env.VITE_AUTH_URL': JSON.stringify('https://auth.example.org'),
      'import.meta.env.VITE_NOTES_REPO': JSON.stringify('someone/notes'),
    },
  })
  await server.listen()
})
test.afterAll(async () => {
  await server.close()
})
test('OAuth redirects, PKCE, automatic token renewal and clearing a device', async ({ page }) => {
  let challenge = ''
  let refreshed = 0
  await page.route('https://github.com/login/oauth/authorize**', async (route) => {
    const params = new URL(route.request().url()).searchParams
    challenge = params.get('code_challenge')!
    expect(params.get('redirect_uri')).toBe(root)
    expect(params.get('client_id')).toBe('test-id')
    expect(params.get('code_challenge_method')).toBe('S256')
    await route.fulfill({
      status: 302,
      headers: { Location: root + '?code=example&state=' + params.get('state') },
    })
  })
  await page.route('https://auth.example.org/token', async (route) => {
    const { code, code_verifier, refresh_token } = route.request().postDataJSON()
    if (refresh_token) {
      refreshed++
      expect(refresh_token).toBe('first-refresh')
    } else {
      expect(code).toBe('example')
      expect(createHash('sha256').update(code_verifier).digest('base64url')).toBe(challenge)
    }
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: refresh_token
        ? { access_token: 'new', refresh_token: 'new-refresh', expires_in: 28000 }
        : { access_token: 'temporary', refresh_token: 'first-refresh', expires_in: 1 },
    })
  })
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    expect(request.headers().authorization).toBe('Bearer ' + (refreshed ? 'new' : 'temporary'))
    const json = request.url().includes('/git/trees/')
      ? { truncated: false, tree: [] }
      : {
          id: 42,
          private: true,
          visibility: 'private',
          permissions: { push: true },
          default_branch: 'main',
        }
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json })
  })
  await page.goto(root)
  await page.locator('article h1').waitFor()
  await page.locator('#account').click()
  await page.locator('#login').click()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect.poll(() => refreshed).toBe(1)
  await expect(page).toHaveURL(root)
  await page.reload()
  await expect(page.locator('#account')).toHaveText('Account')
  await page.locator('#account').click()
  await page.locator('#disconnect').click()
  await page.locator('#clear').click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect(refreshed).toBe(1)
})
