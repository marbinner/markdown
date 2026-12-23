import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pageErrors } from './errors'

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  errors.set(page, pageErrors(page))
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
})
test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([])
})
async function leader(page: Page, keys: string) {
  await page.keyboard.press('Escape')
  await page.keyboard.type(' ' + keys)
}

test('picker creates notes, previews matches, jumps to lines and switches back', async ({ page }) => {
  const query = page.getByRole('combobox')
  await leader(page, 'o')
  await expect(query).toBeFocused()
  await query.fill('Drafts/Ideas')
  await expect(page.getByRole('option', { selected: true })).toContainText('Create Drafts/Ideas.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Drafts/Ideas.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('iProof one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second proof')
  await leader(page, 'b')
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await leader(page, 'fg')
  await query.fill('proof')
  await expect(page.locator('#excerpt pre')).toContainText('Second proof')
  await page.keyboard.press('Control+j')
  await expect(page.locator('#excerpt .match')).toContainText('Second proof')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Drafts/Ideas.md')
  await expect(page.locator('#position')).toHaveText('Ln 2, Col 8')
  await page.keyboard.press('Control+o')
  await query.fill('gsn')
  await expect(page.locator('#excerpt b')).toHaveText('Gaussian integral.md')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#filename')).toHaveText('gsn.md')
  await leader(page, 'n')
  await query.fill('Drafts/Ideas')
  await expect(page.getByRole('option', { selected: true })).toHaveText('Drafts/Ideas.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Drafts/Ideas.md')
})

test('keyboard help searches keys and actions, rename and delete require deliberate confirmation', async ({
  page,
}) => {
  const query = page.getByRole('combobox')
  await leader(page, '?')
  await expect(query).toBeFocused()
  await query.fill('Space r')
  await expect(page.getByRole('option', { selected: true })).toContainText('Rename')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('File name')).toBeFocused()
  await page.getByLabel('File name').fill('Move/Example.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Move/Example.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+p')
  await query.fill('delete')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Move/Example.md')
  await leader(page, 'd')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Untitled.md')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Untitled.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.cm-content')).not.toContainText('Gaussian integral')
  await page.keyboard.press('Control+p')
  await query.fill('new')
  await page.keyboard.press('Enter')
  await expect(page.locator('#title')).toHaveText('New note')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('file picker Ctrl D confirms the highlighted note and restores the search and active draft', async ({
  page,
}) => {
  for (const name of ['Draft A', 'Draft B', 'Draft C', 'Writing']) {
    await page.keyboard.type(':e ' + name)
    await page.keyboard.press('Enter')
    await expect(page.locator('#filename')).toHaveText(name + '.md')
  }
  await page.keyboard.type('iKeep this text')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+o')
  const input = page.getByRole('combobox')
  const selected = page.getByRole('option', { selected: true })
  await input.fill('Draft')
  await page.keyboard.press('ArrowDown')
  await expect(selected).toHaveText('Draft B.md')
  await page.keyboard.press('Control+d')
  await expect(page.locator('dialog p').first()).toContainText('Draft B.md')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('Draft')
  await expect(selected).toHaveText('Draft B.md')
  await page.keyboard.press('Meta+d')
  await page.locator('dialog .danger').click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('Draft')
  await expect(page.locator('#results')).not.toContainText('Draft B.md')
  await expect(selected).toHaveText('Draft A.md')
  await expect(page.locator('#filename')).toHaveText('Writing.md')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-activeLine')).toHaveText('Keep this text')
  await page.reload()
  await expect(page.locator('.cm-activeLine')).toHaveText('Keep this text')
  await page.keyboard.press('Control+o')
  await expect(page.locator('#results')).toContainText('Draft A.md')
  await expect(page.locator('#results')).not.toContainText('Draft B.md')
})

test('file picker Ctrl D skips new paths and can delete the active note', async ({ page }) => {
  await page.keyboard.press('Control+o')
  const input = page.getByRole('combobox')
  await input.fill('AbsentXYZ')
  await expect(page.getByRole('option', { selected: true })).toContainText('Create AbsentXYZ.md')
  await page.keyboard.press('Control+d')
  await expect(input).toBeFocused()
  await input.fill('')
  await page.keyboard.press('Control+d')
  await expect(page.locator('dialog p').first()).toContainText('Gaussian integral.md')
  await page.locator('dialog .danger').click()
  await expect(input).toBeFocused()
  await expect(page.getByRole('option', { selected: true })).toHaveText('Untitled.md')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Untitled.md')
})

test('collapsed file folders survive navigation and changes to the list', async ({ page }) => {
  const create = async (name: string) => {
    await page.keyboard.press('Control+o')
    await page.getByRole('combobox').fill(name)
    await page.keyboard.press('Control+Enter')
    await expect(page.locator('#filename')).toHaveText(name + '.md')
  }
  await create('Research/Proof')
  await create('Notes/Plan')
  await page.keyboard.press('Control+b')
  const folder = page.locator('#files details').filter({ hasText: 'Research' })
  await folder.locator('summary').click()
  await expect(folder.locator('button')).toBeHidden()
  await page.locator('#files button').filter({ hasText: 'Gaussian' }).click()
  await expect(page.locator('#files .current')).toHaveText('Gaussian integral.md')
  await expect(folder.locator('button')).toBeHidden()
  await create('Notes/More')
  await expect(page.locator('#files .current')).toHaveText('More.md')
  await expect(folder.locator('button')).toBeHidden()
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Control+b')
  await expect(folder.locator('button')).toBeHidden()
  await folder.locator('summary').click()
  await expect(folder.locator('button')).toBeVisible()
})

