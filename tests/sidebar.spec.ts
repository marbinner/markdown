import { test, expect, type Page } from '@playwright/test'

async function seed(page: Page, paths: string[]) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.evaluate(async (paths) => {
    const request = indexedDB.open('folio:' + location.pathname)
    const db = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction('notes', 'readwrite')
    for (const path of paths) tx.objectStore('notes').put({ path, text: 'Text', cursor: 0 })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  }, paths)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+b')
  await expect(page.locator('#files')).toBeVisible()
}
async function open(page: Page, path: string) {
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill(path)
  await expect(page.getByRole('option', { selected: true })).toContainText(path.split('/').at(-1)!)
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText(path)
}
const folder = (page: Page, path: string) => page.locator(`#files [data-path="${path}/"]`)
const summary = (page: Page, path: string) => folder(page, path).locator('> summary')
const row = (page: Page, path: string) => page.locator(`#files button[title="${path}"]`)
// Rows that are not inside a closed folder.
const visibleRows = (page: Page) =>
  page.locator('#files :is(summary, button):not(details:not([open]) > div *)')

test('folders come first and names sort as people expect', async ({ page }) => {
  await seed(page, ['Week 10.md', 'Week.md', 'Week 2.md', 'Zeta/B.md', 'Zeta/A/C.md', 'Algebra.md'])
  await expect(visibleRows(page)).toHaveText([
    'Zeta',
    'A',
    'C.md',
    'B.md',
    'Algebra.md',
    'Gaussian integral.md',
    'Week.md',
    'Week 2.md',
    'Week 10.md',
  ])
})

test('arrow keys skip closed folders and open and close them', async ({ page }) => {
  await seed(page, ['Algebra/Groups/One.md', 'Algebra/Rings.md', 'Topology/Two.md'])
  await summary(page, 'Algebra').click()
  await expect(row(page, 'Algebra/Rings.md')).toBeHidden()
  // An open folder has its own icon.
  const icon = summary(page, 'Algebra').locator('svg:visible')
  const closed = await icon.innerHTML()
  await page.keyboard.press('ArrowDown')
  await expect(summary(page, 'Topology')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(summary(page, 'Algebra')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(row(page, 'Algebra/Rings.md')).toBeVisible()
  await expect(summary(page, 'Algebra')).toBeFocused()
  expect(await icon.innerHTML()).not.toBe(closed)
  await page.keyboard.press('ArrowRight')
  await expect(summary(page, 'Algebra/Groups')).toBeFocused()
  // Vim's keys do the same while Vim is on.
  await page.keyboard.press('j')
  await expect(row(page, 'Algebra/Groups/One.md')).toBeFocused()
  await page.keyboard.press('h')
  await expect(summary(page, 'Algebra/Groups')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(row(page, 'Algebra/Groups/One.md')).toBeHidden()
  await page.keyboard.press('ArrowLeft')
  await expect(summary(page, 'Algebra')).toBeFocused()
  await page.keyboard.press('End')
  await expect(row(page, 'Gaussian integral.md')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('folders keep their state after a reload and open for the current note', async ({ page }) => {
  await seed(page, ['Algebra/Groups/One.md', 'Topology/Two.md', 'Topology/Three.md'])
  await summary(page, 'Algebra').click()
  await summary(page, 'Topology').click()
  await expect(folder(page, 'Topology')).not.toHaveAttribute('open')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(visibleRows(page)).toHaveText(['Algebra', 'Topology', 'Gaussian integral.md'])
  await open(page, 'Topology/Two.md')
  await expect(row(page, 'Topology/Two.md')).toBeVisible()
  await expect(row(page, 'Topology/Two.md')).toHaveClass('current')
  await expect(folder(page, 'Algebra')).not.toHaveAttribute('open')
  // Closing the folder of the current note is respected too.
  await summary(page, 'Topology').click()
  await expect(row(page, 'Topology/Two.md')).toBeHidden()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(visibleRows(page)).toHaveText(['Algebra', 'Topology', 'Gaussian integral.md'])
})

test('the keyboard keeps its place when another window adds a note', async ({ page, context }) => {
  await seed(page, ['Algebra/Rings.md', 'Topology/Two.md'])
  await row(page, 'Topology/Two.md').focus()
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.locator('.cm-content')).toBeFocused()
  await other.keyboard.press('Control+o')
  await other.getByRole('combobox').fill('Algebra/New')
  await other.keyboard.press('Control+Enter')
  await expect(row(page, 'Algebra/New.md')).toBeVisible()
  await expect(row(page, 'Topology/Two.md')).toBeFocused()
})

test('a large notebook starts closed and scrolls to the current note', async ({ page }) => {
  const paths = ['Algebra', 'Topology'].flatMap((name) =>
    Array.from({ length: 60 }, (_, i) => `${name}/Note ${i}.md`),
  )
  await seed(page, paths)
  await expect(visibleRows(page)).toHaveText(['Algebra', 'Topology', 'Gaussian integral.md'])
  await open(page, 'Topology/Note 55.md')
  await expect(row(page, 'Topology/Note 55.md')).toBeInViewport({ ratio: 1 })
  await expect(row(page, 'Algebra/Note 1.md')).toBeHidden()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(row(page, 'Topology/Note 55.md')).toBeInViewport({ ratio: 1 })
})

test('a growing notebook keeps only the folders open that were opened by hand', async ({ page }) => {
  await seed(page, ['Algebra/One.md', 'Topology/Two.md'])
  // Close and open one folder, so that it counts as opened by hand.
  await summary(page, 'Algebra').click()
  await summary(page, 'Algebra').click()
  await expect(visibleRows(page)).toHaveCount(5)
  await page.locator('#upload').setInputFiles(
    Array.from({ length: 60 }, (_, i) => ({
      name: `Note ${i}.md`,
      mimeType: 'text/markdown',
      buffer: Buffer.from('Text'),
    })),
  )
  await expect(row(page, 'Note 59.md')).toBeVisible()
  await expect(row(page, 'Algebra/One.md')).toBeVisible()
  await expect(row(page, 'Topology/Two.md')).toBeHidden()
  // Playwright's Firefox stops for a minute after a page that closes while it saves.
  await expect(page.locator('#toast')).toHaveText('Imported 60 notes')
})

test('long names are shown in full', async ({ page }) => {
  const names = ['proof', 'examples'].map((end) => `The spectral theorem for normal operators, ${end}`)
  await seed(
    page,
    names.map((name) => `Analysis/Functional/${name}.md`),
  )
  for (const name of names) {
    const label = row(page, `Analysis/Functional/${name}.md`).locator('span')
    await expect(label).toBeVisible()
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})
