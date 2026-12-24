import { devices, expect, test, type Page } from '@playwright/test'
import { close, enterKey, key, open, router, writeNote } from './agentMock'

const stream = 'Stream of thought.md'
const toast = (page: Page) => page.locator('#toast')
const chat = (page: Page) => page.locator('#chat')
const filename = (page: Page) => page.locator('#filename')
const pill = (page: Page) => page.getByRole('button', { name: /^Sort into my notes/ })
/** What the page says while the agent works. */
const work = (page: Page) => page.locator('.stream-work')
const archive = (page: Page) => page.locator('#stream-archive')
type Requests = Awaited<ReturnType<typeof router>>['requests']
const sent = (requests: Requests, at = -1) =>
  (requests.at(at)!.messages.findLast(({ role }) => role === 'user')!.content as { text: string }[])
    .map(({ text }) => text)
    .join('\n')
const file = (thoughts: number[], path: string, text: string, section?: string): [string, object] => [
  'file_thoughts',
  { thoughts, path, text, ...(section && { section }) },
]
/** What every note says, as it is saved. */
const notes = (page: Page) =>
  page.evaluate(async () => {
    const [{ name }] = await indexedDB.databases()
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(name!)
      request.onsuccess = () => resolve(request.result)
    })
    const all = await new Promise<{ path: string; text: string; deleted?: boolean }[]>((resolve) => {
      const request = db.transaction('notes').objectStore('notes').getAll()
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return Object.fromEntries(all.filter((n) => !n.deleted).map(({ path, text }) => [path, text]))
  })

const talk = '# Talk\n\n## Opening\n\n- Say hello\n\n## Questions\n\nNone yet.'
const thoughts =
  'start with the picture of the hairy ball. what if someone asks about odd dimensions\n\nbuy milk'

async function ready(page: Page) {
  await writeNote(page, 'Talk', talk)
  await open(page)
  await enterKey(page)
  await close(page)
}

