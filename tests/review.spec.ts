import { devices, expect, test, type Page } from '@playwright/test'
import { connect, open as openNote, repository } from './github'
import { open, text } from './typing'

const measure = `# Measure theory

> [!theorem] Fatou
> Let $f_n \\ge 0$ be measurable.

> [!proof]
> Use monotone convergence.

> [!definition] Null set
> A set of measure zero.

> [!lemma]
> Without a name.

> [!card] What is a Banach space?
> A **complete** normed space.
`
const review = (page: Page) => page.locator('#review')
const question = (page: Page) => review(page).getByRole('heading', { level: 3 })
const answer = (page: Page) => page.getByRole('group', { name: 'Answer' })
const toast = (page: Page) => page.locator('#toast')
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })

async function upload(page: Page, notes: Record<string, string>) {
  const files = Object.entries(notes).map(([name, body]) => ({
    name,
    mimeType: 'text/markdown',
    buffer: Buffer.from(body),
  }))
  await page.locator('#upload').setInputFiles(files)
  await expect(page.locator('#filename')).toHaveText(files.at(-1)!.name)
  await page.locator('.cm-content').focus()
}
/** Run a command of Vim from the note. */
async function run(page: Page, name: string) {
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.type(`:${name}\n`)
}
async function start(page: Page) {
  await run(page, 'review')
  await expect(question(page)).toBeFocused()
}
/** Look at the answer of the card and say how it went. */
async function give(page: Page, title: string, key: string) {
  await expect(question(page)).toHaveText(title)
  await expect(question(page)).toBeFocused()
  await page.keyboard.press('Space')
  await expect(answer(page)).toBeFocused()
  await page.keyboard.press(key)
}
async function end(page: Page) {
  await page.keyboard.press('Escape')
  // Gone, not just hidden. That is when the answers are saved.
  await expect(review(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
}
async function file(page: Page) {
  await openNote(page, 'Review.md')
  return text(page)
}
const day = (date: number) => new Date(2026, 11, date, 10)

test('a review runs by keyboard and ends in a readable note', async ({ page }) => {
  await page.clock.setFixedTime(day(22))
  await open(page)
  await upload(page, { 'Measure.md': measure })
  // Nothing is asked before someone chooses it.
  await run(page, 'review')
  await expect(toast(page)).toContainText('Nothing is in review.')
  await run(page, 'review note')
  await expect(toast(page)).toContainText('This note is in review, with 3 cards. 1 block without a name')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('flashcards')
  await expect(page.getByRole('option').first()).toContainText('Review your cards (3 due)')
  await page.keyboard.press('Enter')

  await expect(question(page)).toHaveText('Fatou')
  await expect(question(page)).toBeFocused()
  await expect(review(page)).toContainText('3 left')
  await expect(review(page)).toContainText('Theorem')
  // Nothing gives the answer away, and no key skips it.
  await page.keyboard.press('3')
  await expect(answer(page)).toBeHidden()
  await page.keyboard.press('Space')
  await expect(answer(page)).toBeFocused()
  await expect(answer(page).locator('.katex')).toBeVisible()
  await expect(answer(page)).not.toContainText('Fatou')
  await expect(page.getByRole('group', { name: 'Proof' })).toBeHidden()
  await page.keyboard.press('Space')
  await expect(page.getByRole('group', { name: 'Proof' })).toContainText('monotone convergence')
  for (const name of [
    'Again, back soon',
    'Hard, back in 1 day',
    'Good, back in 2 days',
    'Easy, back in 8 days',
  ])
    await expect(button(page, name)).toBeVisible()
  await page.keyboard.press('3')

  // What is forgotten comes once more at the end.
  await expect(review(page)).toContainText('2 left')
  await give(page, 'Null set', '1')
  await expect(review(page)).toContainText('2 left')
  await give(page, 'What is a Banach space?', '4')
  await expect(review(page)).toContainText('1 left')
  // Take back the last answer and give another one.
  await expect(question(page)).toHaveText('Null set')
  await page.keyboard.press('u')
  await expect(review(page)).toContainText('2 left')
  await give(page, 'What is a Banach space?', '2')
  await give(page, 'Null set', '3')
  await expect(review(page)).toContainText('That’s it for today')
  await expect(review(page)).toContainText('You went through 3 cards. The next cards come tomorrow.')
  await end(page)

  await run(page, 'review')
  await expect(toast(page)).toContainText('Nothing left for today. The next cards come tomorrow.')
  const lines = (await file(page)).split('\n')
  expect(lines[0]).toBe('# Review')
  expect(
    lines.filter((line) => line.startsWith('- ')).map((line) => line.replace(/ "\w{7} \w{7}"/, '')),
  ).toEqual([
    '- [x] [Measure](Measure.md "all cards")',
    '- [Fatou](Measure.md) · theorem · due 2026-12-24 · 2026-12-22 good',
    '- [Null set](Measure.md) · definition · due 2026-12-23 · 2026-12-22 again good',
    '- [What is a Banach space?](Measure.md) · card · due 2026-12-23 · 2026-12-22 hard',
  ])

  // The next morning, also after a reload.
  await page.clock.setFixedTime(day(23))
  await page.reload()
  await start(page)
  await expect(review(page)).toContainText('2 left')
  await end(page)
  await page.clock.setFixedTime(day(24))
  await start(page)
  await expect(review(page)).toContainText('3 left')
})

test('e opens the note at the block, and undo works at the end, too', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure, 'Other.md': 'Something else' })
  await openNote(page, 'Measure.md')
  await run(page, 'review note')
  await openNote(page, 'Other.md')
  await start(page)
  await give(page, 'Fatou', '3')
  await expect(question(page)).toHaveText('Null set')
  await page.keyboard.press('e')
  await expect(review(page)).toBeHidden()
  await expect(page.locator('#filename')).toHaveText('Measure.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.cm-activeLine')).toHaveText('> [!definition] Null set')

  await start(page)
  await give(page, 'Null set', '3')
  await give(page, 'What is a Banach space?', '3')
  await expect(review(page)).toContainText('You went through 2 cards.')
  await page.keyboard.press('u')
  await expect(question(page)).toHaveText('What is a Banach space?')
  await end(page)
  const saved = await file(page)
  expect(saved).toContain('[Null set]')
  expect(saved).not.toContain('Banach')
})

