import { createServer } from 'node:http'
import { test, expect, type Page } from '@playwright/test'
import { commented } from './comments'
import { connect, open, openLogin, repository } from './github'

const day = 86400000
const status = (page: Page) => page.locator('#status')
const toast = (page: Page) => page.locator('#toast')

async function signIn(page: Page, repo = 'someone/notes') {
  await page.locator('[name=repo]').fill(repo)
  await page.locator('[name=token]').fill('test-credential')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

test('notes from an earlier day come back, and nothing newer is lost', async ({ page }) => {
  const github = repository({
    'Lemma.md': 'Zorn',
    'Proof.md': 'Choice',
    'Old name.md': 'Same',
    'Draft.md': 'One\nTwo\nThree',
  })
  // An hour ago can still be yesterday.
  const today = Math.max(Date.now() - day / 24, new Date().setHours(0, 0, 0, 0))
  github.now = () => today
  github.remove('Proof.md')
  github.set('Lemma.md', 'Zorn ruined')
  github.change((files) => {
    files.set('New name.md', files.get('Old name.md')!)
    files.delete('Old name.md')
    files.set('Paper.md', files.get('Draft.md')!)
    files.delete('Draft.md')
  })
  // Renamed and changed a little.
  github.set('Paper.md', 'One\nTwo\nThree\nFour')
  github.set('Newer.md', 'Written today')
  github.now = undefined
  await github.install(page)
  await connect(page)
  await page.locator('#account').click()
  await page.getByRole('button', { name: 'Go back to an earlier day…' }).click()
  const rows = page.locator('#day-notes label')
  await expect(rows).toHaveText([
    'All 4 notes',
    /^Proof\.md\s*Deleted since then$/,
    /^Lemma\.md\s*Changed since then$/,
    /^Draft\.md\s*Now called Paper\.md$/,
    /^Old name\.md\s*Now called New name\.md$/,
  ])
  // Only what is gone is chosen at first.
  await expect(page.getByRole('button', { name: 'Restore 1 note' })).toBeEnabled()
  await page.getByRole('checkbox', { name: /^Lemma\.md/ }).check()
  await page.getByRole('button', { name: 'Restore 2 notes' }).click()
  await expect(toast(page)).toContainText('2 notes restored.')
  await expect(page.locator('#filename')).toHaveText('Proof.md')
  await expect.poll(() => github.text('Lemma.md')).toBe('Zorn')
  expect(github.text('Proof.md')).toBe('Choice')
  expect([...github.tree.keys()].sort()).toEqual([
    'Lemma.md',
    'New name.md',
    'Newer.md',
    'Paper.md',
    'Proof.md',
  ])
  // A day before the first backup has nothing.
  await page.locator('#account').click()
  await page.getByRole('button', { name: 'Go back to an earlier day…' }).click()
  await page.locator('[name=day]').fill('2020-01-01')
  await expect(page.locator('#day-info')).toHaveText('There was no backup yet on this day.')
})

test('settings go along to another device and never hold a key', async ({ page, browser, baseURL }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await connect(page)
  await expect(status(page)).toHaveText('Synced')
  expect([...github.tree.keys()]).toEqual(['Lemma.md'])
  const configure = async (page: Page, settings: object) => {
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+,')
    await page.getByRole('textbox', { name: 'config.json' }).fill(JSON.stringify(settings))
    await page.keyboard.press('Control+s')
    await expect(page.locator('dialog')).toBeHidden()
  }
  await configure(page, { theme: 'dark', fontSize: 19 })
  await page.keyboard.press('Control+s')
  const file = '.markdown/settings.json'
  await expect.poll(() => github.text(file)).toContain('"theme": "dark"')
  expect(github.text(file)).not.toContain('key')
  const context = await browser.newContext({ baseURL })
  try {
    const second = await context.newPage()
    await github.install(second)
    await connect(second)
    await expect(second.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(second.locator('#files')).not.toContainText('settings')
    const size = () =>
      second.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--size'))
    // A new device also starts with the text size.
    await expect.poll(size).toBe('19px')
    await configure(second, { theme: 'light', fontSize: 19 })
    await second.keyboard.press('Control+s')
    await expect.poll(() => github.text(file)).toContain('"theme": "light"')
  } finally {
    await context.close()
  }
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+s')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('text without a copy leads to a warning, and to one reminder a week', async ({ page }) => {
  await page.clock.install()
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('A changed')
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Saved locally')
  await expect(status(page)).not.toHaveClass(/warning/)
  const age = (days: number) =>
    page.evaluate((ms) => {
      const key = Object.keys(localStorage).find((key) => key.endsWith(':backup'))!
      const saved = JSON.parse(localStorage.getItem(key)!)
      for (const name of ['since', 'asked']) if (saved[name]) saved[name] -= ms
      localStorage.setItem(key, JSON.stringify(saved))
    }, days * day)
  await age(2)
  await page.reload()
  await expect(status(page)).toHaveText('Not backed up')
  await expect(status(page)).toHaveClass(/warning/)
  await page.clock.runFor(10000)
  await expect(toast(page)).toContainText('Your notes are only in this browser.')
  await page.getByRole('button', { name: 'Back them up' }).click()
  await expect(page.locator('#title')).toHaveText('Back up your notes')
  await page.keyboard.press('Escape')
  // Not again on the same day.
  await page.reload()
  await expect(status(page)).toHaveText('Not backed up')
  await page.clock.runFor(10000)
  await expect(toast(page)).toBeEmpty()
  await age(8)
  await page.reload()
  await expect(status(page)).toHaveText('Not backed up')
  await page.clock.runFor(10000)
  await expect(toast(page)).toContainText('Your notes are only in this browser.')
  // A ZIP is a copy, too.
  const download = page.waitForEvent('download')
  await status(page).click()
  await page.getByRole('button', { name: 'Download all notes as ZIP' }).click()
  await download
  await page.locator('.cm-content').focus()
  await expect(status(page)).toHaveText('Saved locally')
})

test('a large import reaches GitHub in a few steps and says how far it is', async ({ page }) => {
  const github = repository()
  await github.install(page)
  await connect(page)
  const labels = await page.evaluateHandle(() => {
    const seen = new Set<string>()
    const status = document.querySelector('#status')!
    new MutationObserver(() => seen.add(status.textContent!)).observe(status, { childList: true })
    return seen
  })
  const names = Array.from({ length: 230 }, (_, i) => `Note ${i}.md`)
  await page
    .locator('#upload')
    .setInputFiles(names.map((name) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(name) })))
  await expect(page.locator('#filename')).toHaveText('Note 229.md')
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.tree.size, { timeout: 15000 }).toBe(230)
  await expect(status(page)).toHaveText('Synced')
  expect(github.commits.length).toBeLessThan(6)
  expect(await labels.evaluate((seen) => [...seen])).toContain('Backing up · 230 left')
  await status(page).click()
  await expect(page.locator('#details')).toHaveText(/^Everything is backed up\. Last checked/)
})