test('one key opens the page, and the same key goes back and has it sorted', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  const { requests, errors } = await router(page, [
    new Promise<never>((resolve) => (answer = resolve as never)),
  ])
  await ready(page)
  await page.keyboard.press('Control+j')
  await expect(filename(page)).toHaveText(stream)
  await expect(page.locator('.cm-placeholder')).toContainText('Write whatever comes to mind')
  await expect(page.locator('#mode')).toHaveText('INSERT')
  await expect(pill(page)).toHaveCount(0)
  await page.keyboard.type(
    'start with the picture of the hairy ball. what if someone asks about odd dimensions',
  )
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('buy milk')
  await expect(pill(page)).toBeVisible()

  await page.keyboard.press('Control+j')
  await expect(filename(page)).toHaveText('Talk.md')
  await expect(toast(page)).toContainText('Sorting your thoughts into your notes…')
  await expect(chat(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  // Nothing keeps anyone from writing on.
  await page.keyboard.type('Go')
  await page.keyboard.type('My own line.')
  await page.keyboard.press('Escape')

  const now = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  const today = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-')
  answer([
    file([1], 'Talk.md', '- Start with the picture of the hairy ball', 'Opening'),
    file([2], 'Talk.md', 'What if someone asks about odd dimensions?', 'Questions'),
    file([3], `Daily/${today}.md`, '- [ ] Buy milk'),
  ])
  await expect(toast(page)).toHaveText('Sorted into Talk and today’s note.ShowUndo')
  const all = await notes(page)
  expect(all['Talk.md']).toBe(
    '# Talk\n\n## Opening\n\n- Say hello\n- Start with the picture of the hairy ball\n\n## Questions\n\nNone yet.\nMy own line.\n\nWhat if someone asks about odd dimensions?\n',
  )
  expect(all[`Daily/${today}.md`]).toMatch(/^# .*\n\n- \[ \] Buy milk\n$/)
  expect(all[stream]).toBe('')
  expect(all[`Stream of thought/${today}.md`]).toContain(
    '> start with the picture of the hairy ball. what if someone asks about odd dimensions\n\n→ [Talk · Opening](../Talk.md#opening), [Questions](../Talk.md#questions)\n\n> buy milk\n',
  )
  const brief = sent(requests, 0)
  expect(brief).toContain('[1] start with the picture of the hairy ball. [2] what if')
  expect(brief).toContain('<note path="Talk.md">\n# Talk')
  const [{ content: system }] = requests[0].messages
  expect(system).toContain('You sort what the user wrote')
  expect(requests[0].tools!.map(({ function: { name } }) => name).sort()).toEqual([
    'file_thoughts',
    'find',
    'grep',
    'read',
    'skip_thoughts',
  ])
  // Once everything is sorted, nobody pays for a last word.
  expect(requests).toHaveLength(1)

  // The archive has the words as they were, and leads to where they went.
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(archive(page).locator('h3')).toHaveText(['Today'])
  await expect(archive(page).locator('blockquote').first()).toHaveText(
    'start with the picture of the hairy ball. what if someone asks about odd dimensions',
  )
  await archive(page).getByRole('link', { name: 'Questions', exact: true }).click()
  await expect(archive(page)).toHaveCount(0)
  await expect(filename(page)).toHaveText('Talk.md')
  await expect(page.locator('.cm-activeLine')).toHaveText('What if someone asks about odd dimensions?')

  // One undo puts it all back.
  await page.keyboard.type(':agent undo')
  await page.keyboard.press('Enter')
  await expect(toast(page)).toContainText('Your thoughts are back in the stream')
  const back = await notes(page)
  expect(back['Talk.md']).toBe(talk + '\nMy own line.')
  expect(back[stream]).toBe(thoughts)
  expect(Object.keys(back)).not.toContain(`Stream of thought/${today}.md`)
  expect(errors).toEqual([])
})

test('without a key, the thoughts stay and are sorted once there is one', async ({ page }) => {
  const { errors } = await router(page, [[file([1], 'Ideas.md', 'An idea.')]])
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea')
  await page.keyboard.press('Control+j')
  await expect(chat(page)).toContainText('The agent sorts your thoughts as soon as it has a key.')
  expect((await notes(page))[stream]).toBe('an idea')
  // The chat keeps its word also if someone gets the key first.
  await page.getByLabel('OpenRouter API key').press('Control+k')
  await expect(chat(page)).toHaveCount(0)
  await open(page)
  await page.getByLabel('OpenRouter API key').fill(key)
  await page.getByRole('button', { name: 'Use once' }).click()
  await expect(toast(page)).toHaveText('Sorted into Ideas.ShowUndo')
  await expect(chat(page)).toHaveCount(0)
  expect((await notes(page))['Ideas.md']).toBe('# Ideas\n\nAn idea.\n')
  expect(errors).toEqual([])
})

test('after a failure the thoughts are still there, and one click tries again', async ({ page }) => {
  await router(page, [])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('one thought. and another')
  await page.unroute('https://openrouter.ai/api/v1/chat/completions')
  let status = 401
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (route) => {
    await route.fulfill({
      status,
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: 'User not found.', code: status } }),
    })
  })
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toContainText('Your thoughts are still in the stream.')
  expect((await notes(page))[stream]).toBe('one thought. and another')
  // A new key starts it again by itself.
  await toast(page).getByRole('button', { name: 'Change key' }).click()
  await expect(page.getByLabel('OpenRouter API key')).toBeFocused()
  await page.keyboard.type(key)
  status = 503
  await page.getByRole('button', { name: 'Use once' }).click()
  await expect(chat(page)).toHaveCount(0)
  await toast(page).getByRole('button', { name: 'Try again' }).click()
  await expect(toast(page).getByRole('button', { name: 'Try again' })).toBeVisible()
  expect((await notes(page))[stream]).toBe('one thought. and another')
})

test('whoever leaves the page another way hears that the thoughts are waiting', async ({ page }) => {
  const { errors } = await router(page, [[file([1], 'Ideas.md', 'An idea.')]])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Talk')
  await page.keyboard.press('Enter')
  await expect(filename(page)).toHaveText('Talk.md')
  await expect(toast(page)).not.toContainText('waiting')
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Talk')
  await page.keyboard.press('Enter')
  await expect(toast(page)).toContainText('Your thoughts are waiting in the stream.')
  await toast(page).getByRole('button', { name: 'Sort them' }).click()
  await expect(toast(page)).toContainText('Sorted into Ideas.')
  expect(errors).toEqual([])
})

test('a new thought starts on a line of its own, and an empty page costs nothing', async ({ page }) => {
  const { requests, errors } = await router(page, [])
  await writeNote(page, 'Talk', talk)
  await page.keyboard.press('Control+j')
  await page.keyboard.press('Control+j')
  await expect(filename(page)).toHaveText('Talk.md')
  await page.keyboard.press('Control+j')
  await page.keyboard.type('first')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(filename(page)).toHaveText('Talk.md')
  await page.keyboard.press('Control+j')
  await page.keyboard.type('second')
  await expect.poll(async () => (await notes(page))[stream]).toBe('first\n\nsecond')
  expect(requests).toHaveLength(0)
  expect(errors).toEqual([])
})

