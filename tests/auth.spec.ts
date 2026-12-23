import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createServer, type ViteDevServer } from 'vite'
import { pageErrors } from './errors'
import { repository } from './github'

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

async function mockOAuth(page: Page, expires = 28000) {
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
        : { access_token: 'temporary', refresh_token: 'first-refresh', expires_in: expires },
    })
  })
  return () => refreshed
}

async function signIn(page: Page) {
  await page.goto(root)
  await page.locator('.cm-content').waitFor()
  await page.locator('#account').click()
  await page.locator('#login').click()
  await expect(page.locator('#title')).toHaveText('Where should your notes go?')
}

/** What the list of repositories says about one of them. */
const listed = (name: string, id: number) => ({ ...repo, full_name: name, id })

/** GitHub with the app installed. The user can pick from these repositories. */
async function installed(
  page: Page,
  choices: () => object[] | undefined,
  files?: Record<string, string> | null,
) {
  const github = repository(files)
  github.name = repo.full_name
  await github.install(page)
  await page.route('https://api.github.com/user/installations**', (route) => {
    const { pathname, searchParams } = new URL(route.request().url())
    const all = choices()
    const installation = {
      id: 9,
      html_url: 'https://github.com/settings/installations/9',
      permissions: { contents: 'write' },
    }
    if (pathname === '/user/installations')
      return route.fulfill({
        headers,
        json: { total_count: all ? 1 : 0, installations: all ? [installation] : [] },
      })
    expect(pathname).toBe('/user/installations/9/repositories')
    const first = 100 * (Number(searchParams.get('page') ?? 1) - 1)
    return route.fulfill({
      headers,
      json: { total_count: all!.length, repositories: all!.slice(first, first + 100) },
    })
  })
  return github
}

test('blocked storage leaves sign-in on the page with a usable fallback', async ({ page }) => {
  const errors = pageErrors(page)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError')
      },
    })
  })
  await page.goto(root)
  await page.locator('.cm-content').waitFor()
  await page.locator('#account').click()
  await page.locator('#login').click()
  await expect(page.locator('#login-info')).toContainText('Check that this site may store data')
  await page.locator('dialog summary').click()
  await expect(page.locator('[name=repo]')).toBeEditable()
  await expect(page).toHaveURL(root)
  expect(errors).toEqual([])
})

