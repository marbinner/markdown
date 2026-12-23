import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { pageErrors } from './errors'
import { openLogin, repository } from './github'

const repo = 'someone/notes'
const token = 'test-personal-credential'

function mockGitHub(files?: Record<string, string>) {
  const github = repository(files)
  let waiting = Promise.resolve()
  return Object.assign(github, {
    respondWith(status: number) {
      github.intercept = status === 200 ? undefined : () => ({ status })
    },
    changeRemote(text?: string) {
      if (text === undefined) github.remove('Draft.md')
      else github.set('Draft.md', text)
    },
    /** Hold back every answer until the returned function is called. */
    pause() {
      let resume!: () => void
      waiting = new Promise((done) => (resume = done))
      return resume
    },
    async setUp(context: BrowserContext) {
      await github.install(context)
      await context.route('https://api.github.com/**', async (route) => {
        expect(route.request().headers().authorization).toBe('Bearer ' + token)
        await waiting
        await route.fallback()
      })
    },
  })
}

async function connect(page: Page) {
  await openLogin(page)
  await page.locator('[name=repo]').fill(repo)
  await page.locator('[name=token]').fill(token)
  await expect(page.getByRole('checkbox', { name: /Stay signed in/ })).toBeChecked()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
  // The notes arrive after the dialog has closed.
  await expect(page.locator('#status')).not.toHaveText(/Syncing|left/)
}

async function stored(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:/markdown/')
      request.onsuccess = () => resolve(request.result)
    })
    const request = db.transaction('meta').objectStore('meta').get('session')
    const record = await new Promise((resolve) => {
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return {
      record,
      extractable: request.result?.saved?.key?.extractable,
      webStorage: JSON.stringify([localStorage, sessionStorage]),
    }
  })
}

test(
  'a sign-in survives a Chromium restart and syncs an offline draft without signing in again',
  { tag: '@chromium' },
  async ({ playwright, baseURL }, testInfo) => {
    const github = mockGitHub()
    const open = async () => {
      const context = await playwright.chromium.launchPersistentContext(testInfo.outputPath('profile'), {
        baseURL,
      })
      await github.setUp(context)
      return context
    }
    const first = await open()
    try {
      const page = first.pages()[0]
      await page.goto('./')
      await expect(page.locator('.cm-content')).toBeVisible()
      await connect(page)
      const storage = await stored(page)
      expect(storage.extractable).toBe(false)
      expect(JSON.stringify(storage)).not.toContain(token)
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready
      })
      await first.setOffline(true)
      await page.locator('.cm-content').focus()
      await page.keyboard.type('A offline draft')
      await page.keyboard.press('Control+s')
      await expect(page.locator('.cm-activeLine')).toContainText('offline draft')
      await page.reload()
      await expect(page.locator('#account')).toHaveText('Account')
      await expect(page.locator('#status')).toHaveText('Offline')
      await expect(page.locator('.cm-activeLine')).toContainText('offline draft')
      expect(github.writes).toHaveLength(0)
    } finally {
      await first.close()
    }
    const second = await open()
    try {
      const page = second.pages()[0]
      await page.goto('./')
      await expect(page.locator('#status')).toHaveText('Synced')
      expect(github.writes).toEqual(['PUT Gaussian integral.md'])
      expect(github.text('Gaussian integral.md')).toContain('offline draft')
    } finally {
      await second.close()
    }
  },
)

test(
  'sign out offline keeps pending edits and the original repository ID',
  { tag: '@offline' },
  async ({ page, context }) => {
    const github = mockGitHub()
    await github.setUp(context)
    await page.goto('./')
    await connect(page)
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await context.setOffline(true)
    await page.locator('.cm-content').focus()
    await page.keyboard.type('A local edit')
    await page.keyboard.press('Control+s')
    await expect(page.locator('.cm-activeLine')).toContainText('local edit')
    await page.locator('#account').click()
    await page.getByText('Sign out and keep local notes').click()
    await expect(page.locator('#account')).toHaveText('Sign in')
    expect((await stored(page)).record).toEqual({ repo, id: 42 })
    const count = github.requests.length
    await context.setOffline(false)
    await page.reload()
    await expect(page.locator('#status')).toHaveText('Sign in to sync')
    await expect(page.locator('.cm-activeLine')).toContainText('local edit')
    expect(github.requests).toHaveLength(count)
    expect(github.writes).toHaveLength(0)
    await openLogin(page)
    await expect(page.locator('#why')).toContainText('1 note with newer changes is only on this device')
    await expect(page.locator('[name=repo]')).toHaveValue(repo)
    await page.locator('[name=token]').fill(token)
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    await expect(page.locator('#status')).toHaveText('Synced')
    expect(github.text('Gaussian integral.md')).toContain('local edit')
  },
)

