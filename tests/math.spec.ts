import { readFile } from 'node:fs/promises'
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

test('leaving a broken equation right after a key still frees its number', async ({ page }) => {
  await note(page, 'Top\n\n$$\na\n$$\n\n$$b$$\n\nEnd')
  await page.keyboard.type('3jA')
  // The caret has left before the first render of the broken equation.
  await page.evaluate(() => {
    document.execCommand('insertText', false, ' + \\foo')
    const [content, end] = [document.querySelector('.cm-content')!, { key: 'End', ctrlKey: true }]
    content.dispatchEvent(new KeyboardEvent('keydown', { ...end, keyCode: 35, bubbles: true }))
  })
  await expect(page.locator('.cm-activeLine')).toHaveText('End')
  await expect(page.locator('.live-block .math-error')).toHaveText('a + \\foo')
  await expect(page.locator('.live-block .equation-number')).toHaveText(['(1)'])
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
  await expect(page.locator('#toast')).toHaveText('There is no label “gone” in Math.md')
})

const wide = Array.from({ length: 30 }, (_, i) => 'x_{' + i + '}').join(' + ')
const matrix =
  '\\begin{align} M &= \\begin{pmatrix} ' +
  Array.from({ length: 9 }, (_, i) => 'aaaaaaaa_' + i).join(' & ') +
  ' \\end{pmatrix} \\end{align}'
const long = `# Paper\n\nBy \\eqref{sum}\n\n$$${wide} \\label{sum}$$\n\n$$\n${matrix}\n$$\n\n$$short$$\n\nEnd`

test('a printed note has the size of paper, and wide equations fit on it', async ({ page }) => {
  await note(page, long)
  await expect(page.locator('.live-block .katex-display')).toHaveCount(3)
  // The width between the margins of A4.
  await page.setViewportSize({ width: 643, height: 900 })
  await page.evaluate(() => document.fonts.ready.then(() => dispatchEvent(new Event('beforeprint'))))
  await page.emulateMedia({ media: 'print' })
  const article = page.locator('body > article')
  await expect(article).toHaveCSS('font-size', /^15\.333\d*px$/)
  await expect(article).toHaveCSS('max-width', 'none')
  await expect(article.locator('.katex-display').first()).toHaveCSS('overflow-x', 'visible')
  const equations = await article.locator('.katex-display').evaluateAll((displays) =>
    displays.map((display) => {
      const terms = [...display.querySelectorAll('.katex-html > .katex-base')]
      const boxes = terms.map((term) => term.getBoundingClientRect())
      return {
        right: Math.max(...boxes.map((box) => box.right)),
        room: display.getBoundingClientRect().right,
        lines: new Set(boxes.map((box) => Math.round(box.bottom / 20))).size,
        size: parseFloat(getComputedStyle(display).fontSize),
      }
    }),
  )
  for (const { right, room } of equations) expect(right).toBeLessThanOrEqual(room + 1)
  const [sum, table, short] = equations
  expect(sum.lines).toBeGreaterThan(1)
  expect(sum.size).toBe(short.size)
  expect(table.size).toBeLessThan(short.size)
  await expect(article.locator('.equation-number')).toHaveText(['(1)', '(2)', '(3)'])
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
  await expect(article).toHaveCount(0)
})

/** Where the formula of each display equation begins and ends, and where its tag does. */
const layouts = (page: Page, place: string) =>
  page.locator(place + ' .katex-display').evaluateAll((displays) =>
    displays.map((display) => {
      const box = (selector: string) =>
        [...display.querySelectorAll(selector)].map((el) => el.getBoundingClientRect())
      const formula = box('.katex-html > .katex-base')
      return {
        left: Math.min(...formula.map(({ left }) => left)) - display.getBoundingClientRect().left,
        right: Math.max(...formula.map(({ right }) => right)),
        tag: Math.min(...box('.katex-tag :is(.equation-number, .text)').map(({ left }) => left)),
      }
    }),
  )

test('a tag never covers its equation, on the screen or on paper', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  const row = '\\begin{align} a &= ' + wide + ' \\end{align}'
  await note(page, `# Title\n\n$$\n${row}\n$$\n\n$$\\frac{${wide}}{2} \\tag{A long name}$$\n\nEnd`)
  await expect(page.locator('.live-block .katex-display')).toHaveCount(2)
  for (const { left, right, tag } of await layouts(page, '.live-block')) {
    // Nothing is wasted in front of an equation that has to scroll.
    expect(left).toBeLessThan(2)
    expect(tag).toBeGreaterThanOrEqual(right)
  }
  await page.setViewportSize({ width: 643, height: 900 })
  await page.evaluate(() => document.fonts.ready.then(() => dispatchEvent(new Event('beforeprint'))))
  await page.emulateMedia({ media: 'print' })
  for (const { left, right, tag } of await layouts(page, 'body > article')) {
    expect(left).toBeGreaterThanOrEqual(0)
    expect(tag).toBeGreaterThanOrEqual(right)
  }
  // The dark theme is for screens.
  await expect(page.locator('body > article h1')).toHaveCSS('color', 'rgb(24, 36, 42)')
})

test('an exported page keeps numbers, references and the fit on paper', async ({ page, context }) => {
  await note(page, long)
  const downloading = page.waitForEvent('download')
  await page.keyboard.type(':export html')
  await page.keyboard.press('Enter')
  const html = await readFile(await (await downloading).path(), 'utf8')
  const tab = await context.newPage()
  await tab.setContent(html)
  await expect(tab.locator('.equation-number')).toHaveText(['(1)', '(2)', '(3)'])
  const link = tab.locator('a.equation-link')
  await expect(link).toHaveText('(1)')
  const address = (await link.getAttribute('href'))!
  await expect(tab.locator(`[id="${address.slice(1)}"]`)).toHaveCount(1)
  const fits = await tab
    .locator('.katex-display')
    .evaluateAll((all) => all.map((el) => (el as HTMLElement).style.getPropertyValue('--fit')))
  expect(fits[0]).toBe('')
  expect(Number(fits[1])).toBeLessThan(1)
  expect(Number(fits[1])).toBeGreaterThan(0.2)
  expect(fits[2]).toBe('')
  // On paper it gets the whole width that the fit was measured for.
  await tab.setViewportSize({ width: 643, height: 900 })
  await tab.emulateMedia({ media: 'print' })
  expect(await tab.locator('article').evaluate((el) => el.clientWidth)).toBe(643)
})
