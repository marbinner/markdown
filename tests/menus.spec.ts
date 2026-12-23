import { devices, expect, test, type Page } from '@playwright/test'

async function start(page: Page) {
  await page.goto('./')
  await expect(page.locator('.live-block').first()).toBeVisible()
}
const menu = (page: Page) => page.locator('#menu')

test('the bar and the sidebar name what they show', async ({ page }) => {
  await start(page)
  await expect(page.getByRole('button', { name: 'Note actions · Gaussian integral.md' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()
  await expect(page.locator('#status')).toHaveAttribute(
    'title',
    'Your notes are only in this browser. Click to back them up.',
  )
  await page.keyboard.press('Control+b')
  await expect(page.locator('#files [aria-current=page]')).toHaveText(/Gaussian integral/)
})

test('a menu follows the arrow keys, Home and End', async ({ page }) => {
  await start(page)
  await page.locator('#file').click()
  const focused = menu(page).locator('button:focus')
  await page.keyboard.press('End')
  await expect(focused).toContainText('Delete note')
  await page.keyboard.press('ArrowDown')
  await expect(focused).toContainText('New note')
  await page.keyboard.press('ArrowUp')
  await expect(focused).toContainText('Delete note')
  await page.keyboard.press('Home')
  await expect(focused).toContainText('New note')
})

test('menus show keys that work, with Vim and without it', async ({ page }) => {
  await start(page)
  const search = menu(page).getByRole('button', { name: /^Search in all notes/ })
  await page.locator('#file').click()
  await expect(search.locator('small')).toHaveText('Space fg')
  await page.keyboard.press('Escape')
  await page.locator('#mode').click()
  await page.locator('#file').click()
  await expect(search.locator('small')).toHaveText('Ctrl Shift F')
  // This one has no other key.
  await expect(
    menu(page)
      .getByRole('button', { name: /^New note/ })
      .locator('small'),
  ).toHaveCount(0)
})

test('a setting that is on has a check mark', async ({ page }) => {
  await start(page)
  await page.locator('#layout').click()
  const live = menu(page).getByRole('button', { name: /^Live view/ })
  await expect(live).toHaveAttribute('aria-pressed', 'true')
  await expect(live.locator('.check')).toBeVisible()
  const source = menu(page).getByRole('button', { name: /^Markdown source/ })
  await expect(source).toHaveAttribute('aria-pressed', 'false')
  await expect(source.locator('.check')).toHaveCount(0)
})

test('a long message stays long enough to read', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Not allowed'))
  })
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.clock.pauseAt(Date.now() + 60000)
  await page.keyboard.type(' y')
  const toast = page.locator('#toast')
  await expect(toast).toHaveText(
    'The browser did not allow copying. Export the note as Markdown instead.',
  )
  await page.clock.runFor(4500)
  await expect(toast).not.toBeEmpty()
  await page.clock.runFor(1000)
  await expect(toast).toBeEmpty()
})

test('Escape closes the outline that a menu opened in a small window', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 })
  await start(page)
  await page.locator('#layout').click()
  await menu(page)
    .getByRole('button', { name: /^Document outline/ })
    .click()
  const outline = page.locator('#outline')
  await expect(outline).toBeVisible()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(outline).toBeHidden()
})

test('a long dialog scrolls below its heading', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 500 })
  await start(page)
  await page.keyboard.type(':plugins')
  await page.keyboard.press('Enter')
  const dialog = page.locator('dialog')
  await expect(dialog).toBeVisible()
  const inset = await dialog.evaluate((el) => {
    el.scrollTop = 100
    const head = el.querySelector('.dialog-head')!.getBoundingClientRect()
    const { left, top, width } = el.getBoundingClientRect()
    return { left: head.left - left, top: head.top - top, right: el.clientWidth - head.width, width }
  })
  // Nothing shows beside it or above it.
  for (const side of [inset.left, inset.top, inset.right]) expect(Math.abs(side)).toBeLessThan(2)
})

test.describe('on a phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  for (const width of [390, 320])
    test(`the bar fits ${width} px and is easy to hit`, async ({ page }) => {
      await page.setViewportSize({ width, height: 660 })
      await start(page)
      const buttons = await page.locator('footer button').evaluateAll((all) =>
        all.flatMap((button) => {
          const { left, right, width, height } = button.getBoundingClientRect()
          return width ? [{ id: button.id, left, right, width, height }] : []
        }),
      )
      expect(buttons.map(({ id }) => id)).toContain('account')
      for (const { id, left, right, width: size, height } of buttons) {
        expect(height, id).toBeGreaterThanOrEqual(44)
        expect(size, id).toBeGreaterThanOrEqual(34)
        expect(left, id).toBeGreaterThanOrEqual(0)
        expect(right, id).toBeLessThanOrEqual(width)
      }
    })

  test('the bar shows the name of a note without its folder', async ({ page }) => {
    await start(page)
    await page.locator('#upload').setInputFiles({
      name: 'Limits.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('A limit'),
    })
    await expect(page.locator('#filename')).toHaveText('Limits.md')
    await page.locator('#file').tap()
    await menu(page).getByRole('button', { name: 'Rename or move' }).tap()
    await page.getByLabel('File name').fill('Analysis/Limits.md')
    await page.getByRole('button', { name: 'Rename', exact: true }).tap()
    const button = page.getByRole('button', { name: 'Note actions · Limits.md' })
    await expect(button).toHaveAttribute('title', 'Analysis/Limits.md · Note actions')
  })

  test('the layout menu leaves out what a phone has no room for', async ({ page }) => {
    await start(page)
    await page.locator('#layout').tap()
    await expect(menu(page)).toContainText('Text size')
    await expect(menu(page)).not.toContainText('Alignment')
    await expect(menu(page)).not.toContainText('Editor width')
    await expect(menu(page).locator('small')).toHaveCount(0)
  })

  test('a tap on the text closes a panel above it and does nothing else', async ({ page }) => {
    await start(page)
    const block = page.locator('.live-block', { hasText: 'classic result' })
    const outline = async () => {
      await page.locator('#layout').tap()
      await menu(page).getByRole('button', { name: 'Document outline' }).tap()
    }
    for (const [show, panel] of [
      [() => page.locator('#sidebar').tap(), page.locator('#files')],
      [outline, page.locator('#outline')],
    ] as const) {
      await show()
      await expect(panel).toBeVisible()
      const { x, y, width } = (await block.boundingBox())!
      await page.touchscreen.tap(x + width - 20, y + 20)
      await expect(panel).toBeHidden()
      // The text below the finger stays as it is.
      await expect(block).toBeVisible()
    }
    await block.tap()
    await expect(block).toHaveCount(0)
  })
})
