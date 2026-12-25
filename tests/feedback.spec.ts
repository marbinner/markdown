import { expect, test, type Page } from '@playwright/test'
import { ask, close, enterKey, key, open, router, writeNote } from './agentMock'
import { card, cards, commented, opened } from './comments'
import { openLogin, repository } from './github'
import { text } from './typing'

const note = `# Why we forget

Memory is not a recording. Each time we remember, it changes a little.

Everyone knows that sleep is important.`
const path = 'Memory.md'
const say = (quote: string, text: string, more = {}): [string, object] => [
  'comment',
  { path, quote, kind: 'suggestion', text, ...more },
]
const counter = (page: Page) => page.locator('#comment-count')
const toast = (page: Page) => page.locator('#toast')
const chat = (page: Page) => page.locator('#chat')
const marks = (page: Page) => page.locator('.comment-marks i')
type Requests = Awaited<ReturnType<typeof router>>['requests']
/** What the model gets, as text. */
const sent = (requests: Requests, at = -1) =>
  (requests.at(at)!.messages.findLast(({ role }) => role === 'user')!.content as { text: string }[])
    .map(({ text }) => text)
    .join('\n')

/** Give the agent a key and close chat again. */
async function ready(page: Page) {
  await writeNote(page, 'Memory', note)
  await open(page)
  await enterKey(page)
  await close(page)
}

test('one key brings comments to the margin while chat stays closed', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  const { requests, errors } = await router(page, [
    new Promise<never>((resolve) => (answer = resolve as never)),
    'Clear and short. Say why sleep helps.',
  ])
  await ready(page)
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('The agent is reading')
  await expect(page.locator('#agent-status')).toBeVisible()
  await expect(chat(page)).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  // Nothing keeps anyone from writing on.
  await page.keyboard.type('Goodd')
  await page.keyboard.press('Escape')

  answer([
    say('Everyone knows', 'Say why instead.', { replacement: 'Studies show' }),
    say('it changes a little', 'Do you have a source?', { kind: 'question' }),
  ])
  await expect(cards(page)).toHaveCount(2)
  await expect(toast(page)).toHaveText('2 new commentsShowSummary')
  await expect(chat(page)).toHaveCount(0)
  await expect(counter(page)).toHaveText('2')
  await expect(marks(page).first()).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const brief = sent(requests, 0)
  expect(brief).toContain('sharp, friendly colleague')
  expect(brief).toContain('<note note="Memory.md" lines="1–5">\n# Why we forget')
  expect(brief).toContain('Feedback on this note · Memory.md')

  // The whole answer is one click away.
  await toast(page).getByRole('button', { name: 'Summary' }).click()
  await expect(page.locator('#chat-log')).toContainText('Say why sleep helps.')
  await expect(page.locator('.chat-user')).toHaveText('Feedback on this note · Memory.md')
  expect(errors).toEqual([])
})

test('the next round knows the comments and changes, removes and adds some', async ({ page }) => {
  const answers: Parameters<typeof router>[1] = [
    [
      say('Everyone knows', 'Say why instead.'),
      say('Memory is not a recording', 'Strong start.', { kind: 'remark' }),
      say('it changes a little', 'Do you have a source?', { kind: 'question' }),
    ],
    'First.',
    'Nothing new.',
  ]
  const { requests, errors } = await router(page, answers)
  await ready(page)
  await page.keyboard.type(' vf')
  await expect(cards(page)).toHaveCount(3)
  await expect(toast(page)).toContainText('3 new comments')
  await card(page, 'Strong start').getByRole('button', { name: 'Dismiss' }).click()
  await expect(cards(page)).toHaveCount(2)

  await page.reload()
  await expect(cards(page)).toHaveCount(2)
  await open(page)
  await enterKey(page)
  await close(page)
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('No new comments')
  const brief = sent(requests)
  const id = (words: string) => new RegExp(`\\[(\\w{8})\\] [^\\n]*${words}`).exec(brief)![1]
  expect(brief).toMatch(/line 3, question, on “it changes a little”: Do you have a source\?/)
  expect(brief).toMatch(/dismissed these.*\n- on “Memory is not a recording”: Strong start\./)

  answers.push(
    [
      ['revise_comment', { path, id: id('Everyone knows'), text: 'Name one study.' }],
      ['remove_comment', { path, id: id('Do you have') }],
      say('Each time we remember', 'Every time?', { kind: 'question' }),
    ],
    'Better.',
  )
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('1 new comment, 1 changed, 1 removed')
  await expect(cards(page)).toHaveCount(2)
  await expect(card(page, 'Name one study.')).toBeVisible()
  await expect(card(page, 'Every time?')).toBeVisible()
  // “Show” opens the first new one, and one command takes the round back.
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(opened(page)).toContainText('Every time?')
  await page.keyboard.type(':agent undo\n')
  await expect(toast(page)).toHaveText('Removed 1 comment · Restored 2 comments')
  await open(page)
  await expect(page.locator('#chat-log')).toContainText('Changed a comment onMemory.md')
  await expect(page.locator('#chat-log')).toContainText('Removed a comment onMemory.md')
  await expect(page.locator('#chat-log')).toContainText('Removed 1 comment · Restored 2 comments')
  await expect(cards(page)).toHaveCount(2)
  await expect(card(page, 'Say why instead.')).toHaveCount(1)
  expect(await text(page)).toBe(note)
  expect(errors).toEqual([])
})