test('the archive shows everything by day, and finds words', async ({ page }) => {
  const { errors } = await router(page, [])
  const now = new Date()
  const name = (days: number) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
    const two = (n: number) => String(n).padStart(2, '0')
    return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')
  }
  const day = (days: number, sessions: number) =>
    `# Day\n\n` +
    Array.from(
      { length: sessions },
      (_, i) =>
        `## 10:${String(i % 60).padStart(2, '0')}\n\n> thought ${days}-${i} about $x^2$\n\n→ [Talk · Opening](../Talk.md#opening)`,
    ).join('\n\n')
  await writeNote(page, 'Talk', talk)
  for (const [days, count] of [
    [0, 2],
    [1, 12],
    [40, 60],
  ])
    await writeNote(page, 'Stream of thought/' + name(days), day(days, count))
  await page.keyboard.press('Control+j')
  await page.keyboard.type('not sorted')
  await page.keyboard.press('Escape')
  await page.keyboard.type(' vj')
  await expect(archive(page).getByRole('searchbox')).toBeFocused()
  await expect(archive(page).locator('.archive-entry').first()).toContainText('Not sorted yet')
  await expect(archive(page).locator('h3').first()).toHaveText('Today')
  await expect(archive(page).locator('h3').nth(1)).toHaveText('Yesterday')
  await expect(archive(page).locator('blockquote').first()).toHaveText('not sorted')
  await expect(archive(page).locator('blockquote').nth(1)).toContainText('thought 0-1')
  // Whoever wants to read can scroll without leaving the search field.
  const place = () =>
    archive(page)
      .locator('.archive-list')
      .evaluate((el) => el.scrollTop)
  await page.keyboard.press('PageDown')
  await expect.poll(place).toBeGreaterThan(100)
  await page.keyboard.press('Tab')
  expect(await place()).toBeGreaterThan(100)
  await expect(archive(page).getByRole('searchbox')).not.toBeFocused()
  await archive(page).getByRole('searchbox').focus()
  await expect(archive(page).locator('.katex').first()).toBeVisible()
  expect(await archive(page).locator('.archive-entry').count()).toBeLessThan(60)
  await archive(page).locator('.archive-entry').last().scrollIntoViewIfNeeded()
  await archive(page).locator('.archive-list').hover()
  await expect(async () => {
    await page.mouse.wheel(0, 20000)
    await expect(archive(page).locator('.archive-entry')).toHaveCount(75, { timeout: 200 })
  }).toPass()

  await page.keyboard.type('40-17')
  await expect(archive(page).locator('.archive-entry')).toHaveCount(1)
  await expect(archive(page).locator('blockquote')).toContainText('thought 40-17')
  await archive(page)
    .getByRole('button', { name: /open this note/ })
    .click()
  await expect(filename(page)).toHaveText(`Stream of thought/${name(40)}.md`)
  await expect(page.locator('#position')).toContainText('Ln 105')
  expect(errors).toEqual([])
})

test('more thoughts can come while the agent is at work, and go next', async ({ page }) => {
  const answers: ((calls: [string, object][]) => void)[] = []
  const later = () => new Promise<never>((resolve) => answers.push(resolve as never))
  const { requests, errors } = await router(page, [later(), later()])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea. meet anna at nine')
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toContainText('Sorting your thoughts')
  await page.keyboard.press('Control+j')
  await page.keyboard.type('another idea')
  await expect(work(page)).toHaveText('Sorting…')
  await expect(pill(page)).toHaveCount(0)
  await page.keyboard.press('Control+j')
  await expect(filename(page)).toHaveText('Talk.md')
  await expect(toast(page)).toContainText('Your thoughts come next.')
  // The first time, the agent only hears that no note says this.
  const skip: [string, object] = ['skip_thoughts', { thoughts: [2], reason: 'No note fits' }]
  answers[0]([file([1], 'Ideas.md', 'An idea.'), skip, skip])
  await expect.poll(() => requests.length).toBe(2)
  expect(sent(requests)).toContain('[1] another idea')
  expect(sent(requests)).not.toContain('] an idea')
  answers[1]([file([1], 'Ideas.md', 'Another idea.')])
  await expect
    .poll(async () => (await notes(page))['Ideas.md'])
    .toBe('# Ideas\n\nAn idea.\n\nAnother idea.\n')
  // Nobody had the time to read the message of the first one, so this one speaks for both.
  await expect(toast(page)).toHaveText(
    'Sorted into Ideas. Only in the archive: “meet anna at nine”.ShowUndo',
  )
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(toast(page)).toHaveText('Your thoughts are back in the stream. Undone in Ideas.')
  expect(await notes(page)).toMatchObject({ [stream]: 'an idea. meet anna at nine\n\nanother idea' })
  expect(Object.keys(await notes(page))).not.toContain('Ideas.md')
  expect(errors).toEqual([])
})