test('browser config validates, downloads, imports and remaps keys immediately and on reload', async ({
  page,
}) => {
  const config = page.locator('[name=config]')
  await leader(page, 'c')
  const prefs = JSON.parse(await config.inputValue())
  prefs.keys.notes = 'o'
  await config.fill(JSON.stringify(prefs))
  await page.keyboard.press('Control+s')
  await expect(page.locator('.error')).toContainText('conflicts')
  prefs.keys.notes = 'l'
  prefs.editorWidth = 610
  prefs.alignment = 'right'
  prefs.lineNumbers = 'off'
  await config.fill(JSON.stringify(prefs))
  const done = page.waitForEvent('download')
  await page.locator('#save-config').click()
  const file = await done
  expect(file.suggestedFilename()).toBe('config.json')
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual(prefs)
  await page.locator('#defaults').click()
  await page.locator('#config-form input').setInputFiles(await file.path())
  await expect(config).toHaveValue(JSON.stringify(prefs, null, 2))
  await page.keyboard.press('Control+s')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#editor')).toHaveCSS('width', '610px')
  await expect(page.locator('#editor .cm-gutters')).toBeHidden()
  await leader(page, 'l')
  await expect(page.locator('aside')).toBeVisible()
  await page.reload()
  await expect(page.locator('aside')).toBeVisible()
  await expect(page.locator('#app')).toHaveAttribute('data-align', 'right')
  await expect(page.locator('.cm-content')).toBeFocused()
  await leader(page, 'l')
  await expect(page.locator('aside')).toBeHidden()
  await page.keyboard.press('Control+,')
  await expect(config).toBeFocused()
  expect(JSON.parse(await config.inputValue())).toEqual(prefs)
})

/** Where the text is written, with its line numbers and the room of a scrollbar. The editor goes on to the edge. */
const column = (page: Page) =>
  page.locator('#editor .cm-scroller').evaluate((scroller) => {
    const { left } = scroller.getBoundingClientRect()
    const { right } = scroller.querySelector('.cm-content')!.getBoundingClientRect()
    return { left, width: right + (scroller as HTMLElement).offsetWidth - scroller.clientWidth - left }
  })
const columnWidth = (page: Page) => expect.poll(async () => (await column(page)).width)

test('one full-height editor with inline or plain Markdown persists on desktop and mobile', async ({
  page,
}) => {
  const app = page.locator('#app')
  await expect(page.locator('header, #output, #paper, #resize, article')).toHaveCount(0)
  const editor = page.locator('#editor')
  const box = await editor.boundingBox()
  const { left, width } = await column(page)
  expect(left + width / 2).toBe(700)
  expect(box!.height).toBe((await page.locator('main').boundingBox())!.height)
  await leader(page, 'vl')
  await expect(app).toHaveAttribute('data-layout', 'editor')
  await page.setViewportSize({ width: 390, height: 720 })
  await page.reload()
  await expect(app).toHaveAttribute('data-layout', 'editor')
  await expect(page.locator('.cm-content')).toBeFocused()
  expect((await editor.boundingBox())!.height).toBe((await page.locator('main').boundingBox())!.height)
  await leader(page, 'vl')
  await expect(app).toHaveAttribute('data-layout', 'live')
  await expect(page.locator('.live-block').first()).toBeVisible()
  await expect(page.locator('#output, #paper, #resize, article')).toHaveCount(0)
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.keyboard.press('Control+b')
  await expect(page.locator('aside')).toBeVisible()
  await expect(page.locator('aside input')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+b')
  await expect(page.locator('aside')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('old settings survive migration and commands change layout without losing undo history', async ({
  page,
}) => {
  await page.evaluate(() => {
    localStorage.removeItem('folio:/markdown/config.json')
    localStorage.setItem('layout', 'split')
    localStorage.setItem('theme', 'dark')
    localStorage.setItem('size', '19')
    localStorage.setItem('split', '48.23')
  })
  await page.reload()
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'live')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '19px')
  await expect(page.getByRole('separator')).toHaveCount(0)
  await page.keyboard.type('A title')
  await leader(page, 't')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('center editor')
  await page.keyboard.press('Enter')
  await expect(page.locator('#app')).toHaveAttribute('data-align', 'center')
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'live')
  await page.keyboard.type(':help')
  await page.keyboard.press('Enter')
  await expect(page.locator('#title')).toHaveText('Commands and shortcuts')
  await page.getByRole('combobox').fill('open file')
  await page.keyboard.press('Enter')
  await expect(page.locator('#title')).toHaveText('Find or create a note')
  await page.keyboard.press('Escape')
})

test('inline rendering follows the cursor and the picker treats note data as text', async ({ page }) => {
  const text = Array.from(
    { length: 100 },
    (_, i) => '## Heading ' + i + '\n\nNote <strong>example</strong>\n',
  ).join('\n')
  await page
    .locator('#upload')
    .setInputFiles({ name: 'Demo.md', mimeType: 'text/markdown', buffer: Buffer.from(text) })
  await expect(page.locator('#filename')).toHaveText('Demo.md')
  await page.locator('.cm-content').focus()
  await page.keyboard.type('G')
  await expect(page.locator('.live-block h2').filter({ hasText: 'Heading 99' })).toBeInViewport()
  await expect(page.locator('article')).toHaveCount(0)
  await page.keyboard.press('Control+Shift+f')
  await page.getByRole('combobox').fill('example')
  await expect(page.locator('#excerpt')).toContainText('<strong>example</strong>')
  await expect(page.locator('#picker strong')).toHaveCount(0)
})

test('long paths keep the bottom controls on screen at phone widths', async ({ page }) => {
  await leader(page, 'n')
  await page.getByRole('combobox').fill('A very long folder/Another folder/A long note name')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toContainText('Another folder')
  await page.setViewportSize({ width: 320, height: 660 })
  await expect(page.locator('#account')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#file')).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.locator('#commands').click()
  await expect(page.getByRole('combobox')).toBeFocused()
  await page.getByRole('combobox').fill('rename file')
  await expect(page.getByRole('option', { selected: true })).toContainText('Rename')
})

test('Space o picks recent files first until a query is entered, including after reload', async ({
  page,
}) => {
  const query = page.getByRole('combobox')
  const paths = page.locator('#results [role=option] > div')
  for (const name of ['Ideas', 'Older ideas', 'Draft']) {
    await leader(page, 'o')
    await expect(query).toBeFocused()
    await query.fill(name)
    await page.keyboard.press('Control+Enter')
    await expect(page.locator('#filename')).toHaveText(name + '.md')
  }
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await leader(page, 'o')
  const expected = ['Older ideas.md', 'Ideas.md', 'Gaussian integral.md', 'Draft.md']
  await expect(paths).toHaveText(expected)
  await expect(page.locator('#results')).not.toContainText('recent')
  await query.fill('ideas')
  await expect(paths.first()).toHaveText('Ideas.md')
  await query.clear()
  await expect(paths).toHaveText(expected)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await leader(page, 'o')
  await expect(paths).toHaveText(expected)
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Older ideas.md')
  await leader(page, 'r')
  await page.getByLabel('File name').fill('Updated.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Updated.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+o')
  await expect(paths).toHaveText(['Draft.md', 'Ideas.md', 'Gaussian integral.md', 'Updated.md'])
  await page.keyboard.press('Escape')
  await leader(page, 'b')
  await expect(page.locator('#filename')).toHaveText('Draft.md')
})

async function importNote(page: Page, text: string) {
  await page
    .locator('#upload')
    .setInputFiles({ name: 'Live.md', mimeType: 'text/markdown', buffer: Buffer.from(text) })
  await expect(page.locator('#filename')).toHaveText('Live.md')
  await page.locator('.cm-content').focus()
}

test('live view follows the cursor and selection, rerenders edits and preserves Markdown', async ({
  page,
}) => {
  const source = '# Title\n\nThis **bold** sentence contains $x+1$.\n\n$$\nx^2\n$$\n\nNext'
  await importNote(page, source)
  const active = page.locator('.cm-activeLine')
  const equation = page.locator('.live-block .katex-display')
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'live')
  await expect(page.locator('article')).toBeHidden()
  await expect(active).toHaveText('# Title')
  await expect(page.locator('.live-block strong')).toHaveText('bold')
  await page.keyboard.type('j')
  await expect(page.locator('.live-block h1')).toHaveText('1 Title')
  await page.keyboard.type('j')
  await expect(active).toHaveText('This **bold** sentence contains $x+1$.')
  await page.keyboard.type('V3j')
  await expect(page.locator('.live-block')).toHaveCount(2)
  await expect(equation).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.type('gg')
  await equation.click()
  await expect(active).toHaveText('x^2')
  await page.keyboard.type('A+3')
  await page.keyboard.press('Escape')
  await page.keyboard.type('2j')
  await expect(equation.locator('annotation')).toHaveText('x^2+3')
  await leader(page, 'vl')
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'editor')
  await expect(page.locator('.live-block')).toHaveCount(0)
  await page.keyboard.type('u')
  await page.keyboard.type(':live')
  await page.keyboard.press('Enter')
  await expect(active).toHaveText('x^2')
  await page.keyboard.type('gg')
  await expect(equation.locator('annotation')).toHaveText('x^2')
  const downloading = page.waitForEvent('download')
  await page.keyboard.type(':export md')
  await page.keyboard.press('Enter')
  const download = await downloading
  expect(await readFile(await download.path(), 'utf8')).toEqual(source)
})

