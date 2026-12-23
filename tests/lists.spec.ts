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

test('the lists of notes and commands tell a screen reader that nothing was found', async ({ page }) => {
  await open(page)
  for (const [keys, message] of [
    ['Control+Shift+f', 'No note contains “zebra”.'],
    ['Control+p', 'No matches. Try “bigger text” or “Ctrl O”.'],
  ]) {
    await page.keyboard.press(keys)
    await field(page).fill('gaussian')
    // It is there before it has something to say, or its first words get lost.
    await expect(status(page)).toHaveCount(1)
    await field(page).fill('zebra')
    await expect(status(page)).toHaveText(message)
    await expect(page.getByRole('listbox')).toHaveText('')
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog')).toBeHidden()
  }
  // A new note needs no list, and its window has no empty space.
  await page.keyboard.type(' n')
  await expect(field(page)).toBeFocused()
  await expect(status(page)).toHaveCount(1)
  expect((await page.locator('.matches').boundingBox())!.height).toBe(0)
})

test('the preview of backlinks shows the place that links here', async ({ page }) => {
  await open(page)
  await upload(page, {
    'Heat.md': filler + 'See [Fourier](Fourier.md)\n\n' + filler,
    'Waves.md': filler + 'By \\eqref{eq:f}\n\n' + filler,
    'Fourier.md': '$$\nx \\label{eq:f}\n$$',
  })
  await page.keyboard.type(':backlinks\n')
  await expect(options(page)).toHaveCount(2)
  for (const [name, line] of [
    ['Heat.md', 'See [Fourier](Fourier.md)'],
    ['Waves.md', 'By \\eqref{eq:f}'],
  ]) {
    await options(page).filter({ hasText: name }).hover()
    await field(page).fill(name.replace('.md', ''))
    await expect(options(page)).toHaveCount(1)
    await expect(match(page)).toHaveText(line)
    await expect(match(page)).toBeInViewport({ ratio: 1 })
    // Forced colors draw this line, and no background.
    await expect(match(page)).toHaveCSS('outline-style', 'solid')
    await field(page).fill('')
    await expect(options(page)).toHaveCount(2)
  }
})

test('the preview of notes with the same label shows the label', async ({ page }) => {
  await open(page)
  const equation = '$$\nx \\label{eq:f}\n$$\n\n'
  await upload(page, {
    'One.md': filler + equation + filler,
    'Two.md': filler + equation + filler,
    'Three.md': 'By \\eqref{eq:f}',
  })
  await page.keyboard.type('$gf')
  await expect(options(page)).toHaveCount(2)
  await expect(match(page)).toHaveText('x \\label{eq:f}')
  await page.keyboard.press('Enter')
  await expect(page.locator('#position')).toContainText('Ln 122')
})

test('the list of review dates comes after the notes and does not count as a backlink', async ({
  page,
}) => {
  await open(page)
  await upload(page, {
    'Operators.md': '> [!definition] Adjoint\n> The operator with $(Ax, y) = (x, A^*y)$.',
    'Spectra.md': 'Uses [operators](Operators.md)',
  })
  await page.keyboard.press('Control+o')
  await field(page).fill('Operators')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Operators.md')
  await page.keyboard.type(':review note\n')
  await expect(page.locator('#toast')).toContainText('This note is in review, with 1 card')
  await page.keyboard.type(':review\n')
  await expect(page.locator('#review').getByRole('heading', { level: 3 })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.getByRole('group', { name: 'Answer' })).toBeFocused()
  await page.keyboard.press('3')
  await expect(page.locator('#review')).toContainText(/1 card/)
  await page.keyboard.press('Escape')
  await expect(page.locator('#review')).toHaveCount(0)

  // Recent notes come first, so open it.
  await page.keyboard.press('Control+o')
  await field(page).fill('Review.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Review.md')
  await expect.poll(() => text(page)).toContain('Adjoint')
  await page.keyboard.press('Control+o')
  await field(page).fill('Spectra')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Spectra.md')
  await page.keyboard.press('Control+Shift+f')
  await field(page).fill('adjoint')
  await expect(options(page).first()).toContainText('Operators.md · 1')
  await expect(options(page).last()).toContainText('Review.md')
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+o')
  await field(page).fill('Operators')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Operators.md')
  await page.keyboard.type(':backlinks\n')
  await expect(options(page)).toHaveText(['Spectra.md'])
})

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
