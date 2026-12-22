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

async function router(page: Page, responses: (string | Call[] | Promise<string>)[], accounting = false) {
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
        ...(accounting
          ? [{ delta: { reasoning: 'Provider reasoning sample <script>' }, finish_reason: null }]
          : []),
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
              usage:
                accounting && c.finish_reason
                  ? {
                      prompt_tokens: 100,
                      completion_tokens: 20,
                      total_tokens: 120,
                      prompt_tokens_details: { cached_tokens: 70 },
                      completion_tokens_details: { reasoning_tokens: 5 },
                      cost: 0.00042,
                      is_byok: false,
                    }
                  : undefined,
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
  await expect(page.getByRole('complementary', { name: 'Notebook agent' })).toBeVisible()
}
async function enterKey(page: Page) {
  await page.getByLabel('OpenRouter API key').fill(key)
  await page.getByRole('button', { name: 'Use once' }).click()
  await expect(page.getByLabel('Message agent')).toBeFocused()
}
async function ask(page: Page, text: string) {
  await page.getByLabel('Message agent').fill(text)
  await page.keyboard.press('Enter')
}
async function close(page: Page) {
  await page.keyboard.press('Control+k')
  await expect(page.locator('#chat')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
}
test('Esc keeps chat visible, Ctrl K focuses or hides it without losing drafts or editor selections', async ({
  page,
}) => {
  const { requests, errors } = await router(page, [])
  const composer = page.getByLabel('Message agent')
  await page.keyboard.type('V')
  await page.keyboard.press('Control+k')
  await expect(page.getByLabel('OpenRouter API key')).toBeFocused()
  await expect(page.locator('#chat-note')).toContainText('selection')
  await enterKey(page)
  await composer.fill('Unsent draft')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(composer).toBeVisible()
  await expect(page.locator('#chat-note')).toContainText('selection')
  await page.keyboard.press('Escape')
  await page.keyboard.type('A more')
  await page.keyboard.press('Control+k')
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue('Unsent draft')
  await close(page)
  await page.keyboard.press('Meta+k')
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue('Unsent draft')
  await page.keyboard.press('Meta+k')
  await expect(page.locator('#chat')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Meta+k')
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue('Unsent draft')
  await close(page)
  await expect(page.locator('#mode')).toHaveText('INSERT')
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral more')
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test('Ctrl K is listed in shortcuts and still moves up inside pickers', async ({ page }) => {
  await router(page, [])
  const input = page.getByRole('combobox')
  const selected = page.getByRole('option', { selected: true })
  await page.keyboard.press('Control+p')
  await input.fill('Ctrl+K')
  await expect(selected).toContainText('Agent chat')
  await expect(selected).toContainText('Ctrl K')
  await page.keyboard.press('Control+o')
  await input.fill('gauss')
  await page.keyboard.press('Control+j')
  await expect(selected).toContainText('Create gauss.md')
  await page.keyboard.press('Control+k')
  await expect(selected).toContainText(sample)
  await expect(input).toBeFocused()
  await expect(page.locator('#chat')).toHaveCount(0)
})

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
    'read_guide',
    'read_settings',
    'update_settings',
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
  await expect(page.locator('#chat-log')).toBeEmpty()
  expect(errors).toEqual([])
})

test('thinking expands live, follows the run, and stays separate from the reply', async ({ page }) => {
  const { requests, errors } = await router(page, [])
  // Deliver individual SSE chunks to the real provider adapter, pausing between stages.
  const stream = await page.evaluateHandle((url) => {
    const original = window.fetch
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c
      },
    })
    window.fetch = async (input, init) => {
      if ((input instanceof Request ? input.url : String(input)) !== url) return original(input, init)
      return new Response(stream, {
        headers: { 'content-type': 'text/event-stream' },
      })
    }
    return (data: string) => {
      controller.enqueue(new TextEncoder().encode(data))
      if (data.includes('[DONE]')) controller.close()
    }
  }, url)
  function send(delta: object, done = false) {
    const chunk = {
      id: 'stream-test',
      object: 'chat.completion.chunk',
      model,
      created: 1,
      choices: [{ index: 0, delta, finish_reason: done ? 'stop' : null }],
    }
    return stream.evaluate(
      (write, data) => write(data),
      'data: ' + JSON.stringify(chunk) + '\n\n' + (done ? 'data: [DONE]\n\n' : ''),
    )
  }
  await open(page)
  await enterKey(page)
  await ask(page, 'Make a plan.')
  const status = page.locator('#chat-progress')
  const body = page.locator('#chat-progress-body')
  const field = page.getByLabel('Message agent')
  await expect(status).toContainText('Thinking')
  const dot = status.locator('.chat-dots i').first()
  await expect(dot).toHaveCSS('animation-name', 'chat-pulse')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(dot).toHaveCSS('animation-name', 'none')
  await expect(page.locator('#chat-state')).toHaveAttribute('role', 'status')
  await expect(status).toHaveAttribute('aria-expanded', 'false')
  await status.click()
  await expect(body).toContainText('Waiting for the model')
  await expect(page.locator('#chat-elapsed')).toHaveText(/[1-9]\d*s/)
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(body).toBeVisible()
  await page.keyboard.press('Control+k')
  await expect(field).toBeFocused()
  await status.click()
  await expect(body).toBeHidden()
  await send({ role: 'assistant' })
  await send({ reasoning: 'First step. ' })
  await close(page)
  await expect(page.locator('#agent-status')).toContainText('Thinking')
  await page.keyboard.press('Control+k')
  await expect(page.locator('#chat-elapsed')).not.toHaveText('0s')
  await expect(body).toBeEmpty()
  await status.focus()
  await page.keyboard.press('Enter')
  await expect(body).toHaveText('First step.')
  await send({ reasoning: 'Check <script>.' })
  await expect(body).toHaveText('First step. Check <script>.')
  await expect(body.locator('script')).toHaveCount(0)
  await send({ content: 'My reply.' })
  await expect(status).toContainText('Writing reply')
  await expect(page.locator('#chat-stream')).toHaveText('My reply.')
  await expect(body).toContainText('First step.')
  await send({}, true)
  await expect(status).toBeHidden()
  await expect(body).toBeEmpty()
  await expect(field).toBeFocused()
  const saved = page.locator('#chat-log .chat-reasoning')
  await expect(saved.locator('pre')).toHaveText('First step. Check <script>.')
  await expect(page.locator('.chat-reply article')).toHaveText('My reply.')
  await saved.locator('summary').click()
  await expect(saved.locator('pre')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(saved.locator('pre')).toHaveCount(0)
  await page.keyboard.press('Control+f')
  await page.getByLabel('Search chat').fill('First step')
  await expect(saved.locator('pre')).toHaveText('First step. Check <script>.')
  await expect(page.locator('#chat script')).toHaveCount(0)
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test('agent activity shows tool work and stays above the input until the reply finishes', async ({
  page,
}) => {
  let finish!: (text: string) => void
  const reply = new Promise<string>((resolve) => {
    finish = resolve
  })
  const { requests, errors } = await router(page, [[['read', { path: sample }]], reply])
  await open(page)
  await enterKey(page)
  const activity = page.locator('#chat-progress')
  await expect(activity).toBeHidden()
  // A local tool can finish between frames. Capture the actual label changes.
  const stages = await page.locator('#chat-state').evaluateHandle((el) => {
    const states: string[] = []
    new MutationObserver(() => states.push(el.textContent ?? '')).observe(el, { childList: true })
    return states
  })
  try {
    await ask(page, 'Read the current note.')
    await expect.poll(() => requests.length).toBe(2)
    expect(await stages.jsonValue()).toContain('Reading note')
    await expect(activity).toContainText('Thinking')
    for (const width of [1400, 320]) {
      await page.setViewportSize({ width, height: 720 })
      await expect(activity).toBeInViewport({ ratio: 1 })
      const bar = (await activity.boundingBox())!
      const input = (await page.locator('.chat-entry').boundingBox())!
      expect(bar.y + bar.height).toBeLessThanOrEqual(input.y)
      expect(input.y - bar.y - bar.height).toBeLessThan(12)
    }
  } finally {
    finish('Done reading.')
  }
  await expect(page.locator('#chat-log')).toContainText('Done reading.')
  await expect(activity).toBeHidden()
  await expect(page.locator('#chat-elapsed')).toBeEmpty()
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
  await expect(page.getByRole('option', { selected: true })).toContainText('Agent chat')
  await page.keyboard.press('Enter')
  await enterKey(page)
  await ask(page, 'Explain.')
  await expect.poll(() => requests.length).toBe(1)
  await ask(page, 'Keep it short.')
  await expect(page.locator('#chat-queue')).toContainText('Keep it short.')
  await close(page)
  await expect(page.locator('#agent-status')).toBeVisible()
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 720 })
    const file = (await page.locator('#file').boundingBox())!
    const agent = (await page.locator('#agent-status').boundingBox())!
    expect(file.width).toBeGreaterThan(24)
    expect(file.x + file.width).toBeLessThanOrEqual(agent.x)
  }
  await page.setViewportSize({ width: 1400, height: 900 })
  first.resolve('Initial explanation.')
  await expect.poll(() => requests.length).toBe(2)
  await expect(page.locator('#agent-status')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
  expect(JSON.stringify(requests[1])).toContain('Keep it short.')
  await open(page)
  await expect(page.locator('#chat-log')).toContainText('A short reply.')
  await expect(page.locator('#chat-log .chat-reasoning')).toHaveCount(0)
  await ask(page, 'Stop me.')
  await expect.poll(() => requests.length).toBe(3)
  await page.locator('#chat-progress').click()
  await page.keyboard.press('Control+c')
  await expect(page.locator('#chat-stop')).toBeHidden()
  await expect(page.locator('#chat-progress')).toBeHidden()
  await expect(page.locator('#chat-progress-body')).toBeHidden()
  await expect(page.locator('#chat-elapsed')).toBeEmpty()
  last.resolve('No.')
  await expect(page.locator('#chat-log')).toContainText('Stopped')
  expect(errors).toEqual([])
})