test('inline math floats above the caret without changing the surrounding note', async ({ page }) => {
  const after = ' units.\n\nNext paragraph\n\nLast paragraph'
  await importNote(page, 'Title\n\nValue:' + after)
  await page.keyboard.type('2jf:a ')
  const preview = page.getByRole('tooltip', { name: 'Inline equation preview' })
  const next = page.locator('.live-block p', { hasText: 'Next paragraph' })
  await expect(next).toBeVisible()
  const top = (await next.boundingBox())!.y
  await page.keyboard.type('$')
  await expect(preview.locator('annotation')).toHaveText('\\square')
  await page.keyboard.insertText('\\frac{a}{b')
  await expect(preview.locator('annotation')).toHaveText('\\frac{a}{b}')
  await expect(preview.locator('.katex-display')).toHaveCount(0)
  await expect(page.locator('.cm-activeLine')).toHaveText('Value: $\\frac{a}{b units.')
  await expect(preview).toBeInViewport()
  const tip = (await preview.boundingBox())!
  const caret = (await page.locator('.cm-cursor').first().boundingBox())!
  expect(tip.y + tip.height).toBeLessThan(caret.y)
  expect(Math.abs(tip.x + tip.width / 2 - caret.x)).toBeLessThan(3)
  expect((await next.boundingBox())!.y).toBe(top)
  await page.keyboard.type('}$')
  await expect(preview.locator('annotation')).toHaveText('\\frac{a}{b}')
  await page.keyboard.press('ArrowLeft')
  await expect(preview.locator('annotation')).toHaveText('\\frac{a}{b}')
  await expect(preview).toBeInViewport()
  const right = (await preview.boundingBox())!.x
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await preview.boundingBox())!.x).toBeLessThan(right - 10)
  await expect(preview.locator('annotation')).toHaveText('\\frac{a}{b}')
  await page.keyboard.press('Shift+ArrowLeft')
  await expect(preview).toHaveCount(0)
  await page.keyboard.press('Escape')
  const downloading = page.waitForEvent('download')
  await page.keyboard.type(':export md')
  await page.keyboard.press('Enter')
  const download = await downloading
  expect(await readFile(await download.path(), 'utf8')).toBe('Title\n\nValue: $\\frac{a}{b}$' + after)
})

test('inline math stays on the line through prose, finished equations and a new draft', async ({
  page,
}) => {
  await importNote(page, 'Title\n\nFirst $a$ then \nAnother $b$ here\nPlain line')
  await page.keyboard.type('2jA')
  const preview = page.locator('.inline-math-preview')
  const equations = preview.locator('annotation')
  await expect(equations).toHaveText(['a'])
  await page.keyboard.insertText('\\(\\R^')
  await expect(equations).toHaveText(['a', '\\R^{\\square}'])
  await page.keyboard.insertText('2\\)')
  await expect(equations).toHaveText(['a', '\\R^2'])
  await page.keyboard.insertText(' at the end.')
  await expect(equations).toHaveText(['a', '\\R^2'])
  await page.keyboard.press('Escape')
  await page.keyboard.type('0')
  await expect(equations).toHaveText(['a', '\\R^2'])
  await page.keyboard.type('fa')
  await expect(preview.locator('.active annotation')).toHaveText('a')
  await page.keyboard.type('ft')
  await expect(preview.locator('.active')).toHaveCount(0)
  await expect(equations).toHaveText(['a', '\\R^2'])
  await page.keyboard.type('fR')
  await expect(preview.locator('.active annotation')).toHaveText('\\R^2')
  await page.keyboard.type('j')
  await expect(equations).toHaveText(['b'])
  await page.keyboard.type('j')
  await expect(preview).toHaveCount(0)
  await page.keyboard.type('2k')
  await expect(equations).toHaveText(['a', '\\R^2'])
  await page.keyboard.type(' vl')
  await expect(preview).toHaveCount(0)
  await page.keyboard.type(' vl')
  await expect(equations).toHaveText(['a', '\\R^2'])
  await page.keyboard.press('Control+p')
  await expect(preview).toBeHidden()
})

