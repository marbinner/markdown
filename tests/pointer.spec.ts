import { expect, test, type Locator, type Page } from '@playwright/test'

const { raw } = String

const dot =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

test.beforeEach(async ({ page, context, hasTouch }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('./')
  // Touch screens wait for a tap before they show a keyboard.
  if (hasTouch) await page.locator('.cm-content').tap()
  await expect(page.locator('.cm-content')).toBeFocused()
})

async function create(page: Page) {
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill('Mouse')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#filename')).toHaveText('Mouse.md')
  await expect(page.locator('.cm-content')).toBeFocused()
}

async function write(page: Page, text: string) {
  await create(page)
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
}

type Target = { text: string; formula: boolean; x: number; y: number }

/** Just before the second letter of every word, and the middle of every formula. */
const targets = (page: Page): Promise<Target[]> =>
  page.locator('.rendered-block').evaluateAll(async (blocks) => {
    await document.fonts.ready
    const found: Target[] = []
    const add = (text: string, formula: boolean, { left, top, width, height }: DOMRect) =>
      found.push({ text, formula, x: formula ? left + width / 2 : left + 1, y: top + height / 2 })
    function visit(node: Node) {
      if (node instanceof Element) {
        if (node.matches('.section-number')) return
        if (!node.matches('.katex')) return node.childNodes.forEach(visit)
        const [first] = node.querySelector('.katex-html')!.getClientRects()
        return add(node.querySelector('annotation')!.textContent!, true, first)
      }
      for (const { index, 0: word } of node.textContent!.matchAll(/[A-Za-z’]{2,}/g)) {
        const range = document.createRange()
        range.setStart(node, index + 1)
        range.setEnd(node, index + 2)
        add(word.replace('’', "'"), false, range.getBoundingClientRect())
      }
    }
    blocks.forEach(visit)
    return found
  })

/** The middle of a word or formula, or just inside its edge. */
async function place(block: Locator, text: string, edge: 'left' | 'right' | 'middle' = 'middle') {
  const box = await block.evaluate(async (el, text) => {
    await document.fonts.ready
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const at = node.textContent!.indexOf(text)
      if (at < 0 || node.parentElement!.closest('.katex-mathml')) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + text.length)
      const { left, right, top, height } = range.getBoundingClientRect()
      return { left: left + 1, right: right - 1, middle: (left + right) / 2, y: top + height / 2 }
    }
    throw new Error(text + ' is not on the page')
  }, text)
  return { x: box[edge], y: box.y }
}

async function copied(page: Page) {
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.keyboard.press('Control+c')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('')
  return page.evaluate(() => navigator.clipboard.readText())
}

const paragraphs = {
  proof: raw`Let $X$ be a complete metric space and let $f$ be a contraction. Then $f$ has a unique fixed point $x$. To prove this, pick any point $x$ and iterate the map. It's easy to see that the limit $x$ is fixed by the map, since the map is continuous.`,
  wrapped: raw`Let $X$ be a complete metric space and let $f$ be a
contraction. "Uniqueness" is the easy part -- if $x$ and $y$ are fixed,
then the distance is $0$ -- and existence isn't much harder... The
*limit* of the **sequence** is \*not\* the limit of the ~~map~~, and \(x\) is $x$.`,
  list: raw`1. The first item has $x$ and the map
2. The second item has $x$, the *map* and
   the limit of the map
   - The nested item has $x$ and the map`,
  quote: raw`> The first line of the quote has $x$
> and the **second** line of the quote has $x$ and
>
> > the nested quote has the map $x$ too.`,
  table: raw`| The map | The $x$ | limit |
| --- | :-: | --- |
| the map | $x$ | the limit |
| the limit | $x + y$ | the map |`,
  heading: '## The map $x$ and the *map* of the map',
}

