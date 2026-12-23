import { test, expect, type Page } from '@playwright/test'
import { paste } from './clipboard'
import { text } from './typing'

async function open(page: Page, path: string) {
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill(path)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#filename')).toHaveText(path + '.md')
  await expect(page.locator('.cm-content')).toBeFocused()
}
async function type(page: Page, text: string) {
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
}
test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('recent buffers keep independent undo and redo, navigation can go both ways', async ({ page }) => {
  await open(page, 'Ideas')
  await type(page, 'First draft')
  await open(page, 'Other')
  await type(page, 'Second draft')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('#filename')).toHaveText('Ideas.md')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-content')).not.toContainText('First draft')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(page.locator('.cm-content')).toContainText('Second draft')
  await page.keyboard.type(' b')
  await page.keyboard.press('Control+r')
  await expect(page.locator('.cm-content')).toContainText('First draft')
})

test('Vim document motions, rectangular delete, undo and Space p', async ({ page }) => {
  await open(page, 'Block')
  await type(page, 'ABC\nDEF\nGHI')
  await page.keyboard.type('gg')
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 1')
  await page.keyboard.type('G')
  await expect(page.locator('#position')).toHaveText('Ln 3, Col 1')
  await page.keyboard.type('gg')
  await page.keyboard.press('Control+v')
  await page.keyboard.type('2jld')
  await expect(page.locator('.cm-line')).toHaveText(['C', 'F', 'I'])
  await page.keyboard.type('u')
  await expect(page.locator('.cm-line')).toHaveText(['ABC', 'DEF', 'GHI'])
  await page.keyboard.type(' p')
  await expect(page.getByRole('combobox')).toBeFocused()
  await expect(page.locator('.dialog-head')).toBeHidden()
  await expect(page.locator('#picker input')).toHaveAttribute('placeholder', 'Search commands and keys…')
})

test('incomplete and complete display math previews stay separate from the source', async ({ page }) => {
  await open(page, 'Math')
  await page.keyboard.type('i$$')
  const preview = page.locator('.math-preview')
  await expect(preview.locator('.katex')).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('\\frac{a}{b')
  await expect(preview.locator('annotation')).toHaveText('\\frac{a}{b}')
  await expect(page.locator('.cm-activeLine')).toHaveText('\\frac{a}{b')
  await page.keyboard.type('}')
  await page.keyboard.press('Enter')
  await page.keyboard.type('$$')
  await expect(preview.locator('annotation')).toHaveText('\\frac{a}{b}')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  await expect(page.locator('.live-block .katex-display')).toHaveCount(1)
})

test(
  'Mermaid diagrams and highlighted code are available offline in live and standalone HTML',
  { tag: '@offline' },
  async ({ page, context }) => {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await context.setOffline(true)
    await open(page, 'Offline')
    await type(
      page,
      '# Title\n\n~~~mermaid\nflowchart LR\n A[Start] --> B[End]\n~~~\n\n~~~python\ndef hello():\n    return 1\n~~~\n\n> a\n> > b\n\nend',
    )
    const image = page.locator('.live-block .diagram')
    await expect(image).toBeVisible()
    await expect
      .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
    await expect(page.locator('pre .tok-keyword').first()).toHaveText('def')
    const borders = await page
      .locator('blockquote')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).borderLeftColor))
    expect(new Set(borders).size).toBe(2)
    const download = page.waitForEvent('download')
    await page.keyboard.type(':export html')
    await page.keyboard.press('Enter')
    const html = await (await download).path()
    const { readFile } = await import('node:fs/promises')
    const output = await readFile(html, 'utf8')
    expect(output).toContain('data:image/svg+xml')
    expect(output).toContain('tok-keyword')
    expect(output).not.toContain('fonts.googleapis.com')
  },
)

test('paste a URL on a Vim selection and paste an image', async ({ page }) => {
  await open(page, 'Paste')
  await type(page, 'word')
  await page.keyboard.type('0ve')
  await paste(page, 'https://example.com/a(b)')
  await expect(page.locator('.cm-content')).toContainText('[word](https://example.com/a%28b%29)')
  await page.keyboard.type('o')
  await paste(page, { name: 'example.png', type: 'image/png', text: 'image' })
  await expect(page.locator('.cm-content')).toContainText('![Image](data:image/png;base64,')
})