test('another repository gets the whole notebook, but only after agreeing', async ({
  page,
  context,
}) => {
  const github = mockGitHub({ 'Lemma.md': 'Zorn', 'Proof.md': 'Choice' })
  await github.setUp(context)
  await page.goto('./')
  await connect(page)
  await expect(page.locator('#toast')).toContainText('2 notes from someone/notes arrived here')
  await page.locator('#account').click()
  await page.locator('#signout').click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  // Another repository with the same name, for example after deleting the first.
  const other = mockGitHub({ 'Lemma.md': 'Zorn', 'Diary.md': 'Today' })
  other.id++
  await context.unroute('https://api.github.com/**')
  await other.setUp(context)
  const signIn = async () => {
    await openLogin(page)
    await page.locator('[name=token]').fill(token)
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    await expect(page.locator('#title')).toHaveText('Use another repository?')
  }
  await signIn()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect((await stored(page)).record).toEqual({ repo, id: 42 })
  await signIn()
  await page.getByRole('button', { name: 'Use this repository' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect.poll(() => [...other.tree.keys()].sort()).toEqual(['Diary.md', 'Lemma.md', 'Proof.md'])
  expect(other.writes).toEqual(['PUT Proof.md'])
  await expect(page.locator('#status')).toHaveText('Synced')
  await page.keyboard.press('Control+b')
  await expect(page.locator('#files')).toContainText('Diary.md')
  await expect(page.locator('#files')).not.toContainText('conflict')
})

test('the wrong repository can be changed right after the first upload', async ({ page, context }) => {
  const github = mockGitHub({ 'Lemma.md': 'Zorn' })
  await github.setUp(context)
  await page.goto('./')
  await connect(page)
  await page.locator('.cm-content').focus()
  await page.keyboard.type('A and Choice')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.commits.length).toBeGreaterThan(1)
  await expect(page.locator('#status')).toHaveText('Synced')
  const other = mockGitHub({ 'README.md': 'My notes' })
  other.id++
  await context.unroute('https://api.github.com/**')
  await other.setUp(context)
  await page.locator('#account').click()
  await page.locator('#signout').click()
  await openLogin(page)
  await page.locator('[name=token]').fill(token)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await page.getByRole('button', { name: 'Use this repository' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect.poll(() => other.text('Lemma.md')).toContain('Choice')
})

test('temporary failures keep credentials, a 401 removes them and stops retries', async ({
  page,
  context,
}) => {
  const github = mockGitHub()
  await github.setUp(context)
  await page.goto('./')
  await connect(page)
  github.respondWith(403)
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sync failed')
  await expect(page.locator('#account')).toHaveText('Account')
  github.respondWith(401)
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect((await stored(page)).record).toEqual({ repo, id: 42 })
  await expect(page.locator('#toast')).toContainText('GitHub')
  const count = github.requests.length
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  await expect(page.locator('#status')).toHaveClass(/warning/)
  expect(github.requests).toHaveLength(count)
})

test('the notes open even if the browser cannot read the sign-in', async ({ page, context }) => {
  const errors = pageErrors(page)
  const github = mockGitHub({ 'Draft.md': 'Original' })
  await github.setUp(context)
  await page.goto('./')
  await connect(page)
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:/markdown/')
      request.onsuccess = () => resolve(request.result)
    })
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    const meta = db.transaction('meta', 'readwrite').objectStore('meta')
    const saved = await new Promise<{ saved: object }>((resolve) => {
      const request = meta.get('session')
      request.onsuccess = () => resolve(request.result)
    })
    meta.put({ ...saved, saved: { ...saved.saved, key } }, 'session')
    await new Promise((resolve) => (meta.transaction.oncomplete = resolve))
    db.close()
  })
  await page.reload()
  await expect(page.locator('.cm-content')).toBeVisible()
  await expect(page.locator('#toast')).toContainText(
    'Your browser could not read the sign-in for GitHub',
  )
  await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible()
  await expect(page.locator('dialog')).toBeHidden()
  expect(errors).toEqual([])
})

