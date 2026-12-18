import { test, expect, type Page } from '@playwright/test'

const key = 'sk-or-v1-fake-openrouter-key'
const sample = 'Gaussian integral.md'
const model = 'deepseek/deepseek-v4.1-flash-1214'
const url = 'https://openrouter.ai/api/v1/chat/completions'
type Request = {
  model: string
  messages: { role: string; content: unknown }[]
  tools?: { function: { name: string } }[]
}
type Call = [string, object]

async function router(page: Page, responses: (string | Call[] | Promise<string>)[]) {
  const requests: Request[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(url, async (route) => {
    const body = route.request().postDataJSON()
    requests.push(body)
    if (route.request().headers().authorization !== 'Bearer ' + key) errors.push('Missing key')
    const item = await responses.shift()
    if (item === undefined) errors.push('Unexpected API call')
    const calls = Array.isArray(item)
    const delta = calls
      ? {
          tool_calls: item.map(([name, args], index) => ({
            index,
            id: 'call_' + requests.length + '_' + index,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
          })),
        }
      : { content: item ?? 'Unexpected reply' }
    const stream =
      [
        { delta: { role: 'assistant' }, finish_reason: null },
        { delta, finish_reason: null },
        { delta: {}, finish_reason: calls ? 'tool_calls' : 'stop' },
      ]
        .map(
          (c) =>
            'data: ' +
            JSON.stringify({
              id: 'test-' + requests.length,
              object: 'chat.completion.chunk',
              model,
              created: 1,
              choices: [{ index: 0, ...c }],
            }) +
            '\n\n',
        )
        .join('') + 'data: [DONE]\n\n'
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'text/event-stream',
      body: stream,
    })
  })
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  return { requests, errors }
}
async function open(page: Page) {
  await page.keyboard.type(' a')
  await expect(page.getByRole('dialog', { name: 'Notebook agent' })).toBeVisible()
}
async function enterKey(page: Page) {
  await page.getByLabel('OpenRouter API key').fill(key)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Message agent')).toBeFocused()
}
async function ask(page: Page, text: string) {
  await page.getByLabel('Message agent').fill(text)
  await page.keyboard.press('Enter')
}
async function close(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
}
test('a direct multi-file edit, cross-note context, restart and undo', async ({ page }) => {
  const { requests, errors } = await router(page, [
    [['read', { path: sample }]],
    [
      [
        'edit',
        { path: sample, edits: [{ oldText: '# The Gaussian integral', newText: '# Weekend notes' }] },
      ],
      ['write', { path: 'AGENTS.md', content: 'Use British spelling.' }],
    ],
    'Updated **both files**.',
    'I remember.',
    'The user asked for an updated heading.',
    'After summary.',
  ])
  await page.keyboard.type('V')
  await open(page)
  await expect(page.locator('#chat-note')).toContainText('selection')
  await enterKey(page)
  await ask(page, 'Change this heading and add guidance.')
  await expect(page.locator('#chat-log')).toContainText('both files')
  expect(requests).toHaveLength(3)
  expect(requests[0].model).toBe(model)
  expect(requests[0].tools?.map((t) => t.function.name)).toEqual([
    'ls',
    'find',
    'grep',
    'read',
    'edit',
    'write',
  ])
  expect(JSON.stringify(requests[0].messages.at(-1))).toContain('The Gaussian integral')
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('bell-shaped')
  expect(requests[2].messages.filter((m) => m.role === 'tool')).toHaveLength(3)
  await close(page)
  await expect(page.locator('.cm-content')).toContainText('Weekend notes')
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill('AGENTS')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('AGENTS.md')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(page.locator('#chat-log')).toContainText('both files')
  await expect(page.getByLabel('OpenRouter API key')).toHaveValue('')
  await enterKey(page)
  await ask(page, 'Do you remember?')
  await expect(page.locator('#chat-log')).toContainText('I remember.')
  expect(requests[3].messages[0].content).toContain('Use British spelling.')
  expect(JSON.stringify(requests[3].messages.at(-1))).toContain('AGENTS.md')
  expect(JSON.stringify(requests[3])).toContain('Change this heading')
  await ask(page, '/compact')
  await expect(page.locator('#chat-log')).toContainText('Earlier context summarized')
  await ask(page, 'What was the summary?')
  await expect(page.locator('#chat-log')).toContainText('After summary.')
  expect(JSON.stringify(requests[5])).toContain('asked for an updated heading')
  expect(JSON.stringify(requests[5])).not.toContain('Change this heading')
  await ask(page, '/undo')
  await expect(page.locator('#chat-log')).toContainText('Undid changes')
  await close(page)
  await expect(page.locator('#filename')).toHaveText(sample)
  await expect(page.locator('.cm-content')).toContainText('The Gaussian integral')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(page.locator('#chat-log')).toContainText('Undid changes')
  await expect(page.locator('#chat-log')).toContainText('Change this heading')
  await ask(page, '/clear')
  await ask(page, '/clear yes')
  await expect(page.locator('#chat-log')).toContainText('One chat')
  expect(errors).toEqual([])
})