test('a picture or a template in normal mode leaves the word at the cursor whole', async ({ page }) => {
  // Asking just before the key press can be too late.
  const chosen = page.waitForEvent('filechooser')
  await open(page, 'Templates/Mark')
  await type(page, '(so)')
  await open(page, 'Whole')
  await type(page, 'It converges.')
  await page.keyboard.type('Fv:template')
  await page.keyboard.press('Enter')
  await page.getByRole('combobox').fill('Mark')
  await page.keyboard.press('Enter')
  await expect.poll(() => text(page)).toBe('It converges(so).')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('$:image')
  await page.keyboard.press('Enter')
  await (await chosen).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('image') })
  await expect
    .poll(() => text(page))
    .toMatch(/^It converges\(so\)\.!\[Image\]\(data:image\/png;base64,\S+\)$/)
})

test('Space keys run their commands with a selection, too, and Vim never sees the letters', async ({
  page,
}) => {
  await open(page, 'Visual')
  await type(page, 'One\nTwo\nThree')
  await page.keyboard.type('ggyyjV')
  for (const keys of ['vx', 'vy', 't', 't', 'vz', 'vpq']) {
    await page.keyboard.type(' ' + keys)
    expect(await text(page), 'Space ' + keys).toBe('One\nTwo\nThree')
    if (keys === 'vpq') break
    await expect(page.locator('#mode')).toHaveText(/visual/i)
  }
})

test('two windows keep what the other one saves in the settings', async ({ page, context }) => {
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.locator('.cm-content')).toBeFocused()
  const config = (page: Page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem('folio:/markdown/config.json')!))
  await page.keyboard.press('Control+,')
  const field = page.locator('#config-form textarea')
  const value = JSON.parse(await field.inputValue())
  value.macros.push('\\pair = \\mathbb{P}')
  value.keys.copy = 'zc'
  await field.fill(JSON.stringify(value))
  await page.keyboard.press('Control+s')
  await expect(page.locator('dialog')).toBeHidden()
  // The other window knows the new key and macro at once.
  await expect.poll(() => config(other)).toEqual(value)
  await other.keyboard.type('Go$\\pair$')
  await expect(other.locator('.inline-math-preview .mathbb')).toHaveText('P')
  await other.keyboard.press('Escape')
  await other.keyboard.type(' zc')
  await expect(other.locator('#toast')).toContainText(/copied/i)
  await other.keyboard.press('Control+b')
  await expect(other.locator('aside')).toBeVisible()
  await other.keyboard.type(':theme')
  await other.keyboard.press('Enter')
  await expect.poll(() => config(page)).toEqual({ ...value, theme: 'dark', sidebar: true })
  // The theme goes along, but every window has its own panels.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('aside')).toBeHidden()
  await page.keyboard.press('Control+Shift+o')
  expect(await config(page)).toMatchObject({ theme: 'dark', sidebar: true, macros: value.macros })
})

test('browser tabs follow saved edits, keep independent navigation and never lose divergent text', async ({
  page,
  context,
}) => {
  await open(page, 'Shared')
  await type(page, 'original')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.locator('.cm-content')).toContainText('original')
  await other.keyboard.type('A from the other window')
  await other.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toContainText('original from the other window')
  await expect(page.locator('#words')).toHaveText('5 words')
  await open(page, 'Independent')
  await expect(page.locator('#words')).toHaveText('0 words')
  await expect(other.locator('#filename')).toHaveText('Shared.md')
  await other.keyboard.press('Control+o')
  await expect(other.getByRole('option').filter({ hasText: 'Independent.md' })).toBeVisible()
  await other.keyboard.press('Escape')
  await open(page, 'Shared')
  // Simulate delayed cross-window messages. The second editor has a stale
  // snapshot when it commits. Both editions must survive even a reload.
  const stale = await context.newPage()
  await stale.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined })
  })
  await stale.goto('./')
  await expect(stale.locator('.cm-content')).toContainText('original from the other window')
  await page.keyboard.type('A version A')
  await page.keyboard.press('Escape')
  await expect(other.locator('.cm-content')).toContainText('version A')
  await stale.keyboard.type('A version B')
  await stale.keyboard.press('Escape')
  await expect(stale.locator('#status')).toHaveText('Conflict')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page, 'Shared')
  await expect(page.locator('.cm-content')).toContainText('version B')
  await open(page, 'Shared (local conflict)')
  await expect(page.locator('.cm-content')).toContainText('version A')
})

