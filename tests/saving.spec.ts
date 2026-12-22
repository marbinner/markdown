import { expect, test } from '@playwright/test'

test('typing right after a cursor move never leaves the label at Saved locally', async ({ page }) => {
  await page.clock.install()
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('#status')).toHaveText('Saved locally')
  // Hold the save timer, which the cursor move starts.
  await page.clock.pauseAt(Date.now() + 60_000)
  await page.keyboard.type('A more')
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral more')
  await expect(page.locator('#status')).toHaveText('Saving…', { timeout: 1000 })
  await page.clock.resume()
  await expect(page.locator('#status')).toHaveText('Saved locally')
})
