import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
})
async function vim(page: Page, command: string) {
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}
async function switchPlugin(page: Page, name: string, on: boolean) {
  await vim(page, 'plugins')
  await page.getByRole('checkbox', { name }).setChecked(on)
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
}

test('plugins turn off and on in place, keep the undo history and survive a reload', async ({
  page,
}) => {
  await page.keyboard.type('iStill here ')
  await page.keyboard.press('Escape')
  await expect(page.locator('#words')).toHaveText(/words$/)
  await switchPlugin(page, 'Word count', false)
  await expect(page.locator('#words')).toHaveCount(0)
  await switchPlugin(page, 'Document outline', false)
  await expect(page.locator('#outline')).toHaveCount(0)
  await expect(page.locator('.live-block .katex-display').first()).toBeVisible()

  // Its commands leave the palette. Its keys say what is missing.
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('table of contents')
  await expect(page.locator('#results')).not.toContainText('Toggle document outline')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.press('Control+Shift+o')
  await expect(page.locator('#toast')).toContainText('Turn on “Document outline” with :plugins')
  await page.locator('#layout').click()
  await expect(page.locator('#menu')).not.toContainText('Document outline')
  await page.keyboard.press('Escape')

  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.live-block .katex-display').first()).toBeVisible()
  await expect(page.locator('#words')).toHaveCount(0)
  await expect(page.locator('#outline')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Still here')

  // Turned back on, the outline shows the current note without an edit.
  await page.keyboard.type('x')
  await switchPlugin(page, 'Document outline', true)
  await expect(page.locator('#outline .section-link').first()).toContainText('The identity')
  await page.keyboard.press('Control+Shift+o')
  await expect(page.locator('#outline')).toBeHidden()
  await page.keyboard.press('Control+Shift+o')
  await expect(page.locator('#outline')).toBeVisible()
  await page.keyboard.type('u')
  await expect(page.locator('.cm-content')).toContainText('Still here')
})

test('spelling is off until chosen and applies to every open note', async ({ page }) => {
  const content = page.locator('.cm-content')
  await expect(content).toHaveAttribute('spellcheck', 'false')
  await vim(page, 'e Other')
  await expect(page.locator('#filename')).toHaveText('Other.md')
  await switchPlugin(page, 'Spelling', true)
  await expect(content).toHaveAttribute('spellcheck', 'true')
  await vim(page, 'previous')
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await expect(content).toHaveAttribute('spellcheck', 'true')
  await switchPlugin(page, 'Spelling', false)
  await vim(page, 'previous')
  await expect(page.locator('#filename')).toHaveText('Other.md')
  await expect(content).toHaveAttribute('spellcheck', 'false')
})

test('config.json lists the plugins and saved leftovers of a removed one are forgotten', async ({
  page,
}) => {
  await vim(page, 'config')
  const config = page.locator('[name=config]')
  const saved = JSON.parse(await config.inputValue())
  expect(saved.plugins).toMatchObject({ outline: true, spellcheck: false })
  await config.fill(JSON.stringify({ ...saved, plugins: { ...saved.plugins, typo: true } }))
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.locator('.error')).toContainText('Unknown plugins field “typo”')
  await config.fill(JSON.stringify({ ...saved, plugins: { spellcheck: true }, theme: 'dark' }))
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.locator('.cm-content')).toHaveAttribute('spellcheck', 'true')
  await page.evaluate(() => {
    const key = 'folio:/markdown/config.json'
    const config = JSON.parse(localStorage.getItem(key)!)
    config.plugins.retired = true
    config.keys.retired = 'zz'
    localStorage.setItem(key, JSON.stringify(config))
  })
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.cm-content')).toHaveAttribute('spellcheck', 'true')
  expect(await page.evaluate(() => localStorage.getItem('folio:/markdown/config.json'))).not.toContain(
    'retired',
  )
})
