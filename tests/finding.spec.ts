import { test, expect, devices, type Page } from '@playwright/test'
import { pageErrors } from './errors'

type Seed = { path: string; text: string }
const errors: string[] = []
const input = (page: Page) => page.locator('#picker input')
const options = (page: Page) => page.getByRole('option')
const selected = (page: Page) => page.getByRole('option', { selected: true })
const filename = (page: Page) => page.locator('#filename')

async function seed(page: Page, notes: Seed[]) {
  await page.goto('./')
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await page.evaluate(async (notes) => {
    const request = indexedDB.open('folio:' + location.pathname)
    const db = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction('notes', 'readwrite')
    for (const note of notes) tx.objectStore('notes').put({ ...note, cursor: 0 })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  }, notes)
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
}

const theorem = 'Analysis/Functional/Spectral theorem.md'
const proof = 'Analysis/Functional/Spectral theorem proof.md'
const notes = [
  { path: theorem, text: '# Spectral theorem\n\nLet it be compact.\n\nThe converse fails.' },
  { path: proof, text: 'Take a unitary map.\n\nIt acts on a Hilbert space.' },
  { path: 'Rings.md', text: 'Every ring.' },
]

test.beforeEach(({ page }) => {
  errors.length = 0
  pageErrors(page, errors)
})
test.afterEach(() => expect(errors).toEqual([]))

