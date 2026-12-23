import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { ask, enterKey, open, router, writeNote } from './agentMock'
import { put, written } from './typing'

async function start(page: Page, text: string) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page
    .locator('#upload')
    .setInputFiles({ name: 'Note.md', mimeType: 'text/markdown', buffer: Buffer.from(text) })
  await expect(page.locator('#filename')).toHaveText('Note.md')
  await page.locator('.cm-content').focus()
}
async function run(page: Page, command: string) {
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}
async function switchPlugin(page: Page, name: string, on: boolean) {
  await run(page, 'plugins')
  await page.getByRole('checkbox', { name }).setChecked(on)
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
}
async function exported(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), run(page, 'export html')])
  return readFile((await file.path())!, 'utf8')
}
const names = (page: Page) => page.locator('.live-block .callout-name')
const outline = (page: Page) => page.locator('#outline .section-link')

const theorems = String.raw`Start with \ref{thm:fatou}.

# Results

> [!definition] Simple
> Text

> [!theorem] Fatou \label{thm:fatou}
> Let $x$ and
>
> $$a \label{eq}$$

> [!proof]
> ## Step
>
> By \eqref{eq}.

End`

test('theorem blocks are numbered, stay out of the outline and can be referred to', async ({ page }) => {
  await start(page, theorems)
  await page.keyboard.type('G')
  await expect(names(page)).toHaveText(['Definition 1 (Simple). ', 'Theorem 2 (Fatou). ', 'Proof. '])
  await expect(page.locator('.live-block .equation-number')).toHaveText('(1)')
  await expect(page.locator('.proof-end')).toHaveCount(1)
  await expect(outline(page)).toHaveText(['1 Results'])
  const reference = page.locator('.live-block .equation-link', { hasText: '2' })
  await reference.click({ modifiers: ['ControlOrMeta'] })
  await expect(page.locator('.cm-activeLine')).toHaveText('> [!theorem] Fatou \\label{thm:fatou}')
  // Its source is an ordinary block. The others keep their numbers.
  await expect(names(page)).toHaveText(['Definition 1 (Simple). ', 'Proof. '])
  await page.keyboard.type('gggf')
  await expect(page.locator('#toast')).toContainText('Place the cursor on a link')
  await page.keyboard.type('fmgf')
  await expect(page.locator('.cm-activeLine')).toContainText('[!theorem]')
  await run(page, 'numbered')
  await page.keyboard.type('G')
  await expect(names(page)).toHaveText(['Definition (Simple). ', 'Theorem (Fatou). ', 'Proof. '])
})

test('turning the plugin off and on redraws the note and leaves nothing behind', async ({ page }) => {
  await start(page, theorems)
  await page.keyboard.type('G')
  await expect(names(page)).toHaveCount(3)
  const styled = () =>
    page.evaluate(() =>
      [...document.styleSheets].some((sheet) =>
        [...sheet.cssRules].some((rule) => rule.cssText.includes('.callout')),
      ),
    )
  expect(await styled()).toBe(true)
  await switchPlugin(page, 'Theorems and notes', false)
  await expect(names(page)).toHaveCount(0)
  await expect(page.locator('.live-block blockquote').first()).toContainText('[!definition] Simple')
  expect(await styled()).toBe(false)
  expect(await exported(page)).not.toContain('callout')
  await switchPlugin(page, 'Theorems and notes', true)
  await expect(names(page)).toHaveCount(3)
  expect(await styled()).toBe(true)
})