for (const [name, text] of Object.entries(paragraphs))
  test(`a click puts the cursor at that exact place: ${name}`, async ({ page }) => {
    await write(page, text + '\n\nLast line')
    const block = page.locator('.rendered-block')
    await expect(block).toHaveCount(1)
    const formula = /\$([^$]+)\$|\\\(([^$]+?)\\\)/g
    const formulas = Array.from(text.matchAll(formula), (match) => match.index + (match[1] ? 1 : 2))
    const prose = text.replace(formula, (tex) => ' '.repeat(tex.length))
    const words = Array.from(prose.matchAll(/[A-Za-z']{2,}/g), ({ index }) => index + 1)
    const all = await targets(page)
    expect(all).toHaveLength(words.length + formulas.length)
    for (const target of all) {
      const offset = (target.formula ? formulas : words).shift()!
      const before = text.slice(0, offset).split('\n')
      await page.mouse.click(target.x, target.y)
      await expect(page.locator('#position'), target.text).toHaveText(
        `Ln ${before.length}, Col ${before.at(-1)!.length + 1}`,
      )
      await expect(block).toHaveText('Last line')
      await page.keyboard.type('G')
      await expect(block).not.toHaveText('Last line')
    }
  })

test('a click beside a link with an address edits its text', async ({ page }) => {
  await write(page, 'The [map](the/map.md) is the map of $x$ at $x$\n\nLast')
  const link = page.locator('.rendered-block a')
  const { x, y } = await place(link, 'ap', 'left')
  await page.mouse.click(x, y)
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 7')
})

const formulas = raw`- $q$ is first
- $r$

> A quote
>
> $$
> s = t
> $$

$$
x = y \label{e}
$$

By \eqref{e} and \ref{e} too.

![a](data:image/png;base64,${dot}) ![b](data:image/png;base64,${dot}) and ![c](c.png)

Last`

test('no place on the page is in the middle of a formula, a reference or an image', async ({ page }) => {
  await write(page, formulas)
  await page.locator('#mode').click()
  await expect(page.locator('#mode')).toHaveText('TEXT')
  await expect(page.locator('.rendered-block')).toHaveCount(5)
  await expect(page.locator('.equation-link')).toHaveText(['(2)', '2'])
  const whole = Array.from(
    formulas.matchAll(/\$\$[^$]+\$\$|\$\w\$|\\(?:eq)?ref\{e\}|!\[[^)]+\)/g),
    ({ index, 0: text }) => [index, index + text.length],
  )
  expect(whole).toHaveLength(9)
  // Drag to many places, and see where the selection ends.
  const block = page.locator('.rendered-block')
  await page.mouse.move(5, 5)
  const ends = new Set<string>()
  for (let i = 0; i < 5; i++) {
    const { x, y, width, height } = (await block.nth(i).boundingBox())!
    const from = await page.locator('.cm-activeLine').boundingBox()
    await page.mouse.move(from!.x + 60, from!.y + 10)
    await page.mouse.down()
    for (let row = 0.15; row < 1; row += 0.14)
      for (const column of [0.01, 0.045, 0.3, 0.5, 0.7, 0.99]) {
        await page.mouse.move(x + width * column, y + height * row)
        ends.add((await page.locator('#position').textContent())!)
      }
    await page.mouse.up()
    await page.keyboard.press('Control+End')
    await expect(block).toHaveCount(5)
  }
  const lines = formulas.split('\n')
  const offsets = Array.from(ends, (end) => {
    const [line, column] = end.match(/\d+/g)!.map(Number)
    return lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0) + column - 1
  })
  expect(offsets.length).toBeGreaterThan(10)
  for (const at of offsets)
    expect(
      whole.filter(([from, to]) => from < at && at < to),
      `offset ${at}`,
    ).toEqual([])
})

const note = raw`# A **bold** heading

First paragraph with $x^2$ and *some emphasis* in it. It's a "quoted" word -- with dashes.

- item one
- item *two* $y$
- item three

A second paragraph with $x^2$ and more words. See [a link](https://example.org/x) here.

Last line of source`

const drags: [string, [number, string], [number, string], string][] = [
  ['a few words', [1, 'some'], [1, 'word'], `*some emphasis* in it. It's a "quoted" word`],
  ['a formula', [1, 'with'], [1, 'emphasis'], 'with $x^2$ and *some emphasis*'],
  ['into a list', [1, 'quoted'], [2, 'two'], 'quoted" word -- with dashes.\n\n- item one\n- item *two*'],
  ['a whole list', [2, 'item one'], [2, 'y'], '- item one\n- item *two* $y$'],
  ['a whole heading', [0, 'A '], [1, 'First'], '# A **bold** heading\n\nFirst'],
  [
    'into source',
    [3, 'more'],
    [4, 'Last'],
    'more words. See [a link](https://example.org/x) here.\n\nLast',
  ],
]

for (const vim of [true, false])
  for (const backwards of [false, true])
    test(`dragging selects rendered text ${backwards ? 'backwards' : 'forwards'} ${vim ? 'with' : 'without'} Vim`, async ({
      page,
    }) => {
      await write(page, note)
      if (!vim) {
        await page.locator('#mode').click()
        await expect(page.locator('#mode')).toHaveText('TEXT')
      }
      const blocks = page.locator('.rendered-block, .cm-line:has-text("Last")')
      const layout = () => blocks.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top))
      for (const [name, [from, first], [to, last], text] of drags) {
        await expect(blocks).toHaveCount(5)
        const start = await place(blocks.nth(from), first, 'left')
        const end = await place(blocks.nth(to), last, 'right')
        const [down, up] = backwards ? [end, start] : [start, end]
        const before = await layout()
        await page.mouse.move(down.x, down.y)
        await page.mouse.down()
        await page.mouse.move((down.x + up.x) / 2, (down.y + up.y) / 2, { steps: 4 })
        await page.mouse.move(up.x, up.y, { steps: 4 })
        await expect
          .poll(() => page.evaluate(() => CSS.highlights.has('rendered-selection')), name)
          .toBe(true)
        expect(await layout(), name).toEqual(before)
        await page.mouse.up()
        if (vim) await expect(page.locator('#mode')).toHaveText('VISUAL')
        expect(await page.evaluate(() => CSS.highlights.has('rendered-selection'))).toBe(false)
        expect((await copied(page)).trimEnd(), name).toBe(text)
        await page.keyboard.press('Escape')
        await page.keyboard.press('Control+End')
      }
    })