async function seedConversation(page: Page, messages: string[]) {
  await page.evaluate(async (messages) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('folio:' + location.pathname)
      r.onsuccess = () => resolve(r.result)
    })
    const t = db.transaction('chat', 'readwrite')
    for (const content of messages)
      t.objectStore('chat').add({
        kind: 'message',
        message: { role: 'user', content, timestamp: Date.now() },
      })
    await new Promise<void>((resolve) => {
      t.oncomplete = () => resolve()
    })
    db.close()
  }, messages)
}

test('automatic compaction preserves the full transcript and only sends summarized history', async ({
  page,
}) => {
  const { requests, errors } = await router(page, [
    'The early discussion was about calculus.',
    'A new reply.',
    'Still here.',
  ])
  await seedConversation(
    page,
    Array.from({ length: 30 }, (_, i) => 'Discussion #' + i + ' of calculus. ' + 'math '.repeat(1600)),
  )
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
  await expect(page.locator('dialog')).toBeHidden()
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
  await expect(page.locator('#chat-log')).toBeEmpty()
  expect(errors).toEqual([])
})

for (const manualEdit of [false, true]) {
  test(
    'retrying a failed agent save ' +
      (manualEdit ? 'preserves later typing' : 'also recovers its undo history'),
    async ({ page }) => {
      const { errors } = await router(page, [
        [['edit', { path: sample, oldText: 'The Gaussian integral', newText: 'Revised heading' }]],
        'Please check the save.',
      ])
      await open(page)
      await enterKey(page)
      await page.evaluate(() => {
        const original = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = function (value, key) {
          if (this.name === 'notes' && this.transaction.objectStoreNames.contains('chat')) {
            // The undo record is already queued when adding the note fails.
            IDBObjectStore.prototype.put = original
            throw new DOMException('Simulated save failure', 'QuotaExceededError')
          }
          return original.call(this, value, key as IDBValidKey)
        }
      })
      await ask(page, 'Change the title')
      await expect(page.locator('#chat-log')).toContainText('Please check the save.')
      await expect(page.locator('#status')).toHaveText('Save failed')
      await expect(page.locator('.cm-content')).toContainText('Revised heading')
      if (manualEdit) {
        await page.keyboard.press('Escape')
        await page.keyboard.type('A by me')
        await page.keyboard.press('Escape')
      }
      await page.keyboard.press('Control+s')
      await expect(page.locator('#status')).toHaveText('Saved locally')
      await page.reload()
      await expect(page.locator('.cm-content')).toBeFocused()
      await expect(page.locator('.cm-content')).toContainText('Revised heading')
      await open(page)
      await enterKey(page)
      await ask(page, '/undo')
      if (manualEdit) {
        await expect(page.locator('#chat-alert')).toContainText('outside this run')
        await expect(page.locator('.cm-content')).toContainText('Revised heading by me')
      } else {
        await expect(page.locator('#chat-log')).toContainText('Undid changes')
        await expect(page.locator('.cm-content')).toContainText('The Gaussian integral')
      }
      expect(errors).toEqual([])
    },
  )
}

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