test('Stop also ends what waits for the agent', async ({ page }) => {
  const { requests, errors } = await router(page, [new Promise<never>(() => {}), []])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea')
  await page.keyboard.press('Control+j')
  await expect.poll(() => requests.length).toBe(1)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('another idea')
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toContainText('Your thoughts come next.')
  await page.keyboard.press('Control+j')
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(toast(page)).toHaveText(/^The agent stopped\. Your thoughts are still in the stream\./)
  await expect(pill(page)).toBeVisible()
  expect(requests).toHaveLength(1)
  expect((await notes(page))[stream].trim()).toBe('an idea\n\nanother idea')
  expect(errors).toEqual([])
})

test('everything that is new since the last look lights up', async ({ page }) => {
  const { errors } = await router(page, [
    [file([1], 'Ideas.md', '- An idea.')],
    [file([1], 'Ideas.md', '- Another idea.')],
  ])
  await ready(page)
  for (const text of ['an idea', 'another idea']) {
    await page.keyboard.press('Control+j')
    await page.keyboard.type(text)
    await page.keyboard.press('Control+j')
    await expect.poll(async () => (await notes(page))[stream]).toBe('')
    await expect(toast(page)).toContainText('Sorted into Ideas.')
  }
  await page.keyboard.type(':e Ideas')
  await page.keyboard.press('Enter')
  // Two lines next to each other share a light, or have one each.
  await expect
    .poll(async () => {
      const lights = await page
        .locator('.stream-new')
        .evaluateAll((all) => all.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0))
      const line = await page.locator('li').first().boundingBox()
      return lights / line!.height
    })
    .toBeGreaterThan(1.5)
  expect(errors).toEqual([])
})

test('only what someone wrote here counts from the day on which they did', async ({ page }) => {
  const { requests, errors } = await router(page, ['No.', 'No.', 'No.', 'No.'])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('call the bank tomorrow')
  const saved = () =>
    page.evaluate(() => Object.keys(localStorage).find((key) => /stream-written/.test(key)))
  await expect.poll(saved).toBeTruthy()
  const key = (await saved())!
  /** It was five days ago. */
  const earlier = (lines: string[]) =>
    page.evaluate(
      ([key, lines]) => {
        const time = Date.now() - 5 * 24 * 60 * 60 * 1000
        localStorage.setItem(key as string, JSON.stringify({ time, lines }))
      },
      [key, lines] as const,
    )
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), key))
    .toContain('call the bank tomorrow')
  await earlier(['call the bank tomorrow'])
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toContainText('did not sort anything')
  expect(sent(requests, 0)).toContain('I wrote this on')
  // These words came from another device in the meantime.
  await earlier(['something else'])
  const before = requests.length
  await page.keyboard.press('Control+j')
  await page.keyboard.press('Control+j')
  await expect.poll(() => requests.length).toBeGreaterThan(before)
  expect(sent(requests)).not.toContain('I wrote this on')
  expect(errors).toEqual([])
})

test('whoever sorts from the page stays there, and an undo in the editor brings nothing back twice', async ({
  page,
}) => {
  const { errors } = await router(page, [[file([1], 'Ideas.md', 'An idea.')]])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea')
  await pill(page).click()
  await expect(toast(page)).toHaveText('Sorted into Ideas.ShowUndo')
  await expect(filename(page)).toHaveText(stream)
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('more')
  await page.keyboard.press('Escape')
  await page.keyboard.type('uuu')
  await expect.poll(async () => (await notes(page))[stream]).toBe('')
  // Nothing on the page covers the message.
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.cm-line').first()).toHaveText('an idea')
  expect(errors).toEqual([])
})