test('a long answer scrolls before its proof shows, and Tab reaches every button', async ({ page }) => {
  await open(page)
  const long = '> Many words.\n>\n'.repeat(60)
  await upload(page, { 'Long.md': `> [!theorem] Long\n${long}\n> [!proof]\n> Short.\n` })
  await run(page, 'review note')
  await start(page)
  await page.keyboard.press('Space')
  await expect(answer(page)).toBeFocused()
  const scroller = page.locator('.review-page')
  const top = () => scroller.evaluate((el) => el.scrollTop)
  const first = await top()
  await page.keyboard.press('Space')
  await expect.poll(top).toBeGreaterThan(first + 100)
  const proof = page.getByRole('group', { name: 'Proof' })
  await expect(proof).toBeHidden()
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  const rest = () => scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
  await expect.poll(rest).toBeLessThan(2)
  // The keys work after a click beside the answer, too.
  await scroller.click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Shift+Space')
  await expect.poll(rest).toBeGreaterThan(100)
  await page.keyboard.press('Space')
  await expect.poll(rest).toBeLessThan(2)
  await page.keyboard.press('k')
  await expect.poll(rest).toBeGreaterThan(20)
  await page.keyboard.press('j')
  await expect.poll(rest).toBeLessThan(2)
  await expect(proof).toBeHidden()
  await page.keyboard.press('Space')
  await expect(proof).toBeFocused()
  await button(page, /^Hard/).focus()
  await page.keyboard.press('Space')
  await expect(review(page)).toContainText('That’s it for today')
})

test('a note, a folder or a single block goes in and out with one command', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure })
  const label = async (words: string) => {
    await page.keyboard.press('Control+p')
    await page.getByRole('combobox').fill(words)
    const row = await page.getByRole('option').first().textContent()
    await page.keyboard.press('Escape')
    await expect(page.locator('.cm-content')).toBeFocused()
    return row
  }
  await run(page, 'review block')
  await expect(toast(page)).toContainText('Place the cursor in a definition')
  await run(page, '9')
  expect(await label('this block review')).toContain('Add this block to review')
  await run(page, 'review block')
  await expect(toast(page)).toContainText('“Null set” is in review.')
  expect(await label('this block review')).toContain('Take this block out of review')
  await start(page)
  await expect(review(page)).toContainText('1 left')
  await end(page)

  // The notebook has no folders here, so this is everything.
  await run(page, 'review folder')
  await expect(toast(page)).toContainText('Your notebook is in review, with 3 cards.')
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await start(page)
  await expect(review(page)).toContainText('1 left')
  await end(page)
  await run(page, 'review block')
  await expect(toast(page)).toContainText('“Null set” is out of review.')
  await run(page, 'review')
  await expect(toast(page)).toContainText('Nothing is in review.')
  // The review that someone asked for starts, with nothing on top of it.
  await toast(page).getByRole('button', { name: 'Add this note' }).click()
  await expect(question(page)).toHaveText('Fatou')
  await expect(review(page)).toContainText('3 left')
  await expect(toast(page)).toBeEmpty()
  await end(page)

  await page.keyboard.type('G')
  await run(page, 'review card')
  await page.keyboard.type('iWhy?')
  await page.keyboard.press('Escape')
  expect(await text(page)).toMatch(/normed space\.\n\n> \[!card\] Why\?\n> \n/)
  await run(page, 'review everything')
  await expect(toast(page)).toContainText('Use :review alone, or with note')
})