test('sidebar stays against the writing column, leaves editing active and docks below on phones', async ({
  page,
}) => {
  await router(page, [])
  await page.setViewportSize({ width: 1900, height: 800 })
  const measure = () =>
    page.evaluate(() => {
      const editor = document.querySelector('#editor')!.getBoundingClientRect()
      const chat = document.querySelector('#chat')?.getBoundingClientRect()
      return {
        left: editor.left,
        right: editor.right,
        bottom: editor.bottom,
        chatLeft: chat?.left,
        chatTop: chat?.top,
        width: chat?.width,
      }
    })
  const before = await measure()
  await open(page)
  const after = await measure()
  expect(after.left).toEqual(before.left)
  expect(after.right).toEqual(after.chatLeft)
  expect(after.width).toBeLessThanOrEqual(320)
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeVisible()
  await page.locator('.cm-content').focus()
  await page.keyboard.type('iTyping while open')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toContainText('Typing while open')
  await page.keyboard.type(' va')
  const moved = await measure()
  expect(moved.right).toEqual(moved.chatLeft)
  await page.keyboard.press('Control+b')
  await page.setViewportSize({ width: 1130, height: 680 })
  const both = await measure()
  expect(both.right).toEqual(both.chatLeft)
  expect(both.right - both.left).toBeGreaterThan(500)
  await page.keyboard.press('Control+b')
  await page.setViewportSize({ width: 390, height: 710 })
  const phone = await measure()
  expect(phone.bottom).toEqual(phone.chatTop)
  expect(phone.bottom).toBeGreaterThan(300)
  await page.getByLabel('Close agent').click()
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('slash completion uses arrows, filtering, Tab, Escape and Enter and the live trace works beside the editor', async ({
  page,
}) => {
  const { errors } = await router(page, [
    [['read', { path: sample }]],
    'An answer with <script> markup.',
  ])
  await open(page)
  await enterKey(page)
  const input = page.getByLabel('Message agent')
  await input.fill('/')
  const menu = page.getByRole('listbox', { name: 'Agent commands' })
  await expect(menu).toBeVisible()
  const selected = menu.getByRole('option', { selected: true })
  await expect(selected).toContainText('/trace')
  await page.keyboard.press('ArrowUp')
  await expect(selected).toContainText('/stop')
  await page.keyboard.press('ArrowDown')
  await expect(selected).toContainText('/trace')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Tab')
  await expect(input).toHaveValue('/search')
  await expect(menu).toBeHidden()
  await input.fill('/co')
  await expect(selected).toContainText('/compact')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(input).toBeFocused()
  await input.fill('/tr')
  const popup = page.waitForEvent('popup')
  await page.keyboard.press('Enter')
  const trace = await popup
  await expect(trace.getByText('Agent trace', { exact: true })).toBeVisible()
  await expect(trace.locator('#app')).toBeHidden()
  await ask(page, 'Read the first note.')
  await expect(trace.locator('#trace')).toContainText('Read the first note.')
  await expect(trace.locator('#trace')).toContainText('Result · read')
  await expect(trace.locator('#trace')).toContainText('bell-shaped')
  await expect(trace.locator('#trace')).toContainText('An answer with <script> markup.')
  await expect(trace.locator('#trace')).not.toContainText(key)
  await expect(trace.locator('#trace script')).toHaveCount(0)
  await trace.close()
  await close(page)
  const next = page.waitForEvent('popup')
  await page.keyboard.press('Control+Shift+Enter')
  const again = await next
  await expect(again.locator('#trace')).toContainText('Result · read')
  await open(page)
  await ask(page, '/clear yes')
  await expect(again.locator('.trace-log')).toBeEmpty()
  await again.close()
  expect(errors).toEqual([])
})

test('saved OpenRouter credentials survive reload, stay encrypted and can be forgotten', async ({
  page,
}) => {
  const { errors } = await router(page, ['Remembered.'])
  await open(page)
  await page.getByLabel('OpenRouter API key').fill(key)
  await page.getByRole('button', { name: 'Save key' }).click()
  await expect(page.getByLabel('Message agent')).toBeFocused()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(page.locator('#chat-key')).toBeHidden()
  await ask(page, 'Hello!')
  await expect(page.locator('#chat-log')).toContainText('Remembered.')
  const stored = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('folio:/markdown/')
        req.onsuccess = () => resolve(req.result)
      })
      const result = await new Promise<any>((resolve) => {
        const req = db.transaction('meta').objectStore('meta').get('openrouter')
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      return {
        exists: !!result,
        extractable: result?.key?.extractable,
        encrypted: result?.ciphertext instanceof ArrayBuffer,
        plain: JSON.stringify([localStorage, sessionStorage, result]),
      }
    })
  const saved = await stored()
  expect(saved.plain).not.toContain(key)
  expect(saved.extractable).toBe(false)
  expect(saved.encrypted).toBe(true)
  await ask(page, '/forget')
  await expect(page.locator('#chat-key')).toBeVisible()
  expect((await stored()).exists).toBe(false)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(page.getByLabel('OpenRouter API key')).toHaveValue('')
  expect(errors).toEqual([])
})