test('a comment stays dismissed if the page closes right away', async ({ page }) => {
  await commented(page, path, note, [
    { quote: 'Everyone knows', kind: 'suggestion', text: 'Say why instead.' },
    { quote: 'it changes a little', kind: 'question', text: 'Do you have a source?' },
  ])
  await expect(cards(page)).toHaveCount(2)
  // Something else is being saved, so the comment has to wait until the page is gone.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:' + location.pathname)
      request.onsuccess = () => resolve(request.result)
    })
    const store = db.transaction('meta', 'readwrite').objectStore('meta')
    await new Promise<void>((resolve) => {
      const go = () => {
        store.count().onsuccess = go
        resolve()
      }
      go()
    })
  })
  await card(page, 'Say why instead.').getByRole('button', { name: 'Dismiss' }).click()
  await expect(cards(page)).toHaveCount(1)
  await page.reload()
  await expect(card(page, 'Do you have a source?')).toBeVisible()
  await expect(cards(page)).toHaveCount(1)
})

test('one click hides all comments and brings them back', async ({ page }) => {
  await commented(page, path, note, [
    { quote: 'Everyone knows', kind: 'suggestion', text: 'Say why instead.' },
    { quote: 'it changes a little', kind: 'question', text: 'Do you have a source?' },
  ])
  const source = page.locator('#source')
  await expect(source).toHaveClass(/commented/)
  await counter(page).click()
  await expect(cards(page)).toHaveCount(0)
  await expect(marks(page)).toHaveCount(0)
  await expect(source).not.toHaveClass(/commented/)
  await expect(counter(page)).toHaveText('2')
  await expect(counter(page)).toHaveAttribute('aria-label', 'Show 2 comments')
  // They stay hidden and stay on their passages.
  await page.reload()
  await expect(counter(page)).toHaveAttribute('aria-label', 'Show 2 comments')
  await expect(cards(page)).toHaveCount(0)
  await page.keyboard.type('ggOAbove')
  await page.keyboard.press('Escape')
  await page.keyboard.type(' vh')
  await expect(cards(page)).toHaveCount(2)
  await expect(marks(page)).toHaveCount(2)
  await page.keyboard.type(' vh')
  await expect(cards(page)).toHaveCount(0)
  // Going to a comment shows them, too.
  await page.keyboard.type(']c')
  await expect(opened(page)).toContainText('Do you have a source?')
  // The button is only there with something to hide.
  await page.keyboard.type(':comment clear\n')
  await expect(counter(page)).toBeHidden()
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(counter(page)).toHaveText('2')
})

test('a reply goes to chat, where the agent knows the comment', async ({ page }) => {
  const answers: Parameters<typeof router>[1] = [[say('Everyone knows', 'Says who?')], 'Done.']
  const { requests } = await router(page, answers)
  await ready(page)
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('1 new comment')
  await card(page, 'Says who?').click()
  await opened(page).getByRole('button', { name: 'Reply' }).click()
  await expect(page.getByLabel('Message agent')).toBeFocused()
  await expect(page.locator('#chat-note')).toHaveText('comment · Says who?')
  const id = /The id is (\w{8})/.exec(JSON.stringify(requests[1].messages))![1]
  answers.push([['remove_comment', { path, id }]], 'You are right.')
  await ask(page, 'It is common knowledge.')
  await expect(page.locator('#chat-log')).toContainText('You are right.')
  expect(sent(requests)).toContain(
    `"comment":{"id":"${id}","passage":"Everyone knows","text":"Says who?"}`,
  )
  await expect(cards(page)).toHaveCount(0)
  await expect(page.locator('#chat-note')).toHaveText('')
  // The next round knows that someone objected.
  answers.push('Fine.')
  await ask(page, '/feedback')
  await expect(page.locator('#chat-log')).toContainText('Fine.')
  expect(sent(requests)).toMatch(/dismissed these.*\n- on “Everyone knows”: Says who\?/)
})