test('inline math keeps equations after a draft and excludes literals on the same line', async ({
  page,
}) => {
  await importNote(
    page,
    'Text $a$ here: and $b$ plus \\(c\\) with `$code$`, \\$cash and [link](https://example.org/$url$).',
  )
  const preview = page.locator('.inline-math-preview')
  const formulas = preview.locator('annotation')
  await expect(formulas).toHaveText(['a', 'b', 'c'])
  await page.keyboard.type('f:a ')
  await page.keyboard.insertText('$x^')
  await expect(formulas).toHaveText(['a', 'x^{\\square}', 'b', 'c'])
  await page.keyboard.type('2$')
  await expect(formulas).toHaveText(['a', 'x^2', 'b', 'c'])
  await page.keyboard.press('Escape')
  await page.keyboard.type('$')
  await expect(formulas).toHaveText(['a', 'x^2', 'b', 'c'])
  await page.keyboard.type('dd')
  await expect(preview).toHaveCount(0)
})

test('inline math wraps a row of equations inside a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const formulas = Array.from({ length: 16 }, (_, i) => 'x_{' + i + '}^2 + y_{' + i + '}^2')
  await importNote(page, formulas.map((s) => '$' + s + '$').join(', '))
  const preview = page.locator('.inline-math-preview')
  await expect(preview.locator('annotation')).toHaveText(formulas)
  await expect(preview).toBeInViewport({ ratio: 1 })
  await expect
    .poll(() =>
      preview.evaluate(
        (e) =>
          e.lastElementChild!.getBoundingClientRect().top >
          e.firstElementChild!.getBoundingClientRect().top,
      ),
    )
    .toBe(true)
  await page.keyboard.type('$')
  await expect(preview.locator('.active annotation')).toHaveText(formulas.at(-1)!)
  await expect(preview.locator('.active .katex')).toBeInViewport({ ratio: 1 })
  const tip = (await preview.boundingBox())!
  expect(tip.x).toBeGreaterThanOrEqual(7)
  expect(tip.x + tip.width).toBeLessThanOrEqual(353)
  await page.keyboard.type('0')
  await expect(preview.locator('.active annotation')).toHaveText(formulas[0])
  await expect(preview.locator('.active .katex')).toBeInViewport({ ratio: 1 })
})

test('inline math skips escaped dollars, code and display math', async ({ page }) => {
  await importNote(page, 'Escaped \\$x\n\nCode `$y$`\n\n~~~js\n$z\n~~~\n\n$$\nw\n$$')
  const preview = page.locator('.inline-math-preview')
  for (const keys of ['fx', '2j0fy', '3j0fz', '4j']) {
    await page.keyboard.type(keys)
    await expect(preview).toHaveCount(0)
  }
  await expect(page.locator('.math-preview annotation')).toHaveText('w')
})

test(
  'inline math works offline on a narrow screen with Vim disabled',
  { tag: '@offline' },
  async ({ page, context }) => {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await context.setOffline(true)
    await page.setViewportSize({ width: 390, height: 740 })
    await page.locator('#mode').click()
    await importNote(page, 'Text')
    await page.keyboard.press('End')
    await page.keyboard.insertText(' $\\fr')
    const preview = page.locator('.inline-math-preview')
    await expect(preview.locator('annotation')).toHaveText('\\square')
    await page.keyboard.insertText('ac{1}{2}')
    await expect(preview.locator('annotation')).toHaveText('\\frac{1}{2}')
    await expect(preview).toBeInViewport({ ratio: 1 })
    await expect(preview).toHaveClass(/cm-tooltip-below/)
    await page.keyboard.type('$')
    await expect(preview.locator('annotation')).toHaveText('\\frac{1}{2}')
    await page.keyboard.press('Enter')
    await expect(preview).toHaveCount(0)
  },
)

test('typing display math above a live preview preserves the following line breaks', async ({
  page,
}) => {
  const after = '\n\nNext paragraph\n\nLast paragraph'
  await importNote(page, 'Before\n\n' + after)
  await page.keyboard.type('2ji$$')
  const preview = page.locator('.math-preview')
  await expect(preview).toBeVisible()
  await page.keyboard.press('Enter')
  // The closing marks come along, and the preview follows them.
  await expect(page.locator('.cm-activeLine + .cm-line + .math-preview')).toBeVisible()
  await page.keyboard.type('x')
  await expect(preview.locator('annotation')).toHaveText('x')
  await page.keyboard.press('Enter')
  await page.keyboard.type('$$')
  await expect(preview.locator('annotation')).toHaveText('x')
  await page.keyboard.press('Escape')
  const downloading = page.waitForEvent('download')
  await page.keyboard.type(':export md')
  await page.keyboard.press('Enter')
  const download = await downloading
  expect(await readFile(await download.path(), 'utf8')).toEqual('Before\n\n$$\nx\n$$' + after)
})