test('an empty repository works from the first note on', async ({ page }) => {
  const github = repository(null)
  await github.install(page)
  await connect(page)
  await expect(toast(page)).toContainText('Your notes are backed up there from now on.')
  await page.locator('.cm-content').focus()
  await page.keyboard.type('A first')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Gaussian integral.md')).toContain('first')
  await expect(status(page)).toHaveText('Synced')
})

test('a repository keeps working under a new name', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  github.name = 'someone/diary'
  await page.keyboard.type('A implies choice')
  await page.keyboard.press('Control+s')
  await expect(toast(page)).toContainText('Your repository is now called someone/diary.')
  await expect.poll(() => github.text('Lemma.md')).toBe('Zorn implies choice')
  await page.reload()
  await expect(status(page)).toHaveText('Synced')
  await status(page).click()
  await expect(page.locator('#backup a')).toHaveText('someone/diary')
})

test('each mistake in the setup says what to change', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await page.goto('./')
  await openLogin(page)
  const error = page.locator('dialog .error')
  await signIn(page, 'someone/other')
  await expect(error).toHaveText(/^This token cannot find someone\/other\. Check the name/)
  github.metadata = { private: false, visibility: 'public' }
  await signIn(page)
  await expect(error).toContainText('is not private')
  github.metadata = { archived: true }
  await signIn(page)
  await expect(error).toContainText('archived')
  github.metadata = {}
  github.intercept = ({ method }) =>
    method === 'POST'
      ? { status: 403, json: { message: 'Resource not accessible by personal access token' } }
      : undefined
  await signIn(page)
  await expect(error).toContainText('“Contents” to “Read and write”')
  github.metadata = { permissions: { push: false } }
  await signIn(page)
  await expect(error).toContainText('You may only read someone/notes.')
  // Copied from a page that shortens it. The error is read out, and the focus stays.
  await page.locator('[name=token]').fill('github_pat_11ABC…')
  await page.keyboard.press('Enter')
  await expect(error).toContainText('GitHub does not know this token.')
  await expect(error).toHaveRole('alert')
  await expect(page.locator('[name=token]')).toBeFocused()
  github.metadata = {}
  // Nothing of this has bound the notebook to a repository.
  await expect(page.locator('#account')).toHaveText('Sign in')
  github.intercept = undefined
  // An address is as good as a name.
  await signIn(page, 'https://github.com/someone/notes.git')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(status(page)).toHaveText('Synced')
})