test('repo .env stays out of notes, rotates with the checked tree and is never sent in context', async ({
  page,
}) => {
  let sha = 'v1'
  const fetches: string[] = []
  const notesSecret = 'do-not-disclose'
  const token = 'github-private'
  await page.route('https://api.github.com/**', async (route) => {
    const req = route.request()
    expect(req.headers().authorization).toBe('Bearer ' + token)
    let json: unknown = {
      id: 37,
      private: true,
      visibility: 'private',
      permissions: { push: true },
      default_branch: 'main',
    }
    const pathname = new URL(req.url()).pathname
    if (pathname.includes('/git/trees/'))
      json = {
        tree: [
          { path: 'Folder/.env', sha: 'nested', type: 'blob', mode: '100644' },
          { path: '.env', sha, type: 'blob', mode: '100644' },
        ],
      }
    if (pathname.includes('/git/blobs/')) {
      const version = pathname.split('/').at(-1)!
      fetches.push(version)
      const value = version === 'v1' ? key : 'sk-or-v1-rotated'
      json = {
        encoding: 'base64',
        content: Buffer.from(
          'OTHER=' + notesSecret + '\nexport OPENROUTER_API_KEY = "' + value + '" # private\n',
        ).toString('base64'),
      }
    }
    await route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  const { requests, errors } = await router(page, [
    [['ls', {}]],
    'No .env present.',
    'Rotated.',
    'Override.',
  ])
  const used: string[] = []
  await page.route(url, async (route) => {
    used.push(route.request().headers().authorization)
    await route.fallback({ headers: { ...route.request().headers(), authorization: 'Bearer ' + key } })
  })
  await page.locator('#account').click()
  if (await page.locator('#login').isVisible()) await page.locator('dialog summary').click()
  await page.locator('[name=repo]').fill('someone/notes')
  await page.locator('[name=token]').fill(token)
  await page.getByText('Connect private repository').click()
  await expect(page.locator('#account')).toHaveText('Account')
  await expect(page.locator('dialog')).toBeHidden()
  expect(fetches).toEqual([])
  await page.locator('.cm-content').focus()
  await open(page)
  await expect(page.locator('#chat-key')).toBeHidden()
  await ask(page, 'List files.')
  await expect(page.locator('#chat-log')).toContainText('No .env present.')
  expect(JSON.stringify(requests)).not.toContain('.env')
  expect(JSON.stringify(requests)).not.toContain(notesSecret)
  expect(JSON.stringify(requests)).not.toContain(key)
  expect(fetches).toEqual(['v1'])
  sha = 'v2'
  await page.locator('#account').click()
  await page.locator('#sync').click()
  await expect.poll(() => fetches).toEqual(['v1', 'v2'])
  await expect(page.locator('#chat-key')).toBeHidden()
  await ask(page, 'Again')
  await expect(page.locator('#chat-log')).toContainText('Rotated.')
  await ask(page, '/key')
  await page.getByLabel('OpenRouter API key').fill(key)
  await page.getByRole('button', { name: 'Save key' }).click()
  await expect(page.locator('#chat-key')).toBeHidden()
  sha = 'v3'
  await page.locator('#account').click()
  await page.locator('#sync').click()
  await expect(page.locator('#status')).toHaveText('Local draft')
  await ask(page, 'Use override')
  await expect(page.locator('#chat-log')).toContainText('Override.')
  expect(fetches).toEqual(['v1', 'v2'])
  expect(used).toEqual(['Bearer ' + key, 'Bearer ' + key, 'Bearer sk-or-v1-rotated', 'Bearer ' + key])
  await ask(page, '/forget')
  await expect.poll(() => fetches).toEqual(['v1', 'v2', 'v3'])
  await page.locator('#account').click()
  await page.locator('#signout').click()
  await expect(page.locator('#chat-key')).toBeVisible()
  expect(errors).toEqual([])
})

test('desktop composer stays just below center while the document keeps its full height', async ({
  page,
}) => {
  await router(page, [])
  await open(page)
  await enterKey(page)
  for (const [width, height] of [
    [1400, 900],
    [1000, 710],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    const entry = (await page.locator('.chat-entry').boundingBox())!
    expect((entry.y + entry.height / 2) / height).toBeCloseTo(0.56, 1)
    expect((await page.locator('#chat').boundingBox())!.height).toBeLessThan(0.7 * height)
    expect((await page.locator('#editor').boundingBox())!.height).toBeGreaterThan(0.9 * height)
  }
})

test('keyboard scrolling in chat preserves a draft and reaches earlier messages', async ({ page }) => {
  const { requests, errors } = await router(page, [])
  await seedConversation(
    page,
    Array.from({ length: 100 }, (_, i) => 'Message #' + i),
  )
  await open(page)
  await enterKey(page)
  const field = page.getByLabel('Message agent')
  const history = page.locator('#chat-history')
  const top = () => history.evaluate((el) => el.scrollTop)
  const draft = 'An unsent draft\nwith a selection'
  await field.fill(draft)
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 9))
  await expect(history).toContainText('Message #99')
  await expect(history).not.toContainText('Message #0')
  const height = await history.evaluate((el) => {
    el.scrollTop = el.scrollHeight
    return el.clientHeight
  })
  for (const [key, step] of [
    ['Control+u', -0.5],
    ['Control+d', 0.5],
    ['PageUp', -0.9],
    ['PageDown', 0.9],
    ['Meta+u', -0.5],
    ['Meta+d', 0.5],
  ] as const) {
    const before = await top()
    await page.keyboard.press(key)
    expect(Math.abs((await top()) - before - step * height), key).toBeLessThanOrEqual(1)
  }
  await history.evaluate((el) => (el.scrollTop = 0))
  await page.keyboard.press('PageUp')
  await expect(history).toContainText('Message #0')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue(draft)
  expect(
    await field.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe('unsent')
  await page.keyboard.press('Escape')
  const position = await top()
  await page.keyboard.press('Control+d')
  await expect(page.locator('.cm-content')).toBeFocused()
  expect(await top()).toBe(position)
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test('a reader can scroll back, hide chat and return to the same place through a reply', async ({
  page,
}) => {
  let finish!: (s: string) => void
  const reply = new Promise<string>((resolve) => {
    finish = resolve
  })
  const { requests, errors } = await router(page, [
    Array.from({ length: 50 }, (_, i) => 'Paragraph ' + i).join('\n\n'),
    reply,
  ])
  await open(page)
  await enterKey(page)
  await ask(page, 'First long response')
  const history = page.locator('#chat-history')
  await expect(history).toContainText('Paragraph 49')
  await expect.poll(() => history.evaluate((el) => el.scrollTop)).toBeGreaterThan(100)
  await history.evaluate((el) => {
    el.scrollTop = 0
  })
  await ask(page, 'More')
  await expect.poll(() => requests.length).toBe(2)
  await expect
    .poll(() => history.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(2)
  const bottom = await history.evaluate((el) => el.scrollTop)
  await page.keyboard.press('Control+u')
  const position = await history.evaluate((el) => el.scrollTop)
  expect(position).toBeLessThan(bottom)
  await expect(page.locator('#chat-progress')).toBeInViewport({ ratio: 1 })
  await close(page)
  await open(page)
  await expect.poll(() => history.evaluate((el) => el.scrollTop)).toBe(position)
  finish('More paragraphs\n\n' + 'A long reply. '.repeat(300))
  await expect(history.locator('article').last()).toContainText('More paragraphs')
  expect(await history.evaluate((el) => el.scrollTop)).toBe(position)
  await page.keyboard.press('Control+f')
  await page.getByLabel('Search chat').fill('Paragraph 9')
  await expect(history).toContainText('Paragraph 9')
  await page.keyboard.press('Escape')
  expect(await history.evaluate((el) => el.scrollTop)).toBe(position)
  expect(errors).toEqual([])
})

test('usage and instructions persist across runs, tool calls, compaction and reload', async ({
  page,
}) => {
  const { requests, errors } = await router(
    page,
    [[['read', { path: sample }]], 'Done.', 'A summary.', 'Final reply.'],
    true,
  )
  const preference = 'Answer in one paragraph.\nUse British spelling.'
  const instructions = page.getByRole('textbox', { name: 'Agent instructions' })
  const usage = page.locator('#chat-usage')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('agent instructions')
  await page.keyboard.press('Enter')
  await expect(instructions).toBeFocused()
  await instructions.fill(preference)
  await page.getByText('Full system prompt').click()
  await expect(page.locator('#chat-panel pre')).toContainText(preference)
  await page.keyboard.press('Control+s')
  await enterKey(page)
  await expect(usage).toHaveText('0 tokens · $0.00')
  await ask(page, 'Please read the sample.')
  await expect(page.locator('#chat-log')).toContainText('Done.')
  await expect(usage).toHaveText('240 tokens · $0.0008')
  expect(requests[0].messages[0].role).toBe('system')
  expect(requests[0].messages[0].content).toContain(preference)
  await ask(page, '/compact')
  await expect(page.locator('#chat-log')).toContainText('Earlier context summarized')
  await expect(usage).toHaveText('360 tokens · $0.0013')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(usage).toHaveText('360 tokens · $0.0013')
  await usage.click()
  const panel = page.locator('#chat-panel')
  await expect(panel).toContainText('300')
  await expect(panel).toContainText('210')
  await expect(panel).toContainText('$0.00126')
  await expect(panel).toContainText('Compactions')
  await page.keyboard.press('Escape')
  await enterKey(page)
  await ask(page, '/instructions')
  await expect(instructions).toHaveValue(preference)
  await instructions.fill('Please keep mathematical notation intact.')
  await page.getByRole('button', { name: 'Save instructions' }).click()
  await ask(page, 'Follow up.')
  await expect(page.locator('#chat-log')).toContainText('Final reply.')
  expect(requests[3].messages[0].content).toContain('Please keep mathematical notation intact.')
  expect(requests[3].messages[0].content).not.toContain(preference)
  expect(requests[3].messages[1].content).toContain('A summary.')
  const popup = page.waitForEvent('popup')
  await page.keyboard.press('Control+Shift+Enter')
  const trace = await popup
  const rows = trace.locator('.trace-log section')
  await expect(rows.filter({ hasText: 'Model request' })).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Compaction request' })).toHaveCount(1)
  await expect(trace.locator('#trace')).toContainText('System prompt')
  await expect(trace.locator('#trace')).toContainText('Provider reasoning sample <script>')
  await expect(page.locator('#chat')).not.toContainText('Provider reasoning sample')
  const thoughts = page.locator('#chat-log .chat-reasoning')
  await expect(thoughts).toHaveCount(4)
  await expect(thoughts.first()).toContainText('5 tokens')
  await thoughts.nth(2).locator('summary').click()
  await expect(thoughts.nth(2).locator('pre')).toHaveText('Provider reasoning sample <script>')
  await expect(page.locator('#chat-log script')).toHaveCount(0)
  await expect(trace.locator('#trace script')).toHaveCount(0)
  const bodies = trace.locator('details').filter({ hasText: 'Request body' })
  for (let i = 0; i < requests.length; i++) {
    const content = bodies.nth(i)
    await content.locator('summary').click()
    await expect(content.locator('pre')).toBeVisible()
    expect(JSON.parse(await content.locator('pre').innerText())).toEqual(requests[i])
  }
  await expect(trace.locator('#trace')).not.toContainText(key)
  await trace.close()
  await ask(page, '/clear yes')
  await expect(usage).toHaveText('0 tokens · $0.00')
  await page.getByRole('button', { name: 'Agent instructions' }).click()
  await expect(instructions).toHaveValue('Please keep mathematical notation intact.')
  expect(errors).toEqual([])
})

test('agent receives the editing position and disjoint edits leave the cursor on the untouched line', async ({
  page,
}) => {
  const { requests } = await router(page, [
    [
      [
        'edit',
        {
          path: 'Cursor.md',
          edits: [
            { oldText: 'Above', newText: 'A much longer beginning' },
            { oldText: 'Below', newText: 'End' },
          ],
        },
      ],
    ],
    'Changed the two lines.',
  ])
  await page.keyboard.type(':e Cursor')
  await page.keyboard.press('Enter')
  await page.keyboard.type('i')
  await page.keyboard.insertText('Above\nUnchanged\nBelow')
  await page.keyboard.press('Escape')
  await page.keyboard.type('2gg4l')
  await expect(page.locator('#position')).toHaveText('Ln 2, Col 5')
  await open(page)
  await enterKey(page)
  await ask(page, 'Edit the first and last lines')
  await expect(page.locator('#chat-log')).toContainText('Changed the two lines.')
  const message = requests[0].messages.at(-1)!.content
  const text = typeof message === 'string' ? message : (message as { text: string }[])[0].text
  expect(text).toContain('"offset":10')
  expect(text).toContain('"column":5')
  expect(text).toContain('"line":2')
  expect(text).toContain('"recentlyEdited":["Cursor.md"]')
  expect(text).toContain('"recentActions":[{')
  expect(text).toContain('"cursorContext":{"before":"Above\\nUnch","after":"anged\\nBelow"}')
  expect(text).toContain('"before":"","after":"Above\\nUnchanged\\nBelow"')
  await close(page)
  await expect(page.locator('.cm-content')).toContainText('A much longer beginning')
  await expect(page.locator('#position')).toHaveText('Ln 2, Col 5')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-line')).toHaveText(['Above', 'Unchanged', 'Below'])
})

test('two editors use one agent conversation without interleaving runs', async ({ page, context }) => {
  let finish!: (s: string) => void
  const reply = new Promise<string>((resolve) => {
    finish = resolve
  })
  const first = await router(page, [reply])
  const other = await context.newPage()
  const second = await router(other, ['Second answer.'])
  for (const tab of [page, other]) {
    await open(tab)
    await enterKey(tab)
  }
  await ask(page, 'First question')
  await expect.poll(() => first.requests.length).toBe(1)
  await ask(other, 'Second question')
  await expect(other.locator('#chat-alert')).toContainText('another window')
  await expect(other.getByLabel('Message agent')).toHaveValue('Second question')
  finish('First answer.')
  await expect(page.locator('#chat-progress')).toBeHidden()
  await other.keyboard.press('Enter')
  await expect(other.locator('#chat-log')).toContainText('Second answer.')
  expect(JSON.stringify(second.requests[0].messages)).toContain('First answer.')
})

test('clearing agent chat empties the conversation immediately in every open window', async ({
  page,
  context,
}) => {
  const { requests, errors } = await router(page, ['Earlier response.', 'New response.'])
  await open(page)
  await enterKey(page)
  await ask(page, 'Earlier question')
  await expect(page.locator('#chat-log')).toContainText('Earlier response.')
  await expect(page.locator('#chat-progress')).toBeHidden()
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.locator('.cm-content')).toBeFocused()
  await open(other)
  await expect(other.locator('#chat-log')).toContainText('Earlier response.')
  await other.keyboard.press('Control+f')
  await other.getByLabel('Search chat').fill('Earlier')
  await ask(page, '/clear')
  await expect(page.locator('#cancel-clear')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#chat-log')).toContainText('Earlier response.')
  await ask(page, '/clear')
  await page.getByRole('button', { name: 'Clear chat', exact: true }).click()
  for (const tab of [page, other]) {
    await expect(tab.locator('#chat-history')).toHaveText('')
    await expect(tab.locator('#chat-alert')).toBeEmpty()
    await expect(tab.locator('#chat-search')).toBeHidden()
    await expect(tab.getByLabel('Message agent')).toHaveValue('')
    await expect(tab.locator('.cm-activeLine')).toHaveText('# The Gaussian integral')
  }
  await expect(page.getByLabel('Message agent')).toBeFocused()
  await close(page)
  await open(page)
  await expect(page.locator('#chat-history')).toHaveText('')
  await ask(page, 'New question')
  await expect(page.locator('#chat-log')).toContainText('New response.')
  expect(requests).toHaveLength(2)
  expect(JSON.stringify(requests[1].messages)).not.toContain('Earlier question')
  expect(errors).toEqual([])
})

test('editor guide is available locally, in chat and on demand to the agent', async ({ page }) => {
  const { requests, errors } = await router(page, [
    [['read_guide', { topic: 'Settings' }]],
    'Use the gear icon.',
  ])
  await page.getByRole('button', { name: 'Editor guide' }).click()
  await expect(page.locator('#chapter h2')).toHaveText('Overview')
  await page.locator('#guide nav').getByText('Settings').click()
  await expect(page.locator('#chapter')).toContainText('editorWidth')
  await page.locator('#guide nav').getByText('Integrations').click()
  await expect(page.locator('#chapter')).toContainText('window.markdownEditor')
  await expect(page.locator('#chapter')).toContainText('document.changed')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await enterKey(page)
  await ask(page, '/guide')
  await expect(page.locator('#chapter h2')).toHaveText('Overview')
  await page.keyboard.press('Escape')
  expect(requests).toHaveLength(0)
  await ask(page, 'How can I change the writing column width?')
  await expect(page.locator('#chat-log')).toContainText('Use the gear icon.')
  expect(requests).toHaveLength(2)
  expect(JSON.stringify(requests[0].messages)).not.toContain('320–3200 px')
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('320–3200 px')
  expect(JSON.stringify(requests[1].messages.at(-1))).not.toContain('## Writing')
  expect(errors).toEqual([])
})

test('agent reads, validates, applies, persists and reverses browser settings without editing notes', async ({
  page,
}) => {
  const { requests, errors } = await router(page, [
    [['read_settings', {}]],
    [['update_settings', { theme: 'dark', fontSize: 19, layout: 'editor', keys: { outline: 'z' } }]],
    'Preferences applied.',
    [['update_settings', { fontSize: 22, keys: { outline: 'o' } }]],
    'The shortcut conflicts.',
    [['update_settings', { fontSize: 18, wrap: false }]],
    'Size saved.',
  ])
  await open(page)
  await enterKey(page)
  await ask(page, 'Use 19px text, dark source mode and Space z for outline.')
  await expect(page.locator('#chat-log')).toContainText('Preferences applied.')
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('fontSize')
  expect(JSON.stringify(requests[2].messages.at(-1))).toContain('Saved in this browser')
  expect(JSON.stringify(requests)).not.toContain(key)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '19px')
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'editor')
  await expect(page.getByLabel('Message agent')).toBeFocused()
  await ask(page, 'Use 22px and Space o for outline.')
  await expect(page.locator('#chat-log')).toContainText('The shortcut conflicts.')
  expect(JSON.stringify(requests[4].messages.at(-1))).toContain('conflicts with')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '19px')
  await ask(page, '/undo-settings')
  await expect(page.locator('#chat-alert')).toContainText('Previous settings restored')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '15px')
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'live')
  await ask(page, 'Set 18px text, no wrapping.')
  await expect(page.locator('#chat-log')).toContainText('Size saved.')
  await page.reload()
  await expect(page.locator('#editor')).toHaveCSS('font-size', '18px')
  await expect(page.locator('.cm-content')).not.toHaveClass(/cm-lineWrapping/)
  await expect(page.locator('#filename')).toHaveText(sample)
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral')
  expect(errors).toEqual([])
})