test('feedback on a selection, with a wish, and in the language of Vim', async ({ page }) => {
  const { requests } = await router(page, ['Fine.', 'Fine, too.'])
  await ready(page)
  await page.keyboard.type('/Everyone\n')
  await page.keyboard.type('vee:feedback Is this true?\n')
  await expect(toast(page)).toContainText('No new comments on the selection')
  const brief = sent(requests)
  expect(brief).toContain('<selection note="Memory.md" lines="5">\nEveryone knows\n</selection>')
  expect(brief).toMatch(/Feedback on this selection · Memory\.md, line 5\nIs this true\?$/)
  // The instructions are a note that people can change.
  await page.keyboard.press('Escape')
  await page.keyboard.type(':feedback edit\n')
  await expect(page.locator('#filename')).toHaveText('Prompts/Feedback.md')
  await page.keyboard.type('ggdGiOnly look for typos.')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Memory\n')
  await page.keyboard.type(' vf')
  await expect(toast(page)).toContainText('No new comments')
  expect(sent(requests)).toContain('\nOnly look for typos.\n')
  expect(sent(requests)).not.toContain('friendly colleague')
})

test('without a key, chat opens to ask for it', async ({ page }) => {
  await router(page, [[say('Everyone knows', 'Says who?')], 'Fine.'])
  await writeNote(page, 'Memory', note)
  await page.keyboard.press('Control+Shift+M')
  await expect(page.getByLabel('OpenRouter API key')).toBeFocused()
  await expect(page.locator('#chat-key')).toContainText('Feedback shares the whole note')
  await page.getByLabel('OpenRouter API key').fill('sk-or-v1-test')
  await page.getByRole('button', { name: 'Use once' }).click()
  // It goes on as if the key had been there all along.
  await expect(toast(page)).toContainText('1 new comment')
  await expect(chat(page)).toHaveCount(0)
  await expect(cards(page)).toHaveCount(1)
})

test('a second press does not start another round, and a stop ends the first', async ({ page }) => {
  const { requests } = await router(page, [new Promise<string>(() => {})])
  await ready(page)
  await page.keyboard.press('Control+Shift+M')
  await expect.poll(() => requests.length).toBe(1)
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('The agent is still at work')
  await toast(page).getByRole('button', { name: 'Stop' }).click()
  await expect(toast(page)).toContainText('The agent stopped')
  await expect(page.locator('#agent-status')).toBeHidden()
  expect(requests.length).toBe(1)
})

test('the offer to stop goes away with the run', async ({ page }) => {
  let answer = (_text: string) => {}
  const { requests } = await router(page, [
    new Promise<string>((resolve) => (answer = resolve)),
    'Second.',
  ])
  await ready(page)
  await page.keyboard.press('Control+Shift+M')
  await expect.poll(() => requests.length).toBe(1)
  await page.keyboard.press('Control+Shift+M')
  await open(page)
  answer('First.')
  await expect(page.locator('#chat-log')).toContainText('First.')
  await expect(toast(page)).toHaveText('')
  await ask(page, 'Go on')
  await expect(page.locator('#chat-log')).toContainText('Second.')
})

test('someone who has gone to another note hears where the comments are', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  await router(page, [new Promise<never>((resolve) => (answer = resolve as never)), 'Done.'])
  await ready(page)
  await page.keyboard.press('Control+Shift+M')
  await page.keyboard.type(':e Other\n')
  await expect(page.locator('#filename')).toHaveText('Other.md')
  answer([say('Everyone knows', 'Say why instead.')])
  await expect(toast(page)).toContainText('1 new comment on Memory.md')
  await expect(counter(page)).toBeHidden()
  await toast(page).getByRole('button', { name: 'Open note' }).click()
  await expect(cards(page)).toHaveCount(1)
})