test('double, triple, Shift and Ctrl clicks select rendered text', async ({ page }) => {
  await write(page, note)
  const second = page.locator('.rendered-block').nth(1)
  const click = async (block: Locator, text: string, options = {}) => {
    const { x, y } = await place(block, text)
    await page.mouse.click(x, y, options)
  }
  await click(second, 'emphasis', { clickCount: 2 })
  await expect(page.locator('#mode')).toHaveText('VISUAL')
  expect(await copied(page)).toBe('emphasis')
  await page.keyboard.type('G')

  await expect(second).toContainText('First')
  await click(second, 'emphasis', { clickCount: 3 })
  await expect(page.locator('#mode')).toHaveText('VISUAL')
  expect((await copied(page)).trimEnd()).toBe(note.split('\n')[2])
  await page.keyboard.type('gg')

  await expect(page.locator('.rendered-block').first()).toContainText('First')
  await page.keyboard.down('Shift')
  const { x, y } = await place(page.locator('.rendered-block').first(), 'paragraph', 'left')
  await page.mouse.click(x, y)
  await page.keyboard.up('Shift')
  await expect(page.locator('#mode')).toHaveText('VISUAL')
  expect(await copied(page)).toBe('# A **bold** heading\n\nFirst ')
  await page.keyboard.type('gg')

  // A second cursor. The first one stays.
  await expect(page.locator('.rendered-block').first()).toContainText('First')
  await page.keyboard.down('Control')
  await click(page.locator('.rendered-block').first(), 'dashes')
  await page.keyboard.up('Control')
  await expect(page.locator('.cm-line', { hasText: 'First paragraph' })).toBeVisible()
  await expect(page.locator('.cm-line', { hasText: '# A **bold**' })).toBeVisible()
})

test('a click keeps the text under the pointer when an equation above it closes', async ({ page }) => {
  // The source of this equation is a lot taller than the equation.
  const rows = '& \\text{a row} \\\\\n'.repeat(2) + '%\n'.repeat(6)
  const part = (i: number) => `Word${i} and more\n\n$$\n\\begin{aligned}\n${rows}\\end{aligned}\n$$`
  await write(page, Array.from({ length: 40 }, (_, i) => part(i)).join('\n\n') + '\n\nLast')
  const word = page.locator('.rendered-block', { hasText: 'Word21 ' })
  // Bring the equation after Word20 to the top. The first render of a long
  // note may still move the page.
  await expect(async () => {
    await page.keyboard.type('305Gzt')
    await expect(word).toBeInViewport({ timeout: 500 })
  }).toPass()
  const { x, y } = (await word.boundingBox())!
  await page.mouse.click(x + 30, y + 10)
  const line = page.locator('.cm-activeLine', { hasText: 'Word21 ' })
  await expect(line).toBeVisible()
  await expect(page.locator('.cm-line', { hasText: 'begin{aligned}' })).toHaveCount(0)
  expect(Math.abs((await line.boundingBox())!.y - y)).toBeLessThan(28)
})