test('a new math draft leaves adjacent prose and later equations in place', async ({ page }) => {
  await importNote(page, 'Before\n\nAfter **this**\n\n$$\ny=2\n$$')
  await page.keyboard.type('ji$$')
  const preview = page.locator('.math-preview annotation')
  const equation = page.locator('.live-block:not(.math-preview) annotation')
  await expect(preview).toHaveText('\\square')
  await expect(page.locator('.live-block strong')).toHaveText('this')
  await expect(equation).toHaveText('y=2')
  await page.keyboard.press('Enter')
  await page.keyboard.type('x=1')
  await expect(preview).toHaveText('x=1')
  await expect(page.locator('.math-preview + .live-block strong')).toHaveText('this')
  await expect(equation).toHaveText('y=2')
  await page.keyboard.press('Enter')
  await page.keyboard.type('$$')
  await page.keyboard.press('Escape')
  await page.keyboard.type('j')
  await expect(page.locator('.cm-activeLine')).toHaveText('After **this**')
  await expect(equation).toHaveText(['x=1', 'y=2'])

  // Insert a blank line above the existing equation without reopening it as a draft.
  await page.keyboard.type('2j0i')
  await expect(page.locator('#position')).toHaveText('Ln 7, Col 1')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-activeLine')).toHaveText('$$')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.cm-activeLine')).toHaveText('y=2')
  await expect(preview).toHaveText('y=2')
})

test('switching layouts and restoring a long note keep the active source line visible', async ({
  page,
}) => {
  const text = Array.from(
    { length: 120 },
    (_, i) => '# Section ' + i + '\n\nBody with **emphasis**\nMore text\n\n$$\nx^2\n$$\n',
  ).join('\n')
  await importNote(page, text)
  const active = page.locator('.cm-activeLine')
  const heading = page.locator('.live-block h1').first()
  await expect(heading).toBeVisible()
  await page.keyboard.type('721gg')
  await expect(active).toHaveText('# Section 80')
  await expect(active).toBeInViewport()
  await leader(page, 'w')
  await page.reload()
  await expect(heading).toBeVisible()
  await expect(active).toHaveText('# Section 80')
  await expect(active).toBeInViewport()
  await leader(page, 'vl')
  await expect(heading).toHaveCount(0)
  await expect(active).toBeInViewport()
  await leader(page, 'vl')
  await expect(heading).toBeVisible()
  await expect(active).toBeInViewport()
})

test('arrow keys keep their column across rendered blocks and blank lines', async ({ page }) => {
  await importNote(page, 'First line\n\nA **strong** sentence\n\n## A new heading')
  await expect(page.locator('.live-block h2')).toBeVisible()
  await page.keyboard.type('A')
  for (const line of [2, 3, 4, 5]) {
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('#position')).toHaveText('Ln ' + line + ', Col ' + (line % 2 ? 11 : 1))
  }
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('#position')).toHaveText('Ln 3, Col 11')
})

test('command and file queries stay in place as results change and scroll', async ({ page }) => {
  const query = page.getByRole('combobox')
  for (const [width, height] of [
    [1400, 900],
    [390, 844],
    [768, 360],
  ]) {
    await page.setViewportSize({ width, height })
    for (const key of ['Control+p', 'Control+o']) {
      await page.keyboard.press(key)
      await expect(query).toBeFocused()
      await expect(query).toHaveCSS('text-align', 'center')
      for (const text of ['', 'Gaussian']) {
        await query.fill(text)
        await page.keyboard.press('ArrowUp')
        const box = (await query.boundingBox())!
        expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0)
        // Just above the center, or at the top of a low window.
        if (height > 520) expect(box.y + box.height / 2).toBeCloseTo(height * 0.42, 0)
        else expect(box.y).toBeLessThan(20)
        await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 })
      }
    }
    await page.keyboard.press('Escape')
  }
})

test('Ctrl P searches commands and Vim keys, Ctrl O opens notes and both switch pickers', async ({
  page,
}) => {
  const query = page.getByRole('combobox')
  const selected = page.getByRole('option', { selected: true })
  for (const modifier of ['Control', 'Meta']) {
    await page.keyboard.press(modifier + '+p')
    await expect(page.locator('#title')).toHaveText('Commands and shortcuts')
    await expect(query).toBeFocused()
    await expect(page.locator('#results')).not.toContainText(
      /side.by.side|full preview|swap sides|preview (below|above)|divider|synchronized scrolling|:stack|:zen|:resize/i,
    )
    await query.fill('ciw')
    await expect(selected).toContainText('Change inside word')
    await query.fill('Ctrl+Shift+O')
    await expect(selected).toContainText('Toggle document outline')
    await query.fill('Ctrl+O')
    await expect(selected).toContainText('Find or create a note')
    await page.keyboard.press(modifier + '+o')
    await expect(page.locator('#title')).toHaveText('Find or create a note')
    await expect(query).toHaveValue('')
    await expect(selected).toContainText('Gaussian integral.md')
    await page.keyboard.press(modifier + '+p')
    await query.fill('Space +')
    await expect(selected).toContainText('Zoom in')
    await page.keyboard.press('Escape')
    await expect(page.locator('.cm-content')).toBeFocused()
  }
})

test('the command palette finds plain language actions offline and runs only the selected command', async ({
  page,
  context,
}) => {
  const selected = page.getByRole('option', { selected: true })
  const input = page.getByRole('combobox')
  await expect(page.locator('.live-block .equation-number')).toHaveCount(3)
  await context.setOffline(true)
  await page.keyboard.press('Control+p')
  await input.fill('find in all files')
  await expect(selected).toContainText('Search in all notes')
  await expect(selected.locator('kbd')).toHaveText('Ctrl Shift F')
  await input.fill('equation numbres')
  await expect(selected).toContainText('Toggle numbered mode')
  await input.fill('make my text bigger')
  await expect(selected).toContainText('Zoom in')
  await expect(selected.locator('mark')).toHaveText('text')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '15px')
  await page.keyboard.press('Enter')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '16px')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.live-block .equation-number')).toHaveCount(3)
})

