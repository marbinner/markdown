import { devices, expect, test, type Page } from '@playwright/test'
import { list, put, text, written } from './typing'

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
test.use(phone)

const content = (page: Page) => page.locator('.cm-content')
const row = (page: Page) => page.getByRole('toolbar', { name: 'Keys for writing' })
const key = (page: Page, name: string) => row(page).getByRole('button', { name, exact: true })

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.live-block').first()).toBeVisible()
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  test.skip(!touch, 'This browser does not imitate a touch screen')
})

/** Playwright has no on-screen keyboard. Report the height and the place that it would leave. */
async function keyboard(page: Page, height?: number, offsetTop = 0) {
  await page.evaluate(
    ([height, offsetTop]) => {
      const viewport = visualViewport!
      Object.defineProperty(viewport, 'height', {
        value: height ?? window.innerHeight,
        configurable: true,
      })
      Object.defineProperty(viewport, 'offsetTop', { value: offsetTop, configurable: true })
      viewport.dispatchEvent(new Event('resize'))
    },
    [height, offsetTop] as const,
  )
}

/** Start a note of one's own and write in it. */
async function note(page: Page, body = '', name = 'Phone') {
  const file = { name: name + '.md', mimeType: 'text/markdown', buffer: Buffer.from(body) }
  await page.locator('#upload').setInputFiles(file)
  await expect(page.locator('#filename')).toHaveText(name + '.md')
  await expect.poll(() => text(page)).toBe(body)
}

async function select(page: Page, words: string) {
  await page.evaluate((words) => {
    const { view } = (document.querySelector('.cm-content') as any).cmTile
    const anchor = view.state.doc.toString().indexOf(words)
    view.dispatch({ selection: { anchor, head: anchor + words.length } })
  }, words)
}

/** Press keys of the row by their names. Anything else is typed. */
async function press(page: Page, ...steps: string[]) {
  for (const step of steps) {
    const button = key(page, step)
    if (await button.count()) await button.tap()
    else await page.keyboard.type(step)
    await expect(content(page)).toBeFocused()
  }
}

const bottom = async (page: Page, selector: string) => {
  const { y, height } = (await page.locator(selector).boundingBox())!
  return Math.round(y + height)
}

