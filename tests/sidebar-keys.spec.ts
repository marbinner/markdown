import { expect, test, type Page } from '@playwright/test'
import { newNote, open, put, text } from './typing'

const content = (page: Page) => page.locator('.cm-content')
const row = (page: Page, path: string) => page.locator(`#files button[title="${path}"]`)
const folder = (page: Page, path: string) => page.locator(`#files summary[title="${path}"]`)

test('renaming a note leaves it in its folder unless someone changes the folder', async ({ page }) => {
  await open(page)
  await newNote(page, 'PDE/Heat equation')
  await page.keyboard.type(':rename\n')
  const field = page.locator('dialog [name=name]')
  await expect(field).toBeFocused()
  await page.keyboard.type('Heat flow')
  await expect(field).toHaveValue('PDE/Heat flow.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('PDE/Heat flow.md')
})
