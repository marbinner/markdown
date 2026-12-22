import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { allowCopying } from './clipboard'
import { openLogin } from './github'
const failures = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  failures.set(page, [])
  page.on('pageerror', (e) => failures.get(page)!.push(e.message))
  await page.goto('./')
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral')
})
test.afterEach(({ page }) => {
  expect(failures.get(page)).toEqual([])
})
async function vim(page: Page, keys: string) {
  await page.keyboard.press('Escape')
  await page.keyboard.type(keys)
  if (keys.startsWith(':')) await page.keyboard.press('Enter')
}
async function newNote(page: Page, name: string) {
  await page.locator('#file').click()
  await page.getByRole('button', { name: 'New note', exact: false }).last().click()
  await page.getByRole('combobox').fill(name)
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText(name + '.md')
  await page.locator('.cm-content').focus()
}
async function file(page: Page, format: string) {
  const done = page.waitForEvent('download', { timeout: 7000 })
  await vim(page, ':export ' + format)
  const download = await done
  if (format === 'zip') expect(download.suggestedFilename()).toBe('notes.zip')
  return readFile(await download.path())
}
test('document title, copy action and saved display preferences', async ({ page }) => {
  await allowCopying(page)
  await expect(page).toHaveTitle('Gaussian integral.md')
  await page.locator('#file').click()
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('button', { name: 'Copy Markdown' }).click()
  await expect(page.locator('#toast')).toHaveText('Markdown copied')
  await page.locator('#settings').click()
  const config = page.locator('[name=config]')
  const prefs = JSON.parse(await config.inputValue())
  await config.fill('')
  await config.press('Control+v')
  await expect(config).toHaveValue(/^# The Gaussian integral\n/)
  await config.fill(JSON.stringify({ ...prefs, wrap: false, lineNumbers: 'off' }))
  await page.getByText('Save settings').click()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeVisible()
  await expect(page.locator('.cm-content')).not.toHaveClass(/cm-lineWrapping/)
  await page.locator('#settings').click()
  expect(JSON.parse(await config.inputValue())).toMatchObject({ wrap: false, lineNumbers: 'off' })
})
test('Vim edits, undo, leader, file creation, cursor and local recovery', async ({ page }) => {
  await expect(page.locator('.live-block .katex-display').first()).toBeVisible()
  await vim(page, 'wciwBig')
  await expect(page.locator('.cm-activeLine')).toHaveText('# Big Gaussian integral')
  await vim(page, 'u')
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral')
  await vim(page, ' n')
  await expect(page.locator('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await newNote(page, 'Math/Test')
  await vim(page, 'i# A note')
  await page.keyboard.press('Enter')
  await page.keyboard.type('$x^2 + y^2$')
  await vim(page, ':w')
  await expect(page.locator('#toast')).toHaveText('Saved on this device')
  await expect(page.locator('.cm-activeLine')).toHaveText('$x^2 + y^2$')
  await page.reload()
  await expect(page.locator('.live-block h1')).toHaveText('1 A note')
  await expect(page.locator('#filename')).toHaveText('Math/Test.md')
  await expect(page).toHaveTitle('Math/Test.md')
  await expect(page.locator('#position')).toContainText('Ln 2')
  await vim(page, ' o')
  await expect(page.getByRole('combobox')).toBeFocused()
  await page.keyboard.type('gsn')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
})
test('editing, live math, outline and export survive a blocked rendering worker', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Worker', {
      value: class {
        constructor() {
          throw new DOMException('Workers unavailable', 'SecurityError')
        }
      },
    })
  })
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.live-block .katex-display').first()).toBeVisible()
  await expect(page.locator('#outline')).toBeVisible()
  await page.keyboard.type('A revisited')
  await page.keyboard.press('Escape')
  await expect(page.locator('#outline .section-link').first()).toHaveText(
    '1 The Gaussian integral revisited',
  )
  const html = (await file(page, 'html')).toString()
  expect(html).toContain('The Gaussian integral revisited')
  expect(html).toContain('katex-display')
})