test('a note that gets another name meanwhile still gets its comments', async ({ page }) => {
  let answer = (_calls: [string, object][]) => {}
  await router(page, [new Promise<never>((resolve) => (answer = resolve as never)), 'Done.'])
  await ready(page)
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('The agent is reading the note')
  await page.keyboard.type(':rename\n')
  await page.locator('[name=name]').fill('Sleep')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Sleep.md')
  answer([say('Everyone knows', 'Say why instead.')])
  await expect(toast(page)).toHaveText('1 new commentShowSummary')
  await expect(cards(page)).toHaveCount(1)
})

test('hidden comments stay out of chat, and new ones show', async ({ page }) => {
  const answers: Parameters<typeof router>[1] = [[say('Everyone knows', 'Says who?')], 'Done.']
  const { requests } = await router(page, answers)
  await ready(page)
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('1 new comment')
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await page.keyboard.type(' vh')
  await expect(cards(page)).toHaveCount(0)
  await open(page)
  await expect(page.locator('#chat-note')).toHaveText('')
  answers.push('It is.')
  await ask(page, 'Is this short enough?')
  await expect(page.locator('#chat-log')).toContainText('It is.')
  expect(sent(requests)).not.toContain('Says who?')
  // The answer to this one is in the margin.
  answers.push([say('it changes a little', 'Here.')], 'I marked it.')
  await ask(page, 'Where is my main claim?')
  await expect(page.locator('#chat-log')).toContainText('I marked it.')
  await expect(counter(page)).toHaveAttribute('aria-label', 'Hide 2 comments')
  await expect(marks(page)).toHaveCount(2)
})

test('the mouse leaves the keyboard in the note', async ({ page }) => {
  await commented(page, path, note, [
    {
      quote: 'Everyone knows',
      kind: 'suggestion',
      text: 'Say why.',
      replacement: 'Studies show',
    },
    { quote: 'it changes a little', kind: 'question', text: 'Do you have a source?' },
  ])
  const editor = page.locator('.cm-content')
  await counter(page).click()
  await expect(editor).toBeFocused()
  await counter(page).click()
  await card(page, 'Say why.').click()
  await opened(page).getByRole('button', { name: 'Accept' }).click()
  await expect(editor).toBeFocused()
  await expect(cards(page)).toHaveCount(1)
  await page.keyboard.press('u')
  await expect(cards(page)).toHaveCount(2)
  expect(await text(page)).toBe(note)
  // On a card, too, the usual key takes back the last change.
  await card(page, 'Say why.').click()
  await page.keyboard.press('a')
  await expect(opened(page)).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect(cards(page)).toHaveCount(2)
  await expect(editor).toBeFocused()
})

