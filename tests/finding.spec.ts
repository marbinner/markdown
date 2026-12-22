import { test, expect, type Page } from '@playwright/test'

type Seed = { path: string; text: string }
const errors: string[] = []
const input = (page: Page) => page.locator('#picker input')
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
  page.on('pageerror', (error) => errors.push(error.message))
})
test.afterEach(() => expect(errors).toEqual([]))

test.describe('with a keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await seed(page, notes)
    await expect(page.locator('.cm-content')).toBeFocused()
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
    await page.locator('#delete').click()
    await expect(filename(page)).toHaveText('Rings.md')
    await page.reload()
    await expect(filename(page)).toHaveText('Rings.md')
  })
})