test('a repository with a project in it needs a second look', async ({ page }) => {
  const files = Array.from({ length: 12 }, (_, i) => [`src/${i}.ts`, 'code ' + i])
  const github = repository({ 'README.md': 'About', ...Object.fromEntries(files) })
  await github.install(page)
  await page.goto('./')
  await openLogin(page)
  await signIn(page)
  await expect(page.locator('#title')).toHaveText('Is this the right repository?')
  await expect(page.locator('dialog form')).toContainText('has 12 files that are not notes')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  await openLogin(page)
  await signIn(page)
  await page.getByRole('button', { name: 'Use it anyway' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
})

test('when GitHub asks for a pause, the backup waits and goes on by itself', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await page.clock.install()
  await connect(page)
  await open(page, 'Lemma.md')
  await page.keyboard.type('A implies choice')
  github.intercept = () => ({
    status: 429,
    json: { message: 'You have exceeded a secondary rate limit' },
  })
  await page.keyboard.press('Control+s')
  await expect(toast(page)).toContainText('GitHub asked for a pause. The backup goes on by itself at')
  await expect(status(page)).toHaveText('Backup pending')
  github.intercept = undefined
  // Asking again and again would only make it longer.
  const { length } = github.requests
  await page.keyboard.press('Control+s')
  await page.clock.runFor(20000)
  expect(github.requests).toHaveLength(length)
  await page.clock.runFor(50000)
  await expect.poll(() => github.text('Lemma.md')).toBe('Zorn implies choice')
  await expect(status(page)).toHaveText('Synced')
})

test('writing above a comment does not save it again and again', async ({ page }) => {
  const github = repository()
  await github.install(page)
  const text = 'Start here.\n\nThen every sequence converges.\n'
  await commented(page, 'Limits.md', text, [
    { kind: 'problem', text: 'Why?', quote: 'every sequence converges' },
  ])
  await page.clock.install()
  await connect(page)
  await expect(status(page)).toHaveText('Synced')
  const file = '.markdown/comments.json'
  await expect.poll(() => github.text(file)).toContain('Why?')
  const { length } = github.commits
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+Home')
  // Answers take a moment, so that some typing falls into every upload.
  await page.route('https://api.github.com/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 60))
    await route.fallback()
  })
  for (let second = 0; second < 180; second++) {
    await page.keyboard.type('a')
    await page.clock.runFor(1000)
  }
  expect(github.commits.length - length).toBeLessThanOrEqual(6)
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Synced')
  const from = (path: string) => Object.values(JSON.parse(github.text(path)!) as object)[0].from
  await expect.poll(() => from(file)).toBe(github.text('Limits.md')!.indexOf('every sequence'))
})