test('a click low in a long paragraph keeps the word under the pointer', async ({ page }) => {
  const words = Array.from({ length: 220 }, (_, i) => `word${100 + i} and more`).join(' ')
  await write(page, 'Above\n\n'.repeat(40) + words + '\n\nBelow'.repeat(40))
  const block = page.locator('.rendered-block', { hasText: 'word100' })
  for (const clicks of [1, 2, 3]) {
    // Start with the paragraph at the top of the window.
    await expect(async () => {
      await page.keyboard.press('Escape')
      await page.keyboard.type('79Gzt')
      expect((await block.boundingBox({ timeout: 500 }))!.y).toBeLessThan(120)
    }).toPass()
    const { x, y } = await place(block, 'word210')
    await page.mouse.click(x, y, { clickCount: clicks })
    const line = page.locator('.cm-line', { hasText: 'word210' })
    await expect(line).toBeVisible()
    // The lines of the source are longer than those of the page.
    expect(Math.abs((await place(line, 'word210')).y - y), `${clicks} clicks`).toBeLessThan(28)
  }
})

test('a render during a drag leaves the selection visible', async ({ page }) => {
  await write(page, 'The first line\n\nThe second line\n\n$$\n\\broken\n$$\n\n$$\ny\n$$')
  await page.keyboard.type('6GAx')
  await page.keyboard.press('Escape')
  const number = page.locator('.rendered-block .equation-number')
  await expect(number).toHaveText('(2)')
  const blocks = page.locator('.rendered-block')
  const from = await place(blocks.nth(0), 'first', 'left')
  const to = await place(blocks.nth(1), 'second', 'right')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y)
  // The note renders again, because the broken equation counts no more.
  await expect(number).toHaveText('(1)')
  const marked = () =>
    page.evaluate(() => [...(CSS.highlights.get('rendered-selection') ?? [])].map(String).join())
  await expect.poll(marked).toMatch(/^first line\s+The second$/)
  await page.mouse.move(to.x + 1, to.y)
  await expect.poll(marked).toMatch(/^first line\s+The second$/)
  await page.mouse.up()
})

test('selected source can be dragged into rendered text', async ({ page }) => {
  await write(page, 'The first and the last\n\nmoved ')
  await page.locator('#mode').click()
  await expect(page.locator('#mode')).toHaveText('TEXT')
  const block = page.locator('.rendered-block')
  const line = page.locator('.cm-line', { hasText: 'moved' })
  await line.dblclick({ position: { x: 20, y: 10 } })
  const from = await place(line, 'moved')
  const to = await place(block, 'last', 'left')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 6, from.y)
  await page.mouse.move(to.x + 40, to.y, { steps: 5 })
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await expect(page.locator('.cm-dropCursor')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('.cm-content')).toContainText('The first and the movedlast')
})

test.describe('with a finger', () => {
  test.use({ hasTouch: true })
  test('a tap edits rendered text, and scrolling leaves it alone', async ({ page }) => {
    await create(page)
    await page.keyboard.insertText(Array(40).fill(paragraphs.proof).join('\n\n'))
    await page.keyboard.press('Control+Home')
    const block = page.locator('.rendered-block').nth(2)
    await expect(block).toBeInViewport()
    const { x, y } = await place(block, 'contraction', 'left')
    const session = await page.context().newCDPSession(page)
    const position = await page.locator('#position').textContent()
    await session.send('Input.synthesizeScrollGesture', { x, y, yDistance: -200, speed: 2000 })
    const scrollTop = () => page.locator('.cm-scroller').evaluate((el) => el.scrollTop)
    await expect.poll(scrollTop).toBeGreaterThan(100)
    await expect(page.locator('#position')).toHaveText(position!)
    const word = await place(block, 'contraction', 'left')
    await page.touchscreen.tap(word.x, word.y)
    const column = paragraphs.proof.indexOf('contraction') + 1
    await expect(page.locator('#position')).toHaveText(`Ln 7, Col ${column}`)
    await expect(page.locator('.cm-content')).toBeFocused()
  })
})