test('width and text size adjust immediately from Vim, sliders and the palette and persist', async ({
  page,
}) => {
  const editor = page.locator('#editor')
  await page.keyboard.type('A title')
  await leader(page, ']')
  await columnWidth(page).toBe(860)
  await leader(page, '[')
  await columnWidth(page).toBe(820)
  await leader(page, '-')
  await expect(editor).toHaveCSS('font-size', '14px')
  await leader(page, '+')
  await expect(editor).toHaveCSS('font-size', '15px')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral')
  await page.locator('#layout').click()
  const menu = page.locator('#menu')
  await expect(menu).not.toContainText(
    /side.by.side|full preview|swap sides|preview (below|above)|divider|synchronized scrolling|:stack|:zen|:resize/i,
  )
  await expect(menu.getByRole('button', { pressed: true, name: /Live view/ })).toContainText('Live view')
  const width = page.getByRole('slider', { name: 'Editor width' })
  const zoom = page.getByRole('slider', { name: 'Text size' })
  await width.press('ArrowLeft')
  await columnWidth(page).toBe(819)
  await zoom.press('ArrowUp')
  await expect(editor).toHaveCSS('font-size', '16px')
  await expect(page.locator('.live-block').first()).toHaveCSS('font-size', /^20\.(8|79)\d*px$/)
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await columnWidth(page).toBe(819)
  await expect(editor).toHaveCSS('font-size', '16px')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('zoom in')
  await page.keyboard.press('Enter')
  await expect(editor).toHaveCSS('font-size', '17px')
  await leader(page, '0')
  await columnWidth(page).toBe(820)
  await expect(editor).toHaveCSS('font-size', '15px')
})

test('saved stacked preview settings upgrade to live and clean up config.json', async ({ page }) => {
  await page.evaluate(() => {
    const key = 'folio:/markdown/config.json'
    const prefs = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(
      key,
      JSON.stringify({
        ...prefs,
        layout: 'stack',
        stackPercent: 50,
        scrollSync: true,
        previewSide: 'left',
        splitPercent: 46,
        fontSize: 18,
        keys: { ...prefs.keys, stack: 'vb', zen: 'z', split: 'vs', preview: 'p', flip: 'vf' },
      }),
    )
  })
  await page.reload()
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'live')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '18px')
  await expect(page.locator('.live-block').first()).toBeVisible()
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('folio:/markdown/config.json')!),
  )
  for (const key of ['preview', 'previewSide', 'splitPercent', 'stackPercent', 'scrollSync'])
    expect(saved).not.toHaveProperty(key)
  for (const key of ['preview', 'split', 'flip', 'stack', 'zen'])
    expect(saved.keys).not.toHaveProperty(key)
})

test('file sidebar toggles preserve insert mode, cursor and editor focus', async ({ page }) => {
  const editor = page.locator('.cm-content')
  const sidebar = page.locator('aside')
  await page.keyboard.type('A first')
  const position = await page.locator('#position').innerText()
  await page.keyboard.press('Control+b')
  await expect(sidebar).toBeVisible()
  await expect(sidebar.locator('input')).toHaveCount(0)
  await expect(editor).toBeFocused()
  await expect(page.locator('#position')).toHaveText(position)
  await page.keyboard.type(' second')
  await page.locator('#sidebar').click()
  await expect(sidebar).toBeHidden()
  await expect(editor).toBeFocused()
  await page.locator('#sidebar').click()
  await expect(sidebar).toBeVisible()
  await expect(editor).toBeFocused()
  await page.locator('#sidebar').click()
  await expect(sidebar).toBeHidden()
  await expect(editor).toBeFocused()
  await expect(page.locator('#mode')).toHaveText('INSERT')
  await page.keyboard.type(' third')
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral first second third')
  for (const visible of ['true', 'false']) {
    await leader(page, 'e')
    await expect(page.locator('#sidebar')).toHaveAttribute('aria-expanded', visible)
    await expect(editor).toBeFocused()
    await expect(page.locator('#mode')).toHaveText('NORMAL')
  }
})

test('Space s finds a passage by fuzzy text, highlights it and opens at the match', async ({ page }) => {
  await importNote(page, 'Title\n\n' + 'a'.repeat(75) + ' Quantum field theory')
  await leader(page, 'b')
  await leader(page, 's')
  const box = page.getByRole('combobox')
  await expect(box).toBeFocused()
  await box.fill('qntm fld')
  const selected = page.getByRole('option', { selected: true })
  await expect(selected).toHaveText('Live.md')
  expect((await page.locator('#excerpt .match mark').allTextContents()).join('')).toBe('Qntm fld')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Live.md')
  await expect(page.locator('#position')).toHaveText('Ln 3, Col 77')
  await page.keyboard.press('Control+p')
  await box.fill('Space s')
  await expect(selected).toContainText('Find or create a note')
})

test('Visual selection stays distinct from the active line in both themes and in chat', async ({
  page,
}) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.keyboard.type('wve')
    const selection = page.locator('#editor .cm-selectionBackground').first()
    await expect(selection).toBeVisible()
    const color = await selection.evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(color).not.toBe('rgba(0, 0, 0, 0)')
    await expect(page.locator('#editor .cm-activeLine')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    )
    await page.keyboard.type(' a')
    await expect(page.locator('#chat')).toBeVisible()
    await expect(selection).toHaveCSS('background-color', color)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(selection).toHaveCount(0)
    await expect(page.locator('#editor .cm-activeLine')).not.toHaveCSS('background-color', color)
    await page.keyboard.type('0')
  }
})

