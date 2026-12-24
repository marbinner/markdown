import { devices, expect, test, type Page } from '@playwright/test'
import { card, cards, commented, opened, saved } from './comments'
import { connect, repository } from './github'
import { open, text as written } from './typing'

const text = String.raw`# Series

Let $a_n$ be a sequence that converges to $0$. Then $\sum a_n$ converges.

$$
\sum_{n=1}^\infty \frac{1}{n^2} = \frac{\pi^2}{6}
$$

This holds for every sequence of real numbers.
`
const remarks = [
  {
    quote: 'Then $\\sum a_n$ converges',
    kind: 'problem' as const,
    text: 'This is false for $a_n = 1/n$.',
    replacement: 'Then $\\sum a_n$ can still diverge',
  },
  {
    quote: '\\sum_{n=1}^\\infty \\frac{1}{n^2} = \\frac{\\pi^2}{6}',
    kind: 'question' as const,
    text: 'Where does this come from?',
  },
  {
    quote: 'every sequence',
    kind: 'suggestion' as const,
    text: 'Say *which* sequences.',
    replacement: 'each bounded sequence',
  },
]
const content = (page: Page) => page.locator('.cm-content')
async function start(page: Page) {
  await commented(page, 'Series.md', text, remarks)
  await expect(content(page)).toBeFocused()
}
const toast = (page: Page) => page.locator('#toast')

/** How far the line under a passage is from its text, on each side. */
function distance(page: Page, words: string) {
  return page.evaluate((words) => {
    const walker = document.createTreeWalker(
      document.querySelector('.cm-content')!,
      NodeFilter.SHOW_TEXT,
    )
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      const at = node.data.indexOf(words)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + words.length)
      const a = range.getBoundingClientRect()
      const gaps = Array.from(document.querySelectorAll('.comment-marks i'), (mark) => {
        const b = mark.getBoundingClientRect()
        return Math.max(
          Math.abs(a.left - b.left),
          Math.abs(a.right - b.right),
          Math.max(0, a.bottom - b.bottom),
          b.bottom - a.bottom - 6,
        )
      })
      return Math.min(...gaps)
    }
    return Infinity
  }, words)
}

/** How far one side of an element is from that of a line. New lines replace them all the time. */
const apart = (page: Page, side: 'left' | 'right', selector: string, line: number) =>
  page.evaluate(
    ({ side, selector, line }) => {
      const mark = document.querySelectorAll('.comment-marks i')[line]
      const el = document.querySelector(selector)
      if (!mark || !el) return Infinity
      return Math.abs(mark.getBoundingClientRect()[side] - el.getBoundingClientRect()[side])
    },
    { side, selector, line },
  )

test('comments stand beside the text, next to an underlined passage', async ({ page }) => {
  await start(page)
  await expect(card(page, 'This is false for')).toBeVisible()
  await expect(card(page, 'Where does this come from?')).toBeVisible()
  await expect(cards(page).locator('em')).toHaveText('which')
  await expect(page.locator('.comment-marks i')).toHaveCount(3)
  // One passage is rendered, and its line is there, too. The next one has a formula in it.
  await expect.poll(() => distance(page, 'every sequence')).toBeLessThan(3)
  const equation = '.cm-content .katex-display .katex-base:last-child'
  await expect.poll(() => apart(page, 'right', equation, 1)).toBeLessThan(3)
  // The cards do not cover the text or each other.
  // They may still be on their way to their places.
  await expect(async () => {
    const right = await content(page).evaluate((el) => el.getBoundingClientRect().right)
    let bottom = 0
    for (const each of await cards(page).all()) {
      const box = (await each.boundingBox())!
      expect(box.x).toBeGreaterThan(right)
      expect(box.y).toBeGreaterThanOrEqual(bottom)
      bottom = box.y + box.height
    }
  }).toPass({ timeout: 5000 })
  // The same on the source.
  await page.keyboard.type('G')
  await page.keyboard.type('k')
  await expect(page.locator('.cm-line', { hasText: 'This holds for' })).toBeVisible()
  await expect.poll(() => distance(page, 'every sequence')).toBeLessThan(3)
  expect(await written(page)).toBe(text)
})

