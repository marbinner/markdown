import { devices, expect, test, type Page } from '@playwright/test'

const field = (page: Page) => page.getByRole('combobox')
const message = (page: Page) => page.locator('#results p')

async function start(page: Page) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
}

test('every picker says what to type', async ({ page }) => {
  await start(page)
  for (const [keys, hint] of [
    ['Control+o', 'Find a note, or type a new name…'],
    ['Control+Shift+f', 'Search the text of all notes…'],
    ['Control+p', 'Search commands and keys…'],
  ]) {
    await page.keyboard.press(keys)
    await expect(field(page)).toHaveAttribute('placeholder', hint)
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog')).toBeHidden()
  }
  await page.keyboard.type(' n')
  await expect(field(page)).toHaveAttribute('placeholder', 'Name or path, such as Research/Limits')
})

test('a search without results explains itself and hides the preview', async ({ page }) => {
  await start(page)
  await page.keyboard.press('Control+Shift+f')
  await expect(message(page)).toHaveText(
    'Type a few words in any order to find every note that has them all.',
  )
  await expect(page.locator('#excerpt')).toBeHidden()
  await field(page).fill('calculus')
  await expect(page.getByRole('option')).toHaveCount(1)
  await expect(page.locator('#excerpt')).toBeVisible()
  await field(page).fill('zebra')
  await expect(message(page)).toHaveText('No note contains “zebra”.')
  await field(page).fill('calculus zebra')
  await expect(message(page)).toHaveText('No note has all of these words. Try fewer or shorter ones.')
  await expect(page.locator('#excerpt')).toBeHidden()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+p')
  await field(page).fill('zebra')
  await expect(message(page)).toHaveText('No matches. Try “bigger text” or “Ctrl O”.')
})

test('older texts to recover have a name and a line about it', async ({ page }) => {
  await start(page)
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await expect(page.locator('#body')).toHaveText('Nothing to recover yet.')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Limits')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Limits.md')
  await page.keyboard.type('iA limit')
  await page.keyboard.press('Escape')
  await page.keyboard.type(' d')
  await expect(page.locator('dialog p').nth(1)).toContainText('get the text back')
  await page.getByRole('button', { name: 'Delete note', exact: true }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  const row = page.locator('dialog .item', { hasText: 'Limits.md' })
  await expect(row).toBeVisible()
  await expect(row.locator('small')).toHaveText(/\d.* · Deleted$/)
  const [name, about] = [row, row.locator('small')].map((el) => el.boundingBox())
  // The line about it is below its name.
  expect((await about)!.y).toBeGreaterThan((await name)!.y + 15)
})

test.describe('on a phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  test('the command search leaves keys out', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('.live-block').first()).toBeVisible()
    await page.locator('#commands').tap()
    await expect(field(page)).toHaveAttribute('placeholder', 'Search commands…')
    await field(page).fill('zebra')
    await expect(message(page)).toHaveText('No matches. Try “bigger text”.')
  })

  test('a long folder wraps in front of the name', async ({ page }) => {
    const run = async (command: string) => {
      await page.locator('#commands').tap()
      await field(page).fill(command)
      await page.keyboard.press('Enter')
    }
    await page.goto('./')
    await expect(page.locator('.live-block').first()).toBeVisible()
    await run('new note')
    await field(page).fill(
      'Research/Convergence of measures/A long name about weak convergence on Polish spaces',
    )
    await page.keyboard.press('Enter')
    await expect(page.locator('#filename')).toContainText('A long name')
    await run('find or create')
    const row = page.getByRole('option', { name: /A long name/ })
    await expect(row).toBeVisible()
    // Three lines at most, and not one letter on each.
    expect((await row.boundingBox())!.height).toBeLessThan(90)
  })
})
