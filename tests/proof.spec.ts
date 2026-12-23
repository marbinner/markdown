import { expect, test, type Page } from '@playwright/test'
import { ask, close, enterKey, open, router, writeNote } from './agentMock'
import { card, cards, opened } from './comments'
import { give, listModels, photo, seeing } from './photos'
import { text } from './typing'

const note = String.raw`# Fatou

> [!theorem] Fatou
> Then $\int \liminf f_n \le \liminf \int f_n$.

> [!proof]
> Put $g_n = \inf_{k \ge n} f_k$.
> By dominated convergence, the claim follows.

Let $E$ be a set.`
const remark = (quote: string, kind: string, text: string, replacement?: string): [string, object] => [
  'comment',
  { path: 'Fatou.md', quote, kind, text, replacement },
]
const repair = remark(
  'By dominated convergence',
  'problem',
  'Nothing dominates $g_n$. **Certain.**',
  'By monotone convergence',
)
const log = (page: Page) => page.locator('#chat-log')
const composer = (page: Page) => page.getByLabel('Message agent')
const parts = (message: { content: unknown }) => message.content as { text: string }[]

test('the agent comments next to the text, and undo takes its comments back', async ({
  page,
  context,
}) => {
  const { requests, errors } = await router(page, [
    [repair, remark('$E$', 'question', 'Is it measurable?'), remark('$F$', 'question', 'What is it?')],
    'Two remarks.',
    'Fine.',
  ])
  await writeNote(page, 'Fatou', note)
  await open(page)
  await enterKey(page)
  await ask(page, 'Please review this.')
  await expect(log(page)).toContainText('Two remarks.')
  await expect(cards(page)).toHaveCount(2)
  await expect(card(page, 'Nothing dominates')).toContainText('Replace with')
  expect(await text(page)).toBe(note)

  // The chat shows what it did, with a call that failed as always.
  const shown = page.getByRole('region', { name: 'Comment on Fatou.md' })
  await expect(shown).toHaveCount(2)
  await expect(shown.first().locator('header')).toHaveText('Commented onFatou.mdproblem')
  await expect(shown.first().locator('del')).toHaveText('By dominated convergence')
  await expect(shown.first().locator('ins')).toHaveText('By monotone convergence')
  await expect(shown.first().locator('strong')).toHaveText('Certain.')
  await expect(log(page).getByText('Failed · comment')).toBeVisible()
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('does not have this quote')

  // From there, back to the passage.
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Elsewhere\n')
  await expect(page.locator('#filename')).toHaveText('Elsewhere.md')
  await shown.last().getByRole('button', { name: 'Fatou.md' }).click()
  await expect(page.locator('#filename')).toHaveText('Fatou.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(opened(page)).toContainText('Is it measurable?')

  const trace = context.waitForEvent('page')
  await page.keyboard.press('Control+Shift+Enter')
  await expect((await trace).locator('body')).toContainText('Commented on Fatou.md · problem')

  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(cards(page)).toHaveCount(2)
  await open(page)
  await enterKey(page)
  await expect(shown).toHaveCount(2)
  await ask(page, '/undo')
  await expect(log(page)).toContainText('Removed 2 comments')
  await expect(cards(page)).toHaveCount(0)
  await ask(page, 'And now?')
  await expect(log(page)).toContainText('Fine.')
  expect(JSON.stringify(requests.at(-1)!.messages)).toContain('User removed comments that you left: 2')
  expect(await text(page)).toBe(note)
  expect(errors).toEqual([])
})

test('a check sends the proof at the cursor and never changes the note', async ({ page }) => {
  const edit = { path: 'Fatou.md', edits: [{ oldText: 'dominated', newText: 'monotone' }] }
  const { requests, errors } = await router(page, [
    [repair, ['edit', edit]],
    'It holds after one repair.',
    [['edit', edit]],
    'Done.',
  ])
  await writeNote(page, 'Fatou', note)
  await page.keyboard.type(':agent Something else\n')
  await enterKey(page)
  await expect(composer(page)).toHaveValue('Something else')
  await close(page)
  await page.keyboard.type('/Put\n')
  await page.keyboard.type(' vp')
  await expect(log(page)).toContainText('It holds after one repair.')
  await expect(page.locator('.chat-user')).toHaveText('Check this proof · Fatou.md, lines 6–8')
  // The message box still has what was in it.
  await expect(composer(page)).toHaveValue('Something else')

  const [context, brief] = parts(requests[0].messages.at(-1)!)
  expect(context.text).toContain('Editor context')
  expect(brief.text).toContain('careful referee')
  expect(brief.text).toContain('<statement note="Fatou.md" lines="3–4">\n> [!theorem] Fatou')
  expect(brief.text).toContain('<proof note="Fatou.md" lines="6–8">\n> [!proof]')
  await expect(log(page).getByText('Failed · edit')).toBeVisible()
  expect(await text(page)).toBe(note)
  await expect(cards(page)).toHaveCount(1)

  // An answer to that can ask for the change.
  await ask(page, 'Then change it.')
  await expect(log(page)).toContainText('Done.')
  expect(await text(page)).toBe(note.replace('dominated', 'monotone'))
  // The note says now what the comment suggested.
  await expect(cards(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a message during a check does not let the agent edit', async ({ page }) => {
  let answer = (_text: string) => {}
  const edit = { path: 'Fatou.md', edits: [{ oldText: 'dominated', newText: 'monotone' }] }
  const { requests } = await router(page, [
    new Promise<string>((resolve) => (answer = resolve)),
    [['edit', edit]],
    'It is sharp.',
  ])
  await writeNote(page, 'Fatou', note)
  await open(page)
  await enterKey(page)
  await ask(page, '/check-proof')
  await expect.poll(() => requests.length).toBe(1)
  await ask(page, 'Is it sharp?')
  await expect(page.locator('#chat-queue')).toContainText('Is it sharp?')
  answer('Let me see.')
  await expect(log(page)).toContainText('It is sharp.')
  await expect(log(page).getByText('Failed · edit')).toBeVisible()
  expect(await text(page)).toBe(note)
})

test('a check waits for a key and takes a selection and a remark', async ({ page }) => {
  const { requests } = await router(page, ['It is one.', 'Yes.'])
  await writeNote(page, 'Fatou', note)
  await page.keyboard.type('GV')
  await page.keyboard.type(':checkproof Is this precise?\n')
  await enterKey(page)
  await expect(composer(page)).toHaveValue('/check-proof Is this precise?')
  expect(requests).toHaveLength(0)
  await page.keyboard.press('Enter')
  await expect(log(page)).toContainText('It is one.')
  await expect(composer(page)).toHaveValue('')
  await expect(page.locator('.chat-user')).toHaveText(
    'Check this selection · Fatou.md, line 10\nIs this precise?',
  )
  const [, brief] = parts(requests[0].messages.at(-1)!)
  expect(brief.text).toContain('<selection note="Fatou.md" lines="10">\nLet $E$ be a set.\n</selection>')

  // The same as a command in chat, about the note as a whole.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.type('gg')
  await open(page)
  await composer(page).fill('/check')
  await expect(page.locator('#chat-commands').getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.locator('.chat-user').last()).toHaveText('Check this note · Fatou.md, lines 1–10')
  await expect(log(page)).toContainText('Yes.')
})

test('people can change how proofs are checked', async ({ page }) => {
  const { requests } = await router(page, ['Gut.'])
  await writeNote(page, 'Fatou', note)
  await page.keyboard.type(':checkproof edit\n')
  await expect(page.locator('#filename')).toHaveText('Prompts/Check proof.md')
  expect(await text(page)).toContain('{{selection}}')
  await page.keyboard.type('ggdGiSei streng.')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Fatou\n')
  await page.keyboard.type(':checkproof edit\n')
  await expect(page.locator('#filename')).toHaveText('Prompts/Check proof.md')
  expect(await text(page)).toBe('Sei streng.')
  await page.keyboard.type(':e Fatou\n')
  await expect(page.locator('#filename')).toHaveText('Fatou.md')
  await page.keyboard.type('/Put\n')
  await open(page)
  await enterKey(page)
  await composer(page).fill('/check')
  // The command and the note with its text are one entry.
  await expect(page.locator('#chat-commands').getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(log(page)).toContainText('Gut.')
  const [, brief] = parts(requests[0].messages.at(-1)!)
  expect(brief.text).toMatch(/^Sei streng\.\n\n<statement/)
})

test('a check that does not run gives back what was in the message box', async ({ page }) => {
  await router(page, [])
  await page.keyboard.type(':e Empty\n')
  await page.keyboard.type(':agent My draft\n')
  await enterKey(page)
  await page.keyboard.press('Escape')
  await page.keyboard.type(' vp')
  await expect(page.locator('#chat-alert')).toHaveText('This note is still empty.')
  await expect(composer(page)).toHaveValue('My draft')

  // The same when someone deletes the command that waits for a key.
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':agent My draft\n')
  await expect(page.getByLabel('OpenRouter API key')).toBeFocused()
  await close(page)
  await page.keyboard.type(':checkproof one\n')
  await expect(composer(page)).toHaveValue('/check-proof one')
  await close(page)
  await page.keyboard.type(':checkproof two\n')
  await expect(composer(page)).toHaveValue('/check-proof two')
  await composer(page).press('Control+a')
  await composer(page).press('Backspace')
  await expect(composer(page)).toHaveValue('My draft')
})

test('a message with images waits while a proof is checked', async ({ page }) => {
  const { requests, errors } = await router(page, ['It holds.', 'A maximum.'])
  await listModels(page, seeing)
  await writeNote(page, 'Fatou', note)
  await page.keyboard.type(':agent What does this say?\n')
  await enterKey(page)
  await give(composer(page), 'paste', await photo(page))
  const images = page.locator('#chat-images img[src]')
  await expect(images).toHaveCount(1)
  await close(page)
  await page.keyboard.type('/Put\n')
  await page.keyboard.type(' vp')
  await expect(log(page)).toContainText('It holds.')
  await expect(composer(page)).toHaveValue('What does this say?')
  await expect(images).toHaveCount(1)
  expect(JSON.stringify(requests[0])).not.toContain('image_url')

  await composer(page).press('Enter')
  await expect(log(page)).toContainText('A maximum.')
  await expect(images).toHaveCount(0)
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('image_url')
  expect(errors).toEqual([])
})

test.describe('without the copy for offline use', () => {
  test.use({ serviceWorkers: 'block' })
  test('a draft is no remark for a check that could not start', async ({ page }) => {
    await router(page, [])
    await page.route(/assets\/runtime-[\w-]+\.js/, (route) => route.abort())
    await writeNote(page, 'Fatou', note)
    await page.keyboard.type(':agent My draft\n')
    await enterKey(page)
    await close(page)
    await page.keyboard.type(' vp')
    await expect(page.locator('#chat-alert')).toContainText('Part of the editor could not be loaded.')
    await expect(composer(page)).toHaveValue('My draft')
  })
})

test('without the plugin, the agent cannot comment', async ({ page }) => {
  const { requests } = await router(page, ['One finding.'])
  await writeNote(page, 'Fatou', note)
  await page.keyboard.type(':plugins\n')
  await page.getByRole('checkbox', { name: 'Comments', exact: true }).uncheck()
  await page.keyboard.press('Escape')
  await open(page)
  await enterKey(page)
  await ask(page, '/check-proof')
  await expect(log(page)).toContainText('One finding.')
  const names = requests[0].tools!.map(({ function: { name } }) => name)
  expect(names).toContain('read')
  expect(names).not.toContain('comment')
})
