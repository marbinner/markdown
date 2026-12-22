import { test, expect, type Page } from '@playwright/test'
import { ask, close, enterKey, open, router, writeNote } from './agentMock'

const paragraphs = Array.from({ length: 60 }, (_, i) => 'Step ' + i + ' bounds $x_{' + i + '}$.')
const proof = ['# Proof', ...paragraphs, 'Hence $\\int f \\le \\int g$.'].join('\n\n')
const edit = (path: string, oldText: string, newText: string): [string, object] => [
  'edit',
  { path, edits: [{ oldText, newText }] },
]
const last = (messages: { content: unknown }[]) => JSON.stringify(messages.at(-1))
const question = (page: Page) => page.getByRole('group', { name: 'The agent needs your OK' })
async function start(page: Page) {
  await open(page)
  await enterKey(page)
}

test('an edit shows as a diff that opens the note at the change, with the raw call kept in the trace', async ({
  page,
  context,
}) => {
  const { errors } = await router(page, [
    [edit('Proof.md', '\\int f \\le', '\\int f \\, d\\mu \\le')],
    [edit('Proof.md', 'not in the note', '\\alpha')],
    'Done.',
  ])
  await writeNote(page, 'Proof', proof)
  await page.keyboard.type(':e Elsewhere')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Elsewhere.md')
  await start(page)
  await ask(page, 'Add the measure.')
  const log = page.locator('#chat-log')
  await expect(log).toContainText('Done.')

  const card = page.getByRole('region', { name: 'Change to Proof.md' })
  await expect(card.locator('header')).toHaveText('EditedProof.md+1 −1')
  await expect(card.locator('.chat-diff del')).toHaveText('Hence $\\int f \\le \\int g$.')
  await expect(card.locator('.chat-diff ins')).toHaveText('Hence $\\int f \\, d\\mu \\le \\int g$.')
  await expect(card.locator('mark')).toContainText('d\\mu')
  await expect(card).not.toContainText('Step 50')
  // A call that failed reads as plain text too.
  await log.getByText('Failed · edit').click()
  await expect(log).toContainText('oldText: not in the note\nnewText: \\alpha')
  await expect(log).not.toContainText('\\\\')

  await card.getByRole('button', { name: 'Proof.md' }).click()
  await expect(page.locator('#filename')).toHaveText('Proof.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.cm-activeLine')).toContainText('Hence')

  const opened = context.waitForEvent('page')
  await page.keyboard.press('Control+Shift+Enter')
  const trace = await opened
  await expect(trace.locator('body')).toContainText('\\\\int f \\\\, d\\\\mu')
  expect(errors).toEqual([])
})

test('a long diff starts folded and a new note is shown as created', async ({ page }) => {
  await router(page, [[['write', { path: 'Long.md', content: proof }]], 'Done.'])
  await start(page)
  await ask(page, 'Write the proof.')
  const card = page.getByRole('region', { name: 'Change to Long.md' })
  await expect(card.locator('header')).toContainText('Created')
  await expect(card).toContainText('# Proof')
  await expect(card).not.toContainText('Hence')
  await card.getByRole('button', { name: 'Show all' }).click()
  await expect(card).toContainText('Hence')
  await card.getByRole('button', { name: 'Show less' }).click()
  await expect(card).not.toContainText('Hence')
  // The same card comes back from the saved chat.
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(card.locator('header')).toContainText('Created')
  await expect(card.getByRole('button', { name: 'Show all' })).toBeVisible()
})

test('the agent waits for an answer before it changes AGENTS.md', async ({ page }) => {
  const guidance = 'Keep $\\E$ for expectation.'
  const { requests } = await router(page, [
    [['write', { path: 'AGENTS.md', content: guidance }]],
    'I left it alone.',
    [['write', { path: 'AGENTS.md', content: guidance }]],
    'Saved.',
  ])
  await start(page)
  await ask(page, 'Remember my notation.')
  await expect(question(page)).toContainText('Let the agent change AGENTS.md?')
  await expect(question(page).locator('.chat-diff')).toHaveText(guidance)
  await expect(page.locator('#chat-state')).toHaveText('Waiting for you')
  // The safe answer is the one under the finger.
  await expect(page.getByRole('button', { name: 'Don’t allow' })).toBeFocused()
  expect(requests).toHaveLength(1)
  await page.keyboard.press('Enter')
  await expect(page.locator('#chat-log')).toContainText('I left it alone.')
  await expect(question(page)).toBeHidden()
  expect(last(requests[1].messages)).toContain('did not allow this change')
  await expect(page.locator('.chat-change')).toHaveCount(0)

  await ask(page, 'Please do.')
  await question(page).getByRole('button', { name: 'Allow', exact: true }).click()
  await expect(page.locator('#chat-log')).toContainText('Saved.')
  await expect(page.locator('.chat-change')).toContainText(guidance)
})

test('removing most of a long note waits, also while chat is closed, and Stop means no', async ({
  page,
}) => {
  const { requests, errors } = await router(page, [
    [['read', { path: 'Proof.md' }]],
    [['write', { path: 'Proof.md', content: '# Proof' }]],
    'Never sent',
  ])
  await writeNote(page, 'Proof', proof)
  await start(page)
  await ask(page, 'Shorten it.')
  await expect(question(page)).toContainText('Let the agent remove most of Proof.md?')
  await close(page)
  await expect(page.locator('#agent-status')).toContainText('Waiting for you')
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('button', { name: 'Don’t allow' })).toBeFocused()
  await page.getByRole('button', { name: 'Stop agent' }).click()
  await expect(question(page)).toBeHidden()
  await expect(page.locator('#chat-stop')).toBeHidden()
  await expect(page.locator('.cm-content')).toContainText('Step 0')
  await expect(page.locator('.chat-change')).toHaveCount(0)
  expect(requests).toHaveLength(2)
  expect(errors).toEqual([])
})

test('undo restores the notes it can and names the ones that changed since', async ({ page }) => {
  await router(page, [
    [edit('One.md', 'first', 'agent'), edit('Two.md', 'second', 'agent')],
    'Both changed.',
  ])
  await writeNote(page, 'One', 'The first note')
  await writeNote(page, 'Two', 'The second note')
  await start(page)
  await ask(page, 'Change both.')
  await expect(page.locator('#chat-log')).toContainText('Both changed.')
  await close(page)
  await page.keyboard.type('A, and mine')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await ask(page, '/undo')
  const event = page.locator('.chat-event').first()
  await expect(event).toContainText('Undid changes to One.md')
  await expect(event).toContainText('Left as is because of later changes: Two.md')
  await expect(page.locator('.cm-content')).toHaveText('The agent note, and mine')
  await close(page)
  await page.keyboard.type(':e One')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toHaveText('The first note')
})
