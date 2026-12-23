import { expect, test, type Page } from '@playwright/test'
import { shorten } from '../src/notebook/unload'
import { connect, open, repository } from './github'

const status = (page: Page) => page.locator('#status')
const text = (page: Page) => page.locator('.cm-content')
const type = async (page: Page, words: string) => {
  await page.keyboard.press('Control+Home')
  await page.keyboard.type('A' + words)
  await page.keyboard.press('Escape')
}
declare global {
  interface Window {
    full: boolean
    cutOff(): void
    hide(hidden: boolean): void
  }
}
/** Let a test fill the disk, or cut the page off from its database as iOS does. */
const troubles = (page: Page) =>
  page.addInitScript(() => {
    const connections: IDBDatabase[] = []
    const { open } = IDBFactory.prototype
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args)
      request.addEventListener('success', () => connections.push(request.result))
      return request
    }
    window.cutOff = () => connections.forEach((db) => db.close())
    for (const name of ['put', 'add'] as const) {
      const write = IDBObjectStore.prototype[name]
      IDBObjectStore.prototype[name] = function (...args) {
        if (window.full) throw new DOMException('No space', 'QuotaExceededError')
        return write.apply(this, args)
      }
    }
  })

test('a lost connection to the database stops neither saving nor the backup', async ({ page }) => {
  await troubles(page)
  const github = repository({ 'A.md': 'one' })
  await github.install(page)
  await connect(page)
  await open(page, 'A.md')
  await page.evaluate(() => window.cutOff())
  await type(page, ' two')
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Synced')
  expect(github.text('A.md')).toBe('one two')
  await page.evaluate(() => window.cutOff())
  await type(page, ' three')
  await expect(status(page)).toHaveText('Backup pending')
  await page.reload()
  await expect(text(page)).toHaveText('one two three')
})

test('a failed save tries again by itself', async ({ page }) => {
  await troubles(page)
  await page.goto('./')
  await expect(text(page)).toBeFocused()
  await page.evaluate(() => (window.full = true))
  await type(page, ' more')
  await expect(status(page)).toHaveText('Save failed')
  await page.evaluate(() => (window.full = false))
  await expect(status(page)).toHaveText('Saved locally', { timeout: 10000 })
  await page.reload()
  await expect(text(page)).toContainText('The Gaussian integral more')
})

test('typing into a note with large images survives a full disk and a reload', async ({ page }) => {
  await troubles(page)
  page.on('dialog', (dialog) => void dialog.accept())
  const image = '![p](data:image/png;base64,' + 'iVBORw0KGgo'.repeat(270000) + ')'
  const github = repository({ 'Big.md': 'one\n\n' + image, 'Small.md': 'small' })
  await github.install(page)
  await connect(page)
  await open(page, 'Small.md')
  await open(page, 'Big.md')
  await page.evaluate(() => (window.full = true))
  await type(page, ' two')
  await expect(status(page)).toHaveText(/Save failed/)
  github.intercept = () => ({ status: 500, json: {} })
  await page.reload()
  await expect(text(page)).toContainText('one two')
})

test('a note with a very large image opens, and no edit goes into another note', async ({ page }) => {
  const image = 'data:image/png;base64,' + 'A'.repeat(6_500_000) + '=='
  const github = repository({ 'Big.md': `one\n\n![p](${image})\n\nend`, 'Other.md': 'other' })
  await github.install(page)
  await connect(page)
  await open(page, 'Other.md')
  await open(page, 'Big.md')
  await expect(page.locator('.cm-image-data')).toHaveText('PNG, 4.9 MB')
  await type(page, ' two')
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Synced')
  expect(github.text('Big.md')).toBe(`one two\n\n![p](${image})\n\nend`)
  expect(github.text('Other.md')).toBe('other')
})

