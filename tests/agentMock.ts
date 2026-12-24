import { expect, type Page } from '@playwright/test'
import { pageErrors } from './errors'

// A model that answers from a script, shared by the browser tests of the agent.

export const key = 'sk-or-v1-fake-openrouter-key'
export const sample = 'Gaussian integral.md'
export const model = 'deepseek/deepseek-v4.1-flash-1214'
export const url = 'https://openrouter.ai/api/v1/chat/completions'
export const modelsUrl = 'https://openrouter.ai/api/v1/models'
type Request = {
  model: string
  max_tokens: number
  messages: { role: string; content: unknown }[]
  tools?: { function: { name: string } }[]
}
type Call = [string, object]
type Answer = string | Call[]

export async function router(
  page: Page,
  /** One that is `cut` ends because it is too long. */
  responses: (Answer | Promise<string | { cut: string }> | { cut: Answer })[],
  accounting = false,
) {
  const requests: Request[] = []
  const errors = pageErrors(page)
  await page.route(modelsUrl, (route) => route.abort())
  await page.route(url, async (route) => {
    const body = route.request().postDataJSON()
    requests.push(body)
    if (route.request().headers().authorization !== 'Bearer ' + key) errors.push('Missing key')
    const response = await responses.shift()
    if (response === undefined) errors.push('Unexpected API call')
    const cut = typeof response === 'object' && 'cut' in response
    const item = cut ? response.cut : response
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
        { delta: {}, finish_reason: cut ? 'length' : calls ? 'tool_calls' : 'stop' },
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
  await expect(page.locator('.live-block, .cm-content:focus').first()).toBeVisible()
  // On a phone, the note waits for a tap, so that no keyboard covers it.
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  if (!touch) await expect(page.locator('.cm-content')).toBeFocused()
  return { requests, errors, touch }
}
export async function open(page: Page) {
  await page.keyboard.type(' a')
  await expect(page.getByRole('complementary', { name: 'Notebook agent' })).toBeVisible()
}
export async function enterKey(page: Page) {
  await page.getByLabel('OpenRouter API key').fill(key)
  await page.getByRole('button', { name: 'Use once' }).click()
  await expect(page.getByLabel('Message agent')).toBeFocused()
}
export async function ask(page: Page, text: string) {
  await page.getByLabel('Message agent').fill(text)
  await page.keyboard.press('Enter')
}
export async function close(page: Page) {
  await page.keyboard.press('Control+k')
  await expect(page.locator('#chat')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
}
export async function writeNote(page: Page, name: string, text: string) {
  await page.keyboard.type(':e ' + name)
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText(name + '.md')
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
  await page.keyboard.type('gg')
}
export async function seedConversation(page: Page, messages: string[]) {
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