test('context preview matches the outgoing message and older automatic excerpts drop out', async ({
  page,
}) => {
  const { requests, errors } = await router(page, ['First answer.', 'Second answer.'])
  await page.keyboard.type('ggA today')
  await page.keyboard.press('Escape')
  await open(page)
  await enterKey(page)
  await ask(page, '/context')
  await expect(page.locator('#agent-context mark')).toHaveCount(1)
  await expect(page.locator('#agent-context ins')).toContainText('today')
  await expect(page.locator('#agent-context pre').first()).toContainText('toda│y')
  expect(requests).toHaveLength(0)
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Message agent')).toBeFocused()
  await ask(page, 'What did I just add?')
  await expect(page.locator('#chat-log')).toContainText('First answer.')
  expect(JSON.stringify(requests[0].messages.at(-1))).toContain('today')
  await ask(page, 'What is on this line?')
  await expect(page.locator('#chat-log')).toContainText('Second answer.')
  const prompts = requests[1].messages.filter((m) => m.role === 'user')
  expect(prompts).toHaveLength(2)
  expect(JSON.stringify(prompts[0])).not.toContain('cursorContext')
  expect(JSON.stringify(prompts[1])).toContain('cursorContext')
  expect(errors).toEqual([])
})

test('agent cannot silently switch model or lose later manual preferences', async ({ page }) => {
  const { requests, errors } = await router(page, [
    [['update_settings', { agent: { model: 'example/model' }, fontSize: 21 }]],
    'Cancelled.',
    [['update_settings', { fontSize: 16 }]],
    'Size set.',
  ])
  await open(page)
  await enterKey(page)
  page.once('dialog', (dialog) => dialog.dismiss())
  await ask(page, 'Switch models and increase text size.')
  await expect(page.locator('#chat-log')).toContainText('Cancelled.')
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('declined')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '15px')
  await ask(page, 'Try 16px.')
  await expect(page.locator('#chat-log')).toContainText('Size set.')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '16px')
  await page.keyboard.press('Escape')
  await page.keyboard.type(' +')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '17px')
  await ask(page, '/undo-settings')
  await expect(page.locator('#chat-alert')).toContainText('preserve the newer values')
  await expect(page.locator('#editor')).toHaveCSS('font-size', '17px')
  expect(errors).toEqual([])
})

