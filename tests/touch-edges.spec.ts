import { devices, expect, test } from '@playwright/test'

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
test.use(phone)

test('what floats over the text keeps away from the edges of a phone', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.live-block').first()).toBeVisible()
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  test.skip(!touch, 'This browser does not imitate a touch screen')
  // The address goes on over several lines, and so up to the right edge.
  const url = 'https://example.org/' + 'abcdefgh'.repeat(12)
  const file = { name: 'Links.md', mimeType: 'text/markdown', buffer: Buffer.from(url + '\n\nLast') }
  await page.locator('#upload').setInputFiles(file)
  await expect(page.locator('#filename')).toHaveText('Links.md')
  await page.evaluate((length) => {
    const { view } = (document.querySelector('.cm-content') as any).cmTile
    view.focus()
    view.dispatch({ selection: { anchor: 1 } })
    const left = (at: number) => view.coordsAtPos(at).left
    const places = Array.from({ length }, (_, at) => at)
    view.dispatch({ selection: { anchor: places.reduce((a, b) => (left(b) > left(a) ? b : a)) } })
  }, url.length)
  const button = page.getByRole('button', { name: 'Open ' + url })
  await expect(button).toBeVisible()
  const { x, width } = (await button.boundingBox())!
  const room = await page.evaluate(() => document.documentElement.clientWidth)
  expect(x).toBeGreaterThanOrEqual(7.5)
  expect(x + width).toBeLessThanOrEqual(room - 7.5)
})
