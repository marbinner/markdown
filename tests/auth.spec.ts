import { test, expect, type Page } from '@playwright/test'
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
    },
  })
  await server.listen()
})
test.afterAll(async () => {
  await server.close()
})
const repo = {
  id: 42,
  full_name: 'Author/Research',
  private: true,
  visibility: 'private',
  permissions: { push: true },
  default_branch: 'main',
}
const headers = { 'Access-Control-Allow-Origin': '*' }

async function mockOAuth(page: Page) {
  let challenge = ''
  let refreshed = 0
  await page.route('https://github.com/login/oauth/authorize**', async (route) => {
    const params = new URL(route.request().url()).searchParams
    challenge = params.get('code_challenge')!
    expect(params.get('redirect_uri')).toBe(root)
    expect(params.get('client_id')).toBe('test-id')
    expect(params.get('scope')).toBe('offline_access')
    expect(params.get('code_challenge_method')).toBe('S256')
    // Not every browser lets a test answer with a redirect.
    const target = root + '?code=example&state=' + params.get('state')
    await route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(target)})</script>`,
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
  return () => refreshed
}

async function signIn(page: Page) {
  await page.goto(root)
  await page.locator('.cm-content').waitFor()
  await page.locator('#account').click()
  await page.locator('#login').click()
  await expect(page.locator('#title')).toHaveText('Choose a repository')
}

test('blocked session storage leaves sign-in on the page with a usable fallback', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError')
      },
    })
  })
  await page.goto(root)
  await page.locator('.cm-content').waitFor()
  await page.locator('#account').click()
  await page.locator('#login').click()
  await expect(page.locator('#login-info')).toContainText('Check browser storage')
  await page.locator('dialog summary').click()
  await expect(page.locator('[name=repo]')).toBeEditable()
  await expect(page).toHaveURL(root)
  expect(errors).toEqual([])
})

test('OAuth with PKCE waits for a selection, renews, remembers the chosen repo and clears the device', async ({
  page,
}) => {
  const refreshed = await mockOAuth(page)
  const paths: string[] = []
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    expect(request.headers().authorization).toBe('Bearer ' + (refreshed() ? 'new' : 'temporary'))
    if (url.pathname === '/user/installations')
      return route.fulfill({
        headers,
        json: { total_count: 1, installations: [{ id: 9, permissions: { contents: 'write' } }] },
      })
    if (url.pathname === '/user/installations/9/repositories') {
      const repositories =
        url.searchParams.get('page') === '1'
          ? [
              { ...repo, id: 88, full_name: 'Author/Notes' },
              { ...repo, id: 50, full_name: 'Author/Public', private: false, visibility: 'public' },
            ]
          : [repo]
      return route.fulfill({ headers, json: { total_count: 3, repositories } })
    }
    paths.push(url.pathname)
    expect(url.pathname).toMatch(/^\/repos\/Author\/Research(\/|$)/)
    const json = url.pathname.includes('/git/trees/') ? { truncated: false, tree: [] } : repo
    await route.fulfill({ headers, json })
  })
  await signIn(page)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Sync notes' })).toBeDisabled()
  await page.getByRole('radio', { name: 'Author/Research' }).check()
  expect(paths).toHaveLength(0)
  await page.getByRole('button', { name: 'Sync notes' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect.poll(refreshed).toBe(1)
  await expect(page.locator('#status')).toHaveText('Local draft')
  await expect(page).toHaveURL(root)
  await page.reload()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect(page.locator('#status')).toHaveText('Local draft')
  await page.locator('#account').click()
  await page.locator('#disconnect').click()
  const folders = 'folio:/markdown/folders'
  await page.evaluate((key) => localStorage.setItem(key, '{"Private/":true}'), folders)
  await page.getByRole('button', { name: 'Clear this device' }).click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect(await page.evaluate((key) => localStorage.getItem(key), folders)).toBeNull()
  expect(refreshed()).toBe(1)
})

test('a migrated session recovers from a failed save during token rotation', async ({ page }) => {
  const refreshes: string[] = []
  let reject = true
  await page.route('https://auth.example.org/token', async (route) => {
    refreshes.push(route.request().postDataJSON().refresh_token)
    if (refreshes.length > 1) return route.fulfill({ status: 401, headers })
    reject = false
    // Fail the next session write after GitHub invalidates the old token.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name === 'meta' && key === 'session') {
          IDBObjectStore.prototype.put = put
          throw new DOMException('Storage full', 'QuotaExceededError')
        }
        return put.call(this, value, key)
      }
    })
    await route.fulfill({
      headers,
      json: { access_token: 'renewed', refresh_token: 'rotated', expires_in: 28000 },
    })
  })
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    expect(request.headers().authorization).toBe(refreshes.length ? 'Bearer renewed' : 'Bearer legacy')
    if (reject) return route.fulfill({ status: 401, headers })
    const json = request.url().includes('/git/trees/')
      ? { truncated: false, tree: [] }
      : {
          id: 42,
          private: true,
          visibility: 'private',
          permissions: { push: true },
          default_branch: 'main',
        }
    await route.fulfill({ headers, json })
  })
  await page.goto(root)
  await page.locator('.cm-content').waitFor()
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open('folio:/markdown/')
        request.onsuccess = () => {
          const tx = request.result.transaction('meta', 'readwrite')
          tx.objectStore('meta').put(
            {
              repo: 'someone/notes',
              id: 42,
              token: 'legacy',
              refresh: 'original',
              expires: Date.now() + 3600000,
            },
            'session',
          )
          tx.oncomplete = () => {
            request.result.close()
            resolve()
          }
        }
      }),
  )
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sync failed')
  await page.locator('#account').click()
  await expect(page.locator('#details')).toContainText('Could not save your sign-in')
  await page.locator('#sync').click()
  await expect(page.locator('#status')).toHaveText('Local draft')
  expect(refreshes).toEqual(['original'])
  reject = true
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  expect(refreshes).toEqual(['original', 'rotated'])
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  expect(refreshes).toHaveLength(2)
})

test('OAuth can refresh access, search repositories and cancel without binding the notebook', async ({
  page,
}) => {
  await mockOAuth(page)
  let installed = false
  const paths: string[] = []
  await page.route('https://api.github.com/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    paths.push(path)
    if (path === '/user/installations') {
      const installations = installed ? [{ id: 13, permissions: { contents: 'write' } }] : []
      return route.fulfill({ headers, json: { total_count: installations.length, installations } })
    }
    expect(path).toBe('/user/installations/13/repositories')
    const repositories = Array.from({ length: 8 }, (_, i) => ({
      ...repo,
      id: 101 + i,
      full_name: 'Author/Journal-' + i,
    }))
    return route.fulfill({ headers, json: { total_count: repositories.length, repositories } })
  })
  await signIn(page)
  await expect(page.locator('#repo-info')).toContainText('No writable private repositories')
  installed = true
  await page.getByRole('button', { name: 'Refresh list' }).click()
  await page.getByRole('searchbox', { name: 'Filter repositories' }).fill('journal-4')
  await expect(page.getByRole('radio')).toHaveCount(1)
  await page.getByRole('radio', { name: 'Author/Journal-4' }).check()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect(paths).toHaveLength(3)
})

test('OAuth cannot replace the repository of an existing notebook', async ({ page }) => {
  await mockOAuth(page)
  await page.route('https://api.github.com/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/user/installations')
      return route.fulfill({
        headers,
        json: { total_count: 1, installations: [{ id: 13, permissions: { contents: 'write' } }] },
      })
    if (path === '/user/installations/13/repositories') {
      const repositories = [repo, { ...repo, id: 88, full_name: 'Author/Other' }]
      return route.fulfill({ headers, json: { total_count: 2, repositories } })
    }
    expect(path).toMatch(/^\/repos\/author\/research(\/|$)/)
    return route.fulfill({
      headers,
      json: path.includes('/git/trees/') ? { truncated: false, tree: [] } : repo,
    })
  })
  await page.goto(root)
  await page.locator('.cm-content').waitFor()
  await page.locator('#account').click()
  await page.locator('dialog summary').click()
  await page.locator('[name=repo]').fill('author/research')
  await page.locator('[name=token]').fill('test-personal-token')
  await page.getByText('Connect private repository').click()
  await expect(page.locator('dialog')).toBeHidden()
  await signIn(page)
  await expect(page.getByRole('radio')).toHaveCount(1)
  await expect(page.getByRole('radio', { name: 'Author/Research' })).toBeVisible()
})