test('local editor events follow typing, undo, agent edits, saves and settings without sharing text', async ({
  page,
}) => {
  const { errors, requests } = await router(page, [
    [
      ['edit', { path: 'Events.md', edits: [{ oldText: 'private sentence', newText: 'replacement' }] }],
      ['update_settings', { fontSize: 19 }],
    ],
    'Done.',
  ])
  const events = await page.evaluateHandle(() => {
    const seen: import('../src/core/events').EditorEvent[] = []
    window.markdownEditor.subscribe((event) => seen.push(event))
    return seen
  })
  await page.keyboard.type(':e Events')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Events.md')
  await page.keyboard.type('i')
  await page.keyboard.insertText('private sentence')
  await page.keyboard.press('Escape')
  await page.keyboard.type('u')
  await page.keyboard.press('Control+r')
  const position = await page.evaluate(() => window.markdownEditor.position())
  expect(position).toMatchObject({ path: 'Events.md', line: 1, mode: 'normal' })
  await expect(page.locator('#words')).toHaveText('2 words')
  await open(page)
  await enterKey(page)
  await ask(page, 'Replace the sentence and use 19px text')
  await expect(page.locator('#chat-log')).toContainText('Done.')
  await expect(page.locator('#words')).toHaveText('1 word')
  const seen = await events.jsonValue()
  expect(seen.map((e) => e.sequence)).toEqual(seen.map((_, i) => seen[0].sequence + i))
  expect(seen.every((e) => e.version === 1 && e.time > 0)).toBeTruthy()
  expect(seen.filter((e) => e.type === 'document.changed').map((e) => e.origin)).toEqual([
    'user',
    'undo',
    'redo',
    'agent',
  ])
  expect(seen).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'note.opened', path: 'Events.md' }),
      expect.objectContaining({ type: 'mode.changed', mode: 'insert' }),
      expect.objectContaining({ type: 'selection.changed', offset: position.offset }),
      expect.objectContaining({
        type: 'note.persisted',
        path: 'Events.md',
        dirty: true,
        deleted: false,
      }),
      expect.objectContaining({
        type: 'settings.changed',
        origin: 'agent',
        fields: ['fontSize'],
        saved: true,
      }),
    ]),
  )
  expect(JSON.stringify(seen)).not.toMatch(/private sentence|replacement|sk-or-|19px/)
  expect(JSON.stringify(requests[0].messages.at(-1))).not.toMatch(/document.changed|selection.changed/)
  expect(errors).toEqual([])
})

