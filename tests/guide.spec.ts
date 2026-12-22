import { devices, expect, test, type Page } from '@playwright/test'

const topics = (page: Page) => page.locator('#guide nav button')
const table = (page: Page) => page.locator('#chapter table')

test('the guide lists its keys next to what they do', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.locator('#guide-button').click()
  await expect(topics(page).first()).toHaveText('Overview')
  await expect(table(page).first()).toContainText('Ctrl P')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
})

test.describe('on a phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  test('the guide starts without keys and puts them last', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('.live-block').first()).toBeVisible()
    await page.locator('#commands').tap()
    await page.getByRole('combobox').fill('editor guide')
    await page.keyboard.press('Enter')
    await expect(topics(page).first()).toHaveAttribute('aria-pressed', 'true')
    await expect(topics(page).last()).toHaveText('Shortcuts')
    await expect(page.locator('#chapter h2')).toHaveText('Overview')
    await expect(table(page).filter({ hasText: 'Ctrl' })).toHaveCount(0)
    await topics(page).last().tap()
    await expect(table(page)).toContainText('Ctrl P')
  })
})