for (const remote of ['Their version', undefined]) {
  test(
    'sync keeps the active draft and Vim undo after a remote ' + (remote ? 'edit' : 'deletion'),
    async ({ page, context }) => {
      const github = mockGitHub({ 'Draft.md': 'Original' })
      await github.setUp(context)
      await page.goto('./')
      await connect(page)
      await page.keyboard.press('Control+o')
      await page.getByRole('combobox').fill('Draft')
      await page.keyboard.press('Enter')
      await expect(page.locator('#filename')).toHaveText('Draft.md')
      await page.keyboard.type('A plus mine')
      await page.keyboard.press('Escape')
      const position = await page.locator('#position').innerText()
      github.changeRemote(remote)
      await page.keyboard.press('Control+s')
      await expect(page.locator('#filename')).toHaveText('Draft (local conflict).md')
      await expect(page.locator('.cm-activeLine')).toHaveText('Original plus mine')
      await expect(page.locator('#position')).toHaveText(position)
      await expect.poll(() => github.text('Draft (local conflict).md')).toBe('Original plus mine')
      await page.keyboard.type('u')
      await expect(page.locator('.cm-activeLine')).toHaveText('Original')
      await page.keyboard.press('Control+o')
      if (remote) {
        await page.getByRole('combobox').fill('Draft.md')
        await expect(page.locator('#excerpt pre')).toContainText(remote)
      } else {
        await expect(page.getByRole('option')).toHaveText([/^Draft \(local conflict\)/])
      }
    },
  )
}

test('blocked preferences do not block notes, keyboard navigation or saves', async ({ page }) => {
  const errors = pageErrors(page)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError')
      },
    })
  })
  await page.goto('./')
  const editor = page.locator('.cm-content')
  await expect(editor).toBeFocused()
  await page.keyboard.press('Control+b')
  await expect(page.locator('#files')).toBeVisible()
  await expect(page.locator('#toast')).toContainText('Could not save preferences')
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Control+,')
  await page.getByRole('textbox', { name: 'config.json' }).fill('{"theme":"dark"}')
  await page.keyboard.press('Control+s')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#toast')).toContainText('Changes last until you reload')
  await expect(editor).toBeFocused()
  await page.keyboard.type('A changed')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.reload()
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral changed')
  expect(errors).toEqual([])
})

test('Ctrl S retries a failed local save even after changing notes', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(' n')
  await page.getByRole('combobox').fill('Retry')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Retry.md')
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction
    addEventListener('repair', () => (IDBDatabase.prototype.transaction = original))
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      if (
        mode === 'readwrite' &&
        (typeof stores === 'string' ? [stores] : [...stores]).includes('notes')
      ) {
        throw new DOMException('Simulated save failure', 'QuotaExceededError')
      }
      return original.call(this, stores, mode, options)
    }
  })
  await page.keyboard.type('iRecover me')
  await page.keyboard.press('Escape')
  await expect(page.locator('#status')).toHaveText('Save failed')
  await page.keyboard.type(' b')
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await expect(page.locator('#status')).toHaveText('Save failed')
  await page.evaluate(() => dispatchEvent(new Event('repair')))
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(' b')
  await expect(page.locator('#filename')).toHaveText('Retry.md')
  await expect(page.locator('.cm-activeLine')).toHaveText('Recover me')
})