test('outline nests real headings, follows edits, folds, navigates and survives reload', async ({
  page,
}) => {
  await importNote(page, '# Paper\n\n## Theory\n\n### Proof\n\nBody\n\n## Results\n\n~~~\n# Ignore\n~~~')
  await leader(page, 'vn')
  const nav = page.getByRole('navigation', { name: 'Document outline' })
  const headings = nav.locator('.section-link')
  await expect(nav).toBeVisible()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(headings).toHaveText(['Paper', 'Theory', 'Proof', 'Results'])
  await expect(nav.locator('ol ol ol .section-link')).toHaveText(['Proof'])
  await nav.getByRole('button', { name: 'Proof', exact: true }).click()
  await expect(page.locator('#position')).toHaveText('Ln 5, Col 1')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('A sketch')
  await expect(nav.locator('[aria-current]')).toHaveText('Proof sketch')
  await page.keyboard.press('Control+Shift+o')
  await expect(nav).toBeHidden()
  await expect(page.locator('#mode')).toHaveText('INSERT')
  await page.keyboard.press('Control+Shift+o')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Alt+ArrowDown')
  await expect(nav.locator('[aria-current]')).toHaveText('Results')
  await page.keyboard.press('Alt+ArrowUp')
  await expect(nav.locator('[aria-current]')).toHaveText('Proof sketch')
  await nav.getByRole('button', { name: 'Collapse Theory' }).click()
  await expect(headings.nth(2)).toBeHidden()
  await expect(nav.locator('[aria-current]')).toHaveText('Theory')
  await nav.getByRole('button', { name: 'Expand Theory' }).click()
  await expect(nav.locator('[aria-current]')).toHaveText('Proof sketch')
  await page.reload()
  await expect(nav.locator('[aria-current]')).toHaveText('Proof sketch')
  await leader(page, 'e')
  await expect(nav).toBeVisible()
  await expect(page.locator('aside #files')).toBeVisible()
  await expect(page.locator('aside #outline')).toHaveCount(0)
  await leader(page, 'm')
  await expect(nav).toBeHidden()
  await expect(page.locator('aside #files')).toBeVisible()
  await leader(page, 'e')
  await page.locator('#layout').click()
  await page.getByRole('button', { name: /Document outline/ }).click()
  await expect(nav).toBeVisible()
  await page.setViewportSize({ width: 390, height: 710 })
  await expect(nav).toBeHidden()
  await page.keyboard.press('Control+Shift+o')
  await headings.first().click()
  await expect(nav).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('default relative gutter follows the cursor while outline lines and section numbers stay fixed', async ({
  page,
}) => {
  await importNote(page, '# Title\n\nA\n\n## Test\n\nB\n\n$$z$$')
  const gutter = page.locator('.cm-lineNumbers .cm-gutterElement:visible')
  const headings = page.locator('#outline .section-link')
  await expect(headings).toHaveText(['1 Title', '1.1 Test'])
  await expect(gutter).toHaveText(['1', '1', '2', '3', '4', '5', '6', '7', '8'])
  await page.keyboard.type('5gg')
  await expect(gutter).toHaveText(['4', '3', '2', '1', '5', '1', '2', '3', '4'])
  await expect(headings.last()).toHaveAttribute('data-line', '5')
  await expect(page.locator('.equation-number')).toHaveText('(1)')
  await leader(page, 'vl')
  await page.keyboard.type('3gg')
  await expect(gutter).toHaveText(['2', '1', '3', '1', '2', '3', '4', '5', '6'])
  await expect(headings).toHaveText(['1 Title', '1.1 Test'])
  await expect(headings.last()).toHaveAttribute('data-line', '5')
})

test('outline line numbers follow edits and remain clickable with section numbering off', async ({
  page,
}) => {
  await importNote(page, '# Paper\n\n## Theory\n\n' + 'Text\n'.repeat(96) + '# Results')
  const links = page.locator('#outline .section-link')
  const lines = () =>
    links.evaluateAll((buttons: HTMLElement[]) =>
      buttons.map((button) => {
        // Firefox gives the name of the attribute instead of its text.
        const { content } = getComputedStyle(button, '::after')
        return content.includes('data-line') ? button.dataset.line : content.replaceAll('"', '')
      }),
    )
  await expect(links).toHaveText(['1 Paper', '1.1 Theory', '2 Results'])
  await expect.poll(lines).toEqual(['1', '3', '101'])
  await page.keyboard.type('OIntroduction')
  await page.keyboard.press('Escape')
  await expect.poll(lines).toEqual(['2', '4', '102'])
  await leader(page, 'vn')
  await expect(links).toHaveText(['Paper', 'Theory', 'Results'])
  await expect.poll(lines).toEqual(['2', '4', '102'])
  const results = page.getByRole('button', { name: 'Results', exact: true })
  const { width } = (await results.boundingBox())!
  await results.click({ position: { x: width - 12, y: 12 } })
  await expect(page.locator('.cm-activeLine')).toHaveText('# Results')
  await expect(page.locator('#position')).toHaveText('Ln 102, Col 1')
})

test('outline uses the left margin, stays attached at every alignment, and supports six levels', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 940 })
  await importNote(
    page,
    '# Part one\n## Section\n### Topic\n#### Detail\n##### Case\n###### Example\n# Part two',
  )
  const editor = page.locator('#editor')
  const nav = page.locator('#outline')
  await leader(page, 'm')
  const before = await column(page)
  await leader(page, 'm')
  await expect(nav.locator('.section-link')).toHaveCount(7)
  const lefts = await nav
    .locator('.section-link')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().left))
  expect(lefts[0]).toBe(lefts[6])
  for (let depth = 1; depth < 6; depth++) expect(lefts[depth] - lefts[depth - 1]).toBeGreaterThan(10)
  expect(await column(page)).toEqual(before)
  await page.keyboard.press('Control+k')
  await expect(page.locator('#chat')).toBeVisible()
  expect(await column(page)).toEqual(before)
  await page.locator('.cm-content').focus()
  for (const width of [1920, 1250, 960, 740]) {
    await page.setViewportSize({ width, height: 850 })
    for (let i = 0; i < 3; i++) {
      await leader(page, 'va')
      const bounds = (await editor.boundingBox())!
      const left = (await nav.boundingBox())!
      const right = (await page.locator('#chat').boundingBox())!
      expect(left.x + left.width).toBeCloseTo(bounds.x, 1)
      expect(bounds.x + bounds.width).toBeCloseTo(right.x, 1)
      expect(left.x).toBeGreaterThanOrEqual(0)
      expect(right.x + right.width).toBeLessThanOrEqual(width + 0.1)
      expect(bounds.height).toBeGreaterThan(750)
    }
  }
})