test('the keyboard goes from comment to comment, accepts and dismisses them', async ({ page }) => {
  await start(page)
  await page.keyboard.type(']c')
  await expect(opened(page)).toContainText('This is false')
  await expect(content(page)).toBeFocused()
  await page.keyboard.type(']c')
  await expect(opened(page)).toContainText('Where does')
  await page.keyboard.type(']c')
  await expect(opened(page)).toContainText('Say which')
  await page.keyboard.type(']c')
  await expect(toast(page)).toHaveText('There are no comments below')
  await page.keyboard.type('[c')
  await expect(opened(page)).toContainText('Where does')
  await page.keyboard.type('[c')
  await expect(opened(page)).toContainText('This is false')

  // Accepting is one step, which an undo takes back together with the comment.
  await page.keyboard.type(' vy')
  const changed = text.replace(remarks[0].quote, remarks[0].replacement!)
  await expect.poll(() => written(page)).toBe(changed)
  await expect(cards(page)).toHaveCount(2)
  await page.keyboard.type('u')
  await expect.poll(() => written(page)).toBe(text)
  await expect(cards(page)).toHaveCount(3)
  await page.keyboard.press('Control+r')
  await expect.poll(() => written(page)).toBe(changed)
  await expect(cards(page)).toHaveCount(2)
  await page.keyboard.type('u')
  await expect(cards(page)).toHaveCount(3)

  // With nothing at the cursor or below it, the nearest one above opens.
  await page.keyboard.type('Go')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+.')
  await expect(card(page, 'Say which')).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.type('u')
  // On a card, single letters are enough.
  await page.keyboard.type('gg')
  await page.keyboard.press('Control+.')
  await expect(opened(page)).toBeFocused()
  await page.keyboard.press('n')
  await expect(card(page, 'Where does')).toBeFocused()
  await page.keyboard.press('d')
  await expect(card(page, 'Say which')).toBeFocused()
  await expect(cards(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(cards(page)).toHaveCount(3)
  await page.keyboard.press('a')
  await expect.poll(() => written(page)).toBe(text.replace('every sequence', 'each bounded sequence'))
  await expect(card(page, 'Where does')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(content(page)).toBeFocused()

  await page.keyboard.type(':comment clear\n')
  await expect(cards(page)).toHaveCount(0)
  await expect(page.locator('.comment-marks i')).toHaveCount(0)
  await expect(toast(page)).toContainText('2 comments dismissed')
})

test('with less room, a comment opens below its passage', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await start(page)
  await expect(cards(page).first()).toBeHidden()
  const words = page.locator('.live-block p', { hasText: 'This holds for' })
  await words.click({ position: { x: 150, y: 12 } })
  await expect(opened(page)).toBeVisible()
  await expect(opened(page)).toContainText('Say which')
  await expect(opened(page)).toContainText('3 of 3')
  await page.keyboard.press('Escape')
  await expect(opened(page)).toHaveCount(0)
  // The next one is next to where the last one was.
  await page.keyboard.type('[c')
  await expect(opened(page)).toContainText('Where does')
  await page.getByRole('button', { name: 'Previous comment' }).last().click()
  await expect(opened(page)).toContainText('This is false')
  await expect(content(page)).toBeFocused()
  // Whoever writes or selects something needs to see the text.
  await page.keyboard.type('i')
  await expect(opened(page)).toHaveCount(1)
  await page.keyboard.type('So ')
  await expect(opened(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.type('gg')
  await words.dblclick({ position: { x: 150, y: 12 } })
  await expect(page.locator('.cm-selectionBackground').first()).toBeVisible()
  await expect(opened(page)).toHaveCount(0)
})

test('a click on the last line shows all of its card', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 500 })
  const long = 'First words\n\n' + 'Another paragraph.\n\n'.repeat(8) + 'The last words'
  await commented(page, 'Low.md', long, [
    { quote: 'last words', kind: 'question', text: 'Why?\n\nAnd how?\n\nAnd when?' },
  ])
  const words = page.locator('.live-block p', { hasText: 'The last words' })
  await words.click({ position: { x: 60, y: 12 } })
  await expect(opened(page)).toContainText('And when?')
  const hidden = async () => {
    const [box, area] = await Promise.all([
      opened(page).boundingBox(),
      page.locator('.cm-scroller').boundingBox(),
    ])
    return box!.y + box!.height - area!.y - area!.height
  }
  await expect.poll(hidden).toBeLessThan(0)
})

test('a card also shows with long lines that do not wrap', async ({ page }) => {
  const long = 'Some ' + 'more words '.repeat(60) + 'reach the end.\n\nA short line.\n'
  await commented(page, 'Long.md', long, [
    { quote: 'the end', kind: 'question', text: 'Which end?' },
    { quote: 'short line', kind: 'suggestion', text: 'Say more.' },
  ])
  await expect(page.locator('.comments.beside')).toBeVisible()
  await page.keyboard.type(':togglewrap\n')
  await expect(page.locator('.comments.beside')).toHaveCount(0)
  for (const words of ['Which end?', 'Say more.']) {
    await page.keyboard.type(']c')
    await expect(opened(page)).toContainText(words)
    await expect(opened(page)).toBeInViewport({ ratio: 1 })
  }
  await page.keyboard.type(':togglewrap\n')
  await expect(page.locator('.comments.beside')).toBeVisible()
})

test('links in a comment open with a click or Enter', async ({ page }) => {
  const linked = '# Top\n\nSee [this](Other.md) first.\n\nThe end.\n'
  await commented(page, 'Links.md', linked, [
    { quote: 'The end', kind: 'question', text: 'As in [Lemma 2](Lemma.md)?' },
    { quote: 'Other.md', kind: 'question', text: 'Is it there?' },
  ])
  // The address does not show, so its paragraph gets the line.
  await expect.poll(() => apart(page, 'left', '.cm-content p', 0)).toBeLessThan(2)

  const link = cards(page).getByRole('link', { name: 'Lemma 2' })
  await link.click()
  await expect(toast(page)).toHaveText('There is no note called Lemma.md')
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.cm-reading')).toBeVisible()
  await page.keyboard.press('Control+.')
  await expect(card(page, 'Is it there?')).toBeFocused()
  await page.keyboard.press('n')
  await expect(card(page, 'As in')).toBeFocused()
  await expect(toast(page)).toBeHidden()
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(toast(page)).toHaveText('There is no note called Lemma.md')
})

test('a comment follows its passage and tells when that has changed', async ({ page }) => {
  await start(page)
  await page.keyboard.type('OSome new line')
  await page.keyboard.press('Escape')
  await page.keyboard.type('/every\n')
  await expect(opened(page)).toContainText('Say which')
  await expect(opened(page).getByRole('button', { name: 'Accept' })).toBeVisible()
  await page.keyboard.type('ciwany')
  await page.keyboard.press('Escape')
  await expect(opened(page)).toContainText('This passage has changed since.')
  await expect(opened(page).getByRole('button', { name: 'Accept' })).toBeHidden()
  await expect(page.locator('#status')).toContainText('Saved')

  await page.reload()
  await expect(content(page)).toBeFocused()
  await expect(page.locator('.comment.drawn')).toHaveCount(3)
  await expect.poll(() => distance(page, 'any sequence')).toBeLessThan(3)
  // Without its passage, a comment has nothing to say. It comes back with the text.
  await page.keyboard.type('/holds\n')
  await page.keyboard.type('dd')
  await expect(cards(page)).toHaveCount(2)
  await page.keyboard.type('u')
  await expect(cards(page)).toHaveCount(3)
  // Also after most of the note was gone, up to the middle of a passage.
  await page.keyboard.type('gg0d/quence of\n')
  await expect(cards(page)).toHaveCount(0)
  await page.keyboard.type('OMore')
  await page.keyboard.press('Escape')
  await page.keyboard.type('uu')
  await expect(cards(page)).toHaveCount(3)
})

test('comments stay with a note that gets another name and go with one that is deleted', async ({
  page,
}) => {
  await start(page)
  await page.keyboard.type(':rename\n')
  await page.getByRole('textbox', { name: 'File name' }).fill('Analysis/Series')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Analysis/Series.md')
  await expect(cards(page)).toHaveCount(3)
  await expect.poll(() => saved(page, 'Analysis/Series.md')).toBe(3)
  await page.reload()
  await expect(content(page)).toBeFocused()
  await expect(cards(page)).toHaveCount(3)

  await page.keyboard.type(':remove\n')
  await page.getByRole('button', { name: 'Delete note' }).click()
  await expect(cards(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(cards(page)).toHaveCount(3)

  await page.keyboard.type(':remove\n')
  await page.getByRole('button', { name: 'Delete note' }).click()
  await expect(cards(page)).toHaveCount(0)
  await expect(page.locator('#status')).toContainText('Saved')
  await page.reload()
  await expect(content(page)).toBeFocused()
  await expect.poll(() => saved(page, 'Analysis/Series.md')).toBe(0)
})

test('a comment that is dismissed in one window is gone in the other', async ({ page, context }) => {
  await start(page)
  const other = await context.newPage()
  await open(other)
  await expect(cards(other)).toHaveCount(3)
  await card(other, 'Where does').getByRole('button', { name: 'Dismiss' }).click()
  await expect(cards(other)).toHaveCount(2)
  await expect(cards(page)).toHaveCount(2)
  await other.reload()
  await expect(cards(other)).toHaveCount(2)
})

test('comments go to a file of their own and follow what comes from the repository', async ({
  page,
}) => {
  const repo = repository()
  await repo.install(page)
  await start(page)
  await connect(page)
  await expect.poll(() => repo.text('Series.md')).toBe(text)
  await expect.poll(() => repo.writes).toContain('PUT Series.md')
  await expect
    .poll(() => repo.text('.markdown/comments.json'))
    .toContain(JSON.stringify(remarks[0].quote))
  expect([...repo.tree.keys()].filter((path) => !path.endsWith('.md'))).toEqual([
    '.markdown/comments.json',
  ])

  const changed = 'New first line.\n\n' + text.replace('real numbers', 'complex numbers')
  repo.set('Series.md', changed)
  await content(page).focus()
  await page.keyboard.type(':sync\n')
  await expect.poll(() => written(page)).toBe(changed)
  await expect(cards(page)).toHaveCount(3)
  await page.keyboard.type('G')
  await expect.poll(() => distance(page, 'every sequence')).toBeLessThan(3)
  // Without its passage, a comment goes away.
  repo.set('Series.md', changed.replace(remarks[0].quote, 'It is bounded'))
  await page.keyboard.type(':sync\n')
  await expect(cards(page)).toHaveCount(2)
})

test('people can read and dismiss comments in the reading view', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await start(page)
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.cm-reading')).toBeVisible()
  await page
    .locator('.live-block p', { hasText: 'This holds for' })
    .click({ position: { x: 150, y: 12 } })
  await expect(opened(page)).toContainText('Say which')
  await expect(opened(page)).toContainText('Replace with')
  // The buttons in the corner do not cover the card.
  const edit = page.getByRole('button', { name: 'Edit', exact: true })
  await expect(edit).toBeHidden()
  await expect(opened(page).getByRole('button', { name: 'Accept' })).toBeHidden()
  await page.keyboard.press('Control+.')
  await expect(opened(page)).toBeFocused()
  await page.keyboard.press('a')
  await expect(toast(page)).toContainText('Go back to editing')
  await page.keyboard.press('d')
  await expect(cards(page)).toHaveCount(2)
  await expect(opened(page)).toContainText('Where does')
  await expect(opened(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(opened(page)).toHaveCount(0)
  await expect(content(page)).toBeFocused()
  await expect(edit).toBeVisible()
  expect(await written(page)).toBe(text)
})

test('turning the plugin off hides comments and keeps them', async ({ page }) => {
  await start(page)
  await page.keyboard.type(':plugins\n')
  await page.getByRole('checkbox', { name: 'Comments', exact: true }).uncheck()
  await page.keyboard.press('Escape')
  await expect(page.locator('.comments')).toHaveCount(0)
  await expect(page.locator('#source')).not.toHaveClass(/commented/)
  await page.keyboard.type(':comment\n')
  await expect(toast(page)).toContainText('Turn on “Comments”')
  await page.keyboard.type(':plugins\n')
  await page.getByRole('checkbox', { name: 'Comments', exact: true }).check()
  await page.keyboard.press('Escape')
  await expect(cards(page)).toHaveCount(3)
  await expect(page.locator('#source')).toHaveClass(/commented/)
})

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
test.describe('on a phone', () => {
  test.use({ ...phone })
  test('a tap opens a comment with buttons for fingers', async ({ page }) => {
    await commented(page, 'Series.md', text, remarks)
    await page
      .locator('.live-block p', { hasText: 'This holds for' })
      .tap({ position: { x: 150, y: 12 } })
    await expect(opened(page)).toContainText('Say which')
    const visible = async () => {
      const [box, area] = await Promise.all([
        opened(page).boundingBox(),
        page.locator('.cm-scroller').boundingBox(),
      ])
      return box!.y + box!.height <= area!.y + area!.height && box!.x + box!.width <= area!.width
    }
    await expect.poll(visible).toBe(true)
    for (const button of await opened(page).getByRole('button').all()) {
      const box = (await button.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }
    await opened(page).getByRole('button', { name: 'Accept' }).tap()
    await expect.poll(() => written(page)).toContain('each bounded sequence')
    await expect(cards(page)).toHaveCount(2)
  })

  test('the keyboard stays away after a tap on the card', async ({ page }) => {
    await commented(page, 'Series.md', text, remarks)
    const passage = page.locator('.live-block p', { hasText: 'This holds for' })
    for (const name of ['Close', 'Dismiss']) {
      await passage.tap({ position: { x: 150, y: 12 } })
      await opened(page).locator('.comment-body').tap()
      await opened(page).getByRole('button', { name }).tap()
      await expect(opened(page)).toHaveCount(0)
      await expect(content(page)).not.toBeFocused()
      // The next tap opens it again.
      await page.locator('.live-block .katex-display').tap()
      await expect(opened(page)).toContainText('Where does')
      await opened(page).getByRole('button', { name: 'Close' }).tap()
    }
    await expect(page.locator('#comment-count')).toHaveText('2')
  })

  test('the keyboard stays away from a comment until the next tap', async ({ page }) => {
    await commented(page, 'Series.md', text, remarks)
    const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    test.skip(!touch, 'This browser does not imitate a touch screen')
    const place = { x: 150, y: 12 }
    // As always, a tap beside an open card only closes that.
    const closeCard = async () => {
      await page
        .locator('.cm-activeLine')
        .first()
        .tap({ position: { x: 40, y: 12 } })
      await expect(opened(page)).toHaveCount(0)
    }
    await page.locator('.live-block p', { hasText: 'This holds for' }).tap({ position: place })
    await expect(opened(page)).toContainText('Say which')
    await expect(content(page)).not.toBeFocused()
    await closeCard()
    await expect(content(page)).not.toBeFocused()
    // Now the passage is there to write.
    await page.locator('.cm-activeLine').tap({ position: place })
    await expect(opened(page)).toContainText('Say which')
    await expect(content(page)).toBeFocused()
    // Another comment is for reading again.
    await closeCard()
    await page.locator('.live-block .katex-display').tap()
    await expect(opened(page)).toContainText('Where does')
    await expect(content(page)).not.toBeFocused()
    // Text without a comment is for writing at once.
    await closeCard()
    await page.locator('.live-block h1').tap()
    await expect(content(page)).toBeFocused()
  })
})
