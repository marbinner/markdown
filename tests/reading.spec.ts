import { devices, expect, test, type Page } from '@playwright/test'
import { copied } from './clipboard'
import { open, text } from './typing'

const content = (page: Page) => page.locator('.cm-content')
const reading = (page: Page) => page.locator('.cm-reading')
const edit = (page: Page) => page.getByRole('button', { name: 'Edit', exact: true })
const filename = (page: Page) => page.locator('#filename')

async function upload(page: Page, name: string, body: string) {
  const file = { name: name + '.md', mimeType: 'text/markdown', buffer: Buffer.from(body) }
  await page.locator('#upload').setInputFiles(file)
  await expect(filename(page)).toHaveText(name + '.md')
  await expect.poll(() => text(page)).toBe(body)
}
const scrolled = (page: Page) => page.locator('.cm-scroller').evaluate((el) => Math.round(el.scrollTop))

const paragraph = (page: Page, n: number) => page.getByText(`Paragraph ${n} about`)
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString())
/** Select the first word of a rendered paragraph, as a long press or the search of the browser does. */
const select = (page: Page, n: number) =>
  expect(async () => {
    await paragraph(page, n).evaluate(async (el) => {
      if (!el.closest('.rendered-block')) throw new Error('This is source, or gone')
      const told = new Promise((resolve) => document.addEventListener('selectionchange', resolve))
      getSelection()!.setBaseAndExtent(el.firstChild!, 0, el.firstChild!, 9)
      await told
    })
    expect(await selected(page)).toBe('Paragraph')
  }).toPass()

const long = [
  '# Long note',
  'See [the other note](Other.md), [part 30](#part-30) and \\eqref{a}.',
  '- [ ] first task\n- [x] second task',
  '$$\nE = mc^2 \\label{a}\n$$',
  ...Array.from({ length: 80 }, (_, i) =>
    i % 10 ? `Paragraph ${i} about $x_{${i}}$.` : `## Part ${i}`,
  ),
  'Early ' + 'word '.repeat(700) + 'needle and the end.',
].join('\n\n')

for (const vim of [true, false])
  test(`reading shows the finished note and keys only move it, with Vim ${vim ? 'on' : 'off'}`, async ({
    page,
  }) => {
    await open(page, vim)
    await upload(page, 'Long', long)
    await content(page).focus()
    // The cursor is on the title, which shows its source.
    await expect(page.locator('.cm-line', { hasText: '# Long note' })).toBeVisible()
    if (vim) await page.keyboard.type(':reading\n')
    else await page.keyboard.press('Control+Shift+E')
    await expect(page.locator('.live-block h1')).toContainText('Long note')
    await expect(page.locator('.cm-line', { hasText: /\S/ })).toHaveCount(0)
    await expect(edit(page)).toBeVisible()
    await expect(page.locator('#mode')).toBeHidden()
    await expect(content(page)).toBeFocused()

    const places = [await scrolled(page)]
    const press = async (key: string, direction: 1 | -1) => {
      await page.keyboard.press(key)
      const last = places.at(-1)!
      await expect.poll(async () => Math.sign((await scrolled(page)) - last), key).toBe(direction)
      places.push(await scrolled(page))
    }
    for (const key of ['Space', 'j', 'Control+d', 'PageDown', 'ArrowDown']) await press(key, 1)
    for (const key of ['Shift+Space', 'k', 'Control+u', 'PageUp']) await press(key, -1)
    await press('Shift+G', 1)
    await press('g', -1)
    expect(await scrolled(page)).toBe(0)

    // Nothing can change by accident.
    for (const key of ['x', 'd', 'd', 'p', 'Enter', 'Backspace', 'Delete', 'Tab', 'Control+z', 'o'])
      await page.keyboard.press(key)
    await content(page).focus()
    await page.keyboard.insertText('typed')
    await page.keyboard.press('Control+Shift+K')
    expect(await text(page)).toBe(long)

    // All of it is the source of the note, not just what the page shows of it.
    await page.keyboard.press('Control+a')
    expect(await copied(page)).toBe(long)
  })

test('editing goes on where the page is', async ({ page }) => {
  await open(page)
  await upload(page, 'Long', long)
  await content(page).focus()
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.live-block h1')).toBeVisible()
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  // The invisible cursor follows, and with it the outline.
  await expect(page.locator('#outline [aria-current]')).toContainText(/Part (?!0)/)
  const place = await scrolled(page)
  await edit(page).click()
  await expect(reading(page)).toHaveCount(0)
  await expect(content(page)).toBeFocused()
  await expect(page.locator('.cm-activeLine')).toBeInViewport()
  expect(Math.abs((await scrolled(page)) - place)).toBeLessThan(60)
  await page.keyboard.type('dd')
  expect(await text(page)).not.toBe(long)
})

