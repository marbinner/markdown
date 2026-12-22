import { expect, test, type Page } from '@playwright/test'

async function note(page: Page, text: string) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill('Words')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#filename')).toHaveText('Words.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
}
async function open(page: Page) {
  await page.keyboard.type('gg:search')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Find' })).toBeFocused()
}

test('find and replace counts matches and works from the keyboard', async ({ page }) => {
  await note(page, 'Limit one\nlimit two\nunlimited\n\nEnd')
  await open(page)
  const panel = page.getByRole('form', { name: 'Find and replace' })
  const count = panel.getByRole('status')
  await page.keyboard.type('limit')
  await expect(count).toHaveText('3 matches')
  await page.keyboard.press('Enter')
  await expect(count).toHaveText('1 of 3')
  await page.keyboard.press('Shift+Enter')
  await expect(count).toHaveText('3 of 3')
  await panel.getByRole('checkbox', { name: 'Match case' }).check()
  await expect(count).toHaveText(/2$|2 matches/)
  await panel.getByRole('checkbox', { name: 'Whole word' }).check()
  await expect(count).toHaveText('1 match')
  await panel.getByRole('textbox', { name: 'Find' }).fill('limits')
  await expect(count).toHaveText('No matches')
  await panel.getByRole('checkbox', { name: 'Regular expression' }).check()
  await panel.getByRole('textbox', { name: 'Find' }).fill('(')
  await expect(count).toHaveText('Not a valid expression')
  await panel.getByRole('textbox', { name: 'Find' }).fill('l.mit')
  await expect(count).toHaveText('1 match')

  await page.keyboard.press('Enter')
  await panel.getByRole('textbox', { name: 'Replace with' }).fill('B')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toContainText('B two')
  await expect(count).toHaveText('No matches')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()

  // It opens with the last search.
  await page.keyboard.press('Escape')
  await open(page)
  await expect(panel.getByRole('textbox', { name: 'Find' })).toHaveValue('l.mit')
  await expect(panel.getByRole('checkbox', { name: 'Whole word' })).toBeChecked()
})

test('the panel fits a phone with buttons that are easy to hit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await note(page, 'one two one')
  await open(page)
  const panel = page.locator('.cm-search')
  const { width, scrollWidth } = await panel.evaluate((el) => ({
    width: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }))
  expect(scrollWidth).toBe(width)
  for (const control of await panel.locator('button:visible, input:visible').all()) {
    const box = (await control.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
  }
  // Closing it by touch works too.
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toHaveCount(0)
})