test('clearing a device says first what GitHub does not have', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  github.intercept = () => ({ status: 500, json: {} })
  await page.keyboard.type('A implies choice')
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Sync failed')
  await page.locator('#account').click()
  await page.getByRole('button', { name: 'Sign out and clear local notes…' }).click()
  await expect(page.locator('#missing')).toContainText(
    'GitHub does not have the latest changes of one note.',
  )
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.cm-content')).toContainText('implies choice')
  await page.locator('#account').click()
  await page.getByRole('button', { name: 'Sign out and clear local notes…' }).click()
  await page.getByRole('button', { name: 'Clear anyway' }).click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  await expect(page.locator('.cm-content')).toContainText('The Gaussian integral')
})

// GitHub takes a refresh token once. If the answer got lost with the page, the
// user would have to sign in again.
test(
  'a sign-in that is renewed while the page closes is not lost',
  { tag: '@chromium' },
  async ({ browser, baseURL }) => {
    // The site only lets the editor talk to its own service for this.
    const page = await browser.newPage({ bypassCSP: true, baseURL })
    const bodies: string[] = []
    let answer = () => {}
    const gateway = createServer((request, response) => {
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'content-type',
        'Content-Type': 'application/json',
      }
      if (request.method === 'OPTIONS') return void response.writeHead(204, headers).end()
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        bodies.push(body)
        answer = () => {
          const next = { access_token: 'second', refresh_token: 'next', expires_in: 28800 }
          response.writeHead(200, headers).end(JSON.stringify(next))
        }
      })
    })
    await new Promise<void>((done) => gateway.listen(0, done))
    const { port } = gateway.address() as { port: number }
    try {
      const github = repository({ 'Lemma.md': 'Zorn' })
      await github.install(page)
      await connect(page)
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
      await page.reload()
      await expect(status(page)).toHaveText('Synced')
      // Read or replace what is in the saved sign-in.
      const credentials = (change?: object) =>
        page.evaluate(async (change) => {
          const done = <T>(request: IDBRequest<T>) =>
            new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)))
          const db = await done(indexedDB.open('folio:/markdown/'))
          const meta = (mode: IDBTransactionMode) => db.transaction('meta', mode).objectStore('meta')
          const record = await done(meta('readonly').get('session'))
          const { key, iv, ciphertext } = record.saved
          const additionalData = new TextEncoder().encode(JSON.stringify([record.repo, record.id]))
          const algorithm = { name: 'AES-GCM', iv, additionalData }
          const text = new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, key, ciphertext))
          if (!change) return JSON.parse(text)
          const data = new TextEncoder().encode(JSON.stringify({ ...JSON.parse(text), ...change }))
          const saved = { key, iv, ciphertext: await crypto.subtle.encrypt(algorithm, key, data) }
          await done(meta('readwrite').put({ ...record, saved }, 'session'))
          db.close()
        }, change)
      await credentials({ refresh: 'first' })
      const ask = () =>
        page.evaluate((port) => {
          void fetch(`http://localhost:${port}/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: 'first' }),
          }).catch(() => {})
        }, port)
      await ask()
      await expect.poll(() => bodies.length).toBe(1)
      // The same page asks again after a reload, and GitHub hears it once.
      await page.reload()
      await ask()
      await page.waitForTimeout(300)
      expect(bodies).toEqual(['{"refresh_token":"first"}'])
      await page.goto('about:blank')
      answer()
      await page.waitForTimeout(500)
      await page.goto('./')
      await expect.poll(() => credentials()).toMatchObject({ token: 'second', refresh: 'next' })
    } finally {
      await page.close()
      gateway.closeAllConnections()
      gateway.close()
    }
  },
)