test('text that the browser selects does not stop the keyboard', async ({ page }) => {
  await open(page, false)
  await upload(page, 'Long', long)
  const all = () =>
    page.evaluate(() => {
      const { state } = (document.querySelector('.cm-content') as any).cmTile.view
      return state.selection.main.to - state.selection.main.from === state.doc.length
    })
  await content(page).focus()
  await select(page, 2)
  await page.keyboard.press('Control+a')
  expect(await all()).toBe(true)
  await page.keyboard.press('ArrowLeft')
  // The browser gives the focus back to the note when its search closes.
  await content(page).blur()
  await select(page, 2)
  await content(page).focus()
  await page.keyboard.type('Q')
  expect(await text(page)).toBe('Q' + long)
  await page.keyboard.press('Control+z')

  // While someone reads on, the cursor follows the page.
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.live-block h1')).toBeVisible()
  await select(page, 2)
  await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = 700))
  await expect(page.locator('#outline [aria-current]')).toContainText('Part 10')
  await page.keyboard.press('Control+Shift+E')
  await expect(reading(page)).toHaveCount(0)
  await page.keyboard.type('Q')
  await expect(page.locator('.cm-activeLine')).toContainText('Q')
  await expect(page.locator('.cm-activeLine')).toBeInViewport()
  expect((await text(page)).indexOf('Q')).toBeGreaterThan(long.indexOf('Part 0'))
})

test('a block that is drawn again leaves the place alone', async ({ page }) => {
  await open(page)
  await upload(page, 'Short', 'Hello')
  await content(page).focus()
  await page.keyboard.type('$')
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.live-block')).toHaveText('Hello')
  // Browsers put their cursor beside the block when it is replaced.
  await page.evaluate(async () => {
    const note = document.querySelector('.cm-content')!
    const selection = getSelection()!
    for (const side of [0, 1]) {
      if (selection.anchorNode === note && selection.anchorOffset === side) continue
      const moved = new Promise((resolve) =>
        document.addEventListener('selectionchange', resolve, { once: true }),
      )
      selection.collapse(note, side)
      await moved
    }
  })
  await page.keyboard.press('Control+Shift+E')
  await expect(reading(page)).toHaveCount(0)
  await page.keyboard.type('x')
  await expect.poll(() => text(page)).toBe('Hell')
})

test('the layout menu goes to the reading view and back', async ({ page }) => {
  await open(page)
  const menu = async (name: string) => {
    await page.locator('#layout').click()
    return page.locator('#menu').getByRole('button', { name })
  }
  await (await menu('Reading view')).click()
  await expect(reading(page)).toBeVisible()
  await expect(await menu('Reading view')).toHaveAttribute('aria-pressed', 'true')
  const live = page.locator('#menu').getByRole('button', { name: 'Live view' })
  await expect(live).toHaveAttribute('aria-pressed', 'false')
  await live.click()
  await expect(reading(page)).toHaveCount(0)
  // From the source of the note, too.
  await (await menu('Markdown source')).click()
  await expect(page.locator('.live-block')).toHaveCount(0)
  await (await menu('Reading view')).click()
  await expect(page.locator('.live-block h1')).toBeVisible()
  await edit(page).click()
  await expect(page.locator('.live-block')).toHaveCount(0)
})

test('a click or Enter follows links and references, and back returns', async ({ page }) => {
  await open(page)
  await upload(page, 'Other', 'The other text.')
  await upload(page, 'Long', long)
  await content(page).focus()
  await page.keyboard.press('Control+Shift+E')
  await page.getByRole('link', { name: 'the other note' }).click()
  await expect(filename(page)).toHaveText('Other.md')
  await expect(reading(page)).toBeVisible()
  const back = page.getByRole('button', { name: 'Go back' })
  await back.click()
  await expect(filename(page)).toHaveText('Long.md')
  const link = page.getByRole('link', { name: 'part 30' })
  await link.click()
  await expect(page.locator('.live-block', { hasText: 'Part 30' }).last()).toBeInViewport()
  await expect.poll(() => scrolled(page)).toBeGreaterThan(300)
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(link).toBeInViewport()
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(link).not.toBeInViewport()
  await expect(content(page)).toBeFocused()
  // Links in the text that someone edits are no stops for the Tab key.
  await back.click()
  await edit(page).click()
  await expect(page.locator('.live-block [tabindex]')).toHaveCount(0)
})

