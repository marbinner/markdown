import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
})
async function note(page: Page, text: string) {
  await page
    .locator('#upload')
    .setInputFiles({ name: 'Math.md', mimeType: 'text/markdown', buffer: Buffer.from(text) })
  await expect(page.locator('#filename')).toHaveText('Math.md')
  await page.locator('.cm-content').focus()
}
const preview = (page: Page) => page.locator('.math-preview')

for (const [place, before, after] of [
  ['a new equation', '$$\n', '\n$$'],
  ['a list', '- Item\n\n  $$\n  ', '\n  $$'],
  ['a quote', '> $$\n> ', '\n> $$'],
])
  test('the preview stays while typing an environment in ' + place, async ({ page }) => {
    await note(page, 'Before\n\n' + before + 'x' + after + '\n\nAfter')
    await page.keyboard.type('/x')
    await page.keyboard.press('Enter')
    await expect(preview(page).locator('.katex-display')).toBeVisible()
    await page.evaluate(() => {
      const watch = window as unknown as { missing: string[] }
      watch.missing = []
      new MutationObserver(() => {
        if (!document.querySelector('.math-preview .katex-display'))
          watch.missing.push(document.querySelector('.cm-activeLine')?.textContent ?? '')
      }).observe(document.querySelector('.cm-content')!, { childList: true, subtree: true })
    })
    await page.keyboard.type('s')
    const equation = '\\begin{align} a &= \\left( \\frac{1}{2} \\right) \\\\ b &= c^2 \\end{align}'
    await page.keyboard.type(equation, { delay: 15 })
    await expect(preview(page).locator('annotation')).toHaveText(equation)
    await expect(preview(page).locator('.equation-number')).toHaveText(['(1)', '(2)'])
    expect(await page.evaluate(() => (window as unknown as { missing: string[] }).missing)).toEqual([])
    await expect(page.locator('.live-block', { hasText: 'After' })).toBeVisible()
  })

test('a draft that cannot be drawn keeps the last preview, dimmed', async ({ page }) => {
  await note(page, 'Before\n\n$$\nx + y\n$$\n\nAfter')
  await page.keyboard.type('3jA')
  await expect(preview(page).locator('annotation')).toHaveText('x + y')
  await page.keyboard.insertText(' \\color')
  await expect(preview(page).locator('.stale annotation')).toHaveText(/^x \+ y/)
  await page.keyboard.insertText('{red} z')
  await expect(preview(page).locator('annotation')).toHaveText('x + y \\color{red} z')
  await expect(preview(page).locator('.stale')).toHaveCount(0)
})

test('a broken equation explains itself while editing and in the finished note', async ({ page }) => {
  await note(page, 'Before\n\n$$\nx + y\n$$\n\nAfter $\\bar$')
  await page.keyboard.type('3j')
  await expect(preview(page).locator('.katex-display')).toBeVisible()
  const height = () => preview(page).evaluate((el) => el.getBoundingClientRect().height)
  const quiet = await height()
  await page.keyboard.type('0i\\foo ')
  const message = preview(page).locator('.math-message')
  await expect(message).toHaveText('Unknown command \\foo')
  // The rest of the equation is still there, and nothing moved.
  await expect(preview(page).locator('annotation')).toHaveText('\\square x + y')
  expect(Math.abs((await height()) - quiet)).toBeLessThan(2)
  await page.keyboard.press('Escape')
  await page.keyboard.type('gg')
  const errors = page.locator('.live-block .math-error')
  await expect(errors).toHaveCount(2)
  await expect(errors.first()).toHaveText('\\foo x + y')
  await expect(errors.first()).toHaveAttribute('title', 'Unknown command \\foo')
  await page.keyboard.type('G')
  await expect(page.locator('.inline-math-preview [data-error]')).toHaveAttribute(
    'data-error',
    /\\bar|Missing/,
  )
})

const align = '$$\n\\begin{align} a &= b \\\\ c &= d \\end{align}\n$$'

test('equation numbers do not depend on what is on screen', async ({ page }) => {
  await note(page, 'Top\n\n' + (align + '\n\n' + 'Text\n\n'.repeat(60)).repeat(3) + '$$z$$\n\nEnd')
  const numbers = page.locator('.live-block .equation-number')
  await expect(numbers.first()).toHaveText('(1)')
  await page.keyboard.type('G')
  await expect(numbers.last()).toHaveText('(7)')
  await expect(numbers.first()).not.toHaveText('(1)')
  // KaTeX would otherwise add numbers of its own next to these.
  const marks = await page
    .locator('.live-block')
    .evaluateAll((blocks) => blocks.filter((block) => block.querySelector('.eqn-num')).length)
  expect(marks).toBe(0)
  await page.keyboard.type(':numbered')
  await page.keyboard.press('Enter')
  await expect(numbers).toHaveCount(0)
})

test('a broken equation keeps the numbers after it until the caret leaves', async ({ page }) => {
  await note(page, 'Top\n\n$$\na\n$$\n\n$$b$$\n\nEnd')
  const later = page.locator('.live-block:not(.math-preview) .equation-number')
  await expect(later).toHaveText(['(1)', '(2)'])
  await page.keyboard.type('3jA')
  await page.keyboard.insertText(' + \\foo x')
  await expect(preview(page).locator('.math-message')).toBeAttached()
  await expect(later).toHaveText(['(2)'])
  await page.keyboard.press('Escape')
  await page.keyboard.type('gg')
  await expect(later).toHaveText(['(1)'])
})

test('references lead to their equation with Ctrl click and gf', async ({ page }) => {
  await note(
    page,
    'By \\eqref{main} and $x_{\\eqref{main}}$, not \\eqref{gone}\n\n' +
      'Text\n\n'.repeat(60) +
      '$$\nE = mc^2 \\label{main}\n$$\n\nEnd',
  )
  await page.keyboard.type('j')
  const link = page.locator('.live-block p > a.equation-link')
  await expect(link).toHaveText('(1)')
  await expect(link).not.toHaveAttribute('href')
  await expect(page.locator('.live-block .katex-html .equation-link')).toHaveText('(1)')
  await expect(page.locator('.live-block .equation-link.missing')).toHaveText('(gone?)')
  await link.click({ modifiers: ['ControlOrMeta'] })
  const active = page.locator('.cm-activeLine')
  await expect(active).toHaveText('E = mc^2 \\label{main}')
  await page.keyboard.type('ggfqgf')
  await expect(active).toHaveText('E = mc^2 \\label{main}')
  await page.keyboard.type('gg$gf')
  await expect(page.locator('#toast')).toHaveText('There is no equation “gone” in Math.md')
})