test('exports keep the design of the blocks and leave out what only helps while writing', async ({
  page,
}) => {
  await start(
    page,
    '---\ntitle: "Measure & integral"\nsecret: 1\n---\n\n# Intro\n\n' +
      '> [!theorem] \\label{a}\n> Text\n\n- [x] Done\n\nBy \\ref{a}',
  )
  await page.keyboard.type('G')
  await expect(page.locator('.live-block .front-matter')).toContainText('secret: 1')
  await expect(outline(page)).toHaveText(['1 Intro'])
  const html = await exported(page)
  expect(html).toContain('<title>Measure &amp; integral</title>')
  expect(html).not.toContain('secret')
  expect(html).toMatch(/\.callout\s*\{/)
  expect(html).toMatch(/\.task-box\s*\{/)
  expect(html).toContain('id="equation:a"')
  expect(html).toContain('href="#equation:a"')

  await page.emulateMedia({ media: 'print' })
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')))
  const paper = page.locator('body > article')
  await expect(paper.locator('.callout')).toHaveCSS('font-style', 'italic')
  await expect(paper.locator('.task-box')).toHaveAttribute('aria-checked', 'true')
  await expect(paper).not.toContainText('secret')
})

test('front matter opens its source, which stays quiet', async ({ page }) => {
  await start(page, '---\ntitle: Lecture\n---\n\nText\n\nEnd')
  await page.keyboard.type('G')
  await page.locator('.front-matter').click()
  const line = page.locator('.cm-line', { hasText: 'title: Lecture' })
  await expect(line).toBeVisible()
  const weight = () => line.evaluate((el) => getComputedStyle(el.querySelector('span') ?? el).fontWeight)
  expect(await weight()).toBe('400')
  await switchPlugin(page, 'Front matter', false)
  expect(await weight()).toBe('700')
  await page.keyboard.type('G')
  await expect(page.locator('.live-block h2')).toHaveText('1 title: Lecture')
})

const list = `Top

- [ ] Same
- [ ] Same

  - [x] Same

> 1. Text
>
> 2. [ ] Same

End`
const boxes = (page: Page) => page.locator('.live-block .task-box')
const ticks = (page: Page) =>
  boxes(page).evaluateAll((all) => all.map((box) => box.getAttribute('aria-checked') === 'true'))
const position = (page: Page) => page.locator('#position').textContent()

test('a click ticks the right box without moving the cursor or showing the source', async ({ page }) => {
  await start(page, list)
  await expect(boxes(page)).toHaveCount(4)
  const before = await position(page)
  // Watch for source that shows up, if only for a moment.
  await page.evaluate(() => {
    const watch = window as unknown as { shown: string[] }
    watch.shown = []
    new MutationObserver(() => {
      for (const line of document.querySelectorAll('.cm-line'))
        if (line.textContent?.includes('Same')) watch.shown.push(line.textContent)
    }).observe(document.querySelector('.cm-content')!, { childList: true, subtree: true })
  })
  await boxes(page).nth(1).click()
  await boxes(page).nth(3).click()
  await boxes(page).nth(2).click()
  expect(await ticks(page)).toEqual([false, true, false, true])
  expect(await position(page)).toBe(before)
  expect(await page.evaluate(() => (window as unknown as { shown: string[] }).shown)).toEqual([])
  // Vim goes to each change that it takes back.
  await page.keyboard.type('u')
  await expect(page.locator('.cm-activeLine')).toHaveText('  - [x] Same')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-activeLine')).toHaveText('> 2. [ ] Same')
  await page.keyboard.type('gg')
  await expect(boxes(page)).toHaveCount(4)
  expect(await ticks(page)).toEqual([false, true, true, false])

  // The words next to a box still open the source, at that place.
  await page.locator('.live-block li', { hasText: 'Same' }).last().click()
  await expect(page.locator('.cm-activeLine')).toHaveText('> 2. [ ] Same')
  await page.keyboard.type('gg')
  await expect(boxes(page)).toHaveCount(4)
  await boxes(page)
    .first()
    .click({ modifiers: ['Shift'] })
  await expect(page.locator('.cm-line', { hasText: '- [ ] Same' }).first()).toBeVisible()
})

test('a box works right after a note opens and while other edits are drawn', async ({ page }) => {
  await start(page, list)
  await expect(boxes(page)).toHaveCount(4)
  await run(page, 'e Other')
  await expect(page.locator('#filename')).toHaveText('Other.md')
  await page.keyboard.type('i- [x] Other')
  await page.keyboard.press('Escape')
  await run(page, 'previous')
  await expect(page.locator('#filename')).toHaveText('Note.md')
  await boxes(page).first().click()
  await expect.poll(() => ticks(page)).toEqual([true, false, true, false])
  // Both in one go, so that the note cannot be drawn in between.
  await page.keyboard.type('A')
  await page.evaluate(async () => {
    document.execCommand('insertText', false, ' changed')
    await Promise.resolve()
    const at = { bubbles: true, cancelable: true }
    const box = document.querySelector<HTMLElement>('.live-block .task-box')!
    box.dispatchEvent(new MouseEvent('mousedown', at))
    box.dispatchEvent(new MouseEvent('click', at))
  })
  await expect.poll(() => ticks(page)).toEqual([false, false, true, false])
  await expect(page.locator('.cm-line').first()).toHaveText('Top changed')
})

test('a box in a note that was open before works at once, and the rest stays drawn', async ({
  page,
}) => {
  await start(page, list + '\n\nMore')
  await expect(boxes(page)).toHaveCount(4)
  await run(page, 'e Other')
  await expect(page.locator('#filename')).toHaveText('Other.md')
  // Click as soon as the note is back, before it is drawn again.
  await page.evaluate(() => {
    const page = window as unknown as {
      blocks: number[]
      markdownEditor: { subscribe(listener: (event: { type: string }) => void): void }
    }
    const count = () => page.blocks.push(document.querySelectorAll('.live-block').length)
    page.blocks = []
    page.markdownEditor.subscribe(({ type }) => {
      if (type !== 'note.opened') return
      queueMicrotask(() => {
        const box = document.querySelectorAll<HTMLElement>('.live-block .task-box')[3]
        const at = { bubbles: true, cancelable: true }
        count()
        box.dispatchEvent(new MouseEvent('mousedown', at))
        box.dispatchEvent(new MouseEvent('click', at))
        count()
      })
    })
  })
  await run(page, 'previous')
  await expect.poll(() => ticks(page)).toEqual([false, false, true, true])
  // Only the block with the box may show its source for a moment.
  const [before, after] = await page.evaluate(() => (window as unknown as { blocks: number[] }).blocks)
  expect(after).toBe(before - 1)
})

test('a tick leaves the equation that is being written alone', async ({ page }) => {
  await start(page, 'Top\n\n- [ ] Before\n\nHere\n\n- [ ] After\n\n$$z$$')
  await page.keyboard.type('4jo')
  await page.keyboard.press('Enter')
  await page.keyboard.type('$$')
  await page.keyboard.press('Enter')
  await page.keyboard.type('x^2')
  const preview = page.locator('.math-preview .katex-html')
  await expect(preview).toHaveText('x2')
  await boxes(page).first().click()
  await boxes(page).last().click()
  // The rest of the note must not become part of the equation.
  await page.keyboard.type('+y')
  await expect(preview).toHaveText('x2+y')
  expect(await ticks(page)).toEqual([true, true])
})

test('the keyboard ticks the item at the cursor and makes new tasks', async ({ page }) => {
  await start(page, list)
  const line = page.locator('.cm-activeLine')
  await page.keyboard.type('2jw k')
  await expect(line).toHaveText('- [x] Same')
  await run(page, 'check')
  await expect(line).toHaveText('- [ ] Same')
  await page.keyboard.type('G4k k')
  await expect(line).toHaveText('> 1. [ ] Text')
  await page.keyboard.type('u')
  await expect(line).toHaveText('> 1. Text')
  await page.keyboard.type('gg k')
  await expect(page.locator('#toast')).toContainText('Place the cursor on a list item')
  await expect(line).toHaveText('Top')
})

test('a command inserts a theorem with the cursor in it', async ({ page }) => {
  await start(page, 'Before\n\n\n\nAfter')
  await page.keyboard.type('2j')
  await run(page, 'theorem lemma')
  await expect(page.locator('.cm-activeLine')).toHaveText('>')
  await page.keyboard.type('ALet $x$')
  await page.keyboard.press('Escape')
  await page.keyboard.type('G')
  await expect(names(page)).toHaveText(['Lemma 1. '])
  await expect(page.locator('.live-block .callout .katex')).toHaveCount(1)
  await expect(page.locator('.cm-activeLine')).toHaveText('After')
})

test('what a command inserts in normal mode leaves the text around it whole', async ({ page }) => {
  await start(page, 'A sentence that ends.\nIts second line.\n\nNext')
  await page.keyboard.type('fq')
  await run(page, 'theorem proof')
  const sentence = 'A sentence that ends.\nIts second line.\n\n'
  const proof = '> [!proof] \n> ‸\n'
  await expect.poll(() => written(page)).toBe(sentence + proof + '\nNext')
  await page.keyboard.type('G$')
  await run(page, 'theorem proof')
  await expect
    .poll(() => written(page))
    .toBe(sentence + proof.replace('‸', '') + '\nNext\n\n' + proof + '\n')
  // Between two characters, it goes right there.
  await put(page, 'One‸ two')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('insert a theorem')
  await page.keyboard.press('Enter')
  await expect.poll(() => written(page)).toBe('One\n\n> [!theorem] \n> ‸\n\n two')
})

test('an inserted block does not join the one above it', async ({ page }) => {
  await start(page, '> [!theorem] First\n> Text\n')
  await page.keyboard.type('G')
  await run(page, 'theorem proof')
  await page.keyboard.type('AClear')
  await page.keyboard.press('Escape')
  await page.keyboard.type('G')
  await expect(names(page)).toHaveText(['Theorem 1 (First). ', 'Proof. '])
})

test('emphasis stands out in the italics of a theorem, too', async ({ page }) => {
  await start(
    page,
    'Top\n\n> [!theorem] The *name*\n> Some *words*\n>\n> > [!definition]\n> > An *idea*\n\n*End*',
  )
  const style = (text: string) => page.locator('.live-block em', { hasText: text })
  await expect(style('name')).toHaveCSS('font-style', 'italic')
  await expect(style('words')).toHaveCSS('font-style', 'normal')
  await expect(style('idea')).toHaveCSS('font-style', 'italic')
  await expect(style('End')).toHaveCSS('font-style', 'italic')
})

test('chat replies use the same blocks, and boxes in them are only a picture', async ({ page }) => {
  const { errors } = await router(page, ['> [!lemma] Zorn\n> Text\n\n- [x] Done'])
  await writeNote(page, 'Math', 'Text')
  await open(page)
  await enterKey(page)
  await ask(page, 'Prove it')
  const reply = page.locator('.chat-reply article')
  await expect(reply.locator('.callout-name')).toHaveText('Lemma (Zorn). ')
  await reply.locator('.task-box').click()
  await expect(reply.locator('.task-box')).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await switchPlugin(page, 'Theorems and notes', false)
  await expect(reply.locator('blockquote')).toContainText('[!lemma] Zorn')
  expect(errors).toEqual([])
})