test('search finds words in the finished text', async ({ page }) => {
  await open(page)
  await upload(page, 'Long', long)
  await content(page).focus()
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.live-block h1')).toBeVisible()
  await page.keyboard.press('/')
  const field = page.getByRole('textbox', { name: 'Find' })
  await expect(field).toBeFocused()
  // There is nothing to change here.
  await expect(page.getByRole('textbox', { name: 'Replace with' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Select all' })).toBeHidden()
  await page.keyboard.type('needle')
  await page.keyboard.press('Enter')
  // It is at the end of a paragraph that is taller than the window.
  const found = () =>
    page.evaluate(() => {
      const { view } = (document.querySelector('.cm-content') as any).cmTile
      const { from, to } = view.state.selection.main
      const block = [...document.querySelectorAll('.live-block')].at(-1)!
      const node = document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode() as Text
      const range = document.createRange()
      const at = node.data.indexOf('needle')
      range.setStart(node, at)
      range.setEnd(node, at + 6)
      const { top, bottom } = range.getBoundingClientRect()
      const visible = view.scrollDOM.getBoundingClientRect()
      return view.state.sliceDoc(from, to) + (top >= visible.top && bottom <= visible.bottom)
    })
  await expect.poll(found).toBe('needletrue')
  await expect
    .poll(() =>
      page.evaluate(() => String([...(CSS.highlights?.get('rendered-selection') ?? ['needle'])][0])),
    )
    .toBe('needle')
  await page.keyboard.press('Escape')
  await expect(content(page)).toBeFocused()
  await page.keyboard.press('n')
  await expect.poll(found).toBe('needletrue')
})

test('tasks, other windows and undo still work while reading', async ({ page, context }) => {
  await open(page)
  await upload(page, 'Long', long)
  await content(page).focus()
  await page.keyboard.press('Control+Shift+E')
  await page.locator('.task-box').first().click()
  await expect.poll(() => text(page)).toContain('- [x] first task')
  await expect(page.locator('.task-box').first()).toHaveAttribute('aria-checked', 'true')

  // Reading belongs to one window. Another one can write in the same note.
  const other = await context.newPage()
  await open(other)
  await expect(filename(other)).toHaveText('Long.md')
  await expect(reading(other)).toHaveCount(0)
  await other.keyboard.type('ggA, longer')
  await expect(page.locator('.live-block h1')).toContainText('Long note, longer')
  await other.close()
  expect(await text(page)).toContain('- [x] first task')

  // The list of commands moves the page, too.
  const run = async (command: string) => {
    await page.keyboard.press('Control+p')
    await page.getByRole('combobox').fill(command)
    await page.keyboard.press('Enter')
    await expect(page.locator('dialog')).toBeHidden()
  }
  await run('go to end of note')
  await expect(page.getByText('needle and the end')).toBeInViewport()
  await run('go to start of note')
  await expect(page.locator('.live-block h1')).toBeInViewport()

  // Commands that would change the note don't.
  const before = await text(page)
  for (const command of ['delete current line', 'draw a flowchart']) {
    await page.locator('#toast').evaluate((toast) => (toast.textContent = ''))
    await run(command)
    await expect(page.locator('#toast')).toHaveText('Go back to editing to change this note.')
  }
  expect(await text(page)).toBe(before)
})

test('reading goes on after a reload, but a new note starts with writing', async ({ page }) => {
  await open(page)
  await upload(page, 'Long', long)
  await content(page).focus()
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.live-block h1')).toBeVisible()
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await expect(page.locator('#outline [aria-current]')).toContainText(/Part (?!0)/)
  const part = await page.locator('#outline [aria-current]').textContent()
  // The place is saved a moment later.
  await page.keyboard.press('Control+s')
  await page.reload()
  await expect(reading(page)).toBeVisible()
  await expect(page.locator('#outline [aria-current]')).toHaveText(part!)

  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill('Fresh')
  await page.keyboard.press('Control+Enter')
  await expect(filename(page)).toHaveText('Fresh.md')
  await expect(reading(page)).toHaveCount(0)
  await page.keyboard.type('iHello')
  await expect.poll(() => text(page)).toBe('Hello')

  // Without the plugin, nothing is left of it.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Shift+E')
  await expect(reading(page)).toBeVisible()
  await page.keyboard.type(':plugins\n')
  await page.getByRole('checkbox', { name: /^Reading view/ }).uncheck()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(reading(page)).toHaveCount(0)
  await expect(edit(page)).toHaveCount(0)
  await content(page).focus()
  await page.keyboard.type('x')
  await expect.poll(() => text(page)).toBe('Hell')
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  test.beforeEach(async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('.live-block').first()).toBeVisible()
    const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    test.skip(!touch, 'This browser does not imitate a touch screen')
    await upload(page, 'Other', 'The other text.')
    await upload(page, 'Long', long)
    await page.locator('#layout').tap()
    await page.getByRole('button', { name: 'Reading view' }).tap()
    await expect(page.locator('.live-block h1')).toBeVisible()
  })

  test('a tap on text does nothing, and one on a link follows it', async ({ page }) => {
    await page.getByText('Paragraph 1 about').tap()
    await expect(page.locator('#touch-keys')).toBeHidden()
    await expect(content(page)).toHaveAttribute('contenteditable', 'false')
    await expect(page.locator('.cm-line', { hasText: /\S/ })).toHaveCount(0)
    await page.getByText('the other note').tap()
    await expect(filename(page)).toHaveText('Other.md')
    await page.getByRole('button', { name: 'Go back' }).tap()
    await expect(filename(page)).toHaveText('Long.md')
    // One tap to edit. The next one says where, and opens the keyboard.
    const { height } = (await edit(page).boundingBox())!
    expect(height).toBeGreaterThanOrEqual(40)
    await edit(page).tap()
    await expect(content(page)).not.toBeFocused()
    await expect(content(page)).toHaveAttribute('contenteditable', 'true')
    await page.getByText('Paragraph 1 about').tap()
    await expect(page.locator('.cm-activeLine')).toContainText('Paragraph 1 about $x_{1}$.')
    await expect(page.locator('#touch-keys')).toBeVisible()
  })

  test('a long press keeps its selection while the editor works', async ({ page }) => {
    const work = () =>
      page.evaluate(() => (document.querySelector('.cm-content') as any).cmTile.view.dispatch({}))
    await select(page, 1)
    await work()
    expect(await selected(page)).toBe('Paragraph')
    // Dragging the end of a selection can scroll the page. The cursor follows a
    // moment later.
    await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = 600))
    await expect(paragraph(page, 12)).toBeInViewport()
    await select(page, 12)
    await page.waitForTimeout(400)
    expect(await selected(page)).toBe('Paragraph')
    // The same while editing, but a tap elsewhere still ends it.
    await edit(page).tap()
    await paragraph(page, 11).tap()
    await expect(page.locator('.cm-activeLine')).toContainText('Paragraph 11 about')
    await select(page, 13)
    await work()
    expect(await selected(page)).toBe('Paragraph')
    await paragraph(page, 12).tap()
    await expect(page.locator('.cm-activeLine')).toContainText('Paragraph 12 about')
    await expect.poll(() => selected(page)).toBe('')
    await expect(content(page)).toBeFocused()
  })

  test('text that a long press selects shows, and copies as Markdown', async ({ page }) => {
    const line = page.getByText('Paragraph 1 about')
    const plain = await line.screenshot()
    // Playwright cannot press for long. Select as the browser would.
    await line.evaluate((el) => {
      const [first, last] = [el.firstChild!, el.lastChild!]
      getSelection()!.setBaseAndExtent(first, 10, last, last.textContent!.length)
    })
    expect((await line.screenshot()).equals(plain)).toBe(false)
    expect(await copied(page)).toBe('1 about $x_{1}$.')
    // While editing, a selection can go on into the source of another block.
    await edit(page).tap()
    await page.getByText('Paragraph 2 about').tap()
    const source = page.locator('.cm-line', { hasText: 'Paragraph 2 about' })
    await expect(source).toBeVisible()
    const goesOn = await line.evaluate((el) => {
      const lines = [...document.querySelectorAll('.cm-line')]
      const next = lines.find(({ textContent }) => textContent!.startsWith('Paragraph 2'))!
      const selection = getSelection()!
      selection.setBaseAndExtent(el.firstChild!, 10, next.firstChild!, 9)
      return next.contains(selection.getRangeAt(0).endContainer)
    })
    // In Safari, it stops where the text that can be edited begins.
    if (test.info().project.name !== 'webkit') expect(goesOn).toBe(true)
    expect(await copied(page)).toBe('1 about $x_{1}$.' + (goesOn ? '\n\nParagraph' : ''))
  })
})
