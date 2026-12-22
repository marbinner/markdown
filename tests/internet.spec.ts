import { test, expect } from '@playwright/test'

test('no test can reach the internet by accident', async ({ page }) => {
  await page.goto('./')
  const answer = await page.evaluate(() =>
    fetch('https://api.github.com/zen').then(
      () => 'reached',
      () => 'stopped',
    ),
  )
  expect(answer).toBe('stopped')
})