test('the repository command opens only the linked GitHub page and falls back to setup', async ({
  page,
  context,
}) => {
  const github = mockGitHub()
  await github.setUp(context)
  await context.route('https://github.com/**', (route) => route.fulfill({ body: 'Repository' }))
  await page.goto('./')
  const run = async () => {
    await page.keyboard.press('Control+p')
    await page.getByRole('combobox').fill('github repo')
    await expect(page.getByRole('option', { selected: true })).toContainText(
      'Open private GitHub repository',
    )
    await page.keyboard.press('Enter')
  }
  await expect(page.locator('.cm-content')).toBeFocused()
  await run()
  await expect(page.locator('#title')).toHaveText('Back up your notes')
  await page.keyboard.press('Escape')
  await connect(page)
  const open = page.waitForEvent('popup')
  await run()
  const tab = await open
  await expect(tab).toHaveURL('https://github.com/' + repo)
  expect(await tab.evaluate(() => [window.opener, document.referrer])).toEqual([null, ''])
  await tab.close()
  await page.locator('#account').click()
  await page.locator('#signout').click()
  await expect(page.locator('.cm-content')).toBeFocused()
  const ex = page.waitForEvent('popup')
  await page.keyboard.type(':repo')
  await page.keyboard.press('Enter')
  const linked = await ex
  await expect(linked).toHaveURL('https://github.com/' + repo)
  await linked.close()
})

test('two windows share the repository binding and signing out pauses both', async ({
  page,
  context,
}) => {
  const github = mockGitHub()
  await github.setUp(context)
  await page.goto('./')
  const second = await context.newPage()
  await second.goto('./')
  await expect(second.locator('.cm-content')).toBeFocused()
  await connect(page)
  await expect(second.locator('#account')).toHaveText('Account')
  await second.locator('#account').click()
  await second.locator('#signout').click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  await page.locator('.cm-content').focus()
  await page.keyboard.type('A private draft')
  await page.keyboard.press('Control+s')
  await expect(second.locator('.cm-content')).toContainText('private draft')
  expect(github.writes).toHaveLength(0)
})

test('signing out during a sync waits for it instead of refusing', async ({ page, context }) => {
  const github = mockGitHub()
  await github.setUp(context)
  await page.goto('./')
  await connect(page)
  await expect(page.locator('#status')).toHaveText('Example note')
  await page.locator('.cm-content').focus()
  await page.keyboard.type('iMine ')
  await page.keyboard.press('Escape')
  const resume = github.pause()
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Syncing')
  await page.locator('#account').click()
  await page.locator('#signout').click()
  await expect(page.locator('#signout')).toHaveText('Signing out after this sync…')
  await expect(page.locator('#account')).toContainText('Account')
  resume()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect(github.writes).toHaveLength(1)
})

test('remote edits above the cursor preserve the active line and local undo history', async ({
  page,
  context,
}) => {
  const github = mockGitHub({ 'Draft.md': 'First\nMiddle\nLast' })
  await github.setUp(context)
  await page.goto('./')
  await connect(page)
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill('Draft')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Draft.md')
  await page.keyboard.type('2ggA local')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Draft.md')).toBe('First\nMiddle local\nLast')
  await expect(page.locator('#status')).toHaveText('Synced')
  github.changeRemote('New beginning\nFirst\nMiddle local\nLast')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#position')).toHaveText('Ln 3, Col 12')
  await expect(page.locator('.cm-activeLine')).toHaveText('Middle local')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-activeLine')).toHaveText('Middle')
  await expect(page.locator('.cm-content')).toContainText('New beginning')
  expect(github.writes).toHaveLength(1)
})

test('a refused note is reported while imported notes keep uploading', async ({ page, context }) => {
  const github = mockGitHub()
  github.refuse = (path) => (path === 'refused.md' ? 422 : undefined)
  await github.setUp(context)
  await page.clock.install()
  await page.goto('./')
  await connect(page)
  const names = ['refused.md', ...Array.from({ length: 8 }, (_, i) => 'note-' + i + '.md')]
  await page
    .locator('#upload')
    .setInputFiles(names.map((name) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(name) })))
  await expect(page.locator('#filename')).toHaveText('note-7.md')
  for (let second = 0; second < 40; second++) {
    await page.clock.runFor(1000)
    await page.waitForTimeout(20)
  }
  expect(github.tree.size).toBe(8)
  await expect(page.locator('#status')).toHaveText('Sync issue')
  await page.locator('#status').click()
  await expect(page.locator('#sync-issues li')).toHaveText(/^refused\.md · GitHub rejected this note/)
})
