import { expect, test, type Page } from '@playwright/test'
import { open, text } from './typing'

const field = (page: Page) => page.getByRole('combobox')
const options = (page: Page) => page.getByRole('option')
const status = (page: Page) => page.locator('dialog').getByRole('status')
const match = (page: Page) => page.locator('#excerpt .match')

async function upload(page: Page, notes: Record<string, string>) {
  const files = Object.entries(notes).map(([name, body]) => ({
    name,
    mimeType: 'text/markdown',
    buffer: Buffer.from(body),
  }))
  await page.locator('#upload').setInputFiles(files)
  await expect(page.locator('#filename')).toHaveText(files.at(-1)!.name)
  await page.locator('.cm-content').focus()
}
const filler = 'Text\n\n'.repeat(60)

test('the palette inserts the kind of theorem that it names', async ({ page }) => {
  await open(page)
  for (const kind of ['definition', 'lemma', 'proof', 'theorem']) {
    await upload(page, { [`My ${kind}.md`]: '' })
    await page.keyboard.press('Control+p')
    await field(page).fill('insert ' + kind)
    await expect(options(page).first()).toContainText('Insert a ' + kind)
    await page.keyboard.press('Enter')
    await expect.poll(() => text(page)).toContain(`> [!${kind}]`)
    await page.keyboard.press('Escape')
  }
})

test('a formula with bars in a table is drawn whole, and a click on it edits it', async ({ page }) => {
  await open(page)
  const table = '| a | b |\n| - | - |\n| $|x|$ | $\\|f\\|$ |'
  await upload(page, { 'Table.md': 'Text\n\n' + table })
  const cells = page.locator('.live-block td')
  await expect(cells).toHaveCount(2)
  await expect(cells.nth(0).locator('.katex')).toHaveCount(1)
  await expect(cells.nth(1).locator('.katex')).toHaveCount(1)
  await expect(cells.nth(1).locator('.katex-html')).toContainText('∥')
  await expect(page.locator('.live-block')).not.toContainText('$')
  await cells.nth(1).click()
  await expect(page.locator('.cm-activeLine')).toHaveText('| $|x|$ | $\\|f\\|$ |')
  expect(await text(page)).toBe('Text\n\n' + table)
})
