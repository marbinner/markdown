import { expect, test, type Page } from '@playwright/test'
import { connect, open, repository } from './github'

type Texts = Record<string, string>
async function seed(page: Page, texts: Texts) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.evaluate(async (texts) => {
    const request = indexedDB.open('folio:' + location.pathname)
    const db = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction('notes', 'readwrite')
    for (const [path, text] of Object.entries(texts))
      tx.objectStore('notes').put({ path, text, cursor: 0, dirty: true })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  }, texts)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
}
/** What is saved on this device, without deleted notes. */
function saved(page: Page): Promise<Texts> {
  return page.evaluate(async () => {
    const request = indexedDB.open('folio:' + location.pathname)
    const db = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result)
    })
    const all = db.transaction('notes').objectStore('notes').getAll()
    await new Promise((resolve) => (all.onsuccess = resolve))
    db.close()
    const notes = all.result as { path: string; text: string; deleted?: boolean }[]
    return Object.fromEntries(
      notes
        .filter(({ path, deleted }) => !deleted && path !== 'Gaussian integral.md')
        .map(({ path, text }) => [path, text]),
    )
  })
}
const folder = (page: Page, path: string) => page.locator(`#files summary[title="${path}"]`)
const row = (page: Page, path: string) => page.locator(`#files button[title="${path}"]`)
const visibleRows = (page: Page) =>
  page.locator('#files :is(summary, button):not(details:not([open]) > div *)')
const field = (page: Page) => page.locator('dialog [name=name]')
const toast = (page: Page) => page.locator('#toast')
const undo = (page: Page) => toast(page).getByRole('button', { name: /^Undo/ })
async function ex(page: Page, command: string) {
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}

const linked: Texts = {
  'Algebra/Groups/Lagrange.md': 'See [rings](../Rings.md) and [Sylow](Sylow.md#proof).',
  'Algebra/Groups/Sylow.md': '# Proof\n\n![Plot](plot.png) uses [Lagrange](Lagrange.md)',
  'Algebra/Rings.md': 'Units form a [group](Groups/Lagrange.md#order)',
  'Index.md': '[Sylow](Algebra/Groups/Sylow.md) and [rings](Algebra/Rings.md)',
}

test('a folder is renamed from the keyboard with its links, cursor and undo', async ({ page }) => {
  await seed(page, linked)
  await page.keyboard.press('Control+b')
  await row(page, 'Algebra/Groups/Lagrange.md').click()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('Afor $p$-groups')
  await page.keyboard.press('Escape')
  await page.keyboard.type('5h')
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 62')
  await folder(page, 'Algebra').focus()
  await page.keyboard.press('j')
  await expect(folder(page, 'Algebra/Groups')).toBeFocused()
  await page.keyboard.press('r')
  await expect(field(page)).toHaveValue('Algebra/Groups')
  await expect(page.locator('#about-name')).toContainText('Its 2 notes move along.')
  await expect(page.locator('#relink')).toContainText('Update links in 2 other notes')
  await field(page).fill('Finite groups')
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(folder(page, 'Finite groups')).toBeFocused()
  await expect(toast(page)).toContainText('2 notes now in Finite groups')
  await expect(page.locator('#filename')).toHaveText('Finite groups/Lagrange.md')
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 70')
  expect(await saved(page)).toEqual({
    'Finite groups/Lagrange.md':
      'See [rings](../Algebra/Rings.md) and [Sylow](Sylow.md#proof).for $p$-groups',
    'Finite groups/Sylow.md':
      '# Proof\n\n![Plot](../Algebra/Groups/plot.png) uses [Lagrange](Lagrange.md)',
    'Algebra/Rings.md': 'Units form a [group](../Finite%20groups/Lagrange.md#order)',
    'Index.md': '[Sylow](Finite%20groups/Sylow.md) and [rings](Algebra/Rings.md)',
  })
  await page.keyboard.press('Escape')
  await page.locator('.cm-content').focus()
  await page.keyboard.type('u')
  await expect(page.locator('.cm-content')).not.toContainText('groups')
})