test('a card that the agent changes or removes keeps the page and the keyboard', async ({ page }) => {
  const long = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} has something to say.`)
  await page.setViewportSize({ width: 1440, height: 700 })
  let next = (_calls: [string, object][]) => {}
  const { requests } = await router(page, [
    [say('Paragraph 30', 'First.'), say('Paragraph 32', 'Second.')],
    'Done.',
    new Promise<never>((resolve) => (next = resolve as never)),
    new Promise<string>(() => {}),
  ])
  await writeNote(page, 'Memory', long.join('\n\n'))
  await open(page)
  await enterKey(page)
  await close(page)
  await page.keyboard.press('Control+Shift+M')
  await expect(toast(page)).toContainText('2 new comments')
  await page.keyboard.press('Control+.')
  await expect(opened(page)).toBeFocused()
  await page.keyboard.press('Control+Shift+M')
  await expect.poll(() => requests.length).toBe(3)
  const id = (words: string) => new RegExp(`\\[(\\w{8})\\][^\\n]*${words}`).exec(sent(requests))![1]
  const shown = (await opened(page).textContent())!.includes('First.') ? 'First.' : 'Second.'
  const scroller = page.locator('.cm-scroller')
  await scroller.evaluate((el) => (el.scrollTop = 0))
  next([['revise_comment', { path, id: id(shown), text: 'Better.' }]])
  await expect(opened(page)).toContainText('Better.')
  await expect(opened(page)).toBeFocused()
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0)
})

test('on a card over the text, the cross only closes it', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await commented(page, path, note, [
    { quote: 'Everyone knows', kind: 'suggestion', text: 'Say why.' },
    { quote: 'it changes a little', kind: 'question', text: 'Do you have a source?' },
  ])
  await page.keyboard.press('Control+.')
  await opened(page).getByRole('button', { name: 'Close' }).click()
  await expect(opened(page)).toHaveCount(0)
  await expect(counter(page)).toHaveText('2')
  await page.keyboard.press('Control+.')
  await opened(page).getByRole('button', { name: 'Dismiss' }).click()
  await expect(counter(page)).toHaveText('1')
})

test('the card stays while chat takes its room for a reply', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 })
  await commented(page, path, note, [{ quote: 'Everyone knows', kind: 'suggestion', text: 'Say why.' }])
  const left = () => page.locator('.cm-content').evaluate((el) => el.getBoundingClientRect().left)
  const before = await left()
  // The text does not move when comments come and go.
  await counter(page).click()
  await expect(cards(page)).toHaveCount(0)
  expect(await left()).toBe(before)
  await counter(page).click()
  await card(page, 'Say why.').click()
  await page.keyboard.press('r')
  await expect(chat(page)).toBeVisible()
  await expect(page.locator('.comments')).not.toHaveClass(/beside/)
  await expect(opened(page)).toContainText('Say why.')
  // All of it is in view.
  await expect(opened(page).getByRole('button', { name: 'Reply' })).toBeInViewport({ ratio: 1 })
  await close(page)
  await expect(page.locator('.comments')).toHaveClass(/beside/)
  await expect(opened(page)).toContainText('Say why.')
})

test('a reply is about the open comment, also where others begin at the same place', async ({
  page,
}) => {
  await commented(page, path, note, [
    { quote: 'Everyone knows', kind: 'suggestion', text: 'Say why.' },
    { quote: 'Everyone knows that sleep is important', kind: 'question', text: 'Is this news?' },
  ])
  const { requests } = await router(page, ['It may not be.'])
  await open(page)
  await enterKey(page)
  await close(page)
  await card(page, 'Is this news?').click()
  await page.keyboard.press('r')
  await expect(page.locator('#chat-note')).toHaveText('comment · Is this news?')
  await ask(page, 'Is it not?')
  await expect(page.locator('#chat-log')).toContainText('It may not be.')
  expect(sent(requests)).toContain('"text":"Is this news?"')
  expect(sent(requests)).not.toContain('Say why.')
  await close(page)
  // A click on a card is enough, wherever the cursor is.
  await page.keyboard.type('gg')
  await card(page, 'Say why.').click()
  await page.keyboard.press('Control+k')
  await expect(page.locator('#chat-note')).toHaveText('comment · Say why.')
})

test('a key that GitHub sends late still starts what someone asked for', async ({ page }) => {
  const github = repository({ '.env': `OPENROUTER_API_KEY=${key}\n` })
  await router(page, [[say('Everyone knows', 'Says who?')], 'Fine.'])
  await github.install(page)
  await openLogin(page)
  await page.locator('[name=repo]').fill('someone/notes')
  await page.locator('[name=token]').fill('github-private')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect(page.locator('dialog')).toBeHidden()
  await page.locator('.cm-content').focus()
  await writeNote(page, 'Memory', note)
  // The next sync would be ten seconds away.
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Synced')
  let answer = () => {}
  const late = new Promise<void>((resolve) => (answer = resolve))
  await page.route('https://api.github.com/**', async (route) => {
    await late
    await route.fallback()
  })
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+Shift+M')
  await expect(page.locator('#chat-alert')).toContainText('as soon as it has a key')
  answer()
  await expect(toast(page)).toContainText('1 new comment')
  await expect(chat(page)).toHaveCount(0)
  await expect(cards(page)).toHaveCount(1)
  // The message also leads back from another note.
  await page.keyboard.type(':e Other\n')
  await expect(page.locator('#filename')).toHaveText('Other.md')
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(page.locator('#filename')).toHaveText(path)
  await expect(opened(page)).toContainText('Says who?')
})

test('a comment far below opens with all of its card in view', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 })
  const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} has something to say.`)
  await router(page, [
    [
      say('Paragraph 40', 'Say what. '.repeat(12), { replacement: 'The next one' }),
      say('Paragraph 58', 'Say more. '.repeat(12), { replacement: 'This one' }),
    ],
    'Done.',
  ])
  await writeNote(page, 'Memory', long.join('\n\n'))
  await open(page)
  await enterKey(page)
  await close(page)
  await page.keyboard.press('Control+Shift+M')
  await toast(page).getByRole('button', { name: 'Show' }).click()
  const reply = opened(page).getByRole('button', { name: 'Reply' })
  await expect(opened(page)).toContainText('Say what.')
  await expect(reply).toBeInViewport({ ratio: 1 })
  await page.keyboard.type(']c')
  await expect(opened(page)).toContainText('Say more.')
  await expect(reply).toBeInViewport({ ratio: 1 })
})