test.describe('on-demand model runtime', () => {
  test.use({ serviceWorkers: 'block' })

  test('local commands skip model startup and stopping a delayed load restores the draft', async ({
    page,
  }) => {
    let release!: () => void
    const paused = new Promise<void>((resolve) => {
      release = resolve
    })
    let loads = 0
    await page.route(
      /\/(?:assets\/runtime-[^/]+\.js|src\/agent\/runtime\.ts)(?:\?.*)?$/,
      async (route) => {
        loads++
        await paused
        await route.continue()
      },
    )
    const { requests, errors } = await router(page, ['Ready.'])
    await open(page)
    await enterKey(page)
    await ask(page, '/context')
    await expect(page.locator('#agent-context')).toBeVisible()
    await page.keyboard.press('Escape')
    expect(loads).toBe(0)
    try {
      await ask(page, 'Keep this draft')
      await expect.poll(() => loads).toBe(1)
      await expect(page.locator('#chat-state')).toHaveText('Loading')
      await page.locator('#chat-stop').click()
    } finally {
      release()
    }
    await expect(page.getByLabel('Message agent')).toHaveValue('Keep this draft')
    expect(requests).toHaveLength(0)
    await page.getByLabel('Message agent').press('Enter')
    await expect(page.locator('#chat-log')).toContainText('Ready.')
    expect(requests).toHaveLength(1)
    expect(errors).toEqual([])
  })
})

test('numbered mode can be disabled and restored from chat without touching the note', async ({
  page,
}) => {
  const { requests, errors } = await router(page, [
    [['read_settings', {}]],
    [['update_settings', { numbered: false }]],
    'Numbered mode is off.',
  ])
  await open(page)
  await enterKey(page)
  const labels = page.locator('.live-block .equation-number')
  await expect(labels).toHaveText(['(1)', '(2)', '(3)'])
  await ask(page, 'Turn off numbering for sections and display equations.')
  await expect(page.locator('#chat-log')).toContainText('Numbered mode is off.')
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('numbered')
  await expect(labels).toHaveCount(0)
  await ask(page, '/undo-settings')
  await expect(labels).toHaveText(['(1)', '(2)', '(3)'])
  await expect(page.locator('.cm-activeLine')).toHaveText('# The Gaussian integral')
  expect(errors).toEqual([])
})