test('new cards come ten a day, unless someone wants more', async ({ page }) => {
  await open(page)
  const many = Array.from({ length: 13 }, (_, i) => `> [!theorem] T${i + 1}\n> Text ${i + 1}\n`)
  await upload(page, { 'Many.md': many.join('\n') })
  await run(page, 'review note')
  await start(page)
  await expect(review(page)).toContainText('10 left')
  for (let i = 1; i <= 10; i++) await give(page, 'T' + i, '4')
  await expect(review(page)).toContainText('The next cards come tomorrow.')
  await button(page, '3 more').click()
  await expect(review(page)).toContainText('3 left')
  await give(page, 'T11', '4')
  await end(page)
  await run(page, 'review')
  await expect(toast(page)).toContainText('Nothing left for today.')
  await toast(page).getByRole('button', { name: '2 more' }).click()
  await expect(question(page)).toHaveText('T12')
})

test('a name reads as it does in the note', async ({ page }) => {
  await open(page)
  const names = ['# of primes', '- $x$ of $x$', '1. Norm']
  const cards = names.map((name) => `> [!theorem] ${name} \\label{${name.length}}\n> Text\n`)
  await upload(page, { 'Names.md': cards.join('\n') })
  await run(page, 'review note')
  await start(page)
  await expect(question(page)).toHaveText('# of primes')
  await expect(question(page).locator('h1, .heading-number')).toHaveCount(0)
  await expect(question(page)).toHaveAccessibleDescription('Theorem Names 3 left')
  await page.keyboard.press('Space')
  await page.keyboard.press('3')
  await expect(question(page)).toContainText('- ')
  await expect(question(page).locator('li')).toHaveCount(0)
})

test('answers are saved when the page closes in the middle', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure })
  await run(page, 'review note')
  await start(page)
  await give(page, 'Fatou', '3')
  await expect(question(page)).toHaveText('Null set')
  await page.reload()
  await start(page)
  await expect(review(page)).toContainText('2 left')
  await expect(question(page)).toHaveText('Null set')
})

test('a card keeps its answers when its name, its note or its folder changes', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure, 'Other.md': 'Something else' })
  await openNote(page, 'Measure.md')
  await run(page, 'review note')
  await start(page)
  await give(page, 'Fatou', '3')
  await end(page)

  // First its text, then its name.
  await page.keyboard.type('4GA Then')
  await page.keyboard.press('Escape')
  await page.keyboard.type('ggjjA lemma')
  await page.keyboard.press('Escape')
  await openNote(page, 'Review.md')
  await expect.poll(() => text(page)).toContain('[Fatou lemma](Measure.md "')
  // To another folder, without the links in other notes.
  await openNote(page, 'Measure.md')
  await run(page, 'rename')
  await page.locator('[name=name]').fill('Analysis/Lebesgue.md')
  await page.locator('[name=links]').uncheck()
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Analysis/Lebesgue.md')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  const saved = await file(page)
  expect(saved).toContain('- [x] [Lebesgue](Analysis/Lebesgue.md "all cards")')
  expect(saved).toMatch(/\[Fatou lemma\]\(Analysis\/Lebesgue\.md "\w+ \w+"\) · theorem · due .* good\n/)
  await start(page)
  await expect(review(page)).toContainText('2 left')
})

test('a card is followed from the start, before anyone opens a review', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure })
  await run(page, 'review note')
  await start(page)
  await give(page, 'Fatou', '3')
  await end(page)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('ggjjA lemma')
  await page.keyboard.press('Escape')
  await openNote(page, 'Review.md')
  await expect.poll(() => text(page)).toContain('[Fatou lemma](Measure.md "')
  await openNote(page, 'Measure.md')
  await page.keyboard.type('4GA Then')
  await page.keyboard.press('Escape')
  await start(page)
  await expect(review(page)).toContainText('2 left')
  await expect(question(page)).toHaveText('Null set')
})