test('local recovery restores a deleted note as a new copy after reload', async ({ page }) => {
  await open(page, 'Gone')
  await type(page, 'Remember this draft')
  await page.keyboard.type(' d')
  await page.locator('dialog .danger').click()
  await expect(page.locator('#filename')).not.toHaveText('Gone.md')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /Gone.md.*Deleted/ }).click()
  await expect(page.locator('.draft-preview')).toHaveText('Remember this draft')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Gone (restored).md')
  await expect(page.locator('.cm-content')).toContainText('Remember this draft')
})

test(
  'native paste wraps a Vim visual selection and normal Ctrl V still starts a block',
  { tag: '@chromium' },
  async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await open(page, 'Link')
    await type(page, 'example')
    await page.keyboard.type('0ve')
    await page.evaluate(() => navigator.clipboard.writeText('https://example.org/path'))
    await page.keyboard.press('Control+v')
    await expect(page.locator('.cm-content')).toContainText('[example](https://example.org/path)')
    await expect(page.locator('#mode')).toHaveText('NORMAL')
    await page.keyboard.press('Control+v')
    await expect(page.locator('#mode')).toHaveText('VISUAL BLOCK')
  },
)

test('Markdown lists continue, Tab completes relative note links and gf follows them', async ({
  page,
}) => {
  await open(page, 'Research/Linear algebra')
  await open(page, 'Notes/Todo')
  await page.keyboard.type('i- Learn')
  await page.keyboard.press('Enter')
  await page.keyboard.type('[topic](Lin')
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('Linear algebra')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toContainText('- [topic](../Research/Linear%20algebra.md)')
  await page.keyboard.type('gf')
  await expect(page.locator('#filename')).toHaveText('Research/Linear algebra.md')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('#filename')).toHaveText('Notes/Todo.md')
})

test('Ctrl F opens Vim forward search with normal match navigation and Escape', async ({ page }) => {
  await open(page, 'Find')
  await type(page, 'Start\nfirst match\nnext match')
  await page.keyboard.type('gg')
  await page.keyboard.press('Control+f')
  const prompt = page.locator('.cm-vim-panel input')
  await expect(prompt).toBeFocused()
  await expect(page.locator('.cm-search')).toHaveCount(0)
  await page.keyboard.type('match')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('#position')).toHaveText('Ln 2, Col 7')
  await page.keyboard.type('n')
  await expect(page.locator('#position')).toHaveText('Ln 3, Col 6')
  await page.keyboard.type('N')
  await expect(page.locator('#position')).toHaveText('Ln 2, Col 7')
  await page.keyboard.type('i')
  await page.keyboard.press('Meta+f')
  await expect(prompt).toBeFocused()
  await page.keyboard.type('Start')
  await page.keyboard.press('Escape')
  await expect(page.locator('#mode')).toHaveText('NORMAL')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.cm-line')).toHaveText(['Start', 'first match', 'next match'])
})

test('Ctrl F keeps the standard find panel when Vim is disabled', async ({ page }) => {
  await page.locator('#mode').click()
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+f')
  await expect(page.locator('.cm-search input[name=search]')).toBeFocused()
})

test('find and replace updates the current note and stays undoable in Vim', async ({ page }) => {
  await open(page, 'Replace')
  await type(page, 'rough rough')
  await page.keyboard.type(':search')
  await page.keyboard.press('Enter')
  const search = page.locator('.cm-search')
  await search.locator('input[name=search]').fill('rough')
  await search.locator('input[name=replace]').fill('draft')
  await search.getByRole('button', { name: 'replace all' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toContainText('draft draft')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('u')
  await expect(page.locator('.cm-content')).toContainText('rough rough')
})

test('rapid searches wait for the last result when Enter wins the race', async ({ page }) => {
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open('folio:' + location.pathname)
      req.onsuccess = () => resolve(req.result)
    })
    const tx = db.transaction('notes', 'readwrite')
    for (let i = 0; i < 100; i++)
      tx.objectStore('notes').put({
        path: 'Item ' + i + '.md',
        text: i === 93 ? 'Only match here' : 'other text',
        cursor: 0,
      })
    await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()))
    db.close()
  })
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').evaluate((el) => {
    for (const value of ['other', 'Item 1', 'Only match']) {
      ;(el as HTMLInputElement).value = value
      el.dispatchEvent(new InputEvent('input', { bubbles: true }))
    }
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  await expect(page.locator('#filename')).toHaveText('Item 93.md')
})