test(
  'PWA can reload and export offline, self contained HTML, Markdown and ZIP',
  { tag: '@offline' },
  async ({ page, context }) => {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await context.setOffline(true)
    await page.reload()
    await expect(page.locator('.live-block .katex-display').first()).toBeVisible()
    await vim(page, ':numbered')
    await expect(page.locator('.live-block .equation-number')).toHaveCount(0)
    const source = await file(page, 'md')
    expect(source.toString()).toContain('## The identity')
    const archive = unzipSync(await file(page, 'zip'))
    expect(strFromU8(archive['Gaussian integral.md'])).toBe(source.toString())
    expect(strFromU8(archive['gaussian.svg'])).toContain('<svg')
    const html = (await file(page, 'html')).toString()
    expect(html).toContain('data:image/svg+xml')
    expect(html).not.toMatch(/url\(["']?(?!data:)[/a-z\d]+\/assets/)
    expect(html).not.toContain('<script')
    const tab = await context.newPage()
    await tab.setContent(html)
    expect(
      await tab.evaluate(async () => {
        await document.fonts.ready
        return document.fonts.check('16px KaTeX_Main') && document.images[0].naturalWidth > 0
      }),
    ).toBe(true)
    await expect(tab.locator('article h1')).toHaveText('The Gaussian integral')
    await expect(tab.locator('article .katex-display')).toHaveCount(3)
    await expect(page.locator('article')).toHaveCount(0)
  },
)
test(
  'printing shows the whole note and leaves nothing behind',
  { tag: '@chromium' },
  async ({ page }) => {
    await expect(page.locator('.live-block .katex-display').first()).toBeVisible()
    await page.evaluate(() => {
      window.addEventListener('beforeprint', () => {
        document.body.dataset.printed =
          document.querySelector('article h1')?.textContent +
          '/' +
          document.querySelectorAll('article .katex-display').length
      })
    })
    expect((await page.pdf({ preferCSSPageSize: true })).length).toBeGreaterThan(30000)
    await expect(page.locator('body')).toHaveAttribute('data-printed', '1 The Gaussian integral/3')
    await expect(page.locator('article')).toHaveCount(0)
    await expect(page.locator('#editor')).toBeVisible()
  },
)
test('import, settings, layout, rename and delete with a second tab open', async ({ page, context }) => {
  const second = await context.newPage()
  await second.goto('./')
  await expect(second.locator('.cm-content')).toBeFocused()
  await page.locator('#upload').setInputFiles({
    name: 'proof.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Proof\n$\\F$'),
  })
  await expect(page.locator('.cm-activeLine')).toHaveText('# Proof')
  await page.locator('#settings').click()
  const config = page.locator('[name=config]')
  const prefs = JSON.parse(await config.inputValue())
  await config.fill(
    JSON.stringify({ ...prefs, macros: ['\\F = \\mathcal{F}'], theme: 'dark', lineNumbers: 'relative' }),
  )
  await page.locator('dialog button[type=submit]').click()
  await expect(page.locator('.live-block .katex')).toHaveCount(1)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.locator('#file').click()
  await page.getByText('Rename or move').click()
  await page.locator('[name=name]').fill('Folder/New')
  await page.getByText('Rename', { exact: true }).click()
  await expect(page.locator('#filename')).toHaveText('Folder/New.md')
  await page.locator('#file').click()
  await page.getByRole('button', { name: 'Delete note' }).click()
  await page.locator('dialog .danger').click()
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('#output, #resize, article')).toHaveCount(0)
  await page.locator('#layout').click()
  await page.getByRole('button', { name: 'Markdown source' }).click()
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'editor')
  await expect(page.locator('.live-block')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
})
test('private repo guard, GitHub download, conditional backup and session-only token', async ({
  page,
}) => {
  let publicRepo = true
  let expired = false
  const writes: { sha: string; content: string }[] = []
  let sha = 'base'
  const path = 'Week one.md'
  const content = Buffer.from('# Remote note').toString('base64')
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const res = (json: object) =>
      route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } })
    expect(request.headers().authorization).toBe('Bearer fake-token')
    if (expired) return route.fulfill({ status: 401, headers: { 'Access-Control-Allow-Origin': '*' } })
    if (request.method() === 'PUT') {
      writes.push(request.postDataJSON())
      sha = 'next'
      return res({ content: { sha } })
    }
    if (url.pathname.endsWith('/git/trees/main'))
      return res({ truncated: false, tree: [{ path, mode: '100644', type: 'blob', sha }] })
    if (url.pathname.includes('/git/blobs/')) return res({ encoding: 'base64', content })
    return res({
      id: 99,
      private: !publicRepo,
      visibility: publicRepo ? 'public' : 'private',
      permissions: { push: true },
      default_branch: 'main',
    })
  })
  await openLogin(page)
  await page.locator('[name=repo]').fill('test/notes')
  await page.locator('[name=token]').fill('fake-token')
  await page.locator('form button[type=submit]').click()
  await expect(page.locator('.error')).toContainText('private')
  expect(writes).toHaveLength(0)
  publicRepo = false
  await page.locator('form button[type=submit]').click()
  await expect(page.locator('dialog')).toBeHidden()
  await page.locator('#sidebar').click()
  await page.locator('#files button').filter({ hasText: path }).click()
  await expect(page.locator('.cm-activeLine')).toHaveText('# Remote note')
  await vim(page, 'A π')
  await vim(page, ':w')
  await expect.poll(() => writes.length).toBe(1)
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(writes[0].sha).toEqual('base')
  expect(Buffer.from(writes[0].content, 'base64').toString()).toEqual('# Remote note π')
  expired = true
  await vim(page, 'A!')
  await vim(page, ':w')
  await expect(page.locator('#status')).toHaveText('Sign in to sync')
  await openLogin(page)
  await expect(page.locator('[name=repo]')).toHaveValue('test/notes')
  expired = false
  await page.locator('[name=token]').fill('fake-token')
  await page.locator('form button[type=submit]').click()
  await expect(page.locator('dialog')).toBeHidden()
  await page.locator('.cm-content').focus()
  await vim(page, ':w')
  await expect.poll(() => writes.length).toBe(2)
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(writes[1].sha).toEqual('next')
  expect(Buffer.from(writes[1].content, 'base64').toString()).toEqual('# Remote note π!')
  await page.reload()
  await expect(page.locator('#status')).toContainText('Sign in to sync')
  await expect(page.locator('.cm-activeLine')).toHaveText('# Remote note π!')
})