test('a row of keys stands above the keyboard while someone writes', async ({ page }) => {
  await expect(row(page)).toBeHidden()
  await note(page)
  await content(page).tap()
  await keyboard(page, 380)
  await expect(row(page)).toBeVisible()
  await expect.poll(() => bottom(page, '#touch-keys')).toBe(380)
  expect(await bottom(page, 'footer')).toBeLessThan(380)
  for (const button of await row(page).getByRole('button').all()) {
    const { width, height } = (await button.boundingBox())!
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(40)
    await expect(button).toHaveAccessibleName(/^[A-Z][a-z ]+$/)
  }
  // It scrolls sideways, and the page doesn't.
  expect(await row(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await key(page, 'Hide keyboard').tap()
  await expect(content(page)).not.toBeFocused()
  await expect(row(page)).toBeHidden()
})

test('the keys write math together with suggestions and closing marks', async ({ page }) => {
  await note(page)
  await content(page).tap()
  await press(page, 'Math in a sentence', 'Backslash', 'fra')
  await expect(list(page).getByRole('option').first()).toContainText('frac')
  await press(page, 'Next field or indent', 'a', 'Next field or indent', 'b')
  expect(await written(page)).toBe('$\\frac{a}{b‸}$')
  await press(page, 'Next field or indent', 'Superscript', 'Braces', '10')
  expect(await written(page)).toBe('$\\frac{a}{b}^{10‸}$')
  await press(page, 'Next field or indent', 'Math in a sentence', ' for ')
  expect(await written(page)).toBe('$\\frac{a}{b}^{10}$ for ‸')
  await press(page, 'Math in a sentence', 'f', 'Parentheses', 'x', 'Subscript', '1')
  expect(await written(page)).toBe('$\\frac{a}{b}^{10}$ for $f(x_1‸)$')
  await press(page, 'Next field or indent', 'Display equation', 'y')
  expect(await written(page)).toBe('$\\frac{a}{b}^{10}$ for $f(x_1)$\n\n$$\ny‸\n$$\n')
})

test('the keys format lines, wrap a selection and undo', async ({ page }) => {
  await note(page, 'One\ntwo words')
  await content(page).tap()
  await select(page, 'two')
  await press(page, 'Parentheses', 'Math in a sentence')
  expect(await text(page)).toBe('One\n($two$) words')
  await press(page, 'Undo')
  expect(await text(page)).toBe('One\ntwo words')
  await expect(key(page, 'Undo')).toHaveAttribute('aria-disabled', 'true')
  await press(page, 'Redo')
  expect(await text(page)).toBe('One\n($two$) words')
  await press(page, 'Undo', 'Heading', 'Heading')
  expect(await text(page)).toBe('One\n## two words')
  await press(page, 'Heading', 'Heading', 'List')
  expect(await text(page)).toBe('One\n- two words')
  await select(page, 'words')
  await press(page, 'Link', 'https://example.com')
  expect(await written(page)).toBe('One\n- two [words](https://example.com‸)')
  await press(page, 'Next field or indent', ' ', 'Link', 'more', 'Next field or indent')
  expect(await written(page)).toContain(') [more](‸)')
})

test('the keys know where they are', async ({ page }) => {
  await note(page)
  await content(page).tap()
  const after = async (body: string, ...steps: string[]) => {
    await put(page, body, false)
    await press(page, ...steps)
    return written(page)
  }
  expect(await after('Run `echo ‸`', 'Math in a sentence', 'HOME')).toBe('Run `echo $HOME‸`')
  expect(await after('```sh\n‸\n```', 'Heading', ' a')).toBe('```sh\n# a‸\n```')
  expect(await after('$$\nx‸\n$$', 'Heading')).toBe('$$\nx#‸\n$$')
  // An equation stays a part of its list item.
  expect(await after('- One‸\n- Two', 'Display equation', 'x')).toBe(
    '- One\n\n  $$\n  x‸\n  $$\n\n- Two',
  )
  await put(page, 'Two words', false)
  await select(page, 'Two')
  await press(page, 'Parentheses', 'Next field or indent')
  expect(await written(page)).toBe('(Two)‸ words')
})

test('the photo key puts a picture into the note', async ({ page }) => {
  await note(page, 'A picture.')
  await content(page).tap()
  const pixels = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 20
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const chooser = page.waitForEvent('filechooser')
  await key(page, 'Photo').tap()
  const buffer = Buffer.from(pixels, 'base64')
  await (await chooser).setFiles({ name: 'Board.png', mimeType: 'image/png', buffer })
  await expect.poll(() => text(page)).toMatch(/!\[[^\]]*\]\(data:image\//)
  await expect(page.locator('input[accept="image/*"]')).toHaveCount(0)
})

test('without the plugin the row is gone, and the choice stays', async ({ page }) => {
  await content(page).tap()
  await expect(row(page)).toBeVisible()
  await page.locator('#commands').tap()
  await page.getByRole('combobox').fill('plugins')
  await page.keyboard.press('Enter')
  await page.getByRole('checkbox', { name: /Keys above the keyboard/ }).uncheck()
  await page.getByRole('button', { name: 'Close' }).tap()
  await expect(row(page)).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.live-block').first()).toBeVisible()
  await content(page).tap()
  await expect(content(page)).toBeFocused()
  await expect(row(page)).toHaveCount(0)
})

test.describe('with an on-screen keyboard', () => {
  /** Where the cursor is, compared to the visible part of the note. */
  const room = (page: Page) =>
    page.evaluate(() => {
      const { view } = (document.querySelector('.cm-content') as any).cmTile
      const visible = view.scrollDOM.getBoundingClientRect()
      const caret = view.coordsAtPos(view.state.selection.main.head)
      return !!caret && caret.top >= visible.top && caret.bottom <= visible.bottom + 1
    })
  const long = Array.from({ length: 40 }, (_, i) => `Line ${i}`).join('\n\n')

  test('the line that someone writes stays in view, also when the phone turns', async ({ page }) => {
    await note(page, long)
    await page.getByText('Line 9', { exact: true }).tap()
    expect((await page.locator('.cm-activeLine').boundingBox())!.y).toBeGreaterThan(400)
    await keyboard(page, 330)
    await expect.poll(() => room(page)).toBe(true)
    await keyboard(page)
    await page.setViewportSize({ width: 750, height: 342 })
    await keyboard(page, 190)
    await expect.poll(() => room(page)).toBe(true)
    // The text needs the room more than the bar.
    await expect(page.locator('footer')).toBeHidden()
    await expect(row(page)).toBeVisible()
    await page.setViewportSize({ width: 390, height: 664 })
    await keyboard(page)
    await expect(page.locator('footer')).toBeVisible()
    await expect.poll(() => room(page)).toBe(true)
  })

  test('everything fits above it, even if Safari moves the page', async ({ page }) => {
    await note(page, long)
    await page.getByText('Line 5', { exact: true }).tap()
    await keyboard(page, 350, 80)
    await expect.poll(() => bottom(page, '#touch-keys')).toBe(430)
    expect((await page.locator('#app').boundingBox())!.y).toBe(80)
    await press(page, ' ', 'Math in a sentence', 'Backslash', 'a')
    await expect(list(page)).toBeVisible()
    const footer = (await page.locator('footer').boundingBox())!.y
    await expect.poll(() => bottom(page, '.cm-tooltip-autocomplete')).toBeLessThanOrEqual(footer)
    await expect.poll(() => bottom(page, '.math-preview, .inline-math-preview')).toBeLessThan(footer)
    await page.locator('#settings').tap()
    await expect(page.locator('dialog')).toBeVisible()
    await expect.poll(() => bottom(page, 'dialog')).toBeLessThanOrEqual(430)
    expect((await page.locator('dialog').boundingBox())!.y).toBeGreaterThanOrEqual(80)
    await expect(page.getByRole('button', { name: 'Save settings' })).toBeInViewport()
  })

  test('there is room for a question to the agent', async ({ page }) => {
    await page.locator('#commands').tap()
    await page.getByRole('combobox').fill('ask agent')
    await page.keyboard.press('Enter')
    const question = page.getByRole('textbox', { name: /agent|ask|message/i }).last()
    await question.tap()
    await keyboard(page, 360)
    await expect.poll(() => bottom(page, '#chat')).toBeLessThanOrEqual(360)
    await expect
      .poll(async () => (await page.locator('#chat').boundingBox())!.height)
      .toBeGreaterThan(200)
    await expect(question).toBeInViewport()
  })

  // Safari zooms in on a field with smaller text and stays there.
  test('no field has text so small that the page zooms in', async ({ page }) => {
    const sizes = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('input, textarea, [contenteditable=true]')]
          .filter((el) => el.checkVisibility())
          .map((el) => parseFloat(getComputedStyle(el).fontSize)),
      )
    const line = page.locator('.cm-line').first()
    await expect(line).toHaveCSS('font-size', '15px')
    expect(Math.min(...(await sizes()))).toBeGreaterThanOrEqual(16)
    await page.locator('#commands').tap()
    await page.getByRole('combobox').fill('ask agent')
    expect(Math.min(...(await sizes()))).toBeGreaterThanOrEqual(16)
    await page.keyboard.press('Enter')
    await expect(page.locator('#chat')).toBeVisible()
    expect(Math.min(...(await sizes()))).toBeGreaterThanOrEqual(16)
    await page.locator('#settings').tap()
    await expect(page.locator('dialog')).toBeVisible()
    expect(Math.min(...(await sizes()))).toBeGreaterThanOrEqual(16)
  })
})

test('opening a note to look at it leaves the keyboard closed', async ({ page }) => {
  await note(page, 'Something to read.', 'Read')
  await expect(content(page)).not.toBeFocused()
  await page.locator('#file').tap()
  await page.getByRole('button', { name: 'Find or create a note' }).last().tap()
  await page.getByRole('combobox').fill('Gaussian')
  await page.getByRole('option').first().tap()
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await expect(content(page)).not.toBeFocused()
  await page.locator('#layout').tap()
  await page.getByRole('button', { name: 'Markdown source' }).tap()
  await expect(content(page)).not.toBeFocused()
})

test('the file list closes the keyboard to get its room', async ({ page }) => {
  await page.locator('.cm-line').first().tap()
  await expect(content(page)).toBeFocused()
  await page.locator('#sidebar').tap()
  await expect(page.locator('aside')).toBeVisible()
  await expect(content(page)).not.toBeFocused()
  await expect(page.locator('.bar')).toBeHidden()
})

test('a tap on a link offers to open it', async ({ page }) => {
  await note(page, 'The other note.', 'Other')
  await note(
    page,
    'Before.\n\nSee [another note](Other.md) here.\n\nBy \\eqref{a}.\n\n$$\nx \\label{a}\n$$',
  )
  const open = page.getByRole('button', { name: /^Open / })
  await page.getByText('Before.').tap()
  await expect(content(page)).toBeFocused()
  await expect(open).toHaveCount(0)
  await page.getByText('another note').tap()
  await expect(open).toHaveAccessibleName('Open Other.md')
  const { width, height } = (await open.boundingBox())!
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(40)
  // It is out of the way as soon as someone writes.
  await page.keyboard.type('x')
  await expect(open).toHaveCount(0)
  await key(page, 'Undo').tap()
  await page.getByText('(1)', { exact: true }).first().tap()
  await expect(open).toBeVisible()
  await open.tap()
  await expect(page.locator('.cm-activeLine')).toContainText('\\label{a}')
  await page.getByText('another note').tap()
  await expect(open).toBeVisible()
  // While reading, the link itself does that.
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.cm-reading')).toBeVisible()
  await expect(open).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit', exact: true }).tap()
  await page.getByText('Before.').tap()
  await page.getByText('another note').tap()
  await open.tap()
  await expect(page.locator('#filename')).toHaveText('Other.md')
  await expect(content(page)).not.toBeFocused()
})

// The keyboard of an Android phone replaces the whole word with every letter.
// Playwright cannot type like that, but the protocol of Chromium can.
test.describe('with the keyboard of an Android phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...android } = devices['Pixel 7']
  test.use(android)

  async function write(page: Page, word: string) {
    const cdp = await page.context().newCDPSession(page)
    for (let end = 1; end <= word.length; end++) {
      const text = word.slice(0, end)
      await cdp.send('Input.imeSetComposition', { text, selectionStart: end, selectionEnd: end })
    }
    await cdp.detach()
  }

  test('a key does not lose the word before it', async ({ page }) => {
    await note(page)
    await content(page).tap()
    await write(page, 'Let')
    await press(page, 'Math in a sentence')
    expect(await written(page)).toBe('Let$‸$')
    await write(page, 'ab')
    await expect.poll(() => written(page)).toBe('Let$ab‸$')
  })

  test('the keyboard writes into the note that is open now', async ({ page }) => {
    await note(page, 'A sequence converges if it is Cauchy.\n\n'.repeat(20))
    await content(page).tap()
    await write(page, 'So')
    await content(page).blur()
    await note(page, '', 'Next')
    await content(page).tap()
    await write(page, 'Hello')
    // A space ends the word.
    await page.keyboard.insertText('Hello ')
    await write(page, 'world')
    await expect.poll(() => written(page)).toBe('Hello world‸')
    // What the keyboard knows about the note is what is there.
    const known = await content(page).evaluate((el: any) => el.editContext?.text)
    expect(known).toBe('Hello world')
  })

  test('a tap on a suggestion finishes the word', async ({ page }) => {
    await note(page)
    await content(page).tap()
    await press(page, 'Math in a sentence', 'Backslash')
    await write(page, 'fra')
    await list(page).getByRole('option').first().tap()
    await expect.poll(() => written(page)).toBe('$\\frac{‸}{}$')
    await write(page, 'ab')
    await expect.poll(() => written(page)).toBe('$\\frac{ab‸}{}$')
  })

  test('a shorthand finishes the word', async ({ page }) => {
    await note(page)
    await content(page).tap()
    await write(page, 'what')
    await page.keyboard.insertText('what ')
    await press(page, 'Math in a sentence')
    await write(page, 'xhat')
    await expect.poll(() => written(page)).toBe('what $\\hat{x}‸$')
    await page.keyboard.insertText(' ')
    await write(page, 'ybar')
    await expect.poll(() => written(page)).toBe('what $\\hat{x} \\bar{y}‸$')
    // Some keyboards turn quotes and dots into other characters.
    for (const typed of [' ', '“', 'if', '”', ' ', '…']) await page.keyboard.insertText(typed)
    await expect.poll(() => written(page)).toBe('what $\\hat{x} \\bar{y} \\text{if} \\dots ‸$')
    await write(page, 'b')
    await expect.poll(() => text(page)).toContain('\\dots b$')
  })
})
