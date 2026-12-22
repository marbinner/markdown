import { devices, expect, test, type Page } from '@playwright/test'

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
  await expect(count).toHaveText('Not valid')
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

test('the current match can be read in both themes', async ({ page }) => {
  await note(page, '> A quote about the limit\n\nEnd')
  await open(page)
  await page.keyboard.type('limit')
  await page.keyboard.press('Enter')
  const match = page.locator('.cm-searchMatch-selected')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    const contrast = await match.evaluate((el) => {
      const inner = el.querySelector('span') ?? el
      const light = (color: string) => {
        const [r, g, b] = color.match(/[\d.]+/g)!.map((n) => {
          const part = Number(n) / 255
          return part <= 0.04 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
      }
      const { color } = getComputedStyle(inner)
      const { backgroundColor } = getComputedStyle(el)
      return {
        opaque: /^rgb\(/.test(backgroundColor),
        ratio: light(backgroundColor) / light(color),
      }
    })
    expect(contrast.opaque).toBe(true)
    expect(contrast.ratio).toBeGreaterThan(4.5)
  }
})

test('a selection of all matches is ready to type over', async ({ page }) => {
  await note(page, 'one two one')
  await page.locator('#mode').click()
  await page.keyboard.press('ControlOrMeta+f')
  const panel = page.getByRole('form', { name: 'Find and replace' })
  await expect(panel.getByRole('textbox', { name: 'Find' })).toBeFocused()
  await page.keyboard.type('one')
  await expect(panel.getByRole('status')).toHaveText('2 matches')
  await panel.getByRole('button', { name: 'Select all' }).click()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('ten')
  await expect(page.locator('.cm-activeLine').first()).toHaveText('ten two ten')
})

test('the line to go to has a field like the others', async ({ page }) => {
  await note(page, 'one\ntwo\nthree')
  await page.keyboard.press('ControlOrMeta+Alt+g')
  const field = page.getByRole('textbox', { name: 'Go to line' })
  await expect(field).toBeFocused()
  const go = page.getByRole('button', { name: 'Go', exact: true })
  await expect(go).toHaveCSS('background-image', 'none')
  const [a, b] = [await field.boundingBox(), await go.boundingBox()]
  // Both are as high as the controls of the other panel, in one row.
  expect(a!.height).toBeGreaterThan(28)
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(2)
  expect(Math.abs(a!.height - b!.height)).toBeLessThan(2)
  await field.fill('2')
  await page.keyboard.press('Enter')
  await expect(page.locator('#position')).toHaveText('Ln 2, Col 1')
  await expect(page.locator('.cm-content')).toBeFocused()
})

test.describe('on a small phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone SE']
  test.use(phone)

  test('the words fit beside the number of matches', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('.live-block').first()).toBeVisible()
    await page.locator('#commands').tap()
    await page.getByRole('combobox').fill('find and replace')
    await page.keyboard.press('Enter')
    const field = page.getByRole('textbox', { name: 'Find' })
    await expect(field).toBeFocused()
    await page.keyboard.type('limit')
    await expect(page.getByRole('form').getByRole('status')).toHaveText('No matches')
    const hidden = () => field.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(await hidden()).toBe(0)
    await page.getByRole('checkbox', { name: 'Regular expression' }).tap()
    await field.fill('limi(')
    await expect(page.getByRole('form').getByRole('status')).toHaveText('Not valid')
    expect(await hidden()).toBe(0)
  })
})