test('the keys still work in the list after the row with the focus is gone', async ({ page }) => {
  await seed(page, linked)
  await page.keyboard.press('Control+b')
  await folder(page, 'Algebra').focus()
  await page.keyboard.press('F2')
  await field(page).fill('Math')
  await page.keyboard.press('Enter')
  await expect(folder(page, 'Math')).toBeFocused()
  await undo(page).click()
  await expect(folder(page, 'Algebra')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(folder(page, 'Algebra/Groups')).toBeFocused()
})

test('undo brings a folder back from another place, also with the keyboard', async ({ page }) => {
  await seed(page, linked)
  await page.keyboard.press('Control+b')
  await open(page, 'Algebra/Groups/Sylow.md')
  await ex(page, 'rename folder')
  await field(page).fill('Archive/2026/Groups')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Archive/2026/Groups/Sylow.md')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(undo(page)).toContainText('Space u')
  await page.keyboard.type(' u')
  await expect(page.locator('#filename')).toHaveText('Algebra/Groups/Sylow.md')
  await expect(toast(page)).toHaveText('Everything is back in its place')
  await expect(folder(page, 'Archive')).toHaveCount(0)
  await expect
    .poll(() => saved(page))
    .toEqual({
      ...linked,
      // The picture never moved, so this address leads there, too.
      'Algebra/Groups/Sylow.md': linked['Algebra/Groups/Sylow.md'],
    })
  await page.keyboard.type(' u')
  await expect(toast(page)).toContainText('Nothing to undo')
})

test('folders merge only on purpose and never over a note with the same name', async ({ page }) => {
  await seed(page, {
    'Drafts/Limits.md': 'mine',
    'Drafts/Series.md': 'series',
    'Analysis/Limits.md': 'theirs',
    'Topology/Knots.md': 'knots',
  })
  await page.keyboard.press('Control+b')
  await folder(page, 'Drafts').click({ button: 'right' })
  await page.locator('#menu').getByText('Rename or move').click()
  await field(page).fill('Analysis')
  const clash = '“Analysis” already has Limits.md. Rename it first.'
  await expect(page.locator('dialog .error')).toHaveText(clash)
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog .error')).toHaveText(clash)
  await field(page).fill('Topology')
  await expect(page.locator('dialog .error')).toBeHidden()
  await expect(page.locator('#about-name')).toHaveText(
    'This folder already has 1 note. The two folders become one.',
  )
  await page.getByRole('button', { name: 'Merge folders' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  const merged = {
    'Topology/Limits.md': 'mine',
    'Topology/Series.md': 'series',
    'Topology/Knots.md': 'knots',
    'Analysis/Limits.md': 'theirs',
  }
  expect(await saved(page)).toEqual(merged)
  // The notes that were there before stay.
  await undo(page).click()
  await expect(folder(page, 'Drafts')).toBeVisible()
  await expect
    .poll(async () => Object.keys(await saved(page)).sort())
    .toEqual(['Analysis/Limits.md', 'Drafts/Limits.md', 'Drafts/Series.md', 'Topology/Knots.md'])
  // A folder cannot go into itself, and a hidden name is refused.
  await folder(page, 'Drafts').focus()
  await page.keyboard.press('F2')
  await field(page).fill('Drafts/Old')
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog .error')).toHaveText('A folder cannot move into itself.')
  await field(page).fill('.hidden')
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog .error')).toContainText('Use a folder name like')
  await page.keyboard.press('Escape')
  await expect(folder(page, 'Drafts')).toBeFocused()
})

test('deleting a folder names its notes, asks first and can be undone', async ({ page }) => {
  await seed(page, {
    'Old/One.md': 'first',
    'Old/Two.md': 'second',
    'Old/Deep/Three.md': 'third',
    'Old/Four.md': 'fourth',
    'Rest.md': 'rest',
  })
  await page.keyboard.press('Control+b')
  await open(page, 'Old/Two.md')
  await folder(page, 'Old').focus()
  await page.keyboard.press('d')
  await expect(page.locator('dialog')).toContainText('Remove “Old” with 4 notes from this device?')
  await expect(page.locator('dialog')).toContainText('Deep/Three.md, Four.md, One.md and 1 more')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(folder(page, 'Old')).toBeFocused()
  await page.keyboard.press('Delete')
  await page.getByRole('button', { name: 'Delete 4 notes' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#filename')).not.toHaveText('Old/Two.md')
  // The row that took its place gets the focus.
  await expect(row(page, 'Gaussian integral.md')).toBeFocused()
  expect(await saved(page)).toEqual({ 'Rest.md': 'rest' })
  await undo(page).click()
  await expect(page.locator('#filename')).toHaveText('Old/Two.md')
  await expect.poll(async () => Object.keys(await saved(page)).length).toBe(5)

  await ex(page, 'remove folder')
  await page.getByRole('button', { name: 'Delete 4 notes' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  await ex(page, 'recover')
  for (const name of ['One', 'Two', 'Deep/Three', 'Four'])
    await expect(
      page
        .locator('#body .item')
        .filter({ hasText: 'Old/' + name })
        .first(),
    ).toContainText('Deleted')
})

test('a change of capitals and a quick undo reach GitHub as one clean move', async ({ page }) => {
  const github = repository({ 'topology/Knots.md': 'knots', 'Index.md': '[k](topology/Knots.md)' })
  await github.install(page)
  await connect(page)
  await open(page, 'topology/Knots.md')
  await ex(page, 'rename folder')
  await field(page).fill('Topology')
  await expect(page.locator('dialog .error')).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Topology/Knots.md')
  await expect(page.locator('dialog')).toBeHidden()
  // Nothing was sent yet, so the old file only has to stay.
  await ex(page, 'undomove')
  await expect(page.locator('#filename')).toHaveText('topology/Knots.md')
  await expect(page.locator('#toast')).toHaveText('Everything is back in its place')
  await ex(page, 'rename folder')
  await field(page).fill('Topology')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Topology/Knots.md')
  await expect(page.locator('dialog')).toBeHidden()
  for (let i = 0; i < 3; i++) {
    const before = github.writes.length
    await page.keyboard.press('Control+s')
    await expect.poll(() => github.writes.length).toBeGreaterThan(before)
  }
  await expect(page.locator('#status')).toHaveText('Synced')
  expect([...github.tree.keys()].sort()).toEqual(['Index.md', 'Topology/Knots.md'])
  expect(github.text('Topology/Knots.md')).toBe('knots')
  expect(github.text('Index.md')).toBe('[k](Topology/Knots.md)')
  expect(github.writes.indexOf('PUT Topology/Knots.md')).toBeLessThan(
    github.writes.indexOf('DELETE topology/Knots.md'),
  )
})

test('another window keeps its note open when the folder moves', async ({ page, context }) => {
  await seed(page, linked)
  await open(page, 'Index.md')
  const other = await context.newPage()
  await other.goto('./')
  await open(other, 'Algebra/Groups/Lagrange.md')
  await other.keyboard.type('A more')
  await other.keyboard.press('Escape')
  await expect(other.locator('#status')).toHaveText('Saved locally')
  await other.keyboard.press('Control+b')
  await page.keyboard.press('Control+b')
  await folder(page, 'Algebra').focus()
  await page.keyboard.press('F2')
  await field(page).fill('Math')
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('.cm-content')).toContainText('[Sylow](Math/Groups/Sylow.md)')
  await expect(other.locator('#filename')).toHaveText('Math/Groups/Lagrange.md')
  await expect(folder(other, 'Math/Groups')).toBeVisible()
  await expect(folder(other, 'Algebra')).toHaveCount(0)
  await other.locator('.cm-content').focus()
  await other.keyboard.type('u')
  await expect(other.locator('.cm-content')).not.toContainText('more')
  await expect(other.locator('#status')).toHaveText('Saved locally')
  await expect
    .poll(async () => (await saved(page))['Math/Groups/Lagrange.md'])
    .toBe(linked['Algebra/Groups/Lagrange.md'])
})

test('both versions of a conflict move along with the folder', async ({ page }) => {
  await seed(page, { 'A/Lemma.md': 'one' })
  await page.evaluate(async () => {
    const request = indexedDB.open('folio:' + location.pathname)
    const db = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction('notes', 'readwrite')
    const copy = { path: 'A/Lemma (local conflict).md', text: 'two', cursor: 0, dirty: true }
    tx.objectStore('notes').put({ ...copy, conflict: true })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await page.reload()
  await open(page, 'A/Lemma.md')
  await expect(page.locator('#status')).toHaveText('Conflict')
  await ex(page, 'rename folder')
  await field(page).fill('B')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('B/Lemma.md')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#status')).toHaveText('Conflict')
  await page.locator('#status').click()
  await expect(page.locator('#conflict')).toContainText('B/Lemma.md was edited in two places')
  await page.getByRole('button', { name: 'Use this device’s version' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect.poll(() => saved(page)).toEqual({ 'B/Lemma.md': 'two' })
})

test('the mouse drags notes and folders into other folders', async ({ page }) => {
  await seed(page, { ...linked, 'Archive/Rings.md': 'old rings', 'Archive/Old.md': 'old' })
  await page.keyboard.press('Control+b')
  async function drag(from: string, to: string) {
    const [a, b] = await Promise.all(
      [from, to].map((name) => page.locator(`#files [title="${name}"]`).boundingBox()),
    )
    await page.mouse.move(a!.x + 40, a!.y + a!.height / 2)
    await page.mouse.down()
    await page.mouse.move(b!.x + 50, b!.y + b!.height / 2 + 3, { steps: 6 })
    await page.mouse.move(b!.x + 50, b!.y + b!.height / 2)
  }
  await drag('Index.md', 'Archive')
  await expect(page.locator('#dragged')).toHaveText('Index.md')
  await expect(page.locator('#files .target')).toHaveAttribute('data-path', 'Archive/')
  await page.mouse.up()
  await expect(page.locator('#dragged')).toHaveCount(0)
  await expect(row(page, 'Archive/Index.md')).toBeVisible()
  await expect(toast(page)).toContainText('Now called Archive/Index.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  // It was dropped, not opened.
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')

  // Everything in a folder stands for it, and the rest of the list for the top level.
  await drag('Algebra/Groups', 'Archive/Old.md')
  await page.mouse.up()
  await expect(folder(page, 'Archive/Groups')).toBeVisible()
  await expect(toast(page)).toContainText('2 notes now in Archive/Groups')
  await expect
    .poll(async () => (await saved(page))['Archive/Index.md'])
    .toBe('[Sylow](Groups/Sylow.md) and [rings](../Algebra/Rings.md)')
  await drag('Archive/Groups', 'Gaussian integral.md')
  await page.mouse.up()
  await expect(folder(page, 'Groups')).toBeVisible()

  // Escape cancels, and a click without a drag still works.
  await drag('Groups', 'Archive')
  await page.keyboard.press('Escape')
  await expect(page.locator('#dragged')).toHaveCount(0)
  await page.mouse.up()
  await expect(folder(page, 'Groups')).toBeVisible()
  await folder(page, 'Groups').click()
  await expect(row(page, 'Groups/Sylow.md')).toBeHidden()
  await folder(page, 'Groups').click()
  // A folder is no place for itself.
  await drag('Groups', 'Groups/Sylow.md')
  await expect(page.locator('#dragged')).toBeVisible()
  await expect(page.locator('#files .target')).toHaveCount(0)
  await page.mouse.up()

  // The button went up outside the window, so the next move ends the drag.
  await drag('Groups', 'Archive')
  await expect(page.locator('#dragged')).toBeVisible()
  await page.locator('#files').dispatchEvent('pointermove', { bubbles: true, buttons: 0 })
  await expect(page.locator('#dragged')).toHaveCount(0)
  await page.mouse.up()
  await expect(folder(page, 'Groups')).toBeVisible()

  // A name that is taken opens the question instead.
  await drag('Algebra/Rings.md', 'Archive')
  await page.mouse.up()
  await expect(field(page)).toHaveValue('Archive/Rings.md')
  await expect(page.locator('dialog .error')).toHaveText('Archive/Rings.md already exists.')
  await page.keyboard.press('Escape')
  await expect(row(page, 'Algebra/Rings.md')).toBeVisible()
})

test('links of a moved note stay right, even if other notes keep theirs', async ({ page }) => {
  await seed(page, linked)
  await open(page, 'Algebra/Rings.md')
  await ex(page, 'rename')
  await field(page).fill('Rings')
  await page.locator('#relink input').uncheck()
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Rings.md')
  await expect(page.locator('dialog')).toBeHidden()
  const { 'Algebra/Rings.md': text, ...others } = linked
  expect(await saved(page)).toEqual({
    ...others,
    'Rings.md': text.replace('Groups/', 'Algebra/Groups/'),
  })
  await undo(page).click()
  await expect(page.locator('#filename')).toHaveText('Algebra/Rings.md')
  await expect.poll(() => saved(page)).toEqual(linked)
})

test('rows open the same menu by mouse, touch and keyboard', async ({ page }) => {
  await seed(page, linked)
  await page.keyboard.press('Control+b')
  const menu = page.locator('#menu')
  const more = page.locator('#row-menu')
  await expect(more).toBeHidden()
  await folder(page, 'Algebra/Groups').hover()
  await more.click()
  await expect(menu.getByRole('button')).toHaveText([
    /^New note here/,
    /^Rename or move/,
    /^Export folder/,
    /^Delete folder/,
  ])
  // The row stays marked, so that the menu shows what it is about.
  await expect(folder(page, 'Algebra/Groups')).toHaveClass('marked')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
  await row(page, 'Algebra/Rings.md').click({ button: 'right' })
  await expect(menu.getByRole('button', { name: 'Export Markdown' })).toBeVisible()
  await page.keyboard.press('Escape')
  await row(page, 'Index.md').focus()
  await page.keyboard.press('m')
  await expect(menu.getByRole('button', { name: 'New note here' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(row(page, 'Index.md')).toBeFocused()

  // A long press marks the row. The menu opens when the finger goes up.
  const finger = { pointerType: 'touch', bubbles: true, isPrimary: true, clientX: 60, clientY: 120 }
  await row(page, 'Algebra/Rings.md').dispatchEvent('pointerdown', finger)
  await expect(row(page, 'Algebra/Rings.md')).toHaveClass(/marked/)
  await expect(menu).toBeHidden()
  await row(page, 'Algebra/Rings.md').dispatchEvent('pointerup', finger)
  await expect(menu).toBeVisible()
  await menu.getByRole('button', { name: 'Delete note' }).click()
  await expect(page.locator('dialog')).toContainText('Remove Algebra/Rings.md from this device?')
  await page.keyboard.press('Escape')
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
})

test('a note that is not open can be renamed and leaves the open one alone', async ({ page }) => {
  await seed(page, linked)
  await page.keyboard.press('Control+b')
  await open(page, 'Index.md')
  await page.keyboard.type('A.')
  await page.keyboard.press('Escape')
  await row(page, 'Algebra/Rings.md').focus()
  await page.keyboard.press('F2')
  await field(page).fill('Index.md')
  await expect(page.locator('dialog .error')).toHaveText('Index.md already exists.')
  await field(page).fill('Algebra/Fields.md')
  await page.keyboard.press('Enter')
  await expect(row(page, 'Algebra/Fields.md')).toBeFocused()
  await expect(page.locator('#filename')).toHaveText('Index.md')
  await expect(page.locator('.cm-content')).toContainText('[rings](Algebra/Fields.md).')
  await page.reload()
  await expect(page.locator('.cm-content')).toContainText('[rings](Algebra/Fields.md).')
})

test('new notes start in a folder, and a folder downloads as a ZIP', async ({ page }) => {
  await seed(page, linked)
  await page.keyboard.press('Control+b')
  await folder(page, 'Algebra/Groups').focus()
  await page.keyboard.press('n')
  await expect(page.getByRole('combobox')).toHaveValue('Algebra/Groups/')
  await page.keyboard.type('Cayley')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Algebra/Groups/Cayley.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('new note here')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('combobox')).toHaveValue('Algebra/Groups/')
  await page.keyboard.press('Escape')
  const [file] = await Promise.all([page.waitForEvent('download'), ex(page, 'export folder')])
  expect(file.suggestedFilename()).toBe('Groups.zip')
  const { readFile } = await import('node:fs/promises')
  const { unzipSync } = await import('fflate')
  expect(Object.keys(unzipSync(await readFile((await file.path())!))).sort()).toEqual([
    'Algebra/Groups/Cayley.md',
    'Algebra/Groups/Lagrange.md',
    'Algebra/Groups/Sylow.md',
  ])
  await open(page, 'Index.md')
  await ex(page, 'remove folder')
  await expect(toast(page)).toHaveText('This note is not in a folder')
})

test('a closed folder stays closed under its new name', async ({ page }) => {
  await seed(page, linked)
  await page.keyboard.press('Control+b')
  await folder(page, 'Algebra/Groups').click()
  await expect(row(page, 'Algebra/Groups/Sylow.md')).toBeHidden()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('F2')
  await field(page).fill('Math')
  await page.keyboard.press('Enter')
  await expect(visibleRows(page)).toHaveText([
    'Math',
    'Groups',
    'Rings.md',
    'Gaussian integral.md',
    'Index.md',
  ])
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(folder(page, 'Math/Groups')).toBeVisible()
  await expect(row(page, 'Math/Groups/Sylow.md')).toBeHidden()
})
