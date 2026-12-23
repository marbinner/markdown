import { expect, test, type Page } from '@playwright/test'
import { ask, enterKey, open, router } from './agentMock'
import { text } from './typing'

const convergence = `# Convergence

$$\\int f = 1 \\label{eq:one}$$

> [!theorem] Fatou \\label{thm:fatou}
> Let $f_n \\ge 0$. Then
> $$\\int \\liminf f_n \\le \\liminf \\int f_n \\label{eq:fatou}$$

## An example

Some text.
`
const log = (page: Page) => page.locator('#chat-log')
const reply = (page: Page) => page.locator('.chat-reply article').last()
const link = (page: Page, name: string) => reply(page).getByRole('link', { name })
const filename = (page: Page) => page.locator('#filename')
const active = (page: Page) => page.locator('.cm-activeLine')
const toast = (page: Page) => page.locator('#toast')
const said = (page: Page) => page.locator('#chat-said')

/** Open chat beside a note, with these notes next to it. */
async function start(page: Page, answers: Parameters<typeof router>[1], notes = {}) {
  const mock = await router(page, answers)
  const here = '# Here\n\n## My plan\n\nText'
  const all = { 'Analysis/Convergence': convergence, Here: here, ...notes }
  // Imports only keep folders that come with a folder or an archive.
  await page.evaluate(async (all) => {
    const request = indexedDB.open('folio:' + location.pathname)
    await new Promise((resolve) => (request.onsuccess = resolve))
    const tx = request.result.transaction(['notes', 'meta'], 'readwrite')
    for (const [name, text] of Object.entries(all))
      tx.objectStore('notes').put({ path: name + '.md', text, cursor: 0, dirty: true })
    tx.objectStore('meta').put(['Here.md'], 'recent')
    await new Promise((resolve) => (tx.oncomplete = resolve))
    request.result.close()
  }, all)
  await page.reload()
  await expect(filename(page)).toHaveText('Here.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await enterKey(page)
  return mock
}

test('an answer shows the numbers of the notes, and its links open them here', async ({
  page,
  context,
}) => {
  const answer = [
    'By \\eqref{eq:fatou} and Theorem \\ref{thm:fatou}, but not \\ref{thm:gone}, and $x = \\ref{eq:one}$.',
    'See [the example](Analysis/Convergence.md#an-example), [nothing](Gone.md), [a part](Analysis/Convergence.md#gone),',
    'and [my plan](#my-plan). Compare [Definition 2](https://example.org/paper "In here").',
  ].join('\n')
  const { errors } = await start(page, [answer])
  await ask(page, 'Where is it?')
  await expect(reply(page)).toContainText(
    'By (2) in Convergence and Theorem 1 in Convergence, but not thm:gone?',
  )
  // Only what no note has is marked.
  await expect(reply(page).locator('.missing')).toHaveText('thm:gone?')
  await expect(reply(page).locator('.missing')).toHaveAttribute('title', 'No note has this label.')

  // A link to a note looks like any other link.
  for (const name of ['the example', 'Definition 2'])
    await expect(link(page, name)).toHaveCSS('text-decoration-line', 'underline')

  const tabs = context.pages().length
  const back = async () => {
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(filename(page)).toHaveText('Here.md')
  }
  await link(page, '(2) in Convergence').click()
  await expect(filename(page)).toHaveText('Analysis/Convergence.md')
  await expect(active(page)).toContainText('\\label{eq:fatou}')
  await expect(page.locator('.cm-content')).toBeFocused()
  await back()
  // The keyboard does the same.
  await link(page, '1 in Convergence').focus()
  await page.keyboard.press('Enter')
  await expect(active(page)).toContainText('\\label{thm:fatou}')
  // The key only opens the note.
  expect(await text(page)).toBe(convergence)
  await back()
  await link(page, 'the example').click({ modifiers: ['ControlOrMeta'] })
  await expect(active(page)).toHaveText('## An example')
  await back()
  await link(page, 'nothing').click()
  await expect(toast(page)).toHaveText('There is no note called Gone.md')
  await expect(filename(page)).toHaveText('Here.md')
  await link(page, 'a part').click()
  await expect(toast(page)).toHaveText('There is no “gone” in Analysis/Convergence.md')
  await back()
  await link(page, 'my plan').click()
  await expect(active(page)).toHaveText('## My plan')
  expect(context.pages()).toHaveLength(tabs)

  // The web opens in a new tab, and the address shows before that.
  const web = link(page, 'Definition 2')
  await expect(web).toHaveAttribute('title', 'In here\nhttps://example.org/paper')
  await context.route('https://example.org/**', (route) => route.fulfill({ body: 'A paper' }))
  const opened = context.waitForEvent('page')
  await web.click()
  await expect(await opened).toHaveURL('https://example.org/paper')
  await expect(filename(page)).toHaveText('Here.md')
  expect(errors).toEqual([])
})

test('an answer leads to its own footnotes and labels, and lets people choose between notes', async ({
  page,
}) => {
  const lines = Array.from({ length: 60 }, (_, i) => 'Line ' + i)
  const answer = [
    '$$a = b \\label{eq:mine}$$',
    ...lines,
    'Use \\eqref{eq:mine} and \\eqref{main}.[^1]',
    ...lines,
    '[^1]: A small remark.',
  ].join('\n\n')
  await start(page, [answer], { One: '$$a \\label{main}$$', Two: 'Text\n\n$$b \\label{main}$$' })
  await ask(page, 'Tell me')
  await expect(reply(page)).toContainText('Use (eq:mine) and (main) in several notes.')
  await link(page, '(eq:mine)').click()
  await expect(reply(page).locator('.katex-display')).toBeInViewport()
  await link(page, '[1]').click()
  await expect(reply(page).getByText('A small remark.')).toBeInViewport()
  await expect(filename(page)).toHaveText('Here.md')

  await link(page, 'in several notes').click()
  await expect(page.locator('dialog')).toContainText('Notes with the label “main”')
  // The list shows the place, as it does for a reference in a note.
  await expect(page.locator('dialog .match')).toContainText('\\label{main}')
  await page.getByRole('option', { name: 'Two.md' }).click()
  await expect(filename(page)).toHaveText('Two.md')
  await expect(active(page)).toHaveText('$$b \\label{main}$$')
})

test('an answer can repeat a link of the open note', async ({ page }) => {
  const answer = '[Convergence](Analysis/Convergence.md) leads to [its neighbour](Neighbour.md#an-end).'
  await start(page, [answer], { 'Analysis/Neighbour': '# Neighbour\n\n## An end' })
  await ask(page, 'What is next?')
  await link(page, 'its neighbour').click()
  await expect(toast(page)).toHaveText('There is no note called Neighbour.md')
  await link(page, 'Convergence').click()
  await expect(filename(page)).toHaveText('Analysis/Convergence.md')
  await link(page, 'its neighbour').click()
  await expect(filename(page)).toHaveText('Analysis/Neighbour.md')
  await expect(active(page)).toHaveText('## An end')
})

test('links in an answer stay with the note of the question', async ({ page }) => {
  const lemma = '# Lemma\n\n## Proof\n\n$$b \\label{main}$$'
  const here = '# Here\n\n## My plan\n\n$$x$$\n\n$$a \\label{main}$$\n\n## Proof\n\nMine'
  const answer =
    'Read [its proof](Lemma.md#proof), [your proof](#proof), [your plan](#my-plan) and \\eqref{main}.'
  const comment = {
    path: 'Lemma.md',
    quote: 'Lemma',
    kind: 'question',
    text: 'By \\eqref{main} and [this](#proof)?',
  }
  await start(page, [[['comment', comment]], answer], { Lemma: lemma, Here: here })
  await ask(page, 'What next?')
  const remark = log(page).locator('.chat-remark article')
  // Each is about its own note.
  await expect(reply(page)).toContainText('your plan and (2).')
  await expect(remark).toHaveText('By (1) and this?')
  const steps = async () => {
    await link(page, 'its proof').click()
    await expect(filename(page)).toHaveText('Lemma.md')
    for (const [name, line] of [
      ['your proof', '## Proof'],
      ['your plan', '## My plan'],
      ['(2)', '$$a \\label{main}$$'],
    ]) {
      await link(page, name).click()
      await expect(filename(page)).toHaveText('Here.md')
      await expect(active(page)).toHaveText(line)
      await remark.getByRole('link', { name: 'this' }).click()
      await expect(filename(page)).toHaveText('Lemma.md')
    }
  }
  await steps()
  // A search can show the answer without its question.
  await page.locator('#chat textarea').press('ControlOrMeta+f')
  await page.locator('#chat-search input').fill('your plan')
  await expect(log(page).locator('.chat-user')).toHaveCount(0)
  await expect(reply(page)).toContainText('your plan and (2).')
  await link(page, 'your plan').click()
  await expect(active(page)).toHaveText('## My plan')
})

test('a comment in chat shows references as the card beside the text does', async ({ page }) => {
  const comment = {
    path: 'Here.md',
    quote: 'My plan',
    kind: 'question',
    text: 'As in \\eqref{eq:fatou}?',
  }
  await start(page, [[['comment', comment]], 'One remark.'])
  await ask(page, 'Check this')
  await expect(log(page).locator('.chat-remark article')).toHaveText('As in (2) in Convergence?')
  await expect(page.locator('.comment-body')).toHaveText('As in (2) in Convergence?')
})

test('drawing answers again keeps the place of a reader', async ({ page }) => {
  // These take more lines as soon as they have the names of their notes.
  const first = Array.from({ length: 40 }, () => 'by \\eqref{i}').join(', ')
  const second = Array.from({ length: 40 }, (_, i) => 'Paragraph ' + i).join('\n\n')
  await start(page, [first, second], { Integrals: '$$i \\label{i}$$' })
  // Safari does not keep the place by itself.
  await page.addStyleTag({ content: '#chat-history { overflow-anchor: none }' })
  await ask(page, 'First')
  await expect(reply(page)).toContainText('by (1) in Integrals')
  await ask(page, 'Second')
  await expect(reply(page)).toContainText('Paragraph 39')

  const line = page.locator('.chat-reply p', { hasText: 'Paragraph 9' })
  const top = () => line.evaluate((el) => el.getBoundingClientRect().top)
  await line.evaluate((el) => el.scrollIntoView())
  const before = await top()
  const newName = 'All that anybody should know about integrals'
  await page.locator('.cm-content').focus()
  await page.keyboard.type(':e Integrals\n')
  await expect(filename(page)).toHaveText('Integrals.md')
  await page.keyboard.type(':rename\n')
  await page.getByRole('textbox', { name: 'File name' }).fill(newName)
  await page.keyboard.press('Enter')
  await expect(filename(page)).toHaveText(newName + '.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  // New macros draw everything again.
  await page.keyboard.type(':e Macros\n')
  await expect(filename(page)).toHaveText('Macros.md')
  await page.evaluate(() => {
    const { view } = (document.querySelector('.cm-content') as any).cmTile
    view.dispatch({ changes: { from: 0, insert: '```math\n\\newcommand{\\mine}{x}\n```\n' } })
    ;(document.querySelector('.chat-reply article') as any).old = true
  })
  await expect
    .poll(() =>
      page
        .locator('.chat-reply article')
        .first()
        .evaluate((el) => (el as any).old),
    )
    .toBeUndefined()
  await expect(page.locator('.chat-reply article').first()).toContainText('(1) in ' + newName)
  await expect(page.locator('.chat-reply article[aria-busy]')).toHaveCount(0)
  expect(Math.abs((await top()) - before)).toBeLessThan(3)
})

test('a screen reader hears a finished answer once', async ({ page }) => {
  const answer = 'It is **finite** by \\eqref{eq:fatou}, since $\\int f < \\infty$.'
  await start(page, [[['ls', {}]], answer, 'Again.'])
  await expect(said(page)).toHaveAttribute('role', 'status')
  await ask(page, 'Is it finite?')
  await expect(said(page)).toHaveText('It is finite by (2) in Convergence, since \\int f < \\infty.')
  // Not when the messages are drawn again.
  await page.keyboard.press('Control+f')
  await page.getByLabel('Search chat').fill('nothing like this')
  await expect(log(page)).toHaveText('No matches.')
  await page.keyboard.press('Escape')
  await ask(page, 'Sure?')
  await expect(said(page)).toHaveText('Again.')
  await page.keyboard.press('Control+k')
  await expect(page.locator('#chat')).toHaveCount(0)
  await page.keyboard.press('Control+k')
  await expect(log(page)).toContainText('Again.')
  await expect(said(page)).toBeEmpty()
  await expect(page.getByRole('region', { name: 'Conversation' })).toBeVisible()
})