test('OAuth with PKCE waits for a selection, renews, remembers the chosen repo and clears the device', async ({
  page,
}) => {
  const refreshed = await mockOAuth(page, 1)
  const github = await installed(page, () => [
    listed('Author/Notes', 88),
    { ...listed('Author/Public', 50), private: false, visibility: 'public' },
    repo,
  ])
  await page.route('https://api.github.com/**', (route) => {
    expect(route.request().headers().authorization).toBe('Bearer ' + (refreshed() ? 'new' : 'temporary'))
    return route.fallback()
  })
  await signIn(page)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Back up here' })).toBeDisabled()
  await page.getByRole('radio', { name: 'Author/Research' }).check()
  expect(github.requests).toHaveLength(0)
  await page.getByRole('button', { name: 'Back up here' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect(page.locator('#toast')).toContainText('Connected to Author/Research')
  await expect.poll(refreshed).toBe(1)
  await expect(page.locator('#status')).toHaveText('Example note')
  await expect(page).toHaveURL(root)
  await page.reload()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect(page.locator('#status')).toHaveText('Example note')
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
  await expect(page.locator('#status')).toHaveText('Example note')
  expect(refreshes).toEqual(['original'])
  reject = true
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  expect(refreshes).toEqual(['original', 'rotated'])
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  expect(refreshes).toHaveLength(2)
})

test('a first setup leads from an empty account to the new repository', async ({ page }) => {
  await mockOAuth(page)
  let choices: object[] | undefined
  const github = await installed(page, () => choices, null)
  await signIn(page)
  // Nothing to choose from yet, so the dialog says what to do.
  await expect(page.locator('#repo-steps li')).toHaveCount(3)
  await expect(page.locator('#repo-steps a').first()).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/new\?name=notes&.*visibility=private/,
  )
  await expect(page.getByRole('button', { name: 'Back up here' })).toBeHidden()
  // A phone may reload this page while the other tab is open.
  await page.reload()
  await expect(page.locator('#title')).toHaveText('Where should your notes go?')
  await expect(page.locator('#repo-steps')).toBeVisible()
  choices = [repo]
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('radio', { name: 'Author/Research' })).toBeChecked()
  await expect(page.locator('#repo-steps')).toBeHidden()
  await page.getByRole('button', { name: 'Back up here' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
  await page.locator('.cm-content').focus()
  await page.keyboard.type('A first words')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Gaussian integral.md')).toContain('first words')
  await expect(page.locator('#status')).toHaveText('Synced')
})

test('leaving the list of repositories keeps the notebook as it is and says what is missing', async ({
  page,
}) => {
  await mockOAuth(page)
  const github = await installed(page, () =>
    Array.from({ length: 8 }, (_, i) => listed('Author/Journal-' + i, 101 + i)),
  )
  await signIn(page)
  await page.getByRole('searchbox', { name: 'Filter repositories' }).fill('journal-4')
  await expect(page.getByRole('radio')).toHaveCount(1)
  await page.getByRole('radio', { name: 'Author/Journal-4' }).check()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#toast')).toContainText('You are signed in, but nothing is backed up yet.')
  await page.getByRole('button', { name: 'Choose a repository' }).click()
  await expect(page.getByRole('radio')).toHaveCount(8)
  await page.keyboard.press('Escape')
  await expect(page.locator('#toast')).toContainText('nothing is backed up yet')
  await page.waitForTimeout(200)
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await expect(page.locator('#account')).toHaveText('Sign in')
  await expect(page.locator('dialog')).toBeHidden()
  expect(github.requests).toHaveLength(0)
})

test('signing in again goes straight back to the repository of the notebook', async ({ page }) => {
  await mockOAuth(page)
  let choices: object[] | undefined = [repo, listed('Author/Other', 88)]
  const github = await installed(page, () => choices, { 'Lemma.md': 'Zorn' })
  await signIn(page)
  await page.getByRole('radio', { name: 'Author/Research' }).check()
  await page.getByRole('button', { name: 'Back up here' }).click()
  await expect(page.locator('#toast')).toContainText('1 note from Author/Research arrived here.')
  const again = async () => {
    await page.locator('#account').click()
    await page.locator('#login').click()
  }
  await page.locator('#account').click()
  await page.locator('#signout').click()
  await again()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect(page.locator('dialog')).toBeHidden()
  // The editor may no longer use this repository.
  await page.locator('#account').click()
  await page.locator('#signout').click()
  github.name = 'Author/Elsewhere'
  github.id = 7
  choices = [listed('Author/Elsewhere', 7)]
  await again()
  await expect(page.locator('#title')).toHaveText('Could not open your repository')
  await page.getByRole('button', { name: 'Use another repository…' }).click()
  await page.getByRole('radio', { name: 'Author/Elsewhere' }).check()
  await page.getByRole('button', { name: 'Back up here' }).click()
  await expect(page.locator('#title')).toHaveText('Use another repository?')
  await page.getByRole('button', { name: 'Use this repository' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
})

test('someone who used a token gets the field for a new one', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await page.goto(root)
  await page.locator('.cm-content').waitFor()
  await page.locator('#account').click()
  // Everyone else sees the simple way first.
  await expect(page.locator('[name=token]')).toBeHidden()
  await page.locator('dialog summary').click()
  await page.locator('[name=repo]').fill(github.name)
  await page.locator('[name=token]').fill('test')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.locator('#status')).toHaveText('Synced')
  github.intercept = () => ({ status: 401, json: {} })
  await page.keyboard.press('Control+s')
  await expect(page.locator('#account')).toHaveText('Sign in')
  await page.reload()
  await page.locator('#account').click()
  await expect(page.locator('#title')).toHaveText('Sign in to GitHub again')
  await expect(page.locator('[name=token]')).toBeFocused()
  await expect(page.locator('#login')).toBeVisible()
})

test('cancelling on GitHub leads back to the setup', async ({ page }) => {
  await page.goto(root + '?error=access_denied&state=whatever')
  await expect(page.locator('#title')).toHaveText('Back up your notes')
  await expect(page.locator('#why')).toContainText('You did not finish on GitHub. Nothing has changed.')
  await expect(page).toHaveURL(root)
  // Someone comes back from the page that installs the app.
  await page.goto(root + '?installation_id=9&setup_action=install')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page).toHaveURL(root)
  await expect(page.locator('dialog')).toBeHidden()
})

/** Hold back the answers to a request until the returned function is called. */
async function slow(page: Page, address: string) {
  let go = () => {}
  const waiting = new Promise<void>((done) => (go = done))
  await page.route(address, async (route) => {
    await waiting
    await route.fallback()
  })
  return go
}
async function connected(page: Page) {
  const button = page.getByRole('button', { name: 'Back up here' })
  await button.click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
}

test('a dialog that someone has closed neither opens again nor connects anything', async ({ page }) => {
  await mockOAuth(page)
  const github = await installed(page, () => [repo])
  let go = await slow(page, 'https://auth.example.org/token')
  await page.goto(root)
  await page.locator('#account').click()
  await page.locator('#login').click()
  await expect(page.locator('#title')).toHaveText('Signing in to GitHub')
  await page.keyboard.press('Escape')
  await page.locator('.cm-content').focus()
  await page.keyboard.type('OMy private diary')
  go()
  await expect(page.locator('#toast')).toContainText('You are signed in, but nothing is backed up yet.')
  await page.keyboard.type(' about today')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('.cm-content')).toContainText('My private diary about today')
  // The same while GitHub checks a repository.
  go = await slow(page, 'https://api.github.com/repos/**')
  await page.getByRole('button', { name: 'Choose a repository' }).click()
  await expect(page.getByRole('radio', { name: 'Author/Research' })).toBeFocused()
  await page.getByRole('button', { name: 'Back up here' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#toast')).toContainText('nothing is backed up yet')
  go()
  await page.waitForTimeout(500)
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect(github.writes).toEqual([])
})

test('the list of repositories always has a way on', async ({ page }) => {
  await mockOAuth(page)
  let choices = [{ ...repo, full_name: 'Author/notes', private: false, visibility: 'public' }]
  await installed(page, () => choices)
  let status = 0
  await page.route('https://api.github.com/user/installations?**', (route) =>
    status ? route.fulfill({ headers, status, json: {} }) : route.fallback(),
  )
  await page.route('https://github.com/login/oauth/authorize**', (route) => {
    status = 500
    return route.fallback()
  })
  await signIn(page)
  const info = page.locator('#repo-info')
  await expect(info).toHaveText('GitHub has a problem (500). Try again later.')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused()
  status = 0
  await page.keyboard.press('Enter')
  // It says what is wrong with the one that is there.
  await expect(info).toContainText('Author/notes is not private, so others could read your notes there.')
  await expect(page.locator('#repo-steps')).toBeVisible()
  choices = [listed('Author/notes', 42)]
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('radio', { name: 'Author/notes' })).toBeChecked()
  // The sign-in ends while the dialog is open.
  await page.route('https://api.github.com/repos/**', (route) =>
    route.fulfill({ headers, status: 401, json: {} }),
  )
  await page.getByRole('button', { name: 'Back up here' }).click()
  await expect(info).toHaveText('Your sign-in has ended. Sign in again to go on.')
  await page.getByRole('button', { name: 'Sign in again' }).click()
  await expect(info).toHaveText('GitHub has a problem (500). Try again later.')
})

test('nothing on GitHub’s pages harms a backup that works, and signing out forgets everything', async ({
  page,
}) => {
  await mockOAuth(page)
  await installed(page, () => [repo], { 'Lemma.md': 'Zorn' })
  await signIn(page)
  await connected(page)
  await expect(page.locator('#status')).toHaveText('Synced')
  // Back leads through GitHub to an address that has been used.
  await page.goto(root + '?code=example&state=used')
  await expect(page.locator('#status')).toHaveText('Synced')
  await expect(page.locator('dialog')).toBeHidden()
  const another = async () => {
    await page.locator('#account').click()
    await page.getByRole('button', { name: 'Use another repository…' }).click()
    await page.locator('#login').click()
  }
  // Cancelling the change of the repository still means that.
  await page.route('https://github.com/login/oauth/authorize**', (route) => {
    const state = new URL(route.request().url()).searchParams.get('state')
    const target = root + '?error=access_denied&state=' + state
    return route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(target)})</script>`,
    })
  })
  await another()
  await expect(page.locator('#title')).toHaveText('Use another repository')
  await expect(page.locator('#why')).toContainText('You did not finish on GitHub. Nothing has changed.')
  await page.unroute('https://github.com/login/oauth/authorize**')
  await mockOAuth(page)
  await page.locator('#login').click()
  await expect(page.locator('#title')).toHaveText('Where should your notes go?')
  // Someone leaves in the middle and signs out later.
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Synced')
  await page.locator('#account').click()
  await page.locator('#signout').click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  await page.reload()
  await expect(page.locator('#account')).toHaveText('Sign in')
  await page.waitForTimeout(300)
  await expect(page.locator('dialog')).toBeHidden()
})
