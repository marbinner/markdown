import { devices, expect, test, type Page } from '@playwright/test'

async function start(page: Page) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeVisible()
}
async function note(page: Page, path: string, text: string) {
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill(path)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#filename')).toHaveText(path + '.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('i')
  if (text) await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
}

test('a new notebook tells people without Vim how to write', async ({ page }) => {
  await start(page)
  await expect(page.locator('.live-block', { hasText: 'Not a Vim user?' })).toContainText(
    'Press i to write and Esc to stop',
  )
  const mode = page.locator('#mode')
  await expect(mode).toHaveAttribute('title', /^Vim is on\. Press i to write/)
  await mode.click()
  await expect(page.locator('#toast')).toHaveText('Vim is off. Just type.')
  await expect(mode).toHaveAttribute('title', 'Vim is off. Click to turn it on.')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('Written ')
  await expect(page.locator('.cm-activeLine')).toHaveText('Written # The Gaussian integral')
})

test('hints in empty fields can be read in the dark theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await start(page)
  const color = () =>
    page.evaluate(() => {
      const { color, opacity } = getComputedStyle(document.activeElement!, '::placeholder')
      return [color, opacity]
    })
  await page.keyboard.press('Control+o')
  await expect(page.getByRole('combobox')).toBeFocused()
  const picker = await color()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await expect(page.getByPlaceholder('OpenRouter API key')).toBeFocused()
  expect(await color()).toEqual(picker)
})

test('an empty note says how to start in either mode', async ({ page }) => {
  await start(page)
  await note(page, 'Empty', '')
  const hint = page.locator('.cm-placeholder')
  await expect(hint).toHaveText('Press i to write…')
  await page.keyboard.type('i')
  await expect(hint).toHaveText('Write your note here…')
  await page.keyboard.press('Escape')
  await page.locator('#mode').click()
  await expect(hint).toHaveText('Write your note here…')
})

test('line numbers count from the cursor only for Vim', async ({ page }) => {
  await start(page)
  await note(page, 'Lines', 'a\nb\nc')
  const numbers = page.locator('.cm-lineNumbers .cm-gutterElement:visible')
  await expect(numbers).toHaveText(['2', '1', '3'])
  await page.locator('#mode').click()
  await expect(numbers).toHaveText(['1', '2', '3'])
})

test('tables keep words whole and nested lists stay close to their item', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await start(page)
  await note(
    page,
    'Table',
    '| Mode of convergence | Implies in measure | Remark |\n|-|-|-|\n| Almost everywhere | yes | A subsequence converges |\n\n- One\n- Two\n  - Nested\n\n> Quote\n\nEnd',
  )
  const broken = await page.locator('.live-block :is(th, td)').evaluateAll((cells) =>
    cells.flatMap((cell) => {
      const text = cell.firstChild as Text
      return [...text.data.matchAll(/\S+/g)].flatMap(({ index, 0: word }) => {
        const range = document.createRange()
        range.setStart(text, index)
        range.setEnd(text, index + word.length)
        return range.getClientRects().length > 1 ? [word] : []
      })
    }),
  )
  expect(broken).toEqual([])
  const gap = (selector: string) =>
    page.locator('.live-block ' + selector).evaluate((el) => parseFloat(getComputedStyle(el).marginTop))
  expect(await gap('li > ul')).toBeLessThan(4)
  expect(await gap('blockquote > p')).toBeLessThan(10)
})

test('higher contrast makes quiet text and lines stronger', async ({ page }) => {
  async function colors(colorScheme: 'light' | 'dark', contrast: 'no-preference' | 'more') {
    await page.emulateMedia({ colorScheme, contrast })
    // A test in Firefox changes the contrast only for the next page.
    await start(page)
    return page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return ['--muted', '--weak', '--border'].map((name) => style.getPropertyValue(name))
    })
  }
  for (const scheme of ['light', 'dark'] as const) {
    const normal = await colors(scheme, 'no-preference')
    const strong = await colors(scheme, 'more')
    normal.forEach((color, i) => expect(strong[i]).not.toBe(color))
  }
})

test(
  'selected things and matches stay readable in a high contrast theme',
  { tag: '@chromium' },
  async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' })
    await start(page)
    await page.keyboard.press('Control+o')
    await page.getByRole('combobox').fill('integral')
    const row = page.getByRole('option', { selected: true })
    await expect(row).toContainText('Gaussian integral')
    const colors = (part: string) =>
      page
        .locator(part)
        .first()
        .evaluate((el) => {
          const { color, backgroundColor } = getComputedStyle(el)
          return { color, backgroundColor }
        })
    const plain = await colors('#results')
    const selected = await colors('#results [aria-selected=true]')
    expect(selected.backgroundColor).not.toBe(plain.backgroundColor)
    expect(selected.color).not.toBe(selected.backgroundColor)
    expect((await colors('#results mark')).color).toBe(selected.color)
    expect((await colors('#excerpt mark')).color).toBe((await colors('#excerpt')).color)
  },
)

test.describe('on a phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  test('the first note leaves Vim out and has no line numbers', async ({ page }) => {
    await start(page)
    await expect(page.locator('.live-block', { hasText: 'classic result' })).toBeVisible()
    await expect(page.locator('.live-block', { hasText: 'Vim' })).toHaveCount(0)
    await expect(page.locator('.cm-lineNumbers')).toHaveCount(0)
  })
})

test('the scrollbar is at the edge of the window, and the text stays where it is', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 700 })
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  const sides = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const { left, right } = el.getBoundingClientRect()
      return [Math.round(left), Math.round(right)]
    })
  for (const [command, left, edge] of [
    [':center', 340, 1500],
    [':left', 252, 1500],
    [':right', 680, 1500],
  ] as const) {
    await page.keyboard.type(command)
    await page.keyboard.press('Enter')
    await expect.poll(() => sides('#editor .cm-scroller')).toEqual([left, edge])
    const [, end] = await sides('#editor .cm-content')
    // Some browsers draw the bar over the text, others next to it.
    expect(end).toBeGreaterThan(left + 800)
    expect(end).toBeLessThanOrEqual(left + 820)
  }
  // The wheel also works beside the text, and what opens below it is as wide.
  await page.keyboard.type(':center')
  await page.keyboard.press('Enter')
  await page.mouse.move(1350, 300)
  await page.mouse.wheel(0, 200)
  await expect
    .poll(() => page.locator('#editor .cm-scroller').evaluate((el) => el.scrollTop))
    .toBeGreaterThan(100)
  await page.keyboard.press('Control+f')
  await expect.poll(() => sides('#editor .cm-panels')).toEqual([340, 1160])
})