test('whoever writes on during a sort, also in another window, loses nothing', async ({ page }) => {
  const answers: ((calls: [string, object][]) => void)[] = []
  const later = () => new Promise<never>((resolve) => answers.push(resolve as never))
  const { errors } = await router(page, [later(), later()])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('first idea here')
  await page.keyboard.press('Enter')
  await page.keyboard.type('second idea here')
  const other = await page.context().newPage()
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(300)
  await pill(page).click()
  // What comes after this waits for the next time.
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.type('new wo')
  answers[0]([file([1], 'Ideas.md', 'First idea here.')])
  await expect(page.locator('.cm-line').first()).toHaveText('second idea here')
  await page.keyboard.type('rds')
  await other.goto('./?stream')
  await expect(other.locator('#mode')).toHaveText('INSERT')
  await other.keyboard.type('from the other window')
  answers[1]([file([2], 'Ideas.md', 'Second idea here.')])
  await expect(toast(page)).toContainText('Sorted into Ideas.')
  await expect.poll(async () => (await notes(page))[stream]).toBe('new words\n\nfrom the other window')
  const all = await notes(page)
  expect(all['Ideas.md']).toBe('# Ideas\n\nFirst idea here.\n\nSecond idea here.\n')
  expect(Object.keys(all).filter((path) => path.includes('conflict'))).toEqual([])
  expect(errors).toEqual([])
})

test('whoever writes on behind a thought in another window keeps just that', async ({ page }) => {
  const answers: ((calls: [string, object][]) => void)[] = []
  const later = () => new Promise<never>((resolve) => answers.push(resolve as never))
  const { errors } = await router(page, [later(), later()])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('use more water')
  await page.keyboard.press('Enter')
  await page.keyboard.type('bake with steam')
  await page.keyboard.press('Control+s')
  const other = await page.context().newPage()
  await other.goto('./?stream')
  await expect(other.locator('#mode')).toHaveText('INSERT')
  await other.keyboard.press('Escape')
  await other.keyboard.type('ggjA')
  await expect(other.locator('.cm-activeLine')).toHaveText('bake with steam')
  await pill(page).click()
  await expect.poll(() => answers.length).toBe(2)
  await other.keyboard.type(' and I should tell An')
  await expect.poll(async () => (await notes(page))[stream]).toContain('tell An')
  answers[0]([file([1], 'Bread.md', '- More water'), file([2], 'Bread.md', '- Bake with steam')])
  await expect(other.locator('.cm-line').first()).toHaveText('and I should tell An')
  await other.keyboard.type('na about it')
  await expect
    .poll(async () => (await notes(page))[stream].trim())
    .toBe('and I should tell Anna about it')
  expect(errors).toEqual([])
})

test('someone in the middle of a sentence goes on with it afterwards', async ({ page }) => {
  const { errors } = await router(page, [[file([1], 'Shopping.md', '- [ ] Buy milk')]])
  await ready(page)
  await page.keyboard.press('g')
  await page.keyboard.press('g')
  await page.keyboard.press('A')
  await page.keyboard.type(' about continuity because ')
  await page.keyboard.press('Control+j')
  await page.keyboard.type('buy milk')
  await page.keyboard.press('Control+j')
  await expect(page.locator('#mode')).toHaveText('INSERT')
  await page.keyboard.type('daddy yearns')
  await expect(toast(page)).toContainText('Sorted into Shopping.')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect
    .poll(async () => (await notes(page))['Talk.md'])
    .toBe(talk.replace('# Talk', '# Talk about continuity because daddy yearns'))
  // Whoever did not write is not made to.
  await page.keyboard.press('Control+j')
  await page.keyboard.press('Control+j')
  await expect(page.locator('#mode')).toHaveText('NORMAL')
  expect(errors).toEqual([])
})

test('someone who reads a note writes on the page, and reads on afterwards', async ({ page }) => {
  const { errors } = await router(page, [])
  await writeNote(page, 'Talk', talk)
  await page.keyboard.press('Control+Shift+e')
  await expect(page.locator('.cm-reading')).toBeVisible()
  await page.keyboard.press('Control+j')
  await expect(page.locator('#mode')).toHaveText('INSERT')
  await expect(page.locator('.cm-reading')).toHaveCount(0)
  await page.keyboard.press('Control+j')
  await expect(filename(page)).toHaveText('Talk.md')
  await expect(page.locator('.cm-reading')).toBeVisible()
  expect(errors).toEqual([])
})

test('without daily notes, errands go into an inbox', async ({ page }) => {
  const { requests, errors } = await router(page, [[file([1], 'Inbox.md', '- [ ] Buy milk')]])
  await ready(page)
  await page.keyboard.type(':plugins')
  await page.keyboard.press('Enter')
  await page.getByRole('checkbox', { name: 'Daily notes' }).uncheck()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+j')
  await page.keyboard.type('buy milk')
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toHaveText('Sorted into Inbox.ShowUndo')
  expect(sent(requests, 0)).toContain('go into Inbox.md')
  expect((await notes(page))['Inbox.md']).toBe('# Inbox\n\n- [ ] Buy milk\n')
  expect(errors).toEqual([])
})