for (const when of ['from the start', 'also after a look at the cards'])
  test(`a folder that moves stays in review, with the answers of each note, ${when}`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(day(22))
    // The same card twice, and names that sort the other way around after the move.
    const card = '> [!theorem] Zorn\n> Text\n'
    const review = `# Review

- [x] [F](F/ "all cards")

## Cards

- [Zorn](F/A.md "aaaaaaa") · theorem · due 2026-12-30 · 2026-12-20 good
- [Zorn](F/B.md "bbbbbbb") · theorem · due 2027-01-30 · 2026-12-20 easy
`
    const github = repository({ 'F/A.md': card, 'F/B.md': card, 'C.md': 'C', 'Review.md': review })
    await github.install(page)
    await connect(page)
    await openNote(page, 'F/A.md')
    if (when === 'also after a look at the cards') {
      await run(page, 'review')
      await expect(toast(page)).toContainText('Nothing left for today.')
    }
    await run(page, 'rename folder')
    await page.locator('[name=name]').fill('G/H')
    await page.keyboard.press('Enter')
    await expect(page.locator('#filename')).toHaveText('G/H/A.md')
    await expect(page.locator('dialog')).toBeHidden()
    const moved = await file(page)
    expect(moved.replace(/ \w{7}"\)/g, '")')).toBe(
      review.replace('[F](F/', '[G/H](G/H/').replaceAll('F/', 'G/H/'),
    )
    await run(page, 'undomove')
    await expect.poll(() => text(page)).toContain('- [x] [F](F/ "all cards")')
    await expect.poll(() => text(page)).toContain('(F/B.md "bbbbbbb')
  })

test('a deleted card that comes back has its answers', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure })
  await run(page, 'review note')
  await start(page)
  await give(page, 'Fatou', '3')
  await end(page)
  await page.keyboard.type('3Gdd')
  await page.keyboard.type('dd')
  // Reviewing the rest tidies up.
  await start(page)
  await give(page, 'Null set', '3')
  await end(page)
  await page.keyboard.type('uu')
  await expect.poll(() => text(page)).toBe(measure)
  await start(page)
  await expect(review(page)).toContainText('1 left')
  await expect(question(page)).toHaveText('What is a Banach space?')
  await end(page)
  const saved = await file(page)
  expect(saved.match(/Fatou/g)).toHaveLength(1)
  expect(saved).not.toContain('gone')
})

test('someone who has moved Review.md hears where the cards are', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure })
  await run(page, 'review note')
  await openNote(page, 'Review.md')
  await run(page, 'rename')
  await page.locator('[name=name]').fill('Math/Cards.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Math/Cards.md')
  await expect(page.locator('dialog')).toBeHidden()
  await openNote(page, 'Measure.md')
  await run(page, 'review')
  await expect(toast(page)).toContainText('Your cards are in Math/Cards.md.')
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(page.locator('#filename')).toHaveText('Math/Cards.md')
  await run(page, 'rename')
  await page.locator('[name=name]').fill('Review.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Review.md')
  await expect(page.locator('dialog')).toBeHidden()
  await start(page)
  await expect(review(page)).toContainText('3 left')
})

test('a line that nobody can read stays, and the review says so', async ({ page }) => {
  await open(page)
  const line = '- [Fatou](Measure.md "abcdefg") · theorem · due someday'
  await upload(page, {
    'Review.md': `My own words\n\n- [x] [Measure](Measure.md "all cards")\n${line}\n`,
    'Measure.md': measure,
  })
  await start(page)
  await expect(review(page)).toContainText('3 left')
  await end(page)
  await expect(toast(page)).toContainText('Line 4 of Review.md can’t be read')
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(page.locator('#filename')).toHaveText('Review.md')
  await expect(page.locator('.cm-activeLine')).toHaveText(line)
  await start(page)
  await give(page, 'Fatou', '3')
  await end(page)
  await expect.poll(() => text(page)).toContain(line)
  expect(await text(page)).toMatch(/^My own words\n/)
  await expect.poll(() => text(page)).toMatch(/\[Fatou\].* good\n/)
})