test('hide chat during streaming, steer a discussion, preserve editor focus, stop a request', async ({
  page,
}) => {
  function deferred() {
    let resolve!: (text: string) => void
    const promise = new Promise<string>((r) => (resolve = r))
    return { promise, resolve }
  }
  const first = deferred(),
    last = deferred()
  const { requests, errors } = await router(page, [first.promise, 'A short reply.', last.promise])
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('agent')
  await page.keyboard.press('Enter')
  await enterKey(page)
  await ask(page, 'Explain.')
  await expect.poll(() => requests.length).toBe(1)
  await ask(page, 'Keep it short.')
  await expect(page.locator('#chat-queue')).toContainText('Keep it short.')
  await close(page)
  await expect(page.locator('#agent-status')).toBeVisible()
  first.resolve('Initial explanation.')
  await expect.poll(() => requests.length).toBe(2)
  await expect(page.locator('#agent-status')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
  expect(JSON.stringify(requests[1])).toContain('Keep it short.')
  await open(page)
  await expect(page.locator('#chat-log')).toContainText('A short reply.')
  await ask(page, 'Stop me.')
  await expect.poll(() => requests.length).toBe(3)
  await page.keyboard.press('Control+c')
  await expect(page.locator('#chat-stop')).toBeHidden()
  last.resolve('No.')
  await expect(page.locator('#chat-log')).toContainText('Stopped')
  expect(errors).toEqual([])
})

test('automatic compaction preserves the full transcript and only sends summarized history', async ({
  page,
}) => {
  const { requests, errors } = await router(page, [
    'The early discussion was about calculus.',
    'A new reply.',
    'Still here.',
  ])
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('folio:/markdown/')
      r.onsuccess = () => resolve(r.result)
    })
    const t = db.transaction('chat', 'readwrite')
    for (let i = 0; i < 30; i++)
      t.objectStore('chat').add({
        kind: 'message',
        message: {
          role: 'user',
          content: 'Discussion #' + i + ' of calculus. ' + 'math '.repeat(1600),
          timestamp: Date.now(),
        },
      })
    await new Promise<void>((resolve) => {
      t.oncomplete = () => resolve()
    })
    db.close()
  })
  await open(page)
  await enterKey(page)
  await ask(page, 'Most recent question')
  await expect(page.locator('#chat-log')).toContainText('A new reply.')
  expect(requests).toHaveLength(2)
  expect(requests[0].tools).toBeUndefined()
  expect(JSON.stringify(requests[0])).toContain('Discussion #0')
  expect(JSON.stringify(requests[1])).not.toContain('Discussion #0')
  expect(JSON.stringify(requests[1])).toContain('Discussion #29')
  expect(JSON.stringify(requests[1])).toContain('The early discussion')
  expect(JSON.stringify(requests[1])).toContain('Most recent question')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(page.locator('#chat-log')).toContainText('Discussion #0')
  await page.keyboard.press('Control+f')
  await page.getByLabel('Search chat').fill('Discussion #0')
  await expect(page.locator('#chat-log')).not.toContainText('Discussion #29')
  await page.keyboard.press('Escape')
  await expect(page.locator('#chat-log')).toContainText('Discussion #29')
  await enterKey(page)
  await ask(page, 'Hello?')
  await expect(page.locator('#chat-log')).toContainText('Still here.')
  expect(JSON.stringify(requests[2])).toContain('The early discussion')
  expect(JSON.stringify(requests[2])).not.toContain('Discussion #0')
  expect(errors).toEqual([])
})