test('Escape returns from controls and overlays to normal mode without losing edits', async ({
  page,
}) => {
  const editor = page.locator('.cm-content')
  const mode = page.locator('#mode')
  for (const control of ['#file', '#commands', '#mode', '#settings', '#status']) {
    await page.keyboard.type('A!')
    await page.locator(control).focus()
    await page.keyboard.press('Escape')
    await expect(editor).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(mode).toHaveText('NORMAL')
  }
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral!!!!!')
  await page.setViewportSize({ width: 390, height: 740 })
  for (const shortcut of ['Control+b', 'Control+Shift+o']) {
    await page.keyboard.type('i')
    await page.keyboard.press(shortcut)
    await page.keyboard.press('Escape')
    await expect(page.locator('aside')).toBeHidden()
    await expect(page.locator('#outline')).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(editor).toBeFocused()
    await expect(mode).toHaveText('NORMAL')
  }
  await page.keyboard.type('V')
  await page.keyboard.press('Control+k')
  await page.getByRole('button', { name: 'Agent instructions' }).click()
  await expect(page.getByRole('textbox', { name: 'Agent instructions' })).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(editor).toBeFocused()
  await expect(mode).toHaveText('NORMAL')
  await expect(page.locator('.cm-selectionBackground')).toHaveCount(0)
})

test('numbered mode updates headings, outline and active equations through edits, undo and reload', async ({
  page,
}) => {
  const note = 'Intro\n# Main\n## Details\n\n$$\nx^2\n$$\n\n# Last\n$$y$$'
  await importNote(page, note)
  const outline = page.locator('#outline .section-link')
  const tags = page.locator('.live-block .equation-number')
  await expect(outline).toHaveText(['1 Main', '1.1 Details', '2 Last'])
  await expect(tags).toHaveText(['(1)', '(2)'])
  await page.locator('#layout').click()
  const toggle = page.locator('#menu').getByRole('button', { name: /Numbered mode/ })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(outline).toHaveText(['Main', 'Details', 'Last'])
  await expect(tags).toHaveCount(0)
  await page.reload()
  await expect(outline).toHaveText(['Main', 'Details', 'Last'])
  await expect(tags).toHaveCount(0)
  await page.keyboard.type(':numbered')
  await page.keyboard.press('Enter')
  await expect(outline).toHaveText(['1 Main', '1.1 Details', '2 Last'])
  await expect(page.locator('.live-block .section-number')).toHaveText(['1', '1.1', '2'])
  await expect(tags).toHaveText(['(1)', '(2)'])
  await page.keyboard.type('6gg')
  await expect(page.locator('.math-preview .equation-number')).toHaveText('(1)')
  await expect(page.locator('.cm-activeLine')).toHaveText('x^2')
  await page.keyboard.type('gg0i')
  await page.keyboard.insertText('# Preface\n$$z$$\n')
  await page.keyboard.press('Escape')
  await expect(outline).toHaveText(['1 Preface', '2 Main', '2.1 Details', '3 Last'])
  await expect(tags).toHaveText(['(1)', '(2)', '(3)'])
  await page.keyboard.type('u')
  await expect(outline).toHaveText(['1 Main', '1.1 Details', '2 Last'])
  await expect(tags).toHaveText(['(1)', '(2)'])
  await page.reload()
  await expect(tags).toHaveText(['(1)', '(2)'])
  await page.locator('#layout').click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('numbered mode')
  await page.keyboard.press('Enter')
  await expect(tags).toHaveCount(0)
  await expect(outline).toHaveText(['Main', 'Details', 'Last'])
  await leader(page, 'vn')
  await expect(tags).toHaveText(['(1)', '(2)'])
  await leader(page, 'vl')
  await expect(page.locator('.cm-line')).toHaveText(note.split('\n'))
  await expect(tags).toHaveCount(0)
})

test('numbered mode keeps long equations separate from their labels on narrow screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await importNote(page, 'Intro\n\n$$x$$\n\n$$' + 'x+'.repeat(40) + 'y$$')
  const formulas = page.locator('.numbered-equation')
  await expect(formulas.locator('.equation-number')).toHaveText(['(1)', '(2)'])
  await page.evaluate(() => document.fonts.ready)
  const [short, long] = await formulas.evaluateAll((items) =>
    items.map((el) => {
      const row = el.getBoundingClientRect()
      const math = el.querySelector('.katex-display')!
      const label = el.querySelector('.equation-number')!.getBoundingClientRect()
      const box = math.getBoundingClientRect()
      return {
        center: box.left + box.width / 2 - row.left - row.width / 2,
        gap: label.left - box.right,
        right: label.right,
        overflow: math.scrollWidth - math.clientWidth,
      }
    }),
  )
  expect(Math.abs(short.center)).toBeLessThan(1)
  expect(long.gap).toBeGreaterThanOrEqual(-1)
  expect(long.overflow).toBeGreaterThan(0)
  expect(long.right).toBeCloseTo(short.right, 0)
  expect(long.right).toBeLessThan(320)
})

test('Vim jumps in a long note never type letters into a shorter one', async ({ page }) => {
  const content = page.locator('.cm-content')
  async function create(name: string, text: string) {
    await page.keyboard.type(':e ' + name)
    await page.keyboard.press('Enter')
    await expect(page.locator('#filename')).toHaveText(name + '.md')
    await page.keyboard.type('i')
    await page.keyboard.insertText(text)
    await page.keyboard.press('Escape')
  }
  await create('Long', 'Line of text\n'.repeat(80) + 'End')
  await page.keyboard.type('ggG')
  await create('Short', 'alpha\nbeta\ngamma')
  await page.keyboard.type('gg')
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 1')
  await page.keyboard.type('G')
  await expect(page.locator('#position')).toContainText('Ln 3')
  await page.keyboard.type('gg/beta')
  await page.keyboard.press('Enter')
  await expect(page.locator('#position')).toHaveText('Ln 2, Col 1')
  expect((await content.innerText()).replace(/\n+/g, ' ')).toBe('alpha beta gamma')

  // Turning Vim off and on starts over in the same way.
  await page.keyboard.type(':e Long')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Long.md')
  await page.keyboard.type('ggG')
  await page.locator('#mode').click()
  await expect(page.locator('#mode')).toHaveText('TEXT')
  await content.focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('one\ntwo')
  await page.locator('#mode').click()
  await expect(page.locator('#mode')).toHaveText('NORMAL')
  await content.focus()
  await page.keyboard.type('ggG')
  expect((await content.innerText()).replace(/\n+/g, ' ')).toBe('one two')
})