test('a review becomes one commit, and two devices never clash', async ({ browser, page }) => {
  const github = repository({ 'Measure.md': measure })
  await page.clock.setFixedTime(day(22))
  await github.install(page)
  await connect(page)
  await openNote(page, 'Measure.md')
  const synced = async (on: Page) => {
    await on.keyboard.press('Control+s')
    await expect(on.locator('#status')).toHaveText('Synced')
  }
  await run(page, 'review note')
  await synced(page)
  await expect.poll(() => github.text('Review.md')).toContain('all cards')

  const context = await browser.newContext()
  const other = await context.newPage()
  await other.clock.setFixedTime(day(22))
  await github.install(other)
  await connect(other)
  await openNote(other, 'Measure.md')
  github.writes.length = 0

  // Both answer the first card, and each of them another one.
  await start(page)
  await give(page, 'Fatou', '1')
  await give(page, 'Null set', '3')
  await expect(question(page)).toHaveText('What is a Banach space?')
  await end(page)
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.writes).toEqual(['PUT Review.md'])
  await synced(page)

  await start(other)
  await give(other, 'Fatou', '3')
  await expect(question(other)).toHaveText('Null set')
  await end(other)
  await synced(other)
  await expect
    .poll(() => github.text('Review.md'))
    .toMatch(/\[Fatou\].* 2026-\S+ (again good|good again)\n/)
  expect(github.text('Review.md')).toMatch(/\[Null set\].* good\n/)
  expect(github.writes).toEqual(['PUT Review.md', 'PUT Review.md'])
  expect([...github.tree.keys()].sort()).toEqual(['Measure.md', 'Review.md'])
  await context.close()
})

test('answers sync when someone leaves in the middle', async ({ page }) => {
  const github = repository({
    'Measure.md': measure,
    'Review.md': '- [x] [Measure](Measure.md "all cards")\n',
  })
  await github.install(page)
  await connect(page)
  await openNote(page, 'Measure.md')
  await expect(page.locator('#status')).toHaveText('Synced')
  await start(page)
  await give(page, 'Fatou', '3')
  await expect(question(page)).toHaveText('Null set')
  // A phone may stop the page a moment later.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => github.text('Review.md'), { timeout: 5000 }).toMatch(/\[Fatou\].* good\n/)
})

test('a review leaves the note alone in the reading view, and ends with the plugin', async ({
  page,
}) => {
  await open(page)
  await upload(page, { 'Measure.md': measure })
  await run(page, 'reading')
  await expect(page.locator('.cm-reading')).toBeVisible()
  const command = async (words: string) => {
    await page.keyboard.press('Control+p')
    await page.getByRole('combobox').fill(words)
    await page.keyboard.press('Enter')
  }
  await command('add this note to review')
  await expect(toast(page)).toContainText('with 3 cards')
  await command('review your cards')
  await give(page, 'Fatou', '3')
  await expect(question(page)).toHaveText('Null set')
  await page.keyboard.press('e')
  await expect(page.locator('.cm-reading')).toBeVisible()
  expect(await text(page)).toBe(measure)

  await page.keyboard.press('Control+Shift+E')
  await run(page, 'plugins')
  await page.getByRole('checkbox', { name: /Review cards/ }).uncheck()
  await page.keyboard.press('Escape')
  await run(page, 'review')
  await expect(toast(page)).toContainText('Turn on “Review cards”')
})

test('a message that outlasts the plugin changes nothing', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure.md': measure })
  await run(page, 'review')
  await run(page, 'plugins')
  await page.getByRole('checkbox', { name: /Review cards/ }).uncheck()
  await page.keyboard.press('Escape')
  await toast(page).getByRole('button', { name: 'Add this note' }).click()
  await expect(toast(page)).toBeEmpty()
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill('Review')
  await expect(page.locator('#results [role=option]')).toHaveText([/^Create Review\.md/])
})

test('a phone reviews with taps', async ({ browser }) => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  const context = await browser.newContext(phone)
  const page = await context.newPage()
  await page.goto('./')
  await expect(page.locator('.live-block').first()).toBeVisible()
  await upload(page, { 'Measure.md': measure })
  const command = async (words: string) => {
    await page.locator('#commands').tap()
    await page.getByRole('combobox').fill(words)
    await page.getByRole('option').first().tap()
  }
  await command('add this note to review')
  await expect(toast(page)).toContainText('with 3 cards')
  await command('review your cards')
  await button(page, 'Show the answer').tap()
  await button(page, 'Show the proof').tap()
  await expect(page.getByRole('group', { name: 'Proof' })).toContainText('monotone')
  const sizes = await review(page)
    .getByRole('button')
    .evaluateAll((all) =>
      all.map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
    )
  expect(sizes.length).toBe(7)
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(43.5)
  expect(await review(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(review(page).locator('kbd')).toHaveCount(0)
  await button(page, /^Good/).tap()
  await button(page, 'Show the answer').tap()
  await button(page, /^Again/).tap()
  await button(page, 'Take back the last answer').tap()
  await expect(question(page)).toHaveText('Null set')
  await button(page, 'End the review').tap()
  await expect(review(page)).toBeHidden()
  await context.close()
})