test('the archive keeps lines, marks what someone looks for and remembers the place', async ({
  page,
}) => {
  const { errors } = await router(page, [])
  await writeNote(page, 'Talk', talk)
  await writeNote(
    page,
    'Stream of thought/2026-03-09',
    '# Monday\n\n## 9:05\n\n> first line\n> second line\n\n→ [Talk](../Talk.md), [Gone](../Gone.md)\n\n> buy milk\n\nLeft out',
  )
  await writeNote(page, 'Stream of thought/Loose', 'without a day')
  await page.keyboard.type(' vj')
  const quote = archive(page).locator('blockquote').first()
  await expect(quote).toHaveText('first line\nsecond line', { useInnerText: true })
  await expect(archive(page)).toContainText('Gone (not there any more)')
  await expect(archive(page)).toContainText('without a day')
  // A date finds the day, and words only their passage.
  await page.keyboard.type('2026-03-09')
  await expect(archive(page).locator('.archive-entry')).toHaveCount(1)
  await page.getByRole('searchbox').fill('second line')
  await expect(archive(page).locator('blockquote')).toHaveCount(1)
  await archive(page).getByRole('link', { name: 'Talk' }).click()
  await expect(filename(page)).toHaveText('Talk.md')
  await page.keyboard.type(' vj')
  await expect(archive(page).getByRole('searchbox')).toHaveValue('second line')
  await expect(archive(page).locator('blockquote')).toHaveCount(1)
  await page.keyboard.press('Control+j')
  await expect(archive(page)).toHaveCount(0)
  await expect(filename(page)).toHaveText(stream)
  expect(errors).toEqual([])
})

test('an empty archive says what it is for, and leads to the page', async ({ page }) => {
  const { errors } = await router(page, [])
  await page.keyboard.press('Space')
  await page.keyboard.type('vj')
  await expect(archive(page)).toContainText('Nothing is here yet.')
  await expect(archive(page).getByRole('searchbox')).toHaveCount(0)
  await archive(page).getByRole('button', { name: 'Write something down' }).click()
  await expect(filename(page)).toHaveText(stream)
  await page.keyboard.type('an idea')
  await expect(page.locator('.cm-line').first()).toHaveText('an idea')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Gaussian integral')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Space')
  await page.keyboard.type('vj')
  await expect(archive(page)).toContainText('Nothing is here yet.')
  // The key works wherever the focus is.
  await page.keyboard.press('Control+j')
  await expect(archive(page)).toHaveCount(0)
  await expect(filename(page)).toHaveText(stream)
  // The page may be open already, with Vim waiting for commands.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await page.keyboard.type('vj')
  await archive(page).getByRole('button', { name: 'Write something down' }).click()
  await page.keyboard.type('hello world')
  await expect(page.locator('.cm-line').first()).toHaveText('hello world')
  expect(errors).toEqual([])
})

test('the archive that is open while the agent works shows what comes of it', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  const { errors } = await router(page, [new Promise<never>((resolve) => (answer = resolve as never))])
  const old = Array.from({ length: 40 }, (_, i) => `> milk ${i}\n\n→ [Talk](../Talk.md)`).join('\n\n')
  await writeNote(page, 'Stream of thought/2026-03-09', '# Monday\n\n## 09:15\n\n' + old)
  await ready(page)
  const words = archive(page).locator('.archive-words')
  const list = archive(page).locator('.archive-list')
  // The place in a long entry is the same after a look at a note.
  await page.keyboard.press('Space')
  await page.keyboard.type('vj')
  await archive(page).getByRole('searchbox').fill('milk')
  await expect(words).toHaveCount(1)
  const link = words.getByRole('link', { name: 'Talk' }).nth(20)
  await link.scrollIntoViewIfNeeded()
  const top = await list.evaluate((el) => el.scrollTop)
  expect(top).toBeGreaterThan(100)
  await link.click()
  await expect(archive(page)).toHaveCount(0)
  await page.keyboard.press('Space')
  await page.keyboard.type('vj')
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(top)
  await expect(archive(page).getByRole('searchbox')).toHaveValue('milk')
  await words.getByRole('link', { name: 'Talk' }).nth(20).click()

  await page.keyboard.press('Control+j')
  await page.keyboard.type('a brand new idea')
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toContainText('Sorting your thoughts')
  await page.keyboard.press('Space')
  await page.keyboard.type('vj')
  await archive(page).getByRole('searchbox').fill('')
  await expect(archive(page).getByRole('button', { name: /^Not sorted yet/ })).toBeVisible()
  answer([file([1], 'Ideas.md', 'A brand new idea.')])
  await expect(archive(page).getByRole('button', { name: /^Not sorted yet/ })).toHaveCount(0)
  await expect(archive(page).getByRole('heading').first()).toHaveText('Today')
  // The window hides the message, so it is still there afterwards.
  await page.waitForTimeout(12500)
  await archive(page).getByRole('searchbox').fill('9 march')
  await expect(words).toHaveCount(1)
  await words.getByRole('link', { name: 'Talk' }).first().click()
  // “Show” is about the new thoughts, whatever someone looked for before.
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(archive(page).getByRole('searchbox')).toHaveValue('')
  await expect(words.first()).toContainText('a brand new idea')
  expect(errors).toEqual([])
})