test.describe('with a keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await seed(page, notes)
    await expect(page.locator('.cm-content')).toBeFocused()
  })

  test('words in any order find a note, and all of them are highlighted', async ({ page }) => {
    await page.keyboard.press('Control+o')
    await input(page).fill('proof spectral')
    await expect(selected(page)).toContainText('Spectral theorem proof.md')
    await expect(selected(page).locator('mark')).toHaveText(['Spectral', 'proof'])
    // One word comes from the name and the other from the text.
    await input(page).fill('hilbert proof')
    await expect(selected(page).locator('mark')).toHaveText(['proof'])
    await expect(page.locator('#excerpt .match mark')).toHaveText(['Hilbert'])
    await page.keyboard.press('Enter')
    await expect(filename(page)).toHaveText(proof)
    await expect(page.locator('#position')).toHaveText('Ln 3, Col 14')

    await page.keyboard.press('Control+Shift+F')
    await input(page).fill('converse spectral')
    await expect(options(page)).toHaveCount(1)
    await expect(selected(page).locator('mark')).toHaveText(['Spectral', 'converse'])
    await expect(page.locator('#excerpt mark')).toHaveText(['Spectral', 'converse'])
    await page.keyboard.press('Enter')
    await expect(filename(page)).toHaveText(theorem)
    await expect(page.locator('#position')).toHaveText('Ln 5, Col 5')
  })

  test('Enter creates notes from names and paths, but not from a search', async ({ page }) => {
    await page.keyboard.press('Control+o')
    await input(page).fill('banach alaoglu')
    await expect(page.locator('#results')).toContainText('No matches')
    await expect(options(page)).toHaveText(['Create banach alaoglu.mdCtrl Enter'])
    await expect(selected(page)).toHaveCount(0)
    // The first Enter only selects the row.
    await page.keyboard.press('Enter')
    await expect(selected(page)).toContainText('Create banach alaoglu.md')
    await expect(page.locator('#excerpt pre')).toHaveText('New note')
    await expect(filename(page)).toHaveText('Gaussian integral.md')
    await page.keyboard.press('Enter')
    await expect(filename(page)).toHaveText('banach alaoglu.md')

    for (const [query, path] of [
      ['Weekly', 'Weekly.md'],
      ['Weekly plan.md', 'Weekly plan.md'],
      ['Analysis/New ideas', 'Analysis/New ideas.md'],
    ]) {
      await page.keyboard.press('Control+o')
      await input(page).fill(query)
      await expect(selected(page)).toContainText('Create ' + path)
      await page.keyboard.press('Enter')
      await expect(filename(page)).toHaveText(path)
    }
    await page.keyboard.press('Control+o')
    await input(page).fill('riesz representation')
    await page.keyboard.press('Control+Enter')
    await expect(filename(page)).toHaveText('riesz representation.md')
  })

  test('a new path wins over notes that only look like it', async ({ page }) => {
    await page.keyboard.press('Control+o')
    await input(page).fill('Analysis/Spec')
    await expect(selected(page)).toContainText('Spectral theorem.md')
    await input(page).fill('Analysis/Sptral')
    await expect(options(page)).toHaveCount(3)
    await expect(selected(page)).toContainText('Create Analysis/Sptral.md')
    await input(page).fill('sptral')
    await expect(selected(page)).toContainText('Spectral theorem.md')
  })

  test('a large notebook gives the same results from its worker, recent notes first', async ({
    page,
  }) => {
    const weeks = Array.from({ length: 100 }, (_, i) => ({
      path: `Weeks/Limits ${i}.md`,
      text: 'Compact sets.',
    }))
    await seed(page, [...notes, ...weeks])
    await expect(page.locator('.cm-content')).toBeFocused()
    for (const n of [73, 41]) {
      await page.keyboard.press('Control+o')
      await input(page).fill(`${n} limits`)
      await expect(selected(page)).toContainText(`Limits ${n}.md`)
      await page.keyboard.press('Enter')
      await expect(filename(page)).toHaveText(`Weeks/Limits ${n}.md`)
    }
    await page.keyboard.press('Control+o')
    await input(page).fill('limits weeks')
    await expect(options(page).first()).toContainText('Limits 73.md')
    await expect(options(page).nth(1)).toContainText('Limits 0.md')
    // Enter waits for the results, and still does not create a note.
    await input(page).fill('banach alaoglu')
    await page.keyboard.press('Enter')
    await expect(selected(page)).toContainText('Create banach alaoglu.md')
    await expect(filename(page)).toHaveText('Weeks/Limits 41.md')
  })

  test('a save in another window leaves the selected row alone', async ({ page, context }) => {
    await page.keyboard.press('Control+o')
    await input(page).fill('spectral')
    await page.keyboard.press('ArrowDown')
    await expect(selected(page)).toContainText('Spectral theorem proof.md')
    const other = await context.newPage()
    await other.goto('./')
    await expect(other.locator('.cm-content')).toBeFocused()
    await other.keyboard.press('Control+o')
    await input(other).fill('Spectral radius')
    await other.keyboard.press('Control+Enter')
    await expect(options(page)).toHaveCount(4)
    await expect(selected(page)).toContainText('Spectral theorem proof.md')
    await page.keyboard.press('Enter')
    await expect(filename(page)).toHaveText(proof)
  })

  test('deleting the open note goes back to the one before', async ({ page }) => {
    for (const name of ['Rings', 'theorem proof']) {
      await page.keyboard.press('Control+o')
      await input(page).fill(name)
      await page.keyboard.press('Enter')
    }
    await expect(filename(page)).toHaveText(proof)
    await page.keyboard.press('Escape')
    await page.keyboard.type(' d')
    await page.locator('dialog .danger').click()
    await expect(filename(page)).toHaveText('Rings.md')
    await page.reload()
    await expect(filename(page)).toHaveText('Rings.md')
  })

  test('without Vim the command list shows its own keys, and undo and redo run', async ({ page }) => {
    await page.locator('#mode').click()
    await expect(page.locator('#mode')).toHaveText('TEXT')
    await page.keyboard.type('Draft ')
    const line = page.locator('.cm-activeLine')
    await expect(line).toHaveText('Draft # The Gaussian integral')
    await page.keyboard.press('Control+p')
    await expect(page.locator('#results')).not.toContainText('Space')
    await input(page).fill('undo')
    await expect(selected(page)).toHaveText('UndoCtrl Z')
    await page.keyboard.press('Enter')
    await expect(line).toHaveText('# The Gaussian integral')
    await expect(page.locator('.cm-content')).toBeFocused()
    await page.keyboard.press('Control+p')
    await input(page).fill('redo')
    await page.keyboard.press('Enter')
    await expect(line).toHaveText('Draft # The Gaussian integral')
    await page.keyboard.press('Control+z')
    await expect(line).toHaveText('# The Gaussian integral')
    await page.keyboard.press('Control+Shift+z')
    await expect(line).toHaveText('Draft # The Gaussian integral')
    await page.locator('#layout').click()
    await expect(page.locator('#menu')).toContainText('Markdown source')
    await expect(page.locator('#menu')).not.toContainText(':source')
  })
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  test('the picker stays above an on-screen keyboard and shows why a note matches', async ({ page }) => {
    await seed(page, notes)
    await page.locator('#file').tap()
    await page.getByRole('button', { name: 'Find or create a note' }).last().tap()
    await input(page).fill('converse')
    await expect(selected(page).locator('small')).toHaveText('The converse fails.')
    await input(page).fill('banach alaoglu')
    await expect(options(page)).toHaveText(['Create banach alaoglu.md'])
    await options(page).tap()
    await expect(filename(page)).toHaveText('banach alaoglu.md')

    await page.locator('#commands').tap()
    const box = (await page.locator('dialog').boundingBox())!
    expect(box.y).toBeLessThan(20)
    await expect(page.locator('#results kbd')).toHaveCount(0)
    // Playwright has no on-screen keyboard. Report the height it would leave.
    await page.evaluate(() => {
      Object.defineProperty(visualViewport!, 'height', { value: 360 })
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    await expect
      .poll(async () => {
        const { y, height } = (await page.locator('dialog').boundingBox())!
        return y + height
      })
      .toBeLessThanOrEqual(360)
    expect((await page.locator('#results').boundingBox())!.height).toBeGreaterThan(200)
  })
})