test('a template chosen through the palette is one undoable edit with live feature updates', async ({
  page,
}) => {
  await open(page, 'Templates/Meeting')
  await type(page, '# Meeting notes\n\nAgenda')
  await open(page, 'Minutes')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('insert boilerplate')
  await page.keyboard.press('Enter')
  const picker = page.getByRole('combobox', { name: 'Insert a note template' })
  await expect(picker).toBeFocused()
  await picker.fill('Missing template')
  await expect(page.getByRole('option')).toHaveCount(0)
  await picker.press('Control+Enter')
  await expect(picker).toBeFocused()
  await picker.fill('Meeting')
  await picker.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Minutes.md')
  await expect(page.locator('#words')).toHaveText('3 words')
  await expect(page.locator('#outline .section-link')).toContainText('Meeting notes')
  await page.keyboard.type('u')
  await expect(page.locator('#words')).toHaveText('0 words')
  await expect(page.locator('#outline .section-link')).toHaveCount(0)
  await page.keyboard.press('Control+r')
  await expect(page.locator('#words')).toHaveText('3 words')
  await expect(page.locator('#outline .section-link')).toContainText('Meeting notes')
})

test('templates insert Markdown and backlinks ignore code examples', async ({ page }) => {
  await open(page, 'Templates/Daily')
  await type(page, '# Log\n\n- First task')
  await open(page, 'Journal')
  await page.keyboard.type(':template')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('option')).toHaveText('Templates/Daily.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toContainText('First task')
  await open(page, 'Links')
  await type(page, 'See [today](Journal.md)')
  await open(page, 'Examples')
  await type(page, '~~~md\n[Example](Journal.md)\n~~~')
  await open(page, 'Journal')
  await page.keyboard.type(':backlinks')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('option')).toHaveText('Links.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Links.md')
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 5')
})

test('diagram commands insert editable and locally rendered starters', async ({ page }) => {
  await open(page, 'Diagrams')
  for (const [i, kind] of ['flow', 'sequence', 'class', 'state', 'er', 'xy'].entries()) {
    await page.keyboard.type(kind === 'flow' ? ':diagram' : ':diagram ' + kind)
    await page.keyboard.press('Enter')
    await expect(page.locator('img.diagram')).toHaveCount(i + 1)
  }
  await page.keyboard.type('gg')
  await expect(page.locator('.cm-activeLine')).toContainText('mermaid')
})

test('overwritten drafts are recoverable without overwriting the new version', async ({ page }) => {
  await open(page, 'Original')
  await type(page, 'My first sentence')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#toast')).toHaveText('Saved on this device')
  await page.keyboard.type('ccReplacement')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.reload()
  await expect(page.locator('.cm-content')).toContainText('Replacement')
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await page
    .getByRole('button', { name: /^Original.md/ })
    .first()
    .click()
  await expect(page.locator('.draft-preview')).toHaveText('My first sentence')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Original (restored).md')
  await page.keyboard.type(' b')
  await expect(page.locator('.cm-content')).toContainText('Replacement')
})

test('a new note survives a reload while the database is still busy', async ({ page }) => {
  await open(page, 'Earlier')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  // Hold every store so that nothing more can commit before the page closes.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open('folio:/markdown/')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction([...db.objectStoreNames], 'readwrite')
          const hold = () => {
            tx.objectStore('applied').count().onsuccess = hold
          }
          hold()
          tx.objectStore('notes').count().onsuccess = () => resolve()
        }
      }),
  )
  await open(page, 'Late')
  await type(page, 'Last words')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Late.md')
  await expect(page.locator('.cm-content')).toContainText('Last words')
  const left = () =>
    page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes(':unsaved:')))
  expect(await left()).toEqual([])
  await page.reload()
  await expect(page.locator('.cm-content')).toContainText('Last words')
  await page.keyboard.press('Control+o')
  await expect(page.locator('#results')).not.toContainText('conflict')
  await expect(page.locator('#results [role=option]')).toHaveCount(3)
})

test('a deleted note stays recoverable through an hour of writing elsewhere', async ({ page }) => {
  test.slow()
  await page.clock.install()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  const settle = () => page.clock.runFor(1000)
  await open(page, 'Precious')
  await type(page, 'Keep me')
  await settle()
  await page.keyboard.type(' d')
  await page.locator('dialog .danger').click()
  await expect(page.locator('#filename')).not.toHaveText('Precious.md')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page, 'Work')
  await page.keyboard.type('i')
  for (let minute = 0; minute < 60; minute++) {
    await page.keyboard.type('w')
    await page.clock.runFor(61000)
  }
  await page.keyboard.press('Escape')
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: /Precious.md.*Deleted/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Work.md/ })).toHaveCount(59)
})