test('only note contents reach GitHub and clearing the linked device also clears chat', async ({
  page,
}) => {
  const token = 'test-github-credential'
  const writes: string[] = []
  const metadata = {
    id: 1,
    default_branch: 'main',
    private: true,
    visibility: 'private',
    permissions: { push: true },
  }
  await page.route('https://api.github.com/**', async (route) => {
    const r = route.request()
    expect(r.headers().authorization).toBe('Bearer ' + token)
    let json: unknown = metadata
    if (r.method() === 'PUT') {
      writes.push(Buffer.from(r.postDataJSON().content, 'base64').toString())
      json = { content: { sha: 'written' } }
    } else if (r.url().includes('git/trees/')) json = { tree: [], truncated: false }
    await route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  const { requests, errors } = await router(page, [
    [
      [
        'edit',
        { path: sample, edits: [{ oldText: 'The Gaussian integral', newText: 'Private local draft' }] },
      ],
    ],
    'Saved the heading.',
  ])
  await page.locator('#account').click()
  if (await page.locator('#login').isVisible()) await page.locator('dialog summary').click()
  await page.locator('[name=repo]').fill('someone/notes')
  await page.locator('[name=token]').fill(token)
  await page.getByText('Connect private repository').click()
  await expect(page.locator('#account')).toHaveText('Account')
  await page.locator('.cm-content').focus()
  await open(page)
  await enterKey(page)
  await ask(page, 'A private request.')
  await expect(page.locator('#chat-log')).toContainText('Saved the heading.')
  expect(JSON.stringify(requests)).not.toContain(token)
  await close(page)
  await page.keyboard.press('Control+s')
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toContain('Private local draft')
  expect(writes[0]).not.toContain('A private request.')
  expect(writes[0]).not.toContain(key)
  await expect(page.locator('#status')).toHaveText('Synced')
  await page.locator('#account').click()
  await page.locator('#disconnect').click()
  await page.locator('#clear').click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.cm-content')).toContainText('The Gaussian integral')
  await open(page)
  await expect(page.locator('#chat-log')).toContainText('One chat')
  expect(errors).toEqual([])
})

test('an active note edit is isolated in Vim undo and chat refuses to erase subsequent typing', async ({
  page,
}) => {
  await router(page, [
    [['edit', { path: sample, oldText: 'The Gaussian integral', newText: 'First draft' }]],
    'All done.',
  ])
  await open(page)
  await enterKey(page)
  await ask(page, 'Rename the heading')
  await expect(page.locator('#chat-log')).toContainText('All done.')
  await close(page)
  await expect(page.locator('.cm-content')).toContainText('First draft')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-content')).toContainText('The Gaussian integral')
  await page.keyboard.press('Control+r')
  await expect(page.locator('.cm-content')).toContainText('First draft')
  await page.keyboard.type('A from author')
  await page.keyboard.press('Escape')
  await open(page)
  await ask(page, '/undo')
  await expect(page.locator('#chat-alert')).toContainText('outside this run')
  await close(page)
  await expect(page.locator('.cm-content')).toContainText('from author')
})
