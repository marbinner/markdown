import { expect, test, type Page } from '@playwright/test'

async function start(page: Page) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
}
const choose = async (page: Page) => {
  await page.locator('#layout').click()
  await page.locator('#menu').getByRole('button', { name: 'Open in its own window' }).click()
}

test('the layout menu installs the editor if the browser offers that', async ({ page }) => {
  await start(page)
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true })
    const prompt = async () => void (document.title = 'Asked')
    window.dispatchEvent(Object.assign(event, { prompt }))
  })
  await choose(page)
  await expect(page).toHaveTitle('Asked')
  await expect(page.locator('dialog')).toBeHidden()
})

test('otherwise it says how, or opens a plain window', async ({ page, browserName }) => {
  await start(page)
  const popup = browserName === 'firefox' ? page.waitForEvent('popup') : undefined
  await page.keyboard.type(':window')
  await page.keyboard.press('Enter')
  if (popup) return expect((await popup).locator('.cm-content')).toBeVisible()
  await expect(page.locator('dialog h2')).toHaveText('Open in its own window')
  await expect(page.locator('dialog')).toContainText(
    browserName === 'webkit' ? 'Add to Dock' : 'at the right end of the address bar',
  )
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('a window of its own needs no such command, and its bar has the color of the page', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const { matchMedia } = window
    window.matchMedia = (query) =>
      matchMedia.call(window, query.includes('display-mode') ? 'all' : query)
  })
  await page.emulateMedia({ colorScheme: 'dark' })
  await start(page)
  const bar = page.locator('meta[name=theme-color]').first()
  await expect(bar).toHaveAttribute('content', '#191e23')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(bar).toHaveAttribute('content', '#f9fafb')
  await page.locator('#layout').click()
  await expect(page.locator('#menu')).toContainText('Font')
  await expect(page.locator('#menu')).not.toContainText('own window')
  await page.keyboard.press('Escape')
  await page.locator('.cm-content').focus()
  await page.keyboard.type(':window')
  await page.keyboard.press('Enter')
  await expect(page.locator('#toast')).toContainText('has its own window already')
})