test('what is typed right before leaving the app still reaches GitHub', async ({ page }) => {
  await page.addInitScript(() => {
    let hidden = false
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') })
    window.hide = (now) => {
      hidden = now
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  const github = repository({ 'A.md': 'one' })
  await github.install(page)
  await connect(page)
  await open(page, 'A.md')
  await type(page, ' two')
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Synced')
  // The next automatic upload of this note would be half a minute away.
  await type(page, ' three')
  await page.evaluate(() => window.hide(true))
  await expect.poll(() => github.text('A.md'), { timeout: 4000 }).toBe('one two three')
  // The same while another sync is under way.
  await page.evaluate(() => window.hide(false))
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('https://api.github.com/repos/someone/notes', async (route) => {
    await held
    await route.fallback()
  })
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Syncing')
  await type(page, ' four')
  await page.evaluate(() => window.hide(true))
  release()
  await expect.poll(() => github.text('A.md'), { timeout: 4000 }).toBe('one two three four')
})

test('sync goes on at once after an outage, and after the clock was wrong', async ({ page }) => {
  await page.addInitScript(() => {
    const now = Date.now.bind(Date)
    let shift = 0
    Date.now = () => now() + shift
    addEventListener('shift', (event) => (shift += (event as CustomEvent<number>).detail))
  })
  const shift = (ms: number) =>
    page.evaluate((detail) => dispatchEvent(new CustomEvent('shift', { detail })), ms)
  const github = repository({ 'A.md': 'one' })
  await github.install(page)
  await connect(page)
  await open(page, 'A.md')
  github.intercept = () => ({ status: 500, json: {} })
  await type(page, ' two')
  for (let i = 0; i < 4; i++) {
    const before = github.requests.length
    await shift(660000)
    await expect.poll(() => github.requests.length).toBeGreaterThan(before)
    await expect(status(page)).toHaveText('Sync failed')
  }
  github.intercept = undefined
  await shift(6000)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(status(page)).toHaveText('Synced')
  expect(github.text('A.md')).toBe('one two')
  // The clock goes back by a day.
  github.intercept = () => ({ status: 500, json: {} })
  await type(page, ' three')
  await page.keyboard.press('Control+s')
  await expect(status(page)).toHaveText('Sync failed')
  github.intercept = undefined
  await shift(-86400000)
  await expect.poll(() => github.text('A.md'), { timeout: 15000 }).toBe('one two three')
})

test('two windows that type and sync make no conflict', async ({ context, page }) => {
  const github = repository({ 'A.md': 'start' })
  await github.install(context)
  await connect(page)
  await open(page, 'A.md')
  const other = await context.newPage()
  await other.goto('./')
  await open(other, 'A.md')
  await other.keyboard.press('Control+End')
  await other.keyboard.type('A')
  let done = false
  const syncing = (async () => {
    while (!done) {
      await page.keyboard.press('Control+s')
      await page.waitForTimeout(400)
    }
  })()
  let typed = 'start'
  for (let i = 0; i < 80; i++) {
    const word = ' w' + i
    await other.keyboard.type(word)
    typed += word
    await other.waitForTimeout(30)
  }
  done = true
  await syncing
  await expect(text(other)).toHaveText(typed)
  await expect(text(page)).toHaveText(typed)
  await other.keyboard.press('Escape')
  await other.keyboard.press('Control+s')
  await expect.poll(() => github.text('A.md')).toBe(typed)
  expect([...github.tree.keys()]).toEqual(['A.md'])
})

test('edits of other lines that arrive while someone types make no conflict', async ({
  context,
  page,
}) => {
  const lines = Array.from({ length: 9 }, (_, i) => 'Line ' + i)
  const github = repository({ 'A.md': lines.join('\n\n') })
  await github.install(context)
  await connect(page)
  await open(page, 'A.md')
  const other = await context.newPage()
  await other.goto('./')
  await open(other, 'A.md')
  await other.keyboard.press('Control+Home')
  await other.keyboard.type('A')
  let done = false
  let count = 0
  const syncing = (async () => {
    while (!done) {
      const now = github.text('A.md')!.split('\n')
      now[now.length - 1] = 'Remote ' + ++count
      github.set('A.md', now.join('\n'))
      await page.keyboard.press('Control+s')
      await page.waitForTimeout(500)
    }
  })()
  let typed = 'Line 0'
  for (let i = 0; i < 150; i++) {
    const key = i % 6 ? 'x' : ' '
    await other.keyboard.type(key)
    typed += key
    await other.waitForTimeout(30)
  }
  done = true
  await syncing
  await other.keyboard.press('Escape')
  await other.keyboard.press('Control+s')
  const expected = [typed, ...lines.slice(1, -1), 'Remote ' + count].join('\n\n')
  await expect.poll(() => github.text('A.md')).toBe(expected)
  expect([...github.tree.keys()]).toEqual(['A.md'])
})

/** Everything that the recovery list has. */
const recovered = (page: Page) =>
  page.evaluate(async () => {
    const request = indexedDB.open('folio:' + location.pathname)
    await new Promise((resolve) => (request.onsuccess = resolve))
    const all = request.result.transaction('recovery').objectStore('recovery').getAll()
    await new Promise((resolve) => (all.onsuccess = resolve))
    request.result.close()
    return all.result.map(({ text }: { text: string }) => text)
  })

for (const after of ['its deletion', 'a newer version'])
  test(`words typed into a full device outlive the note and ${after}`, async ({ page }) => {
    await troubles(page)
    const github = repository({ 'A.md': 'one', 'B.md': 'other' })
    await github.install(page)
    await connect(page)
    await open(page, 'A.md')
    await page.evaluate(() => (window.full = true))
    await type(page, ' two')
    await expect(status(page)).toHaveText('Save failed')
    await page.keyboard.type(' d')
    await page.locator('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(page.locator('#filename')).toHaveText('B.md')
    await expect(page.locator('dialog')).toBeHidden()
    if (after === 'a newer version') github.set('A.md', 'elsewhere')
    await page.keyboard.press('Control+s')
    if (after === 'a newer version') {
      await page.keyboard.press('Control+b')
      await expect(page.locator('#files')).toContainText('A.md')
    } else await expect.poll(() => [...github.tree.keys()]).toEqual(['B.md'])
    await page.evaluate(() => (window.full = false))
    await page.keyboard.press('Control+s')
    await expect.poll(() => recovered(page)).toContain('one two')
  })

test('what a closed page could only hand over in parts comes back', async ({ page }) => {
  await page.goto('./')
  await expect(text(page)).toBeFocused()
  const note = (text: string) => ({ path: 'A.md', text, cursor: 0, dirty: true })
  const typed = (before: string, after: string) =>
    shorten({ notes: [note(after)], before: [note(before)] })
  const start = async (disk: string, ...parts: object[]) => {
    // Another page of this site, so that nothing saves in between.
    await page.route('**/empty.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: 'empty' }),
    )
    await page.goto('./empty.html')
    await page.evaluate(
      async ({ note, parts }) => {
        const name = 'folio:' + location.pathname.replace('empty.html', '')
        const request = indexedDB.open(name)
        await new Promise((resolve) => (request.onsuccess = resolve))
        const tx = request.result.transaction(['notes', 'meta'], 'readwrite')
        tx.objectStore('notes').put(note)
        tx.objectStore('meta').put(['A.md'], 'recent')
        await new Promise((resolve) => (tx.oncomplete = resolve))
        request.result.close()
        for (const [i, part] of parts.entries())
          localStorage.setItem(`${name}:unsaved:1-${i}`, JSON.stringify(part))
      },
      { note: note(disk), parts },
    )
    await page.goto('./')
  }
  // The failed save has the same key as the change that replaces it.
  const change = { intents: [['1-1', typed('one', 'one two')]] }
  const failed = { intents: [], discarded: ['1-1'] }
  await start('one', change, failed)
  await expect(text(page)).toHaveText('one two')
  // Another window has saved something else meanwhile.
  await start('other', { intents: [['2-1', typed('one two', 'one two three')]] })
  await expect(page.locator('#toast')).toContainText('The last words that you typed in A.md')
  await expect(text(page)).toHaveText('other')
  await expect.poll(() => recovered(page)).toContain(' three')
})

test('the names of notes cannot be used for folders', async ({ page }) => {
  await page.goto('./')
  await expect(text(page)).toBeFocused()
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill('A.md/B')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('dialog')).toContainText('The name of a folder cannot end with .md.')
})