test('the page says that the agent works, and can stop it', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  const { errors } = await router(page, [
    [file([1], 'Talk.md', '- An idea about odd spheres.', 'Opening')],
    new Promise<never>((resolve) => (answer = resolve as never)),
  ])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea about odd spheres')
  await page.keyboard.press('Enter')
  await page.keyboard.type('buy milk')
  await expect(work(page)).toHaveText('')
  await pill(page).click()
  await expect(work(page)).toHaveText('Sorting…')
  // The message would say the same.
  await expect(toast(page)).toBeEmpty()
  await expect(page.locator('.cm-line').first()).toHaveText('buy milk')
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(toast(page)).toHaveText(
    'The agent stopped. Sorted into Talk. 1 thought is still in the stream.ShowUndo',
  )
  await expect(work(page)).toHaveText('')
  await expect(pill(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden()
  answer([])
  // What is new in the note lights up once.
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Talk')
  await page.keyboard.press('Enter')
  const news = page.locator('.stream-new')
  await expect(news).toHaveCount(1)
  const text = page.locator('li', { hasText: 'An idea about odd spheres.' })
  await expect
    .poll(async () => {
      const [line, light] = await Promise.all([text.boundingBox(), news.boundingBox()])
      return line && light && Math.abs(line.y - light.y) < 8
    })
    .toBe(true)
  await expect(news).toHaveCount(0)
  await page.keyboard.type(':e Gaussian integral')
  await page.keyboard.press('Enter')
  await page.keyboard.type(':e Talk')
  await page.keyboard.press('Enter')
  await expect(filename(page)).toHaveText('Talk.md')
  await expect(news).toHaveCount(0)
  // The archive leads to the line itself.
  await page.keyboard.press('Space')
  await page.keyboard.type('vj')
  await archive(page).getByRole('link', { name: 'Talk · Opening' }).click()
  await expect(page.locator('.cm-activeLine')).toHaveText('- An idea about odd spheres.')
  await expect(news).toHaveCount(1)
  // The light is nothing that a click could hit.
  const { x, y, width } = (await news.boundingBox())!
  await page.mouse.click(x + width - 6, y + 10)
  await page.keyboard.type('a Really')
  await expect(page.locator('.cm-activeLine')).toContainText('Really')
  expect(errors).toEqual([])
})

test('after a look at what went where, Undo is still there and keys work', async ({ page }) => {
  const { errors } = await router(page, [[file([1], 'Ideas.md', 'An idea.')]])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea')
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toHaveText('Sorted into Ideas.ShowUndo')
  await toast(page).getByRole('button', { name: 'Show' }).focus()
  await page.keyboard.press('Enter')
  await expect(archive(page)).toContainText('an idea')
  await page.keyboard.press('Escape')
  await expect(archive(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(toast(page)).toHaveText('Your thoughts are back in the stream. Undone in Ideas.')
  expect(errors).toEqual([])
})

test('the keyboard stays in the text, whatever button someone presses', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  const { errors } = await router(page, [new Promise<never>((resolve) => (answer = resolve as never))])
  await ready(page)
  await page.keyboard.press('Control+j')
  await expect(page.getByRole('textbox', { name: 'Stream of thought' })).toBeFocused()
  await page.keyboard.type('an idea')
  await pill(page).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.getByRole('button', { name: 'Stop' }).focus()
  await page.keyboard.press('Enter')
  await expect(toast(page)).toContainText('The agent stopped.')
  await expect(page.locator('.cm-content')).toBeFocused()
  answer([])
  expect(errors).toEqual([])
})

test('a look at the page during a sort changes nothing about it', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  const { requests, errors } = await router(page, [
    new Promise<never>((resolve) => (answer = resolve as never)),
  ])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea')
  await page.keyboard.press('Control+j')
  await expect(toast(page)).toHaveText('Sorting your thoughts into your notes…Stop')
  await page.keyboard.press('Control+j')
  await expect(filename(page)).toHaveText(stream)
  await page.keyboard.press('Control+j')
  await expect(filename(page)).toHaveText('Talk.md')
  await expect(toast(page)).toHaveText('Sorting your thoughts into your notes…Stop')
  answer([file([1], 'Ideas.md', 'An idea.')])
  await expect(toast(page)).toHaveText('Sorted into Ideas.ShowUndo')
  // Whoever looks where it went can still take it back.
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(archive(page)).toContainText('an idea')
  await page.keyboard.press('Escape')
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(toast(page)).toHaveText('Your thoughts are back in the stream. Undone in Ideas.')
  expect(requests.length).toBe(1)
  expect(errors).toEqual([])
})

test('whoever has no key hears where the thoughts are', async ({ page }) => {
  const { errors } = await router(page, [])
  await writeNote(page, 'Talk', talk)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea')
  await page.keyboard.press('Control+j')
  await expect(chat(page)).toContainText('Until then, they wait in the stream.')
  await page.keyboard.press('Control+k')
  await expect(chat(page)).toHaveCount(0)
  await expect(toast(page)).toHaveText('Your thoughts are waiting in the stream.')
  expect(errors).toEqual([])
})

test('after a reload in the middle of a sort, one click goes on', async ({ page }) => {
  const { errors } = await router(page, [
    [file([1], 'Ideas.md', 'An idea about odd spheres.')],
    new Promise<never>(() => {}),
  ])
  await ready(page)
  await page.keyboard.press('Control+j')
  await page.keyboard.type('an idea about odd spheres')
  await page.keyboard.press('Enter')
  await page.keyboard.type('buy milk')
  await page.keyboard.press('Control+j')
  await expect.poll(async () => (await notes(page))[stream]).toBe('buy milk')
  await page.reload()
  await expect(toast(page)).toHaveText(
    'The editor closed before everything was sorted. What is left is still in the stream.Go on',
  )
  await toast(page).getByRole('button', { name: 'Go on' }).click()
  await expect(page.getByLabel('OpenRouter API key')).toBeVisible()
  await page.reload()
  await expect(page.locator('.live-block').first()).toBeVisible()
  await page.waitForTimeout(300)
  await expect(toast(page)).toBeEmpty()
  expect(errors).toEqual([])
})

test('the way in from the icon of an installed editor', async ({ page }) => {
  await page.goto('./?stream')
  await expect(filename(page)).toHaveText(stream)
  await expect(page.locator('#mode')).toHaveText('INSERT')
  expect(new URL(page.url()).search).toBe('')
  await page.keyboard.type('hello')
  await expect(page.locator('.cm-line').first()).toHaveText('hello')
})

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
test.describe('on a phone', () => {
  test.use({ ...phone })
  test('the page opens from the menu, and its button sorts', async ({ page }) => {
    const { errors, touch } = await router(page, [[file([1], 'Ideas.md', 'An idea.')]])
    test.skip(!touch, 'This browser does not imitate a touch screen')
    await page.locator('#layout').tap()
    await page.getByRole('button', { name: 'Stream of thought' }).tap()
    await expect(filename(page)).toHaveText(stream)
    const content = page.locator('.cm-content')
    await expect(content).toBeFocused()
    await expect(content).toHaveAttribute('autocorrect', 'on')
    await expect(content).toHaveAttribute('autocapitalize', 'sentences')
    await page.keyboard.type('An idea about $x')
    await expect(content).toHaveAttribute('autocorrect', 'off')
    await page.keyboard.type('$')
    await pill(page).tap()
    await page.getByLabel('OpenRouter API key').fill(key)
    await page.getByRole('button', { name: 'Use once' }).tap()
    await expect(toast(page)).toHaveText('Sorted into Ideas.ShowUndo')
    await expect(page.getByRole('button', { name: 'Archive', exact: true })).toBeVisible()
    // The message stands below what someone writes next, and above the buttons.
    await content.tap()
    await page.keyboard.type('another idea')
    const [line, message, button] = await Promise.all(
      [page.locator('.cm-line').first(), toast(page), pill(page)].map((one) => one.boundingBox()),
    )
    expect(line!.y + line!.height).toBeLessThan(message!.y)
    expect(message!.y + message!.height).toBeLessThan(button!.y)
    expect(errors).toEqual([])
  })
})