test(
  'numbered mode includes labels in HTML and print and keeps Markdown and ZIP unchanged',
  { tag: '@chromium' },
  async ({ page, context }) => {
    const original = await file(page, 'md')
    await expect(page.locator('.live-block .equation-number')).toHaveText(['(1)', '(2)', '(3)'])
    const tab = await context.newPage()
    await tab.setContent((await file(page, 'html')).toString())
    await expect(tab.locator('article h1')).toHaveText('1 The Gaussian integral')
    await expect(tab.locator('article .section-number')).toHaveText(['1', '1.1', '1.2'])
    await expect(tab.locator('article .equation-number')).toHaveText(['(1)', '(2)', '(3)'])
    await tab.close()
    await page.evaluate(() => {
      window.addEventListener('beforeprint', () => {
        document.body.dataset.printed = Array.from(
          document.querySelectorAll('article .section-number,article .equation-number'),
          (el) => el.textContent,
        ).join(' ')
      })
    })
    await page.pdf({ preferCSSPageSize: true })
    await expect(page.locator('body')).toHaveAttribute('data-printed', '1 1.1 (1) 1.2 (2) (3)')
    expect((await file(page, 'md')).toString()).toBe(original.toString())
    expect(strFromU8(unzipSync(await file(page, 'zip'))['Gaussian integral.md'])).toBe(
      original.toString(),
    )
  },
)
