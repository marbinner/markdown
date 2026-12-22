import { expect, test } from '@playwright/test'

test('a click beside a dialog closes it, but a selection that ends there does not', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+,')
  const dialog = page.locator('dialog[open]')
  const box = (await dialog.locator('textarea').boundingBox())!
  await page.mouse.move(box.x + 60, box.y + 40)
  await page.mouse.down()
  await page.mouse.move(5, 5, { steps: 4 })
  await page.mouse.up()
  await expect(dialog).toBeVisible()
  // Keys press buttons, too, at no particular place.
  await dialog.getByRole('button', { name: 'Defaults' }).press('Enter')
  await expect(dialog).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('the file menu is as wide as its longest entry', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.locator('#file').click()
  expect((await page.locator('#menu').boundingBox())!.width).toBeLessThan(320)
})
